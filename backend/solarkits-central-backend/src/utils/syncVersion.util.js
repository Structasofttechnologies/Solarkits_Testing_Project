/**
 * Lightweight in-memory version registry for event-driven frontend auto-refresh.
 * Frontends poll /api/india/v1/sync-version and ONLY refetch when a watched scope's version changes.
 */
const versions = {
  kits: 1,
  variants: 1,
  bos: 1,
  cluster_pricing: 1,
  coupons: 1,
  feature_flags: 1,
  campaigns: 1,
  orders: 1,
  clusters: 1,
  warehouses: 1,
  epcs: 1,
};

function bump(scope) {
  if (!scope) return;
  if (Array.isArray(scope)) {
    scope.forEach((s) => bump(s));
    return;
  }
  versions[scope] = (versions[scope] || 1) + 1;
}

function getSnapshot() {
  return { ...versions };
}

module.exports = {
  bump,
  getSnapshot,
};
