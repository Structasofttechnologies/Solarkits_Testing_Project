/**
 * Shared helpers for archiving, restoring, and excluding archived entities
 * across dashboards, analytics, maps, counts, and active directory queries.
 */

const NOT_ARCHIVED = { is_archived: { $ne: true } };
const ACTIVE_RECORD_FILTER = { is_archived: { $ne: true }, deleted_at: null };
const ACTIVE_CMS_FILTER = { is_archived: { $ne: true }, is_deleted: { $ne: true }, deleted_at: null };

/**
 * Returns ObjectIds of archived records for a Mongoose model so order/contribution
 * aggregations can exclude archived accounts without deleting historical records.
 */
async function getArchivedIds(Model) {
  if (!Model) return [];
  const docs = await Model.find({ is_archived: true }).select('_id').lean();
  return docs.map((d) => d._id);
}

/**
 * Builds the $set / $inc update object for archiving an entity.
 */
function buildArchiveUpdate({ actorId = null, actorType = 'cms_user', actorName = null, reason = null, hasIsActive = true, hasTokenVersion = false, statusField = null, inactiveStatus = 'inactive' } = {}) {
  const $set = {
    is_archived: true,
    archived_at: new Date(),
    archived_by: actorId,
    archived_by_type: actorType,
    archived_by_name: actorName || null,
    archive_reason: reason ? String(reason).trim() : null,
  };
  if (hasIsActive) {
    $set.is_active = false;
  }
  if (statusField && inactiveStatus) {
    $set[statusField] = inactiveStatus;
  }
  const update = { $set };
  if (hasTokenVersion) {
    update.$inc = { token_version: 1 };
  }
  return update;
}

/**
 * Builds the $set update object for restoring an archived entity.
 */
function buildRestoreUpdate({ hasIsActive = true, statusField = null, activeStatus = 'active' } = {}) {
  const $set = {
    is_archived: false,
    archived_at: null,
    archived_by: null,
    archived_by_type: null,
    archived_by_name: null,
    archive_reason: null,
  };
  if (hasIsActive) {
    $set.is_active = true;
  }
  if (statusField && activeStatus) {
    $set[statusField] = activeStatus;
  }
  return { $set };
}

module.exports = {
  NOT_ARCHIVED,
  ACTIVE_RECORD_FILTER,
  ACTIVE_CMS_FILTER,
  getArchivedIds,
  buildArchiveUpdate,
  buildRestoreUpdate,
};
