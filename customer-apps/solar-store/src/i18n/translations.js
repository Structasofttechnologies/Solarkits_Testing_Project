import en from './locales/en.js';

export const SUPPORTED_LANGUAGES = [
  { code: 'en', name: 'English', nativeName: 'English', badge: 'EN', regionHint: 'Pan-India Default' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', badge: 'HI', regionHint: 'North & Central India' },
  { code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી', badge: 'GU', regionHint: 'Gujarat' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी', badge: 'MR', regionHint: 'Maharashtra & Goa' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు', badge: 'TE', regionHint: 'Andhra Pradesh & Telangana' },
];

export const SUPPORTED_LANGUAGE_CODES = new Set(SUPPORTED_LANGUAGES.map((l) => l.code));

export function suggestLanguageForState(stateName) {
  const s = String(stateName || '').toLowerCase().trim();
  if (!s) return 'en';
  if (s.includes('gujarat')) return 'gu';
  if (s.includes('maharashtra') || s.includes('goa')) return 'mr';
  if (s.includes('andhra') || s.includes('telangana')) return 'te';
  if (
    s.includes('uttar pradesh') ||
    s.includes('madhya pradesh') ||
    s.includes('rajasthan') ||
    s.includes('bihar') ||
    s.includes('jharkhand') ||
    s.includes('chhattisgarh') ||
    s.includes('haryana') ||
    s.includes('delhi') ||
    s.includes('uttarakhand') ||
    s.includes('himachal')
  ) {
    return 'hi';
  }
  return 'en';
}

// Only English ships eagerly in the main entry chunk so Store & SignUp load fast on slow PCs.
export const TRANSLATIONS = {
  en: { ...en },
};

const localeLoaders = {
  hi: () => import('./locales/hi.js'),
  gu: () => import('./locales/gu.js'),
  mr: () => import('./locales/mr.js'),
  te: () => import('./locales/te.js'),
};

const loadedLocales = new Set(['en']);
const inflightLocales = new Map();
let tourTranslationsPromise = null;
let loadedTourTranslations = null;

function loadTourTranslations() {
  if (loadedTourTranslations) return Promise.resolve(loadedTourTranslations);
  if (!tourTranslationsPromise) {
    tourTranslationsPromise = import('./tourTranslations.js')
      .then((mod) => {
        loadedTourTranslations = mod.TOUR_TRANSLATIONS || {};
        for (const langCode of Object.keys(loadedTourTranslations)) {
          if (TRANSLATIONS[langCode]) {
            Object.assign(TRANSLATIONS[langCode], loadedTourTranslations[langCode]);
          }
        }
        return loadedTourTranslations;
      })
      .catch(() => ({}));
  }
  return tourTranslationsPromise;
}

export function ensureLocaleLoaded(code) {
  const safeCode = SUPPORTED_LANGUAGE_CODES.has(code) ? code : 'en';
  if (safeCode === 'en') {
    return loadTourTranslations().then(() => TRANSLATIONS.en);
  }
  if (loadedLocales.has(safeCode)) {
    return loadTourTranslations().then(() => TRANSLATIONS[safeCode]);
  }
  if (inflightLocales.has(safeCode)) {
    return inflightLocales.get(safeCode);
  }
  const loader = localeLoaders[safeCode];
  if (!loader) return Promise.resolve(TRANSLATIONS.en);

  const p = Promise.all([loader(), loadTourTranslations()])
    .then(([mod, tours]) => {
      const base = mod?.default || {};
      const tourDict = tours?.[safeCode] || {};
      TRANSLATIONS[safeCode] = { ...base, ...tourDict };
      loadedLocales.add(safeCode);
      inflightLocales.delete(safeCode);
      return TRANSLATIONS[safeCode];
    })
    .catch(() => {
      inflightLocales.delete(safeCode);
      return TRANSLATIONS.en;
    });

  inflightLocales.set(safeCode, p);
  return p;
}

// Non-blocking idle warm for English tour keys after initial paint
export function warmDefaultTourTranslations() {
  return loadTourTranslations();
}
