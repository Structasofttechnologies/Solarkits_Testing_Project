import React from 'react';

export const STATE_LANGUAGE_SUGGESTIONS = {
  Gujarat: 'gu',
  Maharashtra: 'mr',
  Goa: 'mr',
  'Tamil Nadu': 'ta',
  Puducherry: 'ta',
  Telangana: 'te',
  'Andhra Pradesh': 'te',
  Karnataka: 'kn',
  Kerala: 'ml',
  'West Bengal': 'bn',
  Punjab: 'pa',
  Rajasthan: 'hi',
  'Madhya Pradesh': 'hi',
  'Uttar Pradesh': 'hi',
  Delhi: 'hi',
  Haryana: 'hi',
  Bihar: 'hi',
  Jharkhand: 'hi',
  Chhattisgarh: 'hi',
  Uttarakhand: 'hi'
};

export const LANGUAGE_LABELS = {
  en_US: 'English (en_US)',
  en: 'English (en)',
  hi: 'Hindi (hi)',
  gu: 'Gujarati (gu)',
  mr: 'Marathi (mr)',
  ta: 'Tamil (ta)',
  te: 'Telugu (te)',
  kn: 'Kannada (kn)',
  ml: 'Malayalam (ml)',
  bn: 'Bengali (bn)',
  pa: 'Punjabi (pa)'
};

export default function WhatsAppRegionLanguagePanel({
  waLanguageMode = 'fixed',
  onChangeMode,
  stateLanguageMap = {},
  onChangeStateMap,
  targetStates = [],
  approvedLanguages = ['en_US'],
  defaultLanguage = 'en_US'
}) {
  const approvedSet = new Set(approvedLanguages.length > 0 ? approvedLanguages : [defaultLanguage]);
  const statesToShow = targetStates.length > 0
    ? targetStates
    : ['Gujarat', 'Maharashtra', 'Rajasthan', 'Madhya Pradesh', 'Uttar Pradesh', 'Tamil Nadu', 'Karnataka', 'Telangana'];

  const handleSuggestAll = () => {
    const next = { ...(stateLanguageMap || {}), __default__: defaultLanguage };
    for (const st of statesToShow) {
      const suggested = STATE_LANGUAGE_SUGGESTIONS[st] || defaultLanguage;
      next[st] = approvedSet.has(suggested) ? suggested : defaultLanguage;
    }
    onChangeStateMap(next);
  };

  const handleStateChange = (stateName, lang) => {
    onChangeStateMap({
      ...(stateLanguageMap || {}),
      [stateName]: lang
    });
  };

  return (
    <div className="p-3 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/20 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-bold text-indigo-900 dark:text-indigo-200">
          WhatsApp Language Mode (Suggest &amp; Choose)
        </span>
        <div className="flex items-center gap-1 bg-white dark:bg-slate-900 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={() => onChangeMode('fixed')}
            className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
              waLanguageMode !== 'region_mapped'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Single Fixed
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('region_mapped')}
            className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
              waLanguageMode === 'region_mapped'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Region / State-Wise
          </button>
        </div>
      </div>

      {waLanguageMode === 'region_mapped' && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-600 dark:text-slate-300">
              Approved languages on Meta for this template:{' '}
              <strong>{Array.from(approvedSet).join(', ')}</strong>
            </span>
            <button
              type="button"
              onClick={handleSuggestAll}
              className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer"
            >
              ✨ Suggest State Languages
            </button>
          </div>

          <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
            {statesToShow.map((st) => {
              const suggested = STATE_LANGUAGE_SUGGESTIONS[st] || defaultLanguage;
              const isSuggestedApproved = approvedSet.has(suggested);
              const selected = stateLanguageMap?.[st] || (isSuggestedApproved ? suggested : defaultLanguage);
              return (
                <div key={st} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                  <div>
                    <span className="font-semibold text-slate-800 dark:text-slate-100">{st}</span>
                    {!isSuggestedApproved && suggested !== defaultLanguage && (
                      <span className="ml-2 text-[10px] text-amber-600">
                        ({suggested} not approved yet → using {defaultLanguage})
                      </span>
                    )}
                  </div>
                  <select
                    value={selected}
                    onChange={(e) => handleStateChange(st, e.target.value)}
                    className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-semibold cursor-pointer"
                  >
                    {Array.from(approvedSet).map((code) => (
                      <option key={code} value={code}>
                        {LANGUAGE_LABELS[code] || code} ✅
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
