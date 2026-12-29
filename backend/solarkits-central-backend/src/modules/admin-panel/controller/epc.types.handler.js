/**
 * epc.types.handler.js
 *
 * Central Admin controller for Dynamic EPC Classification Categories, Types,
 * Sub-types, Condition/Rule Builder, Live Preview, Area Numbering & Tagging.
 * All classification math delegates to epc.classification.service.js.
 */

const mongoose = require('mongoose');
const {
  EpcType,
  EpcTypeCategory,
  EpcAccount,
  EPCLead,
  AuditLog,
} = require('../models/india_solarshop_db');
const { EpcCompany } = require('../models/india_core_db');
const { GeoLevel1, GeoLevel2 } = require('../models/geolocation_db');
const cls = require('../services/epc.classification.service');

const escapeRegex = (text) => String(text || '').replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');

async function writeAudit({ req, action, entityType, entityId, before = null, after = null, reason = null, metadata = null }) {
  try {
    if (!AuditLog || !entityId || !mongoose.Types.ObjectId.isValid(entityId)) return;
    const actorId = req.user?.id && mongoose.Types.ObjectId.isValid(req.user.id)
      ? new mongoose.Types.ObjectId(req.user.id)
      : null;
    await AuditLog.create({
      actor_type: 'admin',
      actor_id: actorId,
      action,
      entity_type: entityType,
      entity_id: new mongoose.Types.ObjectId(entityId),
      before_snapshot: before,
      after_snapshot: after,
      reason: reason || null,
      metadata: {
        ...(metadata || {}),
        actor_name: req.user?.full_name || req.user?.name || req.user?.email || 'Admin',
      },
      ip_address: req.ip || null,
      user_agent: req.headers?.['user-agent'] || null,
    });
  } catch (err) {
    console.warn('[epc.types.handler] AuditLog warn:', err.message);
  }
}

async function computeParentDepth(parentId, excludeId = null) {
  if (!parentId) return { depth: 0, parentDoc: null, error: null };
  if (!mongoose.Types.ObjectId.isValid(parentId)) {
    return { depth: 0, parentDoc: null, error: 'Invalid parent_type_id' };
  }
  if (excludeId && String(parentId) === String(excludeId)) {
    return { depth: 0, parentDoc: null, error: 'An EPC type cannot be its own parent.' };
  }

  let current = await EpcType.findOne({ _id: parentId, deleted_at: null }).lean();
  if (!current) {
    return { depth: 0, parentDoc: null, error: 'Parent EPC type not found.' };
  }
  const parentDoc = current;
  let depth = 1;
  const visited = new Set([String(current._id)]);
  while (current.parent_type_id) {
    const pid = String(current.parent_type_id);
    if (excludeId && pid === String(excludeId)) {
      return { depth: 0, parentDoc: null, error: 'Circular parent hierarchy detected.' };
    }
    if (visited.has(pid)) {
      return { depth: 0, parentDoc: null, error: 'Circular parent hierarchy detected.' };
    }
    visited.add(pid);
    depth += 1;
    if (depth > 3) {
      return { depth: 0, parentDoc: null, error: 'Maximum sub-type hierarchy depth (3) reached.' };
    }
    current = await EpcType.findOne({ _id: pid, deleted_at: null }).lean();
    if (!current) break;
  }
  return { depth, parentDoc, error: null };
}

// ─── 1. LIST EPC TYPES (Admin View — Real DB + Categories + Tree + Region) ───
const list_epc_types = async (req, res) => {
  try {
    const {
      state_id,
      district_id,
      reseller_id,
      area_type,
      category_code,
      count_mode,
      force,
    } = req.query;

    const payload = await cls.computeEnrichedTaxonomy(
      { state_id, district_id, reseller_id, area_type, category_code, count_mode },
      { force: force === 'true' || force === '1' }
    );

    let data = payload.data;
    if (category_code && category_code !== 'all') {
      data = data.filter((t) => t.category_code === String(category_code).trim().toLowerCase());
    }

    return res.json({
      status: 'success',
      categories: payload.categories,
      data,
      tree: category_code && category_code !== 'all' ? cls.buildHierarchyTree(data) : payload.tree,
      region_breakdown: payload.region_breakdown,
      summary: payload.summary,
      last_synced_at: payload.last_synced_at,
    });
  } catch (error) {
    console.error('[epc.types.handler] list_epc_types error:', error);
    return res.status(500).json({ status: 'error', message: 'Failed to fetch EPC types' });
  }
};

// ─── 2. LIST ACTIVE EPC TYPES (For Dropdowns & Cross-Portal Filters) ─────────
const list_active_epc_types = async (req, res) => {
  try {
    const { category, category_code, include_subtypes, only_onboarding } = req.query;
    const { categories, types } = await cls.loadTaxonomy();

    let filtered = types.filter((t) => t.is_active !== false);
    const catFilter = String(category || category_code || '').trim().toLowerCase();
    if (catFilter && catFilter !== 'all') {
      filtered = filtered.filter((t) => t.category_code === catFilter);
    }
    if (only_onboarding === 'true' || only_onboarding === '1') {
      filtered = filtered.filter((t) => t.show_in_onboarding === true || (t.allow_manual_assign !== false && t.category_code === 'tagging_source'));
    }
    if (include_subtypes === 'false' || include_subtypes === '0') {
      filtered = filtered.filter((t) => !t.parent_type_id);
    }

    const catByCode = new Map(categories.map((c) => [c.code, c]));
    const data = filtered.map((t) => ({
      id: t._id,
      _id: t._id,
      name: t.name,
      code: t.code,
      description: t.description || '',
      badge_color: t.badge_color || 'blue',
      category_id: t.category_id || null,
      category_code: t.category_code || 'tagging_source',
      category_name: catByCode.get(t.category_code)?.name || 'Tagging & Source',
      parent_type_id: t.parent_type_id || null,
      depth: t.depth || 0,
      classification_mode: t.classification_mode || 'manual_tag',
      rule_summary: t.rule_summary || '',
      is_system: Boolean(t.is_system),
      system_key: t.system_key || null,
      allow_manual_assign: t.allow_manual_assign !== false,
      show_in_onboarding: Boolean(t.show_in_onboarding),
      display_order: t.display_order || 0,
    }));

    return res.json({ status: 'success', data, categories });
  } catch (error) {
    console.error('[epc.types.handler] list_active_epc_types error:', error);
    return res.status(500).json({ status: 'error', message: 'Failed to fetch active EPC types' });
  }
};

// ─── 3. LIST BDE ONBOARDING EPC TYPES (Strictly Live Tagging/Onboarding Types)
const list_bde_epc_types = async (req, res) => {
  try {
    const { types } = await cls.loadTaxonomy();
    const taggingTypes = types.filter(
      (t) =>
        t.is_active !== false &&
        (t.show_in_onboarding === true ||
          (t.category_code === 'tagging_source' && t.allow_manual_assign !== false))
    );

    const data = taggingTypes.map((t) => ({
      id: t._id,
      _id: t._id,
      name: t.name,
      code: t.code,
      description: t.description || '',
      badge_color: t.badge_color || 'purple',
      category_code: t.category_code || 'tagging_source',
      classification_mode: t.classification_mode || 'manual_tag',
      allow_manual_assign: t.allow_manual_assign !== false,
    }));

    return res.json({ status: 'success', data });
  } catch (error) {
    console.error('[epc.types.handler] list_bde_epc_types error:', error);
    return res.status(500).json({ status: 'error', message: 'Failed to fetch BDE EPC types' });
  }
};

// ─── 4. CATEGORIES CRUD ──────────────────────────────────────────────────────
const list_categories = async (req, res) => {
  try {
    const payload = await cls.computeEnrichedTaxonomy({});
    return res.json({ status: 'success', data: payload.categories });
  } catch (error) {
    console.error('[epc.types.handler] list_categories error:', error);
    return res.status(500).json({ status: 'error', message: 'Failed to fetch EPC type categories' });
  }
};

const create_category = async (req, res) => {
  try {
    const {
      name,
      code,
      description,
      icon,
      badge_color,
      match_mode,
      default_classification_mode,
      show_as_filter,
      show_in_onboarding,
      display_order,
    } = req.body;

    if (!name || !String(name).trim()) {
      return res.status(400).json({ status: 'error', message: 'Category name is required' });
    }
    const cleanName = String(name).trim();
    const cleanCode = code && String(code).trim() ? cls.slugify(code) : cls.slugify(cleanName);
    if (!cleanCode) {
      return res.status(400).json({ status: 'error', message: 'Valid category code is required' });
    }

    const dup = await EpcTypeCategory.findOne({
      deleted_at: null,
      $or: [{ name: new RegExp(`^${escapeRegex(cleanName)}$`, 'i') }, { code: cleanCode }],
    }).lean();
    if (dup) {
      return res.status(409).json({ status: 'error', message: `Category "${cleanName}" or code "${cleanCode}" already exists.` });
    }

    const maxOrderDoc = await EpcTypeCategory.findOne({ deleted_at: null }).sort({ display_order: -1 }).lean();
    const nextOrder = display_order !== undefined && !Number.isNaN(Number(display_order))
      ? Number(display_order)
      : (maxOrderDoc?.display_order || 0) + 1;

    const actorId = req.user?.id && mongoose.Types.ObjectId.isValid(req.user.id) ? req.user.id : null;
    const created = await EpcTypeCategory.create({
      name: cleanName,
      code: cleanCode,
      description: description ? String(description).trim() : '',
      icon: icon || 'layers',
      badge_color: badge_color || 'blue',
      match_mode: match_mode === 'highest_priority' ? 'highest_priority' : 'multi_match',
      default_classification_mode: ['rule', 'manual_tag', 'hybrid'].includes(default_classification_mode)
        ? default_classification_mode
        : 'manual_tag',
      show_as_filter: show_as_filter !== false,
      show_in_onboarding: Boolean(show_in_onboarding),
      display_order: nextOrder,
      is_system: false,
      is_active: true,
      created_by: actorId,
      updated_by: actorId,
    });

    await writeAudit({ req, action: 'EPC_CATEGORY_CREATE', entityType: 'epc_type_categories', entityId: created._id, after: created.toObject() });
    cls.invalidateClassificationCache();
    return res.status(201).json({ status: 'success', message: 'Category created successfully', data: created });
  } catch (error) {
    console.error('[epc.types.handler] create_category error:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to create category' });
  }
};

const update_category = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ status: 'error', message: 'Valid category ID is required' });
    }
    const cat = await EpcTypeCategory.findOne({ _id: id, deleted_at: null });
    if (!cat) {
      return res.status(404).json({ status: 'error', message: 'Category not found' });
    }
    const before = cat.toObject();
    const {
      name,
      description,
      icon,
      badge_color,
      match_mode,
      default_classification_mode,
      show_as_filter,
      show_in_onboarding,
      display_order,
      is_active,
    } = req.body;

    if (name && String(name).trim()) {
      const cleanName = String(name).trim();
      const dup = await EpcTypeCategory.findOne({
        _id: { $ne: id },
        deleted_at: null,
        name: new RegExp(`^${escapeRegex(cleanName)}$`, 'i'),
      }).lean();
      if (dup) {
        return res.status(409).json({ status: 'error', message: `Category "${cleanName}" already exists.` });
      }
      cat.name = cleanName;
    }
    if (description !== undefined) cat.description = String(description || '').trim();
    if (icon !== undefined) cat.icon = String(icon || 'layers');
    if (badge_color !== undefined) cat.badge_color = String(badge_color || 'blue');
    if (match_mode && ['multi_match', 'highest_priority'].includes(match_mode)) cat.match_mode = match_mode;
    if (default_classification_mode && ['rule', 'manual_tag', 'hybrid'].includes(default_classification_mode)) {
      cat.default_classification_mode = default_classification_mode;
    }
    if (show_as_filter !== undefined) cat.show_as_filter = Boolean(show_as_filter);
    if (show_in_onboarding !== undefined) cat.show_in_onboarding = Boolean(show_in_onboarding);
    if (display_order !== undefined && !Number.isNaN(Number(display_order))) cat.display_order = Number(display_order);
    if (is_active !== undefined && !cat.is_system) cat.is_active = Boolean(is_active);
    if (req.user?.id && mongoose.Types.ObjectId.isValid(req.user.id)) cat.updated_by = req.user.id;

    await cat.save();
    await writeAudit({ req, action: 'EPC_CATEGORY_UPDATE', entityType: 'epc_type_categories', entityId: cat._id, before, after: cat.toObject() });
    cls.invalidateClassificationCache();
    return res.json({ status: 'success', message: 'Category updated successfully', data: cat });
  } catch (error) {
    console.error('[epc.types.handler] update_category error:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to update category' });
  }
};

const delete_category = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ status: 'error', message: 'Valid category ID is required' });
    }
    const cat = await EpcTypeCategory.findOne({ _id: id, deleted_at: null });
    if (!cat) return res.status(404).json({ status: 'error', message: 'Category not found' });
    if (cat.is_system) {
      return res.status(400).json({ status: 'error', message: 'System categories cannot be deleted. You can edit their name, rules, and types.' });
    }
    const attachedCount = await EpcType.countDocuments({ category_id: cat._id, deleted_at: null });
    if (attachedCount > 0) {
      return res.status(400).json({
        status: 'error',
        message: `Cannot delete "${cat.name}" because ${attachedCount} EPC type(s) belong to it. Move or delete them first.`,
      });
    }
    const before = cat.toObject();
    cat.deleted_at = new Date();
    cat.is_active = false;
    await cat.save();
    await writeAudit({ req, action: 'EPC_CATEGORY_DELETE', entityType: 'epc_type_categories', entityId: cat._id, before });
    cls.invalidateClassificationCache();
    return res.json({ status: 'success', message: 'Category deleted successfully' });
  } catch (error) {
    console.error('[epc.types.handler] delete_category error:', error);
    return res.status(500).json({ status: 'error', message: 'Failed to delete category' });
  }
};

// ─── 5. ADD NEW EPC TYPE / SUB-TYPE ──────────────────────────────────────────
const add_epc_type = async (req, res) => {
  try {
    await cls.ensureDefaultTaxonomy();
    const {
      name,
      code,
      description,
      badge_color,
      display_order,
      is_active,
      category_id,
      category_code,
      parent_type_id,
      classification_mode,
      priority,
      sub_type_match_mode,
      inherit_parent_rules,
      rule_group,
      allow_manual_assign,
      show_in_onboarding,
      show_in_filters,
    } = req.body;

    if (!name || !String(name).trim()) {
      return res.status(400).json({ status: 'error', message: 'EPC Type Name is required' });
    }

    const cleanName = String(name).trim();
    const cleanCode = code && String(code).trim() ? cls.slugify(code) : cls.slugify(cleanName);

    const existing = await EpcType.findOne({
      $or: [{ name: new RegExp(`^${escapeRegex(cleanName)}$`, 'i') }, { code: cleanCode }],
      deleted_at: null,
    }).lean();
    if (existing) {
      return res.status(409).json({
        status: 'error',
        message: `An EPC Type with name "${cleanName}" or code "${cleanCode}" already exists.`,
      });
    }

    // Resolve category
    let catDoc = null;
    if (category_id && mongoose.Types.ObjectId.isValid(category_id)) {
      catDoc = await EpcTypeCategory.findOne({ _id: category_id, deleted_at: null }).lean();
    } else if (category_code) {
      catDoc = await EpcTypeCategory.findOne({ code: String(category_code).trim().toLowerCase(), deleted_at: null }).lean();
    }
    if (!catDoc) {
      catDoc = await EpcTypeCategory.findOne({ code: 'tagging_source', deleted_at: null }).lean();
    }

    // Validate parent hierarchy
    const { depth, parentDoc, error: parentErr } = await computeParentDepth(parent_type_id || null);
    if (parentErr) {
      return res.status(400).json({ status: 'error', message: parentErr });
    }
    if (parentDoc && parentDoc.category_id && String(parentDoc.category_id) !== String(catDoc?._id)) {
      catDoc = await EpcTypeCategory.findById(parentDoc.category_id).lean() || catDoc;
    }

    // Validate rules
    const mode = ['rule', 'manual_tag', 'hybrid'].includes(classification_mode)
      ? classification_mode
      : (catDoc?.default_classification_mode || 'manual_tag');

    let normalizedRule = { combinator: 'ALL', conditions: [], groups: [] };
    if (rule_group) {
      const check = cls.validateRuleGroup(rule_group);
      if (!check.valid) {
        return res.status(400).json({ status: 'error', message: check.errors.join(' ') });
      }
      normalizedRule = check.normalized;
    }

    const maxOrderDoc = await EpcType.findOne({ deleted_at: null, category_id: catDoc?._id || null }).sort({ display_order: -1 }).lean();
    const nextOrder = display_order !== undefined && display_order !== null && !Number.isNaN(Number(display_order))
      ? Number(display_order)
      : (maxOrderDoc?.display_order || 0) + 1;

    const actorId = req.user?.id && mongoose.Types.ObjectId.isValid(req.user.id) ? req.user.id : null;

    const created = await EpcType.create({
      name: cleanName,
      code: cleanCode,
      description: description ? String(description).trim() : '',
      badge_color: badge_color || catDoc?.badge_color || 'blue',
      display_order: nextOrder,
      category_id: catDoc?._id || null,
      category_code: catDoc?.code || 'tagging_source',
      parent_type_id: parentDoc?._id || null,
      depth,
      classification_mode: mode,
      priority: priority !== undefined && !Number.isNaN(Number(priority)) ? Number(priority) : 100,
      sub_type_match_mode: sub_type_match_mode === 'multi' ? 'multi' : 'exclusive',
      inherit_parent_rules: inherit_parent_rules !== false,
      rule_group: normalizedRule,
      rule_summary: cls.buildRuleSummary(normalizedRule),
      is_system: false,
      allow_manual_assign: allow_manual_assign !== undefined ? Boolean(allow_manual_assign) : mode !== 'rule',
      show_in_onboarding: show_in_onboarding !== undefined ? Boolean(show_in_onboarding) : (catDoc?.show_in_onboarding || false),
      show_in_filters: show_in_filters !== false,
      version: 1,
      updated_by: actorId,
      is_active: is_active !== false,
    });

    await writeAudit({ req, action: 'EPC_TYPE_CREATE', entityType: 'epc_types', entityId: created._id, after: created.toObject() });
    cls.invalidateClassificationCache();

    return res.status(201).json({
      status: 'success',
      message: 'EPC Type created successfully',
      data: created,
    });
  } catch (error) {
    console.error('[epc.types.handler] add_epc_type error:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to create EPC Type' });
  }
};

// ─── 6. UPDATE EPC TYPE & RULES ──────────────────────────────────────────────
const update_epc_type = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ status: 'error', message: 'Valid EPC Type ID is required' });
    }

    const typeDoc = await EpcType.findOne({ _id: id, deleted_at: null });
    if (!typeDoc) {
      return res.status(404).json({ status: 'error', message: 'EPC Type not found' });
    }

    const before = typeDoc.toObject();
    const {
      name,
      code,
      description,
      badge_color,
      display_order,
      is_active,
      category_id,
      category_code,
      parent_type_id,
      classification_mode,
      priority,
      sub_type_match_mode,
      inherit_parent_rules,
      rule_group,
      allow_manual_assign,
      show_in_onboarding,
      show_in_filters,
      reason,
    } = req.body;

    if (name && String(name).trim()) {
      const cleanName = String(name).trim();
      const duplicate = await EpcType.findOne({
        _id: { $ne: id },
        name: new RegExp(`^${escapeRegex(cleanName)}$`, 'i'),
        deleted_at: null,
      }).lean();
      if (duplicate) {
        return res.status(409).json({ status: 'error', message: `EPC Type with name "${cleanName}" already exists.` });
      }
      typeDoc.name = cleanName;
    }

    if (code && String(code).trim() && !typeDoc.is_system) {
      const cleanCode = cls.slugify(code);
      const duplicateCode = await EpcType.findOne({
        _id: { $ne: id },
        code: cleanCode,
        deleted_at: null,
      }).lean();
      if (duplicateCode) {
        return res.status(409).json({ status: 'error', message: `EPC Type with code "${cleanCode}" already exists.` });
      }
      typeDoc.code = cleanCode;
    }

    if (category_id !== undefined || category_code !== undefined) {
      let catDoc = null;
      if (category_id && mongoose.Types.ObjectId.isValid(category_id)) {
        catDoc = await EpcTypeCategory.findOne({ _id: category_id, deleted_at: null }).lean();
      } else if (category_code) {
        catDoc = await EpcTypeCategory.findOne({ code: String(category_code).trim().toLowerCase(), deleted_at: null }).lean();
      }
      if (catDoc) {
        typeDoc.category_id = catDoc._id;
        typeDoc.category_code = catDoc.code;
      }
    }

    if (parent_type_id !== undefined) {
      if (parent_type_id === null || parent_type_id === '') {
        typeDoc.parent_type_id = null;
        typeDoc.depth = 0;
      } else {
        const { depth, parentDoc, error: parentErr } = await computeParentDepth(parent_type_id, id);
        if (parentErr) return res.status(400).json({ status: 'error', message: parentErr });
        typeDoc.parent_type_id = parentDoc._id;
        typeDoc.depth = depth;
        if (parentDoc.category_id) {
          typeDoc.category_id = parentDoc.category_id;
          typeDoc.category_code = parentDoc.category_code;
        }
      }
    }

    if (rule_group !== undefined) {
      const check = cls.validateRuleGroup(rule_group);
      if (!check.valid) {
        return res.status(400).json({ status: 'error', message: check.errors.join(' ') });
      }
      typeDoc.rule_group = check.normalized;
      typeDoc.rule_summary = cls.buildRuleSummary(check.normalized);
      typeDoc.markModified('rule_group');
    }

    if (description !== undefined) typeDoc.description = String(description || '').trim();
    if (badge_color !== undefined) typeDoc.badge_color = badge_color;
    if (display_order !== undefined && !Number.isNaN(Number(display_order))) typeDoc.display_order = Number(display_order);
    if (is_active !== undefined) typeDoc.is_active = Boolean(is_active);
    if (classification_mode && ['rule', 'manual_tag', 'hybrid'].includes(classification_mode)) {
      typeDoc.classification_mode = classification_mode;
    }
    if (priority !== undefined && !Number.isNaN(Number(priority))) typeDoc.priority = Number(priority);
    if (sub_type_match_mode && ['exclusive', 'multi'].includes(sub_type_match_mode)) {
      typeDoc.sub_type_match_mode = sub_type_match_mode;
    }
    if (inherit_parent_rules !== undefined) typeDoc.inherit_parent_rules = Boolean(inherit_parent_rules);
    if (allow_manual_assign !== undefined) typeDoc.allow_manual_assign = Boolean(allow_manual_assign);
    if (show_in_onboarding !== undefined) typeDoc.show_in_onboarding = Boolean(show_in_onboarding);
    if (show_in_filters !== undefined) typeDoc.show_in_filters = Boolean(show_in_filters);
    typeDoc.version = (typeDoc.version || 1) + 1;
    if (req.user?.id && mongoose.Types.ObjectId.isValid(req.user.id)) typeDoc.updated_by = req.user.id;

    await typeDoc.save();
    await writeAudit({ req, action: 'EPC_TYPE_UPDATE', entityType: 'epc_types', entityId: typeDoc._id, before, after: typeDoc.toObject(), reason });
    cls.invalidateClassificationCache();

    return res.json({
      status: 'success',
      message: 'EPC Type updated successfully',
      data: typeDoc,
    });
  } catch (error) {
    console.error('[epc.types.handler] update_epc_type error:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to update EPC Type' });
  }
};

// ─── 7. TOGGLE EPC TYPE STATUS ───────────────────────────────────────────────
const toggle_epc_type_status = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ status: 'error', message: 'Valid EPC Type ID is required' });
    }

    const typeDoc = await EpcType.findOne({ _id: id, deleted_at: null });
    if (!typeDoc) {
      return res.status(404).json({ status: 'error', message: 'EPC Type not found' });
    }

    const before = { is_active: typeDoc.is_active };
    typeDoc.is_active = !typeDoc.is_active;
    typeDoc.version = (typeDoc.version || 1) + 1;
    await typeDoc.save();

    await writeAudit({ req, action: 'EPC_TYPE_TOGGLE', entityType: 'epc_types', entityId: typeDoc._id, before, after: { is_active: typeDoc.is_active } });
    cls.invalidateClassificationCache();

    return res.json({
      status: 'success',
      message: `EPC Type is now ${typeDoc.is_active ? 'Active' : 'Inactive'}`,
      data: typeDoc,
    });
  } catch (error) {
    console.error('[epc.types.handler] toggle_epc_type_status error:', error);
    return res.status(500).json({ status: 'error', message: 'Failed to toggle status' });
  }
};

// ─── 8. DELETE EPC TYPE (Soft Delete — Protects System Types & Parents) ─────
const delete_epc_type = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ status: 'error', message: 'Valid EPC Type ID is required' });
    }

    const typeDoc = await EpcType.findOne({ _id: id, deleted_at: null });
    if (!typeDoc) {
      return res.status(404).json({ status: 'error', message: 'EPC Type not found' });
    }
    if (typeDoc.is_system) {
      return res.status(400).json({
        status: 'error',
        message: `"${typeDoc.name}" is a core system type and cannot be deleted. You can edit its rules or disable it.`,
      });
    }
    const childCount = await EpcType.countDocuments({ parent_type_id: typeDoc._id, deleted_at: null });
    if (childCount > 0) {
      return res.status(400).json({
        status: 'error',
        message: `Cannot delete "${typeDoc.name}" because it has ${childCount} sub-type(s). Delete or reassign them first.`,
      });
    }

    const before = typeDoc.toObject();
    typeDoc.deleted_at = new Date();
    typeDoc.is_active = false;
    await typeDoc.save();

    await writeAudit({ req, action: 'EPC_TYPE_DELETE', entityType: 'epc_types', entityId: typeDoc._id, before });
    cls.invalidateClassificationCache();

    return res.json({
      status: 'success',
      message: 'EPC Type deleted successfully',
    });
  } catch (error) {
    console.error('[epc.types.handler] delete_epc_type error:', error);
    return res.status(500).json({ status: 'error', message: 'Failed to delete EPC Type' });
  }
};

// ─── 9. RULE SCHEMA (Fields, Operators & Live Enum Values for Builder UI) ───
const get_rule_schema = async (req, res) => {
  try {
    const [{ categories, types }, states, districts, uploadSources] = await Promise.all([
      cls.loadTaxonomy(),
      GeoLevel1.find({ $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] }).select('_id name').sort({ name: 1 }).lean().catch(() => []),
      GeoLevel2.find({ $or: [{ deleted_at: null }, { deleted_at: { $exists: false } }] }).select('_id name area_type level_1').sort({ name: 1 }).lean().catch(() => []),
      EpcCompany ? EpcCompany.distinct('source', { deleted_at: null, source: { $nin: [null, ''] } }).catch(() => []) : [],
    ]);

    const dynamicSources = Array.from(new Set(['government', 'verified', 'tender', 'govt_tender', 'industrial', 'pdf_import', 'database', 'lead', ...(uploadSources || [])]))
      .filter(Boolean)
      .map((s) => String(s).trim().toLowerCase())
      .sort();

    return res.json({
      status: 'success',
      data: {
        fields: cls.RULE_FIELDS,
        operators_by_type: cls.OPERATORS_BY_TYPE,
        operator_labels: cls.OPERATOR_LABELS,
        dynamic_options: {
          upload_sources: dynamicSources,
          states: states.map((s) => ({ id: s._id, name: s.name })),
          districts: districts.slice(0, 1000).map((d) => ({ id: d._id, name: d.name, area_type: d.area_type })),
          manual_tags: types.map((t) => ({ id: t._id, code: t.code, name: t.name, category_code: t.category_code })),
          categories: categories.map((c) => ({ id: c._id, code: c.code, name: c.name })),
        },
      },
    });
  } catch (error) {
    console.error('[epc.types.handler] get_rule_schema error:', error);
    return res.status(500).json({ status: 'error', message: 'Failed to load rule schema' });
  }
};

// ─── 10. LIVE DRY-RUN RULE PREVIEW ───────────────────────────────────────────
const preview_rule = async (req, res) => {
  try {
    const result = await cls.previewRuleMatches(req.body || {});
    if (!result.valid) {
      return res.status(400).json({ status: 'error', message: (result.errors || ['Invalid rule']).join(' '), errors: result.errors });
    }
    return res.json({ status: 'success', data: result });
  } catch (error) {
    console.error('[epc.types.handler] preview_rule error:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to preview rule' });
  }
};

// ─── 11. DRILL-DOWN RECORDS PER TYPE / SPECIAL BUCKET ────────────────────────
const get_type_records = async (req, res) => {
  try {
    const { id } = req.params;
    const { state_name, district_name, area_type, source, search, page, limit, bucket } = req.query;
    const result = await cls.getMatchedRecords({
      typeId: id === 'all' || id === 'bucket' ? null : id,
      bucket: bucket || (id === 'bucket' ? req.query.bucket_key : null),
      state_name,
      district_name,
      area_type,
      source,
      search,
      page,
      limit,
    });
    return res.json({ status: 'success', ...result });
  } catch (error) {
    console.error('[epc.types.handler] get_type_records error:', error);
    return res.status(500).json({ status: 'error', message: 'Failed to fetch matched EPC records' });
  }
};

// ─── 12. REGION AREA NUMBERING BREAKDOWN ─────────────────────────────────────
const get_region_breakdown = async (req, res) => {
  try {
    const payload = await cls.computeEnrichedTaxonomy(req.query || {}, { force: req.query.force === 'true' });
    return res.json({ status: 'success', data: payload.region_breakdown, last_synced_at: payload.last_synced_at });
  } catch (error) {
    console.error('[epc.types.handler] get_region_breakdown error:', error);
    return res.status(500).json({ status: 'error', message: 'Failed to load region breakdown' });
  }
};

// ─── 13. MANUAL FULL RE-SYNC ─────────────────────────────────────────────────
const sync_all = async (req, res) => {
  try {
    const result = await cls.syncAllClassificationSnapshots();
    return res.json({ status: 'success', message: 'EPC classifications synced with live database', data: result });
  } catch (error) {
    console.error('[epc.types.handler] sync_all error:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to sync EPC classifications' });
  }
};

// ─── 14. MANUAL TAG ASSIGNMENT (Never Overwrites DB/GST Rules) ───────────────
const assign_tags = async (req, res) => {
  try {
    const { entity_type = 'epc_account', entity_id, add_tag_ids = [], remove_tag_ids = [] } = req.body;
    if (!entity_id || !mongoose.Types.ObjectId.isValid(entity_id)) {
      return res.status(400).json({ status: 'error', message: 'Valid entity_id is required' });
    }
    const Model = entity_type === 'epc_company' ? EpcCompany : (entity_type === 'epc_lead' ? EPCLead : EpcAccount);
    if (!Model) return res.status(400).json({ status: 'error', message: 'Unsupported entity_type' });

    const doc = await Model.findById(entity_id);
    if (!doc) return res.status(404).json({ status: 'error', message: 'EPC record not found' });

    const validAddIds = (Array.isArray(add_tag_ids) ? add_tag_ids : []).filter((x) => mongoose.Types.ObjectId.isValid(x));
    const validRemIds = new Set((Array.isArray(remove_tag_ids) ? remove_tag_ids : []).map(String));

    const addDocs = validAddIds.length > 0
      ? await EpcType.find({ _id: { $in: validAddIds }, deleted_at: null }).select('_id name').lean()
      : [];
    const currentIds = new Set((doc.epc_tag_ids || []).map(String));
    const currentNames = new Set((doc.epc_tags || []).map(String));

    if (validRemIds.size > 0) {
      const remDocs = await EpcType.find({ _id: { $in: Array.from(validRemIds).filter((x) => mongoose.Types.ObjectId.isValid(x)) } }).select('_id name').lean();
      remDocs.forEach((d) => {
        currentIds.delete(String(d._id));
        currentNames.delete(d.name);
      });
    }
    addDocs.forEach((d) => {
      currentIds.add(String(d._id));
      currentNames.add(d.name);
    });

    doc.epc_tag_ids = Array.from(currentIds).map((id) => new mongoose.Types.ObjectId(id));
    doc.epc_tags = Array.from(currentNames);
    await doc.save();

    if (entity_type === 'epc_account') {
      await cls.classifyAndSyncAccount(doc._id).catch(() => {});
    } else {
      cls.invalidateClassificationCache();
    }

    return res.json({
      status: 'success',
      message: 'EPC tags updated successfully',
      data: { epc_tag_ids: doc.epc_tag_ids, epc_tags: doc.epc_tags },
    });
  } catch (error) {
    console.error('[epc.types.handler] assign_tags error:', error);
    return res.status(500).json({ status: 'error', message: error.message || 'Failed to update tags' });
  }
};

// ─── 15. AUDIT HISTORY PER TYPE ──────────────────────────────────────────────
const get_audit_history = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ status: 'error', message: 'Valid EPC Type ID is required' });
    }
    const logs = AuditLog
      ? await AuditLog.find({ entity_type: 'epc_types', entity_id: new mongoose.Types.ObjectId(id) })
          .sort({ created_at: -1 })
          .limit(50)
          .lean()
      : [];
    return res.json({ status: 'success', data: logs });
  } catch (error) {
    console.error('[epc.types.handler] get_audit_history error:', error);
    return res.status(500).json({ status: 'error', message: 'Failed to load audit history' });
  }
};

module.exports = {
  list_epc_types,
  list_active_epc_types,
  list_bde_epc_types,
  list_categories,
  create_category,
  update_category,
  delete_category,
  add_epc_type,
  update_epc_type,
  toggle_epc_type_status,
  delete_epc_type,
  get_rule_schema,
  preview_rule,
  get_type_records,
  get_region_breakdown,
  sync_all,
  assign_tags,
  get_audit_history,
};
