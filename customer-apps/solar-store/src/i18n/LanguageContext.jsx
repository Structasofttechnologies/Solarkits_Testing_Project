import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useSelector } from 'react-redux';
import axiosInstance from '../utils/axiosInstance';
import {
  TRANSLATIONS,
  SUPPORTED_LANGUAGES,
  SUPPORTED_LANGUAGE_CODES,
  suggestLanguageForState,
  ensureLocaleLoaded,
  warmDefaultTourTranslations,
} from './translations';

const STORAGE_KEY = 'solarkits_epc_language';
const PICKER_SEEN_KEY = 'solarkits_epc_lang_picker_seen';

const LanguageContext = createContext({
  language: 'en',
  setLanguage: () => {},
  t: (key, fallback) => fallback || key,
  supportedLanguages: SUPPORTED_LANGUAGES,
  showFirstLoginPicker: false,
  setShowFirstLoginPicker: () => {},
  suggestedLanguage: 'en',
});

export function LanguageProvider({ children }) {
  const { user, isAuthenticated } = useSelector((state) => state.auth_slice || {});
  const selectedState = useSelector((state) => state.slice?.selectedState);

  const [language, setLanguageState] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && SUPPORTED_LANGUAGE_CODES.has(saved)) return saved;
    } catch {}
    return 'en';
  });

  // Bumped whenever a dynamically imported locale or tour bundle finishes loading
  const [, setDictVersion] = useState(0);
  const [showFirstLoginPicker, setShowFirstLoginPicker] = useState(false);

  const activeStateName = selectedState?.name || user?.state_name || '';
  const suggestedLanguage = suggestLanguageForState(activeStateName);

  // Lazy-load the active language bundle & tour strings without blocking initial paint
  useEffect(() => {
    let active = true;
    const loader = language === 'en' ? warmDefaultTourTranslations() : ensureLocaleLoaded(language);
    loader.then(() => {
      if (active) setDictVersion((v) => v + 1);
    });
    return () => {
      active = false;
    };
  }, [language]);

  // Sync from authenticated EPC account on login
  useEffect(() => {
    if (!isAuthenticated || !user) return;
    const accountLang = user?.preferred_language;
    if (accountLang && SUPPORTED_LANGUAGE_CODES.has(accountLang)) {
      ensureLocaleLoaded(accountLang).then(() => {
        setLanguageState(accountLang);
        setDictVersion((v) => v + 1);
      });
      try {
        localStorage.setItem(STORAGE_KEY, accountLang);
      } catch {}
      return;
    }
    // First-time login without saved preferred_language
    try {
      const userKey = `${PICKER_SEEN_KEY}_${user._id || user.id || 'epc'}`;
      if (!localStorage.getItem(userKey)) {
        setShowFirstLoginPicker(true);
      }
    } catch {}
  }, [isAuthenticated, user]);

  const setLanguage = useCallback(
    async (nextCode, { markSeen = true } = {}) => {
      const safeCode = SUPPORTED_LANGUAGE_CODES.has(nextCode) ? nextCode : 'en';
      await ensureLocaleLoaded(safeCode);
      setLanguageState(safeCode);
      setDictVersion((v) => v + 1);
      try {
        localStorage.setItem(STORAGE_KEY, safeCode);
        if (markSeen && user) {
          const userKey = `${PICKER_SEEN_KEY}_${user._id || user.id || 'epc'}`;
          localStorage.setItem(userKey, '1');
        }
      } catch {}

      if (isAuthenticated) {
        try {
          await axiosInstance.patch('/india/v1/shop/epc/language', { language: safeCode });
        } catch {}
      }
    },
    [isAuthenticated, user]
  );

  const t = useCallback(
    (key, varsOrFallback) => {
      const dict = TRANSLATIONS[language] || TRANSLATIONS.en;
      const fallback = typeof varsOrFallback === 'string' ? varsOrFallback : key;
      let str = dict[key] || TRANSLATIONS.en[key] || fallback;
      if (varsOrFallback && typeof varsOrFallback === 'object') {
        for (const [k, v] of Object.entries(varsOrFallback)) {
          str = str.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v ?? ''));
        }
      }
      return str;
    },
    [language]
  );

  return (
    <LanguageContext.Provider
      value={{
        language,
        setLanguage,
        t,
        supportedLanguages: SUPPORTED_LANGUAGES,
        showFirstLoginPicker,
        setShowFirstLoginPicker,
        suggestedLanguage,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
