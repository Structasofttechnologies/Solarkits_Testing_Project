import en from './locales/en.js';
import hi from './locales/hi.js';
import gu from './locales/gu.js';
import mr from './locales/mr.js';
import te from './locales/te.js';
import { TOUR_TRANSLATIONS } from './tourTranslations';

export const SUPPORTED_LANGUAGES = [
  { code: 'en', name: 'English', nativeName: 'English', badge: 'EN', regionHint: 'Pan-India Default' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', badge: 'HI', regionHint: 'North & Central India' },
  { code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી', badge: 'GU', regionHint: 'Gujarat' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी', badge: 'MR', regionHint: 'Maharashtra & Goa' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు', badge: 'TE', regionHint: 'Andhra Pradesh & Telangana' },
];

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

export const TRANSLATIONS = {
  en,
  hi,
  gu,
  mr,
  te,
};

// Merge extended 5-language guided tour translations into each locale
for (const langCode of Object.keys(TOUR_TRANSLATIONS)) {
  if (TRANSLATIONS[langCode]) {
    Object.assign(TRANSLATIONS[langCode], TOUR_TRANSLATIONS[langCode]);
  }
}
