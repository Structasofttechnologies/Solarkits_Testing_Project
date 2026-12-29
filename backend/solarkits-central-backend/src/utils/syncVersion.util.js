const { EventEmitter } = require('events');

/**
 * Event-driven version registry & SSE broadcaster for instant component-level auto-refresh.
 * Frontends subscribe via /api/india/v1/sync-stream (SSE) and ONLY refetch when a watched scope bumps.
 */
const emitter = new EventEmitter();
emitter.setMaxListeners(0);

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
  suppliers: 1,
  epcs: 1,
  leads: 1,
  accounts: 1,
  quotes: 1,
  notifications: 1,
  kyc: 1,
  cart_leads: 1,
};

function bump(scope, meta = null) {
  if (!scope) return;
  const list = Array.isArray(scope) ? scope : [scope];
  const changed = [];
  for (const s of list) {
    if (!s) continue;
    versions[s] = (versions[s] || 1) + 1;
    changed.push(s);
  }
  if (changed.length > 0) {
    emitter.emit('bump', {
      scopes: changed,
      versions: { ...versions },
      meta,
      ts: Date.now(),
    });
  }
}

function getSnapshot() {
  return { ...versions };
}

function subscribe(listener) {
  emitter.on('bump', listener);
  return () => emitter.off('bump', listener);
}

module.exports = {
  bump,
  getSnapshot,
  subscribe,
};
