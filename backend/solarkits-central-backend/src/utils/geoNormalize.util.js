const GEO_ALIASES = {
  ahmadabad: 'Ahmedabad',
  ahmedabad: 'Ahmedabad',
  arvalli: 'Aravalli',
  aravalli: 'Aravalli',
  banaskantha: 'Banaskantha',
  sabarkantha: 'Sabarkantha',
  chhotaudaipur: 'Chhota Udaipur',
  chhotaudepur: 'Chhota Udaipur',
  devbhoomidwarka: 'Devbhumi Dwarka',
  devbhumidwarka: 'Devbhumi Dwarka',
  panchmahals: 'Panchmahals',
  panchmahal: 'Panchmahals',
  dohad: 'Dahod',
  dahod: 'Dahod',
  mahesana: 'Mehsana',
  mehsana: 'Mehsana',
};

/**
 * Normalize Country / State / District / Cluster display name to consistent Title Case.
 * Collapses whitespace and resolves known spelling/spacing aliases (e.g. Banas Kantha -> Banaskantha).
 */
function normalizeGeoName(value) {
  if (typeof value !== 'string') return value;
  const cleaned = value.trim().replace(/\s+/g, ' ');
  if (!cleaned) return cleaned;

  const compactKey = cleaned.toLowerCase().replace(/[\s\-_]+/g, '');
  if (GEO_ALIASES[compactKey]) {
    return GEO_ALIASES[compactKey];
  }

  return cleaned.toLowerCase().replace(/\b([a-z])/g, (_, ch) => ch.toUpperCase());
}

/**
 * Canonical compact lowercase key (ignores spaces/hyphens/aliases) for deduplication.
 */
function normalizeGeoKey(value) {
  const norm = normalizeGeoName(value);
  return typeof norm === 'string' ? norm.toLowerCase().replace(/[\s\-_]+/g, '') : '';
}

/**
 * Attach Mongoose pre-save and pre-findOneAndUpdate hooks to normalize geo name fields.
 */
function attachGeoNameHooks(schema, fields = ['name']) {
  schema.pre('save', function () {
    for (const f of fields) {
      if (Array.isArray(this[f])) {
        this[f] = this[f].map((item) => normalizeGeoName(item));
      } else if (typeof this[f] === 'string' && this[f]) {
        this[f] = normalizeGeoName(this[f]);
      }
    }
  });

  schema.pre('findOneAndUpdate', function () {
    const update = this.getUpdate() || {};
    const applyTo = (obj) => {
      if (!obj || typeof obj !== 'object') return;
      for (const f of fields) {
        if (Array.isArray(obj[f])) {
          obj[f] = obj[f].map((item) => normalizeGeoName(item));
        } else if (typeof obj[f] === 'string' && obj[f]) {
          obj[f] = normalizeGeoName(obj[f]);
        }
      }
    };
    applyTo(update);
    applyTo(update.$set);
  });
}

module.exports = {
  normalizeGeoName,
  normalizeGeoKey,
  attachGeoNameHooks,
};
