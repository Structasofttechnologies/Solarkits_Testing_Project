'use strict';

const mongoose = require('mongoose');
const {
  WarehouseComboKit: CoreComboKit,
  WarehouseKitActivation: CoreWarehouseKitActivation,
  CompanyMargin: CoreCompanyMargin,
  BulkKitSetting: CoreBulkKitSetting,
  ComboKitVariant: CoreComboKitVariant,
} = require('../models/core_db');
const {
  WarehouseComboKit: IndiaComboKit,
  BestSellerKit,
  ComboKitVariant: IndiaComboKitVariant,
  ComboKitWeightMaster,
  KitDeliveryCostRule,
  PincodeDeliveryCost,
  CompanyMargin: IndiaCompanyMargin,
  BulkKitSetting: IndiaBulkKitSetting,
  DistrictProductRule,
  KitClusterAuthorization,
  FranchiseeKitTarget,
  GovtTenderKit,
  TrialKitInventory,
  OfferMaster,
  ResellerPlan,
} = require('../models/india_solarshop_db');

let IndiaCoreComboKit = null;
let IndiaCoreWarehouseKitActivation = null;
try {
  IndiaCoreComboKit = require('../../solarshop-india/models/india_core_db/combo_kits.schema');
} catch (_) {}
try {
  IndiaCoreWarehouseKitActivation = require('../../solarshop-india/models/india_core_db/warehouse_kit_activations.schema');
} catch (_) {}

/**
 * Canonical lookup for a combo kit across the unified kit collection(s).
 * Ensures deleted kits are never returned.
 */
const findCanonicalComboKit = async (kitId) => {
  if (!kitId || !mongoose.Types.ObjectId.isValid(kitId)) return null;
  const objId = new mongoose.Types.ObjectId(kitId);
  const [indiaKit, coreKit] = await Promise.all([
    IndiaComboKit.findOne({ _id: objId, deleted_at: null }).lean().catch(() => null),
    CoreComboKit.findOne({ _id: objId, deleted_at: null }).lean().catch(() => null),
  ]);
  return indiaKit || coreKit || null;
};

/**
 * Canonical list lookup for combo kits, deduplicated by _id and strictly excluding soft-deleted records.
 */
const getCanonicalComboKits = async (query = {}) => {
  const baseQuery = { ...query, deleted_at: null };
  const [indiaKits, coreKits] = await Promise.all([
    IndiaComboKit.find(baseQuery).lean().catch(() => []),
    CoreComboKit.find(baseQuery).lean().catch(() => []),
  ]);

  const merged = new Map();
  // Core first, then India overrides so canonical India record wins on conflict
  for (const k of coreKits) {
    if (k && !k.deleted_at) merged.set(String(k._id), k);
  }
  for (const k of indiaKits) {
    if (k && !k.deleted_at) merged.set(String(k._id), k);
  }
  return Array.from(merged.values());
};

/**
 * Cascades kit deletion or deactivation across all kit collections, activations,
 * filters, margins, delivery rules, offers, targets, and inventory records.
 */
const cascadeKitLifecycle = async (kitId, { mode = 'delete' } = {}) => {
  if (!kitId || !mongoose.Types.ObjectId.isValid(kitId)) return { updated: 0 };
  const objId = new mongoose.Types.ObjectId(kitId);
  const now = new Date();
  const isDelete = mode === 'delete';

  const kitPatch = isDelete
    ? { $set: { deleted_at: now, is_active: false } }
    : { $set: { is_active: false, updated_at: now } };

  const activationPatch = isDelete
    ? { $set: { deleted_at: now, is_active: false, is_combokit_active: false, is_customize_kit_active: false, updated_at: now } }
    : { $set: { is_active: false, is_combokit_active: false, is_customize_kit_active: false, updated_at: now } };

  const activeOnlyPatch = isDelete
    ? { $set: { deleted_at: now, is_active: false, updated_at: now } }
    : { $set: { is_active: false, updated_at: now } };

  const softDeleteOnlyPatch = { $set: { deleted_at: now, updated_at: now } };

  const tasks = [
    // 1. Canonical & legacy kit collections
    IndiaComboKit.updateMany({ _id: objId }, kitPatch).catch(() => {}),
    CoreComboKit.updateMany({ _id: objId }, kitPatch).catch(() => {}),
    ...(IndiaCoreComboKit ? [IndiaCoreComboKit.updateMany({ _id: objId }, kitPatch).catch(() => {})] : []),
  ];

  // Raw collections (handles legacy pc_combo_kits / pc_comobo_kit)
  if (mongoose.connection?.db) {
    tasks.push(
      mongoose.connection.db.collection('pc_combo_kits').updateMany({ _id: objId }, kitPatch).catch(() => {}),
      mongoose.connection.db.collection('pc_comobo_kit').updateMany({ _id: objId }, kitPatch).catch(() => {})
    );
  }

  // 2. Warehouse Kit Activations
  tasks.push(
    CoreWarehouseKitActivation.updateMany({ combo_kit_id: objId }, activationPatch).catch(() => {}),
    ...(IndiaCoreWarehouseKitActivation
      ? [IndiaCoreWarehouseKitActivation.updateMany({ combo_kit_id: objId }, activationPatch).catch(() => {})]
      : [])
  );

  // 3. Pricing, Variants, Delivery, Offers, Targets, Auth, Trial, Reseller
  tasks.push(
    CoreCompanyMargin.updateMany({ combo_kit_id: objId }, activeOnlyPatch).catch(() => {}),
    IndiaCompanyMargin.updateMany({ combo_kit_id: objId }, activeOnlyPatch).catch(() => {}),
    CoreBulkKitSetting.updateMany({ combo_kit_id: objId }, isDelete ? { $set: { deleted_at: now, is_bulk_enabled: false } } : { $set: { is_bulk_enabled: false } }).catch(() => {}),
    IndiaBulkKitSetting.updateMany({ combo_kit_id: objId }, isDelete ? { $set: { deleted_at: now, is_bulk_enabled: false } } : { $set: { is_bulk_enabled: false } }).catch(() => {}),
    BestSellerKit ? BestSellerKit.updateMany({ $or: [{ combo_kit_id: objId }, { kit_id: objId }] }, activeOnlyPatch).catch(() => {}) : Promise.resolve(),
    KitDeliveryCostRule ? KitDeliveryCostRule.updateMany({ $or: [{ kit_id: objId }, { combo_kit_id: objId }] }, activeOnlyPatch).catch(() => {}) : Promise.resolve(),
    PincodeDeliveryCost ? PincodeDeliveryCost.updateMany({ $or: [{ kit_id: objId }, { combo_kit_id: objId }] }, activeOnlyPatch).catch(() => {}) : Promise.resolve(),
    DistrictProductRule ? DistrictProductRule.updateMany({ $or: [{ kit_id: objId }, { combo_kit_id: objId }] }, activeOnlyPatch).catch(() => {}) : Promise.resolve(),
    KitClusterAuthorization ? KitClusterAuthorization.updateMany({ combo_kit_id: objId }, isDelete ? { $set: { deleted_at: now, is_authorized: false } } : { $set: { is_authorized: false } }).catch(() => {}) : Promise.resolve(),
    GovtTenderKit ? GovtTenderKit.updateMany({ $or: [{ combo_kit_id: objId }, { kit_id: objId }] }, activeOnlyPatch).catch(() => {}) : Promise.resolve(),
    TrialKitInventory ? TrialKitInventory.updateMany({ $or: [{ combo_kit_id: objId }, { kit_id: objId }] }, activeOnlyPatch).catch(() => {}) : Promise.resolve(),
  );

  if (isDelete) {
    tasks.push(
      ComboKitWeightMaster ? ComboKitWeightMaster.updateMany({ $or: [{ kit_id: objId }, { combo_kit_id: objId }] }, softDeleteOnlyPatch).catch(() => {}) : Promise.resolve(),
      FranchiseeKitTarget ? FranchiseeKitTarget.updateMany({ $or: [{ combo_kit_id: objId }, { kit_id: objId }] }, softDeleteOnlyPatch).catch(() => {}) : Promise.resolve(),
      CoreComboKitVariant ? CoreComboKitVariant.updateMany({ combo_kit_id: objId }, activeOnlyPatch).catch(() => {}) : Promise.resolve(),
      IndiaComboKitVariant ? IndiaComboKitVariant.updateMany({ combo_kit_id: objId }, activeOnlyPatch).catch(() => {}) : Promise.resolve(),
      OfferMaster ? OfferMaster.updateMany(
        { $or: [{ applicable_kits: objId }, { combo_kit_ids: objId }, { kit_ids: objId }] },
        { $pull: { applicable_kits: objId, combo_kit_ids: objId, kit_ids: objId } }
      ).catch(() => {}) : Promise.resolve(),
      ResellerPlan ? ResellerPlan.updateMany(
        { allowed_combo_kits: objId },
        { $pull: { allowed_combo_kits: objId } }
      ).catch(() => {}) : Promise.resolve()
    );
  }

  await Promise.allSettled(tasks);
  return { kit_id: String(objId), mode };
};

module.exports = {
  findCanonicalComboKit,
  getCanonicalComboKits,
  cascadeKitLifecycle,
};
