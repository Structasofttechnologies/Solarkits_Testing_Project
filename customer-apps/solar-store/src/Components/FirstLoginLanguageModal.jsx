import React, { useState, useEffect } from 'react';
import { FiGlobe, FiCheck, FiX } from 'react-icons/fi';
import { useLanguage } from '../i18n/LanguageContext';
import { emitModalOpened, emitModalClosed } from '../utils/overlayGuard';

export default function FirstLoginLanguageModal() {
  const {
    language,
    setLanguage,
    supportedLanguages,
    showFirstLoginPicker,
    setShowFirstLoginPicker,
    suggestedLanguage,
    t,
  } = useLanguage();

  const [picked, setPicked] = useState(suggestedLanguage || language || 'en');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (showFirstLoginPicker) {
      setPicked(suggestedLanguage || language || 'en');
      emitModalOpened('language_picker');
      return () => emitModalClosed('language_picker');
    }
    return undefined;
  }, [showFirstLoginPicker, suggestedLanguage, language]);

  if (!showFirstLoginPicker) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      await setLanguage(picked, { markSeen: true });
      setShowFirstLoginPicker(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('choose_language_title')}
      data-modal="true"
      data-language-modal="true"
      className="fixed inset-0 z-[1250] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
    >
      <div className="bg-surface border border-border rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-5 relative">
        <button
          type="button"
          onClick={() => {
            setLanguage('en', { markSeen: true });
            setShowFirstLoginPicker(false);
          }}
          className="absolute top-4 right-4 p-1.5 rounded-lg text-text-muted hover:bg-surface-hover cursor-pointer"
          aria-label="Close"
        >
          <FiX size={18} />
        </button>

        <div className="flex items-center gap-3 pr-6">
          <div className="w-11 h-11 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <FiGlobe size={22} />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-text-primary leading-snug">
              {t('choose_language_title')}
            </h2>
            <p className="text-xs text-text-secondary mt-0.5 leading-relaxed">
              {t('choose_language_subtitle')}
            </p>
          </div>
        </div>

        <div className="space-y-2">
          {supportedLanguages.map((lang) => {
            const isSelected = picked === lang.code;
            const isRecommended = suggestedLanguage === lang.code && lang.code !== 'en';
            return (
              <button
                key={lang.code}
                type="button"
                onClick={() => setPicked(lang.code)}
                className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl border text-left transition-all cursor-pointer ${
                  isSelected
                    ? 'border-primary bg-primary/10 ring-2 ring-primary/20'
                    : 'border-border bg-bg hover:bg-surface-hover'
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="w-8 h-8 rounded-xl bg-surface border border-border flex items-center justify-center text-xs font-black text-text-primary">
                    {lang.badge}
                  </span>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-text-primary">{lang.nativeName}</span>
                      <span className="text-xs text-text-muted">({lang.name})</span>
                    </div>
                    <div className="text-[11px] text-text-muted">{lang.regionHint}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {isRecommended && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                      {t('recommended_for_state')}
                    </span>
                  )}
                  {isSelected && (
                    <span className="w-5 h-5 rounded-full bg-primary text-white flex items-center justify-center">
                      <FiCheck size={12} />
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="w-full py-3 rounded-2xl bg-primary hover:opacity-90 text-white text-sm font-bold shadow-md transition cursor-pointer disabled:opacity-60"
        >
          {saving ? '...' : t('continue_with_language')}
        </button>
      </div>
    </div>
  );
}
