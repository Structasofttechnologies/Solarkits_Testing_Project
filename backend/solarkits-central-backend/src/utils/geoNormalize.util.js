const GEO_ALIASES = {
  // District spelling / spacing aliases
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
  ananthapuramu: 'Anantapur',
  anantapur: 'Anantapur',
  baroda: 'Vadodara',
  broach: 'Bharuch',
  bengaluru: 'Bengaluru',
  bangalore: 'Bengaluru',
  gurgaon: 'Gurugram',
  gurugram: 'Gurugram',
  allahabad: 'Prayagraj',
  prayagraj: 'Prayagraj',
  faizabad: 'Ayodhya',
  ayodhya: 'Ayodhya',
  mysore: 'Mysuru',
  mysuru: 'Mysuru',
  belgaum: 'Belagavi',
  belagavi: 'Belagavi',
  gulbarga: 'Kalaburagi',
  kalaburagi: 'Kalaburagi',
  shimoga: 'Shivamogga',
  shivamogga: 'Shivamogga',
  trivandrum: 'Thiruvananthapuram',
  thiruvananthapuram: 'Thiruvananthapuram',
  cochin: 'Kochi',
  kochi: 'Kochi',
  calicut: 'Kozhikode',
  kozhikode: 'Kozhikode',
  pondicherry: 'Puducherry',
  puducherry: 'Puducherry',
  // State spelling / alias normalization
  maharastra: 'Maharashtra',
  maharashtra: 'Maharashtra',
  gujrat: 'Gujarat',
  gujarat: 'Gujarat',
  chattisgarh: 'Chhattisgarh',
  chhattisgarh: 'Chhattisgarh',
  orissa: 'Odisha',
  odisha: 'Odisha',
  uttaranchal: 'Uttarakhand',
  uttarakhand: 'Uttarakhand',
  nctofdelhi: 'Delhi',
  newdelhi: 'Delhi',
  delhi: 'Delhi',
  dadraandnagarhavelianddamandiu: 'Dadra And Nagar Haveli And Daman And Diu',
  dadranagarhavelidamandiu: 'Dadra And Nagar Haveli And Daman And Diu',
  jammuandkashmir: 'Jammu And Kashmir',
  andamanandnicobarislands: 'Andaman And Nicobar Islands',
};

/**
 * Normalize Country / State / District / Cluster display name to consistent Title Case.
 * Collapses whitespace, normalizes '&' to 'And', and resolves known spelling/spacing aliases.
 */
function normalizeGeoName(value) {
  if (typeof value !== 'string') return value;
  const cleaned = value
    .trim()
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\s+/g, ' ');
  if (!cleaned) return cleaned;

  const compactKey = cleaned.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (GEO_ALIASES[compactKey]) {
    return GEO_ALIASES[compactKey];
  }

  return cleaned.toLowerCase().replace(/\b([a-z])/g, (_, ch) => ch.toUpperCase());
}

/**
 * Canonical compact lowercase key (ignores spaces/hyphens/punctuation/aliases) for deduplication.
 */
function normalizeGeoKey(value) {
  const norm = normalizeGeoName(value);
  return typeof norm === 'string' ? norm.toLowerCase().replace(/[^a-z0-9]/g, '') : '';
}

/**
 * Validate a geographic entity name (Country / State / District).
 * Rejects empty, numeric-only, symbol-only, or abnormally short/long values.
 */
function validateGeoName(value, label = 'Name') {
  if (typeof value !== 'string' || !value.trim()) {
    return { valid: false, message: `${label} is required.` };
  }
  const normalized = normalizeGeoName(value);
  if (normalized.length < 2 || normalized.length > 100) {
    return { valid: false, message: `${label} "${normalized}" must be between 2 and 100 characters.` };
  }
  if (/^\d+$/.test(normalized)) {
    return { valid: false, message: `${label} "${normalized}" cannot be numeric only.` };
  }
  const letterCount = (normalized.match(/[a-zA-Z]/g) || []).length;
  if (letterCount < 2) {
    return { valid: false, message: `${label} "${normalized}" is not a valid name.` };
  }
  if (/[^a-zA-Z0-9\s\-'.,()&/]/.test(value)) {
    return { valid: false, message: `${label} "${normalized}" contains invalid characters.` };
  }
  return { valid: true, value: normalized, key: normalizeGeoKey(normalized) };
}

/**
 * Validate latitude & longitude values when provided.
 */
function validateCoordinates(lat, lng) {
  const parsedLat = lat === undefined || lat === null || lat === '' ? 0 : Number(lat);
  const parsedLng = lng === undefined || lng === null || lng === '' ? 0 : Number(lng);
  if (Number.isNaN(parsedLat) || parsedLat < -90 || parsedLat > 90) {
    return { valid: false, message: `Invalid latitude: ${lat}. Must be between -90 and 90.` };
  }
  if (Number.isNaN(parsedLng) || parsedLng < -180 || parsedLng > 180) {
    return { valid: false, message: `Invalid longitude: ${lng}. Must be between -180 and 180.` };
  }
  return { valid: true, lat: parsedLat, lng: parsedLng };
}

/**
 * Validate pincode format (6 digits for India; alphanumeric 3-10 chars otherwise).
 */
function validatePincode(pincode, iso2 = 'IN') {
  if (pincode === undefined || pincode === null || String(pincode).trim() === '') {
    return { valid: true, pincode: '' };
  }
  const clean = String(pincode).trim().replace(/\s+/g, '');
  if ((iso2 || '').toUpperCase() === 'IN') {
    if (!/^[1-9][0-9]{5}$/.test(clean)) {
      return { valid: false, message: `Invalid Indian pincode "${clean}". Must be 6 digits and cannot start with 0.` };
    }
  } else if (!/^[a-zA-Z0-9\-]{3,10}$/.test(clean)) {
    return { valid: false, message: `Invalid postal code "${clean}".` };
  }
  return { valid: true, pincode: clean };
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
  validateGeoName,
  validateCoordinates,
  validatePincode,
  attachGeoNameHooks,
};
