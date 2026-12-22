// Search Console returns 3-letter country codes (IND); the SEO panel stores 2-letter codes (IN).
const ISO3_TO_ISO2 = {
    IND: 'IN', ARE: 'AE', USA: 'US', GBR: 'GB', SAU: 'SA', QAT: 'QA', KWT: 'KW', OMN: 'OM', BHR: 'BH',
    NPL: 'NP', BGD: 'BD', LKA: 'LK', PAK: 'PK', BTN: 'BT', MDV: 'MV', AFG: 'AF', SGP: 'SG', MYS: 'MY',
    IDN: 'ID', THA: 'TH', VNM: 'VN', PHL: 'PH', CHN: 'CN', JPN: 'JP', KOR: 'KR', HKG: 'HK', AUS: 'AU',
    NZL: 'NZ', CAN: 'CA', MEX: 'MX', BRA: 'BR', ARG: 'AR', CHL: 'CL', COL: 'CO', PER: 'PE', DEU: 'DE',
    FRA: 'FR', ITA: 'IT', ESP: 'ES', PRT: 'PT', NLD: 'NL', BEL: 'BE', CHE: 'CH', AUT: 'AT', SWE: 'SE',
    NOR: 'NO', DNK: 'DK', FIN: 'FI', IRL: 'IE', POL: 'PL', CZE: 'CZ', RUS: 'RU', UKR: 'UA', TUR: 'TR',
    GRC: 'GR', ISR: 'IL', EGY: 'EG', JOR: 'JO', LBN: 'LB', IRN: 'IR', IRQ: 'IQ', ZAF: 'ZA', NGA: 'NG',
    KEN: 'KE', GHA: 'GH', ETH: 'ET', TZA: 'TZ', UGA: 'UG', MUS: 'MU', MAR: 'MA', DZA: 'DZ', TUN: 'TN',
};

function toIso2(code) {
    const c = String(code || '').trim().toUpperCase();
    if (c.length === 2) return c;
    return ISO3_TO_ISO2[c] || 'ZZ';
}

function stripWww(host = '') {
    return String(host).toLowerCase().replace(/^www\./, '');
}

/**
 * Makes GSC (full URL) and GA4 (host + path) rows land on the same key.
 * Result: https://host/path (no query, no hash, no www, no trailing slash except the root).
 */
function normalizePageUrl(input, fallbackHost = '') {
    try {
        const raw = String(input || '').trim();
        if (!raw) return null;
        const full = /^https?:\/\//i.test(raw)
            ? raw
            : `https://${fallbackHost}${raw.startsWith('/') ? '' : '/'}${raw}`;
        const u = new URL(full);
        const host = stripWww(u.hostname);
        let path = u.pathname.replace(/\/{2,}/g, '/');
        if (path.length > 1) path = path.replace(/\/+$/, '');
        return { host, path, url: `https://${host}${path}` };
    } catch {
        return null;
    }
}

function hostFromDomain(domain = '') {
    return stripWww(String(domain).replace(/^https?:\/\//i, '').replace(/\/.*$/, ''));
}

const INDIA_STATES = [
    'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar',
    'Chandigarh', 'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa',
    'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka',
    'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
    'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim',
    'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];

const STATE_ALIASES = {
    'nct of delhi': 'Delhi',
    'new delhi': 'Delhi',
    'orissa': 'Odisha',
    'pondicherry': 'Puducherry',
    'jammu & kashmir': 'Jammu and Kashmir',
    'jammu and kashmir': 'Jammu and Kashmir',
    'andaman & nicobar islands': 'Andaman and Nicobar Islands',
    'andaman and nicobar': 'Andaman and Nicobar Islands',
    'dadra and nagar haveli': 'Dadra and Nagar Haveli and Daman and Diu',
    'daman and diu': 'Dadra and Nagar Haveli and Daman and Diu',
    'dadra & nagar haveli and daman & diu': 'Dadra and Nagar Haveli and Daman and Diu',
    'telengana': 'Telangana',
    'chhatisgarh': 'Chhattisgarh',
    'uttaranchal': 'Uttarakhand',
};

const CANONICAL_STATE_MAP = new Map(INDIA_STATES.map((s) => [s.toLowerCase(), s]));

function normalizeIndiaStateName(raw = '') {
    const clean = String(raw || '').trim().replace(/\s+/g, ' ');
    if (!clean) return '(not set)';
    const lower = clean.toLowerCase();
    if (lower === '(not set)' || lower === 'not set' || lower === 'unknown') return '(not set)';
    if (STATE_ALIASES[lower]) return STATE_ALIASES[lower];
    if (CANONICAL_STATE_MAP.has(lower)) return CANONICAL_STATE_MAP.get(lower);
    return clean;
}

module.exports = {
    toIso2,
    normalizePageUrl,
    hostFromDomain,
    stripWww,
    INDIA_STATES,
    normalizeIndiaStateName,
};