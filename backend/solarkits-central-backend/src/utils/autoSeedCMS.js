/**
 * autoSeedCMS.js
 *
 * Startup auto-seeding is disabled so production databases are not modified on boot.
 */

async function autoSeedCMS() {
  return Promise.resolve();
}

module.exports = autoSeedCMS;
