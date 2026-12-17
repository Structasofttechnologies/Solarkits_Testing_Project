const { 
    ComboKitVariant: CoreComboKitVariant, 
    WarehouseComboKit: CoreComboKit,
    ProjectCategory,
    ProjectSubcategory,
    ProjectSubcategoryType,
    ProjectRange,
    ProjectType,
    Unit,
    IndustryType,
    WarehouseClusterMapping
} = require('../models/core_db');
const { ComboKitVariant: IndiaComboKitVariant, WarehouseComboKit: IndiaComboKit, FranchiseeCluster } = require('../models/india_solarshop_db');
const { CompanyWarehouse } = require('../../warehouse-panel/models/company_warehouse_db');
const { GeoLevel0 } = require('../models/geolocation_db');
const BosKit = require('../../solarshop-india/models/india_solarshop_db/bos_kits.schema');

const { bump: bumpSyncVersion } = require('../../../utils/syncVersion.util');
const mongoose = require('mongoose');
const parseJSON = (val, defaultVal = []) => {
    if (!val) return defaultVal;
    if (typeof val === 'object') return val;
    try {
        return JSON.parse(val);
    } catch (e) {
        return defaultVal;
    }
};

const normalizeBosItems = (items) => {
    if (!Array.isArray(items)) return [];
    return items.map(item => ({
        item_name: (item.item_name || item.name || '').trim(),
        quantity: Math.max(1, Number(item.quantity || 1)),
        description: (item.description || '').trim(),
        charge_type: ['included', 'optional', 'extra_charge'].includes(item.charge_type) ? item.charge_type : 'included',
        price: Number(item.price || 0),
        is_available: item.is_available !== false,
        exclusion_note: (item.exclusion_note || '').trim()
    })).filter(i => i.item_name);
};

const mapVariantPayload = (v) => {
    const obj = {
        combo_kit_id: v.combo_kit_id || null,
        variant_code: v.variant_code ? String(v.variant_code).trim() : null,
        name: v.name.trim(),
        color: v.color ? v.color.trim() : null,
        capacity_kw: v.capacity_kw != null && v.capacity_kw !== '' ? Number(v.capacity_kw) : null,
        warranty: v.warranty ? String(v.warranty).trim() : null,
        specifications: (v.specifications && typeof v.specifications === 'object') ? v.specifications : {},
        bos_group_id: (v.bos_group_id && mongoose.Types.ObjectId.isValid(v.bos_group_id)) ? v.bos_group_id : null,
        bos_items: normalizeBosItems(v.bos_items),
        warehouse_ids: Array.isArray(v.warehouse_ids) ? v.warehouse_ids.filter(id => mongoose.Types.ObjectId.isValid(id)) : [],
        cluster_ids: Array.isArray(v.cluster_ids) ? v.cluster_ids.filter(id => mongoose.Types.ObjectId.isValid(id)) : [],
        is_active: v.is_active !== false,
        additional_price: Number(v.additional_price),
        worth_price: Number(v.worth_price),
        additional_features: normalizeFeatures(v.additional_features)
    };
    const existingId = v._id || v.id;
    if (existingId && mongoose.Types.ObjectId.isValid(existingId)) {
        obj._id = new mongoose.Types.ObjectId(existingId);
    }
    return obj;
};

const normalizeFeatures = (features) => {
    if (!Array.isArray(features)) return [];
    return features.map(f => {
        if (typeof f === 'object' && f !== null) {
            return {
                name: (f.name || '').trim(),
                description: (f.description || '').trim(),
                price: Number(f.price || 0),
                is_free: !!f.is_free
            };
        }
        return {
            name: String(f).trim(),
            description: '',
            price: 0,
            is_free: true
        };
    }).filter(f => f.name);
};

const validateVariants = (variants) => {
    if (!Array.isArray(variants) || variants.length < 1) {
        throw new Error('You must assign at least one variant.');
    }
    for (let i = 0; i < variants.length; i++) {
        const v = variants[i];
        if (!v.name || !v.name.trim()) {
            throw new Error(`Variant #${i + 1} is missing a Name.`);
        }
        if (v.additional_price == null || isNaN(Number(v.additional_price))) {
            throw new Error(`Variant #${i + 1} has an invalid or missing Upgrade Price.`);
        }
        if (v.worth_price == null || isNaN(Number(v.worth_price))) {
            throw new Error(`Variant #${i + 1} has an invalid or missing Retail Worth.`);
        }
        if (Number(v.additional_price) > Number(v.worth_price)) {
            throw new Error(`Variant "${v.name}" error: Upgrade Price (Additional Price) cannot be greater than Retail Worth (Worth Price).`);
        }
    }
};

// Generic creator
const createConfig = async (req, res, Model) => {
    try {
        const { country_id, category_id, subcategory_id, type_id, project_range_id } = req.body;
        const variants = parseJSON(req.body.variants, []);

        if (!country_id || !category_id || !subcategory_id || !type_id || !project_range_id) {
            return res.status(400).json({ status: 'error', message: 'Missing required configuration fields.' });
        }

        try {
            validateVariants(variants);
        } catch (err) {
            return res.status(400).json({ status: 'error', message: err.message });
        }

        // Check duplicate active configuration
        const dup = await Model.findOne({
            country_id,
            category_id,
            subcategory_id,
            type_id,
            project_range_id,
            deleted_at: null
        });

        if (dup) {
            return res.status(400).json({ status: 'error', message: 'A variant configuration already exists for this combination.' });
        }

        const newConfig = new Model({
            country_id,
            category_id,
            subcategory_id,
            type_id,
            project_range_id,
            variants: variants.map(mapVariantPayload)
        });

        await newConfig.save();
        bumpSyncVersion(['variants', 'kits']);
        return res.status(200).json({ status: 'success', data: newConfig });
    } catch (error) {
        console.error("Error in createConfig:", error);
        return res.status(500).json({ status: 'error', message: error.message || 'Internal Server Error' });
    }
};

// Generic list retriever
const getConfigs = async (req, res, Model) => {
    try {
        const { country_id } = req.query;
        const query = { deleted_at: null };
        if (country_id) {
            query.country_id = country_id;
        }

        const comboKitModel = Model === CoreComboKitVariant ? CoreComboKit : IndiaComboKit;

        const configs = await Model.find(query)
            .populate({ path: 'category_id', model: ProjectCategory, select: 'name' })
            .populate({ path: 'subcategory_id', model: ProjectSubcategory, select: 'name' })
            .populate({
                path: 'type_id',
                model: ProjectSubcategoryType,
                populate: {
                    path: 'type',
                    model: ProjectType,
                    select: 'name'
                }
            })
            .populate({
                path: 'project_range_id',
                model: ProjectRange,
                populate: {
                    path: 'unit_id',
                    model: Unit,
                    select: 'symbol'
                }
            })
            .populate({
                path: 'variants.combo_kit_id',
                model: comboKitModel,
                select: 'name base_price_cached selling_price_cached'
            })
            .sort({ created_at: -1 });

        return res.status(200).json({ status: 'success', data: configs });
    } catch (error) {
        console.error("Error in getConfigs:", error);
        try {
            require('fs').writeFileSync(require('path').join(__dirname, '../../get_configs_error.txt'), error.stack || error.message);
        } catch(e) {}
        return res.status(500).json({ status: 'error', message: error.message || 'Internal Server Error' });
    }
};

// Generic updater
const updateConfig = async (req, res, Model) => {
    try {
        const { id, country_id, category_id, subcategory_id, type_id, project_range_id } = req.body;
        const variants = parseJSON(req.body.variants, []);

        if (!id) {
            return res.status(400).json({ status: 'error', message: 'Missing Configuration ID.' });
        }

        const config = await Model.findById(id);
        if (!config || config.deleted_at) {
            return res.status(404).json({ status: 'error', message: 'Configuration not found.' });
        }

        try {
            validateVariants(variants);
        } catch (err) {
            return res.status(400).json({ status: 'error', message: err.message });
        }

        // Check duplicate active configuration excluding current ID
        const dup = await Model.findOne({
            _id: { $ne: new mongoose.Types.ObjectId(id) },
            country_id: country_id || config.country_id,
            category_id: category_id || config.category_id,
            subcategory_id: subcategory_id || config.subcategory_id,
            type_id: type_id || config.type_id,
            project_range_id: project_range_id || config.project_range_id,
            deleted_at: null
        });

        if (dup) {
            return res.status(400).json({ status: 'error', message: 'Another variant configuration already exists for this combination.' });
        }

        if (country_id) config.country_id = country_id;
        if (category_id) config.category_id = category_id;
        if (subcategory_id) config.subcategory_id = subcategory_id;
        if (type_id) config.type_id = type_id;
        if (project_range_id) config.project_range_id = project_range_id;
        
        config.variants = variants.map(mapVariantPayload);
        config.updated_at = Date.now();

        await config.save();
        bumpSyncVersion(['variants', 'kits']);
        return res.status(200).json({ status: 'success', data: config });
    } catch (error) {
        console.error("Error in updateConfig:", error);
        return res.status(500).json({ status: 'error', message: error.message || 'Internal Server Error' });
    }
};

// Generic deleter (soft delete)
const deleteConfig = async (req, res, Model) => {
    try {
        const { id } = req.body;
        if (!id) {
            return res.status(400).json({ status: 'error', message: 'Missing Configuration ID.' });
        }

        const config = await Model.findById(id);
        if (!config || config.deleted_at) {
            return res.status(404).json({ status: 'error', message: 'Configuration not found.' });
        }

        config.deleted_at = Date.now();
        await config.save();

        return res.status(200).json({ status: 'success', message: 'Configuration deleted successfully.' });
    } catch (error) {
        console.error("Error in deleteConfig:", error);
        return res.status(500).json({ status: 'error', message: error.message || 'Internal Server Error' });
    }
};

// Toggle individual variant or whole config active status
const toggleVariantStatus = async (req, res, Model) => {
    try {
        const { config_id, variant_id, is_active } = req.body;
        if (!config_id) {
            return res.status(400).json({ status: 'error', message: 'Missing config_id.' });
        }
        const config = await Model.findById(config_id);
        if (!config || config.deleted_at) {
            return res.status(404).json({ status: 'error', message: 'Configuration not found.' });
        }
        if (variant_id) {
            const variant = config.variants.id(variant_id);
            if (!variant) {
                return res.status(404).json({ status: 'error', message: 'Variant not found.' });
            }
            variant.is_active = typeof is_active === 'boolean' ? is_active : !variant.is_active;
        } else {
            config.is_active = typeof is_active === 'boolean' ? is_active : !config.is_active;
        }
        config.updated_at = Date.now();
        await config.save();
        bumpSyncVersion(['variants', 'kits']);
        return res.status(200).json({ status: 'success', data: config });
    } catch (error) {
        console.error("Error in toggleVariantStatus:", error);
        return res.status(500).json({ status: 'error', message: error.message || 'Internal Server Error' });
    }
};

// Single-request bootstrap endpoint (replaces 6 separate frontend API calls)
const getBootstrap = async (req, res, Model) => {
    try {
        const { country_id, country_name } = req.query;
        const comboKitModel = Model === CoreComboKitVariant ? CoreComboKit : IndiaComboKit;

        const [countries, industry_types, categories, bos_groups, clusters, warehouses, whMappings] = await Promise.all([
            GeoLevel0.find({ is_active: true, deleted_at: null }).select('_id name currency_symbol currency_code').lean(),
            IndustryType.find({ is_active: true, deleted_at: null }).select('_id name').sort({ name: 1 }).lean(),
            ProjectCategory.find({ deleted_at: null }).select('_id name industry_type_id').sort({ name: 1 }).lean(),
            BosKit.find({ deleted_at: null, is_active: { $ne: false } }).select('_id name components items exclusions ourPrice').sort({ createdAt: -1 }).lean(),
            FranchiseeCluster.find({ deleted_at: null, is_active: { $ne: false } }).select('_id cluster_code cluster_name state_name').sort({ cluster_name: 1 }).lean(),
            CompanyWarehouse.find({ deleted_at: null, is_active: true }).select('_id warehouse_code warehouse_name name').sort({ warehouse_name: 1 }).lean(),
            WarehouseClusterMapping.find({ status: 'Active', deleted_at: null }).select('warehouse_id warehouse_code franchise_cluster_ids franchise_clusters states').lean()
        ]);

        const enrichedWarehouses = warehouses.map(wh => {
            const whIdStr = String(wh._id);
            const whCode = String(wh.warehouse_code || '').trim().toUpperCase();
            const mappedIds = new Set();
            whMappings.forEach(m => {
                const mWhId = m.warehouse_id ? String(m.warehouse_id) : '';
                const mWhCode = String(m.warehouse_code || '').trim().toUpperCase();
                if (mWhId === whIdStr || (whCode && mWhCode === whCode)) {
                    (m.franchise_cluster_ids || []).forEach(id => mappedIds.add(String(id)));
                    (m.franchise_clusters || []).forEach(fc => {
                        if (fc.cluster_id) mappedIds.add(String(fc.cluster_id));
                    });
                    if (mappedIds.size === 0 && Array.isArray(m.states) && m.states.length > 0) {
                        const stateSet = new Set(m.states.map(s => s.trim().toLowerCase()));
                        clusters.forEach(c => {
                            if (c.state_name && stateSet.has(c.state_name.trim().toLowerCase())) {
                                mappedIds.add(String(c._id));
                            }
                        });
                    }
                }
            });
            return { ...wh, mapped_cluster_ids: Array.from(mappedIds) };
        });

        const normalizedCountries = countries.map(c => ({ ...c, id: c._id }));
        let resolvedCountryId = country_id;
        if (!resolvedCountryId && country_name) {
            const matched = normalizedCountries.find(c => String(c.name || '').toLowerCase() === String(country_name).toLowerCase());
            if (matched) resolvedCountryId = matched._id;
        }

        const configQuery = { deleted_at: null };
        const kitQuery = { deleted_at: null, is_active: { $ne: false } };
        if (resolvedCountryId && mongoose.Types.ObjectId.isValid(resolvedCountryId)) {
            configQuery.country_id = resolvedCountryId;
            kitQuery.country_id = resolvedCountryId;
        }

        const [configs, combo_kits] = await Promise.all([
            Model.find(configQuery)
                .populate({ path: 'category_id', model: ProjectCategory, select: 'name' })
                .populate({ path: 'subcategory_id', model: ProjectSubcategory, select: 'name' })
                .populate({
                    path: 'type_id',
                    model: ProjectSubcategoryType,
                    populate: { path: 'type', model: ProjectType, select: 'name' }
                })
                .populate({
                    path: 'project_range_id',
                    model: ProjectRange,
                    populate: { path: 'unit_id', model: Unit, select: 'symbol' }
                })
                .populate({
                    path: 'variants.combo_kit_id',
                    model: comboKitModel,
                    select: 'name base_price_cached selling_price_cached'
                })
                .sort({ created_at: -1 })
                .lean(),
            comboKitModel.find(kitQuery)
                .select('_id name category_id subcategory_id type_id project_range_id selling_price_cached base_price_cached')
                .sort({ name: 1 })
                .lean()
        ]);

        return res.status(200).json({
            status: 'success',
            data: {
                countries: normalizedCountries,
                industry_types,
                categories,
                bos_groups,
                clusters,
                warehouses: enrichedWarehouses,
                configs,
                combo_kits
            }
        });
    } catch (error) {
        console.error("Error in getBootstrap:", error);
        return res.status(500).json({ status: 'error', message: error.message || 'Internal Server Error' });
    }
};

// Export implementations for Core and India Databases
module.exports = {
    create_config: (req, res) => createConfig(req, res, CoreComboKitVariant),
    get_configs: (req, res) => getConfigs(req, res, CoreComboKitVariant),
    get_bootstrap: (req, res) => getBootstrap(req, res, CoreComboKitVariant),
    update_config: (req, res) => updateConfig(req, res, CoreComboKitVariant),
    delete_config: (req, res) => deleteConfig(req, res, CoreComboKitVariant),
    toggle_variant_status: (req, res) => toggleVariantStatus(req, res, CoreComboKitVariant),

    create_config_india: (req, res) => createConfig(req, res, IndiaComboKitVariant),
    get_configs_india: (req, res) => getConfigs(req, res, IndiaComboKitVariant),
    get_bootstrap_india: (req, res) => getBootstrap(req, res, IndiaComboKitVariant),
    update_config_india: (req, res) => updateConfig(req, res, IndiaComboKitVariant),
    delete_config_india: (req, res) => deleteConfig(req, res, IndiaComboKitVariant),
    toggle_variant_status_india: (req, res) => toggleVariantStatus(req, res, IndiaComboKitVariant)
};
