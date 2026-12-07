const mongoose = require('mongoose');
const { GovtTenderKit, WarehouseComboKit } = require('../models/india_solarshop_db');
let GeoLevel1 = null;
try {
  GeoLevel1 = require('../models/geolocation_db').GeoLevel1;
} catch (e) {}

const parseBool = (val, fallback) => {
  if (val === undefined || val === null || val === '') return fallback;
  if (typeof val === 'boolean') return val;
  return String(val).trim().toLowerCase() === 'true';
};

const parseIdList = (raw) => {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        return Array.isArray(parsed) ? parsed : [];
      } catch (e) {
        return [];
      }
    }
    return trimmed.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return [];
};

const getUploadedProductImage = (req) => {
  if (!req.files || !Array.isArray(req.files)) return null;
  const file = req.files.find((f) => f.fieldname === 'product_image_file');
  return file ? file.path : null;
};

/**
 * GET /admin-api/govt-tender-configs
 * Returns all configured government tender kits, filterable by state, status, search.
 */
const get_govt_tender_configs = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 50,
      search = '',
      state_id = '',
      status = 'all',
      sort_by = 'priority',
      sort_order = 'asc'
    } = req.query;

    const query = { deleted_at: null };

    if (state_id && mongoose.Types.ObjectId.isValid(state_id)) {
      query.state_id = new mongoose.Types.ObjectId(state_id);
    }

    if (status === 'active') {
      query.is_active = true;
    } else if (status === 'inactive') {
      query.is_active = false;
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, Math.min(200, parseInt(limit, 10) || 50));
    const skip = (pageNum - 1) * limitNum;

    const sortObj = {};
    if (sort_by === 'priority') {
      sortObj.priority = sort_order === 'desc' ? -1 : 1;
    } else if (sort_by === 'created_at') {
      sortObj.created_at = sort_order === 'desc' ? -1 : 1;
    } else {
      sortObj.created_at = -1;
    }

    const [total, docs] = await Promise.all([
      GovtTenderKit.countDocuments(query),
      GovtTenderKit.find(query)
        .populate({
          path: 'combo_kit_id',
          model: WarehouseComboKit,
          select: 'name description capacity kit_image image_url product_image is_active'
        })
        .sort(sortObj)
        .skip(skip)
        .limit(limitNum)
        .lean()
    ]);

    // Apply client search if provided
    let items = docs.map(doc => {
      const kit = doc.combo_kit_id || {};
      return {
        _id: doc._id,
        id: doc._id,
        state_id: doc.state_id,
        state_name: doc.state_name || 'All India',
        combo_kit_id: kit._id || doc.combo_kit_id,
        combo_kit_name: kit.name || kit.title || 'Combo Kit',
        capacity: kit.capacity || kit.system_capacity || kit.capacityKW || 0,
        display_name: doc.display_name || kit.name || 'Govt Tender Kit',
        tagline: doc.tagline || 'Specially Configured for Government Projects',
        tender_description: doc.tender_description,
        product_image: doc.product_image || null,
        display_image: doc.product_image || kit.product_image || kit.kit_image || kit.image_url || null,
        product_video: doc.product_video,
        display_tag: doc.display_tag !== undefined && doc.display_tag !== null ? doc.display_tag : 'Govt. Tender',
        secondary_tag: doc.secondary_tag !== undefined && doc.secondary_tag !== null ? doc.secondary_tag : '',
        has_dcr_option: doc.has_dcr_option ?? true,
        priority: doc.priority || 1,
        is_active: doc.is_active,
        notes: doc.notes,
        created_at: doc.created_at,
        updated_at: doc.updated_at
      };
    });

    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      items = items.filter(i =>
        i.display_name.toLowerCase().includes(q) ||
        i.combo_kit_name.toLowerCase().includes(q) ||
        i.state_name.toLowerCase().includes(q) ||
        (i.tagline && i.tagline.toLowerCase().includes(q))
      );
    }

    // Stats
    const totalCount = await GovtTenderKit.countDocuments({ deleted_at: null });
    const totalActive = await GovtTenderKit.countDocuments({ deleted_at: null, is_active: true });
    const distinctStates = await GovtTenderKit.distinct('state_id', { deleted_at: null, is_active: true });

    return res.status(200).json({
      status: 'success',
      data: items,
      meta: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum) || 1,
        stats: {
          totalActive,
          distinctStatesCount: distinctStates.length,
          totalCount
        }
      }
    });
  } catch (error) {
    console.error('[govt_tender_kits.get_govt_tender_configs error]:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to fetch government tender kit configs.' });
  }
};

/**
 * POST /admin-api/govt-tender-configs
 * Create or reactivate a Govt Tender configuration for a state & kit.
 */
const create_govt_tender_config = async (req, res) => {
  try {
    const {
      state_id,
      combo_kit_id,
      combo_kit_ids,
      display_name,
      tagline,
      tender_description,
      product_image,
      product_video,
      display_tag = 'Govt. Tender',
      secondary_tag = 'Bulk Supply',
      has_dcr_option = true,
      priority = 1,
      is_active = true,
      notes = null
    } = req.body;

    if (!state_id || !mongoose.Types.ObjectId.isValid(state_id)) {
      return res.status(400).json({ status: 'error', message: 'Valid State ID is required.' });
    }

    // Support both single combo_kit_id and multiple combo_kit_ids (JSON or FormData)
    const parsedKitIds = parseIdList(combo_kit_ids);
    const rawKitIds = parsedKitIds.length > 0
      ? parsedKitIds
      : (combo_kit_id ? [combo_kit_id] : []);

    const validKitIds = rawKitIds.filter(id => id && mongoose.Types.ObjectId.isValid(id));

    if (validKitIds.length === 0) {
      return res.status(400).json({ status: 'error', message: 'At least one valid Combo Kit ID is required.' });
    }

    const uploadedImageUrl = getUploadedProductImage(req);
    const normalizedImageInput = product_image !== undefined ? (String(product_image || '').trim() || null) : null;
    const resolvedCustomImage = uploadedImageUrl || normalizedImageInput;
    const resolvedHasDcr = parseBool(has_dcr_option, true);
    const resolvedIsActive = parseBool(is_active, true);

    // 1. Resolve State name
    let stateName = req.body.state_name || 'Selected State';
    try {
      if (GeoLevel1) {
        const stateDoc = await GeoLevel1.findById(state_id).lean();
        if (stateDoc && stateDoc.name) {
          stateName = stateDoc.name;
        }
      }
    } catch (e) {}

    const savedConfigs = [];

    // 2. Loop through each kit ID and create or update configuration
    for (const kitId of validKitIds) {
      const kitDoc = await WarehouseComboKit.findById(kitId).lean();
      if (!kitDoc) continue;

      const defaultDisplayName = `${kitDoc.capacity || kitDoc.capacityKW || ''} kW ${stateName} Govt Tender Kit`.trim();

      const existing = await GovtTenderKit.findOne({
        state_id: new mongoose.Types.ObjectId(state_id),
        combo_kit_id: new mongoose.Types.ObjectId(kitId)
      });

      if (existing) {
        existing.display_name = (display_name && validKitIds.length === 1) ? display_name.trim() : defaultDisplayName;
        existing.tagline = (tagline && tagline.trim()) || 'Specially Configured for Government Projects';
        existing.tender_description = tender_description || existing.tender_description;
        if (uploadedImageUrl) {
          existing.product_image = uploadedImageUrl;
        } else if (product_image !== undefined) {
          existing.product_image = normalizedImageInput;
        }
        existing.product_video = product_video !== undefined ? product_video : existing.product_video;
        existing.display_tag = (display_tag || 'Govt. Tender').trim();
        existing.secondary_tag = (secondary_tag || 'Bulk Supply').trim();
        existing.has_dcr_option = resolvedHasDcr;
        existing.priority = Math.max(1, parseInt(priority, 10) || 1);
        existing.is_active = resolvedIsActive;
        existing.notes = notes || existing.notes;
        existing.state_name = stateName;
        existing.deleted_at = null; // Un-delete if soft-deleted
        existing.updated_at = new Date();
        await existing.save();
        savedConfigs.push(existing);
      } else {
        const newConfig = new GovtTenderKit({
          state_id: new mongoose.Types.ObjectId(state_id),
          state_name: stateName,
          combo_kit_id: new mongoose.Types.ObjectId(kitId),
          display_name: (display_name && validKitIds.length === 1) ? display_name.trim() : defaultDisplayName,
          tagline: (tagline && tagline.trim()) || 'Specially Configured for Government Projects',
          tender_description: tender_description || null,
          product_image: resolvedCustomImage,
          product_video: product_video || null,
          display_tag: (display_tag || 'Govt. Tender').trim(),
          secondary_tag: (secondary_tag || 'Bulk Supply').trim(),
          has_dcr_option: resolvedHasDcr,
          priority: Math.max(1, parseInt(priority, 10) || 1),
          is_active: resolvedIsActive,
          notes: notes || null,
          created_at: new Date(),
          updated_at: new Date()
        });
        await newConfig.save();
        savedConfigs.push(newConfig);
      }
    }

    return res.status(201).json({
      status: 'success',
      message: `${savedConfigs.length} Government Tender Kit(s) configured successfully for ${stateName}.`,
      data: savedConfigs.length === 1 ? savedConfigs[0] : savedConfigs
    });
  } catch (error) {
    console.error('[govt_tender_kits.create_govt_tender_config error]:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to save configuration.' });
  }
};

/**
 * PUT /admin-api/govt-tender-configs/:id
 * Update an existing config.
 */
const update_govt_tender_config = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ status: 'error', message: 'Valid config ID is required.' });
    }

    const config = await GovtTenderKit.findById(id);
    if (!config || config.deleted_at) {
      return res.status(404).json({ status: 'error', message: 'Configuration record not found.' });
    }

    const {
      state_id,
      state_name,
      combo_kit_id,
      display_name,
      tagline,
      tender_description,
      product_image,
      product_video,
      display_tag,
      secondary_tag,
      has_dcr_option,
      priority,
      is_active,
      notes
    } = req.body;

    if (state_id !== undefined && state_id) {
      if (!mongoose.Types.ObjectId.isValid(state_id)) {
        return res.status(400).json({ status: 'error', message: 'Valid State ID is required.' });
      }
      config.state_id = state_id;
    }
    if (state_name !== undefined) config.state_name = String(state_name || '').trim();
    if (combo_kit_id !== undefined && combo_kit_id) {
      if (!mongoose.Types.ObjectId.isValid(combo_kit_id)) {
        return res.status(400).json({ status: 'error', message: 'Valid Combo Kit ID is required.' });
      }
      config.combo_kit_id = combo_kit_id;
    }

    if (display_name !== undefined) config.display_name = display_name?.trim();
    if (tagline !== undefined) config.tagline = tagline?.trim();
    if (tender_description !== undefined) config.tender_description = tender_description;
    const uploadedImageUrl = getUploadedProductImage(req);
    if (uploadedImageUrl) {
      config.product_image = uploadedImageUrl;
    } else if (product_image !== undefined) {
      config.product_image = String(product_image || '').trim() || null;
    }
    if (product_video !== undefined) config.product_video = product_video;
    if (display_tag !== undefined) config.display_tag = display_tag?.trim();
    if (secondary_tag !== undefined) config.secondary_tag = secondary_tag?.trim();
    if (has_dcr_option !== undefined) config.has_dcr_option = parseBool(has_dcr_option, config.has_dcr_option);
    if (priority !== undefined) config.priority = Math.max(1, parseInt(priority, 10) || 1);
    if (is_active !== undefined) config.is_active = parseBool(is_active, config.is_active);
    if (notes !== undefined) config.notes = notes;

    const duplicate = await GovtTenderKit.findOne({
      _id: { $ne: config._id },
      state_id: config.state_id,
      combo_kit_id: config.combo_kit_id,
      deleted_at: null
    });
    if (duplicate) {
      return res.status(400).json({
        status: 'error',
        message: 'Another Govt Tender Kit configuration already exists for this State and Combo Kit.'
      });
    }

    config.updated_at = new Date();
    await config.save();

    return res.status(200).json({
      status: 'success',
      message: 'Government Tender Kit configuration updated.',
      data: config
    });
  } catch (error) {
    console.error('[govt_tender_kits.update_govt_tender_config error]:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to update configuration.' });
  }
};

/**
 * PATCH /admin-api/govt-tender-configs/:id/toggle-status
 * Quick toggle active / inactive.
 */
const toggle_govt_tender_status = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ status: 'error', message: 'Valid config ID is required.' });
    }

    const config = await GovtTenderKit.findById(id);
    if (!config || config.deleted_at) {
      return res.status(404).json({ status: 'error', message: 'Configuration record not found.' });
    }

    config.is_active = !config.is_active;
    config.updated_at = new Date();
    await config.save();

    return res.status(200).json({
      status: 'success',
      message: `Status changed to ${config.is_active ? 'Active' : 'Inactive'}.`,
      is_active: config.is_active,
      data: config
    });
  } catch (error) {
    console.error('[govt_tender_kits.toggle_govt_tender_status error]:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to toggle status.' });
  }
};

/**
 * DELETE /admin-api/govt-tender-configs/:id
 * Soft delete config record.
 */
const delete_govt_tender_config = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ status: 'error', message: 'Valid config ID is required.' });
    }

    const config = await GovtTenderKit.findById(id);
    if (!config || config.deleted_at) {
      return res.status(404).json({ status: 'error', message: 'Configuration record not found.' });
    }

    config.deleted_at = new Date();
    config.is_active = false;
    await config.save();

    return res.status(200).json({
      status: 'success',
      message: 'Government Tender Kit configuration removed.'
    });
  } catch (error) {
    console.error('[govt_tender_kits.delete_govt_tender_config error]:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to delete configuration.' });
  }
};

module.exports = {
  get_govt_tender_configs,
  create_govt_tender_config,
  update_govt_tender_config,
  toggle_govt_tender_status,
  delete_govt_tender_config
};
