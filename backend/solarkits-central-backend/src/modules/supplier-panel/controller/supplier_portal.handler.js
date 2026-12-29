const bcrypt = require('bcrypt');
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
const { syncMissingPosForSupplier } = require('../services/piToPoSync.service');

const sanitizeRateForSupplier = (card) => {
    const c = { ...card };
    delete c.benchmark_rate;
    delete c.target_rate;
    delete c.market_reference_rate;
    delete c.last_purchase_rate;
    delete c.savings_vs_last_po;
    delete c.variance_amount;
    delete c.variance_percent;
    delete c.is_above_benchmark;
    if (Array.isArray(c.negotiation_notes)) {
        c.negotiation_notes = c.negotiation_notes.filter((n) => n?.visibility !== 'admin_only');
    }
    return c;
};

const normalizeSlabsForSupplier = (rawSlabs) => {
    if (!Array.isArray(rawSlabs)) return [];
    return rawSlabs
        .map((s) => ({
            min_qty: Math.round(Number(s?.min_qty)),
            max_qty: s?.max_qty === '' || s?.max_qty === null || s?.max_qty === undefined ? null : Math.round(Number(s.max_qty)),
            asking_rate: Number(s?.asking_rate),
            agreed_rate: null
        }))
        .filter((s) => Number.isFinite(s.min_qty) && s.min_qty >= 1 && Number.isFinite(s.asking_rate) && s.asking_rate >= 0 && (s.max_qty === null || s.max_qty >= s.min_qty))
        .sort((a, b) => a.min_qty - b.min_qty);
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
        // Auto-sync any approved Procurement PurchaseIndents missing from purchase_orders
        await syncMissingPosForSupplier(req.supplier.id).catch(() => {});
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
            product_name = null, sku_id = null, sku_code = null,
            combo_kit_id = null, kit_name = null, template_id = null, subtype_id = null, product_id = null,
            industry_type_id = null, category_id = null, subcategory_id = null, system_type_id = null,
            rate_mode = 'fixed', quantity_slabs = [], gst_percent = null, freight_charge = 0, other_charges = 0,
            delivery_conditions = null, valid_from = null, valid_to = null,
            supply_capacity = 0, moq = 0, lead_time_days = 0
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
        let resolvedSkuCode = sku_code ? String(sku_code).trim() : null;
        if (cleanSkuId) {
            const supDoc = await Supplier.findById(supplierId).select('assigned_sku_ids').lean();
            const assignedSet = new Set((supDoc?.assigned_sku_ids || []).map(String));
            if (assignedSet.size > 0 && !assignedSet.has(String(cleanSkuId))) {
                return res.status(403).json({ success: false, message: 'This SKU is not assigned to your account by Admin.' });
            }
            if (!resolvedSkuCode) {
                const skuDoc = await ProductSku.findById(cleanSkuId).select('sku_code').lean().catch(() => null);
                if (skuDoc?.sku_code) resolvedSkuCode = skuDoc.sku_code;
            }
        }
        // Compute benchmark variance silently for Admin view ONLY
        const benchmarkRate = await resolveLiveBenchmarkRate({ skuId: cleanSkuId });
        const variance = computeBenchmarkVariance(Number(asking_rate), benchmarkRate);

        const cleanSlabs = normalizeSlabsForSupplier(quantity_slabs);
        const baseFields = {
            supplier_id: supplierId,
            warehouse_id,
            sku_id: cleanSkuId,
            sku_code: resolvedSkuCode,
            combo_kit_id: toOidOrNull(combo_kit_id),
            kit_name: kit_name || null,
            template_id: toOidOrNull(template_id),
            subtype_id: toOidOrNull(subtype_id),
            product_id: toOidOrNull(product_id),
            industry_type_id: toOidOrNull(industry_type_id),
            category_id: toOidOrNull(category_id),
            subcategory_id: toOidOrNull(subcategory_id),
            system_type_id: toOidOrNull(system_type_id),
            product_name: product_name || null,
            project_type,
            product_type,
            capacity_kw: capacity_kw !== null && capacity_kw !== '' ? Number(capacity_kw) : null,
            supply_capacity: Number(supply_capacity || 0),
            moq: Number(moq || 0),
            lead_time_days: Number(lead_time_days || 0),
            rate_mode: rate_mode || (cleanSlabs.length ? 'quantity_slab' : 'fixed'),
            quantity_slabs: cleanSlabs,
            asking_rate: Number(asking_rate),
            gst_percent: gst_percent !== null && gst_percent !== '' ? Number(gst_percent) : null,
            freight_charge: Number(freight_charge || 0),
            other_charges: Number(other_charges || 0),
            delivery_conditions,
            valid_from: valid_from || null,
            valid_to: valid_to || null,
            ...variance,
            submitted_by_type: 'supplier',
            submitted_by_id: supplierId,
            approval_status: 'pending_approval'
        };

        let doc;
        if (cleanSkuId) {
            const existing = await SupplierRateCard.findOne({ supplier_id: supplierId, warehouse_id, sku_id: cleanSkuId, is_active: true });
            if (existing) {
                const oldRate = existing.asking_rate;
                Object.assign(existing, baseFields);
                existing.approval_history.push({
                    action: 'revised',
                    actor_type: 'supplier',
                    actor_id: supplierId,
                    actor_name: req.supplier.company_name,
                    old_rate: oldRate,
                    new_rate: Number(asking_rate)
                });
                await existing.save();
                doc = existing;
            }
        }
        if (!doc) {
            doc = await SupplierRateCard.create({
                ...baseFields,
                approval_history: [{
                    action: 'submitted',
                    actor_type: 'supplier',
                    actor_id: supplierId,
                    actor_name: req.supplier.company_name,
                    new_rate: Number(asking_rate)
                }]
            });
        }

        await emitNotification({
            recipient_type: 'admin',
            supplier_id: supplierId,
            event_key: 'rate_submitted',
            title: `SKU Rate Submitted — ${req.supplier.company_name}`,
            message: `${req.supplier.company_name} submitted ₹${Number(asking_rate).toLocaleString('en-IN')}${resolvedSkuCode ? ` for SKU ${resolvedSkuCode}` : ` for ${project_type} / ${product_type}`}.`,
            meta: { rate_card_id: doc._id, sku_code: resolvedSkuCode, is_above_benchmark: doc.is_above_benchmark }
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
        const staff = await SupplierStaff.find({ supplier_id: req.supplier.id }).select('-passcode').sort({ created_at: -1 }).lean();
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
        const { name, phone, email = null, role, warehouse_id = null, notes = null, passcode = null, can_login = true } = req.body || {};
        if (!name || !phone || !role) {
            return res.status(400).json({ success: false, message: 'name, phone and role are required' });
        }
        let hashedPasscode = null;
        if (passcode !== null && passcode !== undefined && String(passcode).trim() !== '') {
            if (String(passcode).trim().length < 4) {
                return res.status(400).json({ success: false, message: 'Passcode must be at least 4 characters.' });
            }
            hashedPasscode = await bcrypt.hash(String(passcode).trim(), 10);
        }
        const doc = await SupplierStaff.create({
            supplier_id: req.supplier.id,
            warehouse_id: warehouse_id || null,
            name: String(name).trim(),
            phone: String(phone).trim(),
            email: email ? String(email).trim().toLowerCase() : null,
            role,
            passcode: hashedPasscode,
            can_login: can_login !== false,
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
        const safe = doc.toObject();
        delete safe.passcode;
        return res.json({ success: true, data: { ...safe, has_passcode: Boolean(hashedPasscode) } });
    } catch (err) {
        if (err?.code === 11000) {
            return res.status(409).json({ success: false, message: 'Staff with this mobile number already exists.' });
        }
        console.error('[supplier_portal] addStaff:', err);
        return res.status(500).json({ success: false, message: 'Failed to add staff member' });
    }
};

/**
 * PATCH /supplier-api/supplier/portal/staff/:id
 */
const updateStaff = async (req, res) => {
    try {
        const { name, phone, email, role, warehouse_id, is_active, notes, passcode, can_login } = req.body || {};
        const doc = await SupplierStaff.findOne({ _id: req.params.id, supplier_id: req.supplier.id });
        if (!doc) return res.status(404).json({ success: false, message: 'Staff member not found' });

        if (name !== undefined && String(name).trim()) doc.name = String(name).trim();
        if (phone !== undefined && String(phone).trim()) doc.phone = String(phone).trim();
        if (email !== undefined) doc.email = email ? String(email).trim().toLowerCase() : null;
        if (role !== undefined && String(role).trim()) doc.role = String(role).trim();
        if (warehouse_id !== undefined) doc.warehouse_id = warehouse_id || null;
        if (typeof is_active === 'boolean') doc.is_active = is_active;
        if (typeof can_login === 'boolean') doc.can_login = can_login;
        if (notes !== undefined) doc.notes = notes ? String(notes).trim() : null;
        if (passcode !== undefined && passcode !== null && String(passcode).trim() !== '') {
            if (String(passcode).trim().length < 4) {
                return res.status(400).json({ success: false, message: 'Passcode must be at least 4 characters.' });
            }
            doc.passcode = await bcrypt.hash(String(passcode).trim(), 10);
            doc.token_version = Number(doc.token_version || 0) + 1; // force re-login on reset
        }

        await doc.save();
        await emitNotification({
            recipient_type: 'admin',
            supplier_id: req.supplier.id,
            event_key: 'staff_updated',
            title: `Staff Updated — ${req.supplier.company_name}`,
            message: `${req.supplier.company_name} updated staff member "${doc.name}" (${doc.role}).`,
            meta: { staff_id: doc._id, role: doc.role, warehouse_id: doc.warehouse_id || null }
        });
        const safe = doc.toObject();
        delete safe.passcode;
        return res.json({ success: true, data: { ...safe, has_passcode: Boolean(doc.passcode) } });
    } catch (err) {
        if (err?.code === 11000) {
            return res.status(409).json({ success: false, message: 'Staff with this mobile number already exists.' });
        }
        console.error('[supplier_portal] updateStaff:', err);
        return res.status(500).json({ success: false, message: 'Failed to update staff member' });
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

// ── Stage 2 & 3: Supplier-Scoped Service Tickets, Replacement Stock, Invoices, Dispatch & RBAC ──
const ROLE_PERMISSIONS = {
    supplier_admin:   { dashboard: true, orders: 'manage', rates: 'manage', billing: 'view',   payments: 'view',   dispatch: 'manage', service: 'manage', staff: 'manage', approvals: false, profit: false },
    accounts_manager: { dashboard: true, orders: 'view',   rates: 'view',   billing: 'manage', payments: 'manage', dispatch: 'view',   service: 'view',   staff: false,    approvals: false, profit: false },
    dispatch_manager: { dashboard: true, orders: 'manage', rates: 'none',   billing: 'view',   payments: 'none',   dispatch: 'manage', service: 'view',   staff: false,    approvals: false, profit: false },
    service_manager:  { dashboard: true, orders: 'view',   rates: 'none',   billing: 'none',   payments: 'none',   dispatch: 'view',   service: 'manage', staff: false,    approvals: false, profit: false },
    director:         { dashboard: true, orders: 'view',   rates: 'approve',billing: 'view',   payments: 'view',   dispatch: 'view',   service: 'view',   staff: 'view',   approvals: true,  profit: false }
};

const getRolePermissions = async (req, res) => {
    const role = req.supplier?.staff_role || 'supplier_admin';
    return res.json({ success: true, role, permissions: ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS.supplier_admin, matrix: ROLE_PERMISSIONS });
};

const getSupplierServiceTickets = async (req, res) => {
    try {
        const ServiceTicket = require('../../solarshop-india/models/india_solarshop_db/solarkits_service_tickets.schema');
        const tickets = await ServiceTicket.find({ assigned_supplier_id: req.supplier.id, deleted_at: null })
            .sort({ created_at: -1 }).limit(150).lean();
        return res.json({ success: true, data: tickets });
    } catch (err) {
        console.error('[supplier_portal] getSupplierServiceTickets:', err);
        return res.status(500).json({ success: false, message: 'Failed to load service tickets' });
    }
};

const updateSupplierServiceTicket = async (req, res) => {
    try {
        const ServiceTicket = require('../../solarshop-india/models/india_solarshop_db/solarkits_service_tickets.schema');
        const { ticketId } = req.params;
        const { assigned_engineer_name, assigned_engineer_phone, visit_status, resolution_details, ticket_status } = req.body || {};
        const allowedStatus = ['under_review', 'replacement_processing', 'resolved'];
        const set = {};
        if (assigned_engineer_name !== undefined) set.assigned_engineer_name = assigned_engineer_name;
        if (assigned_engineer_phone !== undefined) set.assigned_engineer_phone = assigned_engineer_phone;
        if (visit_status && ['pending', 'scheduled', 'visited', 'resolved'].includes(visit_status)) set.visit_status = visit_status;
        if (resolution_details !== undefined) set.resolution_details = resolution_details;
        if (ticket_status && allowedStatus.includes(ticket_status)) set.ticket_status = ticket_status;

        const doc = await ServiceTicket.findOneAndUpdate(
            { _id: ticketId, assigned_supplier_id: req.supplier.id },
            {
                $set: set,
                $push: {
                    status_history: {
                        status: set.ticket_status || 'under_review',
                        actor_type: 'supplier',
                        actor_id: req.supplier.id,
                        actor_name: req.supplier.company_name,
                        comment: resolution_details || `Visit status: ${visit_status || 'updated'}`
                    }
                }
            },
            { new: true }
        ).lean();
        if (!doc) return res.status(404).json({ success: false, message: 'Service ticket not found' });
        await emitNotification({
            recipient_type: 'admin',
            supplier_id: req.supplier.id,
            event_key: 'service_ticket_updated',
            title: `Ticket Updated: ${doc.ticket_number}`,
            message: `${req.supplier.company_name} updated ${doc.ticket_number} (${doc.visit_status || doc.ticket_status}).`,
            meta: { ticket_id: doc._id }
        });
        return res.json({ success: true, data: doc });
    } catch (err) {
        console.error('[supplier_portal] updateSupplierServiceTicket:', err);
        return res.status(500).json({ success: false, message: 'Failed to update ticket' });
    }
};

const getSupplierReplacementStock = async (req, res) => {
    try {
        const OemReplacementStock = require('../models/management/oem_replacement_stock.schema');
        const rows = await OemReplacementStock.find({ supplier_id: req.supplier.id }).sort({ needs_replenishment: -1 }).lean();
        const whIds = [...new Set(rows.map(r => r.warehouse_id?.toString()).filter(Boolean))];
        const whMap = whIds.length ? await buildWarehouseMap(whIds) : new Map();
        return res.json({
            success: true,
            data: rows.map(r => ({ ...r, warehouse: whMap.get(r.warehouse_id?.toString()) || null }))
        });
    } catch (err) {
        console.error('[supplier_portal] getSupplierReplacementStock:', err);
        return res.status(500).json({ success: false, message: 'Failed to load replacement stock' });
    }
};

const getSupplierInvoices = async (req, res) => {
    try {
        const SupplierInvoice = require('../models/management/supplier_invoice.schema');
        const rows = await SupplierInvoice.find({ supplier_id: req.supplier.id }).sort({ created_at: -1 }).lean();
        return res.json({ success: true, data: rows });
    } catch (err) {
        console.error('[supplier_portal] getSupplierInvoices:', err);
        return res.status(500).json({ success: false, message: 'Failed to load invoices' });
    }
};

const submitSupplierInvoice = async (req, res) => {
    try {
        const SupplierInvoice = require('../models/management/supplier_invoice.schema');
        const b = req.body || {};
        if (!b.po_number || !b.invoice_number) {
            return res.status(400).json({ success: false, message: 'po_number and invoice_number are required' });
        }
        const qty = Number(b.qty_supplied || 0);
        const rate = Number(b.rate_per_unit || 0);
        const disc = Number(b.discount || 0);
        const taxable = Math.max(0, (qty * rate) - disc);
        const gstPct = Number(b.gst_percent ?? 18);
        const gstAmt = Math.round(taxable * gstPct) / 100;
        const freight = Number(b.freight_charges || 0);
        const total = Math.round((taxable + gstAmt + freight) * 100) / 100;

        const documentUrl = req.file ? `/uploads/supplier_invoices/${req.file.filename}` : (b.document_url || null);
        const doc = await SupplierInvoice.create({
            supplier_id: req.supplier.id,
            warehouse_id: b.warehouse_id || req.supplier.scoped_warehouse_id || null,
            po_id: b.po_id || null,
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
            document_url: documentUrl
        });
        await emitNotification({
            recipient_type: 'admin',
            supplier_id: req.supplier.id,
            event_key: 'invoice_uploaded',
            title: `Invoice Submitted: ${doc.invoice_number}`,
            message: `${req.supplier.company_name} submitted invoice ${doc.invoice_number} for PO ${doc.po_number} (₹${total.toLocaleString('en-IN')}).`,
            meta: { invoice_id: doc._id, po_number: doc.po_number }
        });
        return res.status(201).json({ success: true, data: doc });
    } catch (err) {
        if (err?.code === 11000) return res.status(409).json({ success: false, message: 'Invoice number already exists.' });
        console.error('[supplier_portal] submitSupplierInvoice:', err);
        return res.status(500).json({ success: false, message: 'Failed to submit invoice' });
    }
};

const updateSupplierPoDispatch = async (req, res) => {
    try {
        const { poId } = req.params;
        const { action, promised_dispatch_date, eway_bill_no, transporter_details } = req.body || {};
        const po = await PurchaseOrder.findOne({ _id: poId, supplier_id: req.supplier.id });
        if (!po) return res.status(404).json({ success: false, message: 'Purchase order not found' });
        if (action === 'accept') {
            po.status = 'accepted';
            po.accepted_at = new Date();
            if (promised_dispatch_date) po.promised_dispatch_date = new Date(promised_dispatch_date);
        } else if (action === 'dispatch') {
            po.actual_dispatch_date = new Date();
            if (eway_bill_no) po.eway_bill_no = eway_bill_no;
            if (transporter_details) po.transporter_details = transporter_details;
            po.tat_status = 'on_track';
        }
        await po.save();
        await emitNotification({
            recipient_type: 'admin',
            supplier_id: req.supplier.id,
            event_key: action === 'dispatch' ? 'po_dispatched' : 'po_accepted',
            title: `PO ${action === 'dispatch' ? 'Dispatched' : 'Accepted'}: ${po.po_number}`,
            message: `${req.supplier.company_name} marked ${po.po_number} as ${action === 'dispatch' ? 'dispatched' : 'accepted'}.`,
            meta: { po_id: po._id, po_number: po.po_number }
        });
        return res.json({ success: true, data: stripProfitFieldsForSupplier(po.toObject()) });
    } catch (err) {
        console.error('[supplier_portal] updateSupplierPoDispatch:', err);
        return res.status(500).json({ success: false, message: 'Failed to update PO' });
    }
};

const csvCell = (val) => {
    const s = val === null || val === undefined ? '' : String(val);
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
};

/**
 * GET /supplier-api/supplier/portal/rates/sku-template-csv
 * Generates a downloadable CSV template scoped strictly to this supplier's
 * selected (fallback: assigned) SKUs × Admin-assigned warehouses.
 * Strictly NEVER includes benchmark_rate or margin columns.
 */
const downloadSkuRateTemplateCsv = async (req, res) => {
    try {
        const mongoose = require('mongoose');
        const supplierId = req.supplier.id;
        const [sup, mappings, existingRates] = await Promise.all([
            Supplier.findById(supplierId)
                .select('assigned_sku_ids selected_sku_ids assigned_combo_kit_ids selected_combo_kit_ids warehouse_kit_assignments')
                .lean(),
            SupplierWarehouseMapping.find({ supplier_id: supplierId, is_active: true }).lean(),
            SupplierRateCard.find({ supplier_id: supplierId, is_active: true }).lean()
        ]);

        const whIds = [...new Set(mappings.map(m => m.warehouse_id?.toString()).filter(Boolean))];
        const skuSource = (sup?.selected_sku_ids?.length ? sup.selected_sku_ids : sup?.assigned_sku_ids) || [];
        const skuOids = skuSource
            .filter(id => id && mongoose.Types.ObjectId.isValid(String(id)))
            .map(id => new mongoose.Types.ObjectId(String(id)));
        const kitSource = (sup?.selected_combo_kit_ids?.length ? sup.selected_combo_kit_ids : sup?.assigned_combo_kit_ids) || [];
        const kitOids = kitSource
            .filter(id => id && mongoose.Types.ObjectId.isValid(String(id)))
            .map(id => new mongoose.Types.ObjectId(String(id)));

        const coreDb = ProductTemplate.db.db;
        const [whMap, skus, kits] = await Promise.all([
            whIds.length ? buildWarehouseMap(whIds) : Promise.resolve(new Map()),
            skuOids.length ? coreDb.collection('pc_product_skus').find({ _id: { $in: skuOids }, deleted_at: null }).project({ sku_code: 1, product_id: 1 }).sort({ sku_code: 1 }).toArray().catch(() => []) : [],
            kitOids.length ? coreDb.collection('pc_comobo_kit').find({ _id: { $in: kitOids }, deleted_at: null }).project({ name: 1, base_components: 1, bos_kits: 1 }).toArray().catch(() => []) : []
        ]);

        const prodIds = [...new Set(skus.map(s => s.product_id?.toString()).filter(id => id && mongoose.Types.ObjectId.isValid(id)))];
        const products = prodIds.length
            ? await coreDb.collection('products').find({ _id: { $in: prodIds.map(id => new mongoose.Types.ObjectId(id)) }, deleted_at: null }).project({ name: 1, template_id: 1, subtype_id: 1 }).toArray().catch(() => [])
            : [];
        const tplIds = [...new Set(products.map(p => p.template_id?.toString()).filter(id => id && mongoose.Types.ObjectId.isValid(id)))];
        const subIds = [...new Set(products.map(p => p.subtype_id?.toString()).filter(id => id && mongoose.Types.ObjectId.isValid(id)))];

        const [templates, subtypes] = await Promise.all([
            tplIds.length ? coreDb.collection('pc_product_templates').find({ _id: { $in: tplIds.map(id => new mongoose.Types.ObjectId(id)) } }).project({ name: 1 }).toArray().catch(() => []) : [],
            subIds.length ? coreDb.collection('pc_product_subtypes').find({ _id: { $in: subIds.map(id => new mongoose.Types.ObjectId(id)) } }).project({ name: 1 }).toArray().catch(() => []) : []
        ]);

        const prodMap = new Map(products.map(p => [p._id.toString(), p]));
        const tplMap = new Map(templates.map(t => [t._id.toString(), t.name]));
        const subMap = new Map(subtypes.map(s => [s._id.toString(), s.name]));

        const skuToKit = new Map();
        const kitToWhs = new Map();
        for (const wa of (sup?.warehouse_kit_assignments || [])) {
            const wid = wa.warehouse_id?.toString();
            for (const kid of (wa.combo_kit_ids || [])) {
                const ks = String(kid);
                if (!kitToWhs.has(ks)) kitToWhs.set(ks, new Set());
                if (wid) kitToWhs.get(ks).add(wid);
            }
        }
        for (const k of kits) {
            const kid = k._id.toString();
            for (const bc of (k.base_components || [])) {
                if (bc?.sku_id && !skuToKit.has(String(bc.sku_id))) {
                    skuToKit.set(String(bc.sku_id), { kit_id: kid, kit_name: k.name });
                }
            }
            for (const bos of (k.bos_kits || [])) {
                if (bos?.sku_id && !skuToKit.has(String(bos.sku_id))) {
                    skuToKit.set(String(bos.sku_id), { kit_id: kid, kit_name: k.name });
                }
            }
        }

        const existingMap = new Map();
        for (const rc of existingRates) {
            if (rc.warehouse_id && rc.sku_id) {
                existingMap.set(`${rc.warehouse_id.toString()}::${rc.sku_id.toString()}`, rc);
            }
        }

        const header = [
            'warehouse_id', 'warehouse_name', 'kit_id', 'kit_name',
            'template_name', 'subtype_name', 'product_name',
            'sku_id', 'sku_code', 'asking_rate', 'supply_capacity',
            'moq', 'lead_time_days', 'gst_percent', 'freight_charge'
        ];
        const lines = [header.join(',')];

        for (const wid of whIds) {
            const whName = whMap.get(wid)?.name || wid;
            for (const sk of skus) {
                const sid = sk._id.toString();
                const kitInfo = skuToKit.get(sid) || null;
                if (kitInfo && kitToWhs.has(kitInfo.kit_id) && !kitToWhs.get(kitInfo.kit_id).has(wid)) {
                    continue;
                }
                const pr = prodMap.get(sk.product_id?.toString());
                const tplName = pr ? (tplMap.get(pr.template_id?.toString()) || '') : '';
                const subName = pr ? (subMap.get(pr.subtype_id?.toString()) || '') : '';
                const ex = existingMap.get(`${wid}::${sid}`);

                lines.push([
                    wid, whName, kitInfo?.kit_id || '', kitInfo?.kit_name || '',
                    tplName, subName, pr?.name || '',
                    sid, sk.sku_code || '',
                    ex?.asking_rate ?? '',
                    ex?.supply_capacity ?? '',
                    ex?.moq ?? '',
                    ex?.lead_time_days ?? '',
                    ex?.gst_percent ?? 18,
                    ex?.freight_charge ?? 0
                ].map(csvCell).join(','));
            }
        }

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="solarkits_sku_rate_template.csv"');
        return res.send(lines.join('\n'));
    } catch (err) {
        console.error('[supplier_portal] downloadSkuRateTemplateCsv:', err);
        return res.status(500).json({ success: false, message: 'Failed to generate SKU rate template CSV' });
    }
};

/**
 * POST /supplier-api/supplier/portal/rates/bulk-import
 * Body: { rows: [{ warehouse_id, sku_id?, sku_code?, kit_id?, kit_name?, asking_rate, supply_capacity?, moq?, lead_time_days?, gst_percent?, freight_charge?, project_type?, product_type?, product_name? }] }
 * Strictly validates every warehouse & SKU against Admin assignments.
 */
const bulkImportSkuRates = async (req, res) => {
    try {
        const mongoose = require('mongoose');
        const supplierId = req.supplier.id;
        const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
        if (rows.length === 0) {
            return res.status(400).json({ success: false, message: 'No rows provided for import.' });
        }
        if (rows.length > 500) {
            return res.status(400).json({ success: false, message: 'Maximum 500 SKU rows allowed per upload.' });
        }

        const [sup, mappings] = await Promise.all([
            Supplier.findById(supplierId).select('assigned_sku_ids company_name').lean(),
            SupplierWarehouseMapping.find({ supplier_id: supplierId, is_active: true }).lean()
        ]);
        const allowedWhSet = new Set(mappings.map(m => m.warehouse_id?.toString()).filter(Boolean));
        const assignedSkuIds = (sup?.assigned_sku_ids || []).map(String);
        const allowedSkuSet = new Set(assignedSkuIds);

        const coreDb = ProductTemplate.db.db;
        const skuDocs = assignedSkuIds.length
            ? await coreDb.collection('pc_product_skus').find({
                _id: { $in: assignedSkuIds.filter(id => mongoose.Types.ObjectId.isValid(id)).map(id => new mongoose.Types.ObjectId(id)) },
                deleted_at: null
            }).project({ sku_code: 1, product_id: 1 }).toArray().catch(() => [])
            : [];
        const skuById = new Map(skuDocs.map(s => [s._id.toString(), s]));
        const skuByCode = new Map(skuDocs.map(s => [String(s.sku_code || '').trim().toUpperCase(), s]));

        const prodIds = [...new Set(skuDocs.map(s => s.product_id?.toString()).filter(id => id && mongoose.Types.ObjectId.isValid(id)))];
        const products = prodIds.length
            ? await coreDb.collection('products').find({ _id: { $in: prodIds.map(id => new mongoose.Types.ObjectId(id)) } }).project({ name: 1, template_id: 1, subtype_id: 1 }).toArray().catch(() => [])
            : [];
        const prodMap = new Map(products.map(p => [p._id.toString(), p]));
        const tplIds = [...new Set(products.map(p => p.template_id?.toString()).filter(id => id && mongoose.Types.ObjectId.isValid(id)))];
        const templates = tplIds.length
            ? await coreDb.collection('pc_product_templates').find({ _id: { $in: tplIds.map(id => new mongoose.Types.ObjectId(id)) } }).project({ name: 1 }).toArray().catch(() => [])
            : [];
        const tplMap = new Map(templates.map(t => [t._id.toString(), t.name]));

        let imported = 0;
        let updated = 0;
        const errors = [];

        for (let i = 0; i < rows.length; i += 1) {
            const rowNum = i + 2; // CSV header is row 1
            const r = rows[i] || {};
            const whId = String(r.warehouse_id || '').trim();
            if (!whId || !mongoose.Types.ObjectId.isValid(whId) || !allowedWhSet.has(whId)) {
                errors.push({ row: rowNum, sku_code: r.sku_code || '', error: 'Invalid or unassigned warehouse_id' });
                continue;
            }

            let skuDoc = null;
            const rawSkuId = String(r.sku_id || '').trim();
            const rawSkuCode = String(r.sku_code || '').trim().toUpperCase();
            if (rawSkuId && skuById.has(rawSkuId)) skuDoc = skuById.get(rawSkuId);
            else if (rawSkuCode && skuByCode.has(rawSkuCode)) skuDoc = skuByCode.get(rawSkuCode);

            if (!skuDoc || (allowedSkuSet.size > 0 && !allowedSkuSet.has(skuDoc._id.toString()))) {
                errors.push({ row: rowNum, sku_code: r.sku_code || rawSkuId, error: 'SKU not found or not assigned by Admin' });
                continue;
            }

            const rateNum = Number(r.asking_rate);
            if (r.asking_rate === '' || r.asking_rate === null || r.asking_rate === undefined || !Number.isFinite(rateNum) || rateNum <= 0) {
                errors.push({ row: rowNum, sku_code: skuDoc.sku_code, error: 'asking_rate must be a positive number' });
                continue;
            }

            const pr = prodMap.get(skuDoc.product_id?.toString());
            const tplName = pr ? (tplMap.get(pr.template_id?.toString()) || '') : '';
            const cleanKitId = r.kit_id && mongoose.Types.ObjectId.isValid(String(r.kit_id)) ? String(r.kit_id) : null;
            const benchmarkRate = await resolveLiveBenchmarkRate({ skuId: skuDoc._id });
            const variance = computeBenchmarkVariance(rateNum, benchmarkRate);

            const baseFields = {
                supplier_id: supplierId,
                warehouse_id: whId,
                sku_id: skuDoc._id,
                sku_code: skuDoc.sku_code,
                combo_kit_id: cleanKitId,
                kit_name: r.kit_name ? String(r.kit_name).trim() : null,
                template_id: pr?.template_id || null,
                subtype_id: pr?.subtype_id || null,
                product_id: pr?._id || null,
                product_name: pr?.name || r.product_name || skuDoc.sku_code,
                project_type: String(r.project_type || r.kit_name || 'Standard').trim(),
                product_type: String(r.product_type || r.template_name || tplName || 'Product').trim(),
                asking_rate: rateNum,
                supply_capacity: Number(r.supply_capacity || 0) || 0,
                moq: Number(r.moq || 0) || 0,
                lead_time_days: Number(r.lead_time_days || 0) || 0,
                gst_percent: r.gst_percent !== '' && r.gst_percent !== null && r.gst_percent !== undefined ? Number(r.gst_percent) : 18,
                freight_charge: Number(r.freight_charge || 0) || 0,
                ...variance,
                submitted_by_type: 'supplier',
                submitted_by_id: supplierId,
                approval_status: 'pending_approval'
            };

            const existing = await SupplierRateCard.findOne({ supplier_id: supplierId, warehouse_id: whId, sku_id: skuDoc._id, is_active: true });
            if (existing) {
                const oldRate = existing.asking_rate;
                Object.assign(existing, baseFields);
                existing.approval_history.push({
                    action: 'revised',
                    actor_type: 'supplier',
                    actor_id: supplierId,
                    actor_name: req.supplier.company_name,
                    old_rate: oldRate,
                    new_rate: rateNum,
                    remarks: 'Bulk CSV import'
                });
                await existing.save();
                updated += 1;
            } else {
                await SupplierRateCard.create({
                    ...baseFields,
                    approval_history: [{
                        action: 'submitted',
                        actor_type: 'supplier',
                        actor_id: supplierId,
                        actor_name: req.supplier.company_name,
                        new_rate: rateNum,
                        remarks: 'Bulk CSV import'
                    }]
                });
                imported += 1;
            }
        }

        if (imported + updated > 0) {
            await emitNotification({
                recipient_type: 'admin',
                supplier_id: supplierId,
                event_key: 'rate_bulk_imported',
                title: `Bulk SKU Rates Imported — ${req.supplier.company_name}`,
                message: `${req.supplier.company_name} imported ${imported} new and updated ${updated} SKU rate(s) via CSV.`,
                meta: { imported, updated, error_count: errors.length }
            });
        }

        return res.json({
            success: true,
            imported,
            updated,
            errors
        });
    } catch (err) {
        console.error('[supplier_portal] bulkImportSkuRates:', err);
        return res.status(500).json({ success: false, message: 'Failed to bulk import SKU rates' });
    }
};

const negotiateRateFromSupplier = async (req, res) => {
    try {
        const { id } = req.params;
        const { message, proposed_rate = null } = req.body || {};
        if (!message || !String(message).trim()) {
            return res.status(400).json({ success: false, message: 'Message is required.' });
        }
        const card = await SupplierRateCard.findOne({ _id: id, supplier_id: req.supplier.id, is_active: true });
        if (!card) return res.status(404).json({ success: false, message: 'Rate card not found.' });
        const actorName = req.supplier.staff_name || req.supplier.company_name;
        const actorRole = req.supplier.staff_role === 'director' ? 'director' : 'supplier';
        card.negotiation_notes.push({
            sender_role: actorRole,
            sender_name: actorName,
            proposed_rate: proposed_rate !== null && proposed_rate !== '' ? Number(proposed_rate) : null,
            message: String(message).trim(),
            visibility: 'shared'
        });
        if (proposed_rate !== null && proposed_rate !== '' && Number(proposed_rate) > 0) {
            const oldRate = card.asking_rate;
            card.asking_rate = Number(proposed_rate);
            const bench = await resolveLiveBenchmarkRate({ skuId: card.sku_id });
            Object.assign(card, computeBenchmarkVariance(card.asking_rate, bench));
            card.approval_status = 'pending_approval';
            card.approval_history.push({
                action: 'revised',
                actor_type: actorRole,
                actor_id: req.supplier.staff_id || req.supplier.id,
                actor_name: actorName,
                old_rate: oldRate,
                new_rate: Number(proposed_rate),
                remarks: String(message).trim()
            });
        }
        await card.save();
        await emitNotification({
            recipient_type: 'admin',
            supplier_id: req.supplier.id,
            event_key: 'rate_negotiation',
            title: `Rate Reply — ${req.supplier.company_name}`,
            message: `${actorName} replied on ${card.sku_code || card.product_type}${proposed_rate ? ` (proposed ₹${Number(proposed_rate).toLocaleString('en-IN')})` : ''}.`,
            meta: { rate_card_id: card._id }
        });
        return res.json({ success: true, data: sanitizeRateForSupplier(card.toObject()) });
    } catch (err) {
        console.error('[supplier_portal] negotiateRateFromSupplier:', err);
        return res.status(500).json({ success: false, message: 'Failed to send reply' });
    }
};

const getSupplierApprovals = async (req, res) => {
    try {
        const CommercialApproval = require('../models/management/commercial_approval.schema');
        const rows = await CommercialApproval.find({ supplier_id: req.supplier.id }).sort({ created_at: -1 }).limit(150).lean();
        return res.json({ success: true, data: rows });
    } catch (err) {
        console.error('[supplier_portal] getSupplierApprovals:', err);
        return res.status(500).json({ success: false, message: 'Failed to load commercial approvals' });
    }
};

const reviewSupplierApproval = async (req, res) => {
    try {
        const CommercialApproval = require('../models/management/commercial_approval.schema');
        const { id } = req.params;
        const { status, remarks = null } = req.body || {};
        if (!['approved', 'rejected', 'returned'].includes(status)) {
            return res.status(400).json({ success: false, message: 'status must be approved, rejected, or returned' });
        }
        const doc = await CommercialApproval.findOne({ _id: id, supplier_id: req.supplier.id });
        if (!doc) return res.status(404).json({ success: false, message: 'Approval proposal not found' });

        const actorName = req.supplier.staff_name || req.supplier.company_name;
        const actorRole = req.supplier.staff_role || 'director';
        doc.status = status;
        doc.reviewed_by = req.supplier.staff_id || req.supplier.id;
        doc.reviewed_by_name = actorName;
        doc.reviewed_at = new Date();
        doc.review_remarks = remarks;
        doc.history.push({
            action: status,
            actor_id: req.supplier.staff_id || req.supplier.id,
            actor_name: actorName,
            actor_role: actorRole,
            old_value: doc.old_value,
            new_value: doc.new_value,
            remarks
        });
        await doc.save();

        // Auto-activate linked rate card if Director approves/returns/rejects a rate proposal
        if (doc.reference_id && ['rate', 'special_pricing', 'bulk_rate'].includes(doc.action_type)) {
            const card = await SupplierRateCard.findOne({ _id: doc.reference_id, supplier_id: req.supplier.id });
            if (card) {
                card.approval_status = status === 'approved' ? 'approved' : status === 'returned' ? 'returned' : 'rejected';
                card.approval_history.push({
                    action: status,
                    actor_type: 'director',
                    actor_id: req.supplier.staff_id || req.supplier.id,
                    actor_name: actorName,
                    old_rate: card.asking_rate,
                    new_rate: card.agreed_rate ?? card.asking_rate,
                    remarks: remarks || `Director ${status}`
                });
                await card.save();
            }
        }

        await emitNotification({
            recipient_type: 'admin',
            supplier_id: req.supplier.id,
            event_key: 'director_approval_reviewed',
            title: `Director ${status.toUpperCase()}: ${doc.title}`,
            message: `${actorName} (${req.supplier.company_name}) marked "${doc.title}" as ${status}${remarks ? `: ${remarks}` : '.'}`,
            meta: { approval_id: doc._id, status, action_type: doc.action_type }
        });
        return res.json({ success: true, data: doc });
    } catch (err) {
        console.error('[supplier_portal] reviewSupplierApproval:', err);
        return res.status(500).json({ success: false, message: 'Failed to review approval' });
    }
};

module.exports = {
    getDashboard,
    getOrders,
    getRates,
    submitRate,
    negotiateRateFromSupplier,
    getSupplierApprovals,
    reviewSupplierApproval,
    downloadSkuRateTemplateCsv,
    bulkImportSkuRates,
    getPaymentTerms,
    getStaff,
    addStaff,
    updateStaff,
    deleteStaff,
    getNotifications,
    markNotificationsRead,
    getProductCatalog,
    getRolePermissions,
    getSupplierServiceTickets,
    updateSupplierServiceTicket,
    getSupplierReplacementStock,
    getSupplierInvoices,
    submitSupplierInvoice,
    updateSupplierPoDispatch
};
