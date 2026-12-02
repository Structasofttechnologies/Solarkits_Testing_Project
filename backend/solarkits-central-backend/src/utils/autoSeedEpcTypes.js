/**
 * autoSeedEpcTypes.js
 *
 * EPC classification types are managed dynamically from the Admin Panel.
 * Automatic seeding on startup or request is disabled.
 */

async function seedEpcTypesIfNeeded() {
  return Promise.resolve();
}

module.exports = {
  seedEpcTypesIfNeeded,
};
