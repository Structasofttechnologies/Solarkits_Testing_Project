import React, { useState, useEffect } from 'react';
import { getCookieConsent, saveCookieConsent } from '../utils/cookieManager';
import {
  sendCookieConsentToBackend,
  fetchCookieConsentConfig,
  submitGoogleOneTapToken
} from '../utils/websiteTelemetry';

const FALLBACK_POLICY = {
  gate_enabled: true,
  require_accept_all_to_enter: false,
  badge_text: 'SOLARKITS PRIVACY & COOKIE GATE',
  title: 'Accept Cookies to Continue to SolarKits',
  description:
    'Please confirm your cookie preferences before exploring SolarKits Main Website, Store & Franchise Portal.',
  accept_button_label: 'Accept All & Enter Website',
  essential_button_label: 'Essential Cookies Only',
  customize_button_label: 'Customize Preferences',
  reopen_pill_label: 'Cookies',
  privacy_policy_url: '/privacy-policy',
  categories: [
    { key: 'necessary', label: 'Strictly Necessary', description: 'Session security & form integrity', locked: true, default_enabled: true },
    { key: 'analytics', label: 'Cross-Site Analytics & Session Continuity', description: 'Unified journey & account recognition', locked: false, default_enabled: true },
    { key: 'marketing', label: 'Campaign Attribution & Coupons', description: 'Signed voucher & offer continuity', locked: false, default_enabled: true }
  ]
};

export default function CookieConsentBanner({ privacyHref = '/privacy-policy' }) {
  const [consent, setConsent] = useState(() => getCookieConsent());
  const [policy, setPolicy] = useState(null);
  const [isOpen, setIsOpen] = useState(() => !getCookieConsent().hasSaved);
  const [showPrefs, setShowPrefs] = useState(false);
  const [analytics, setAnalytics] = useState(() => consent.analytics);
  const [marketing, setMarketing] = useState(() => consent.marketing);

  useEffect(() => {
    let active = true;
    fetchCookieConsentConfig().then((cfg) => {
      if (!active || !cfg) return;
      setPolicy(cfg);
      if (cfg.already_saved && cfg.visitor_consent) {
        const synced = saveCookieConsent({
          analytics: cfg.visitor_consent.analytics,
          marketing: cfg.visitor_consent.marketing,
          forceSyncFromServer: true
        });
        setConsent(synced);
        setAnalytics(synced.analytics);
        setMarketing(synced.marketing);
        setIsOpen(false);
        setShowPrefs(false);
        return;
      }
      if (!getCookieConsent().hasSaved) {
        const aDef = cfg.categories?.find((c) => c.key === 'analytics')?.default_enabled ?? true;
        const mDef = cfg.categories?.find((c) => c.key === 'marketing')?.default_enabled ?? true;
        setAnalytics(aDef);
        setMarketing(mDef);
        setIsOpen(cfg.gate_enabled !== false || !getCookieConsent().hasSaved);
      }
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const onUpdated = (e) => {
      if (e?.detail) {
        setConsent({ ...e.detail, hasSaved: true });
      }
    };
    window.addEventListener('sk-cookie-consent-updated', onUpdated);
    return () => window.removeEventListener('sk-cookie-consent-updated', onUpdated);
  }, []);

  const cfg = policy || FALLBACK_POLICY;
  const isGateModal = isOpen && cfg.gate_enabled !== false;

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    if (isGateModal) {
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = prevOverflow;
      };
    }
    return undefined;
  }, [isGateModal]);

  useEffect(() => {
    const clientId = cfg.google_one_tap_client_id;
    if (!clientId || !consent.hasSaved || !consent.analytics || typeof window === 'undefined') return;
    if (window.__skGoogleOneTapLoaded) return;
    window.__skGoogleOneTapLoaded = true;

    const initOneTap = () => {
      try {
        window.google?.accounts?.id?.initialize({
          client_id: clientId,
          callback: (resp) => {
            if (resp?.credential) submitGoogleOneTapToken(resp.credential);
          }
        });
        window.google?.accounts?.id?.prompt();
      } catch {
        // non-fatal
      }
    };

    if (window.google?.accounts?.id) {
      initOneTap();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = initOneTap;
    document.head.appendChild(script);
  }, [cfg.google_one_tap_client_id, consent.hasSaved, consent.analytics]);

  const persistChoice = (nextAnalytics, nextMarketing) => {
    const saved = saveCookieConsent({
      analytics: nextAnalytics,
      marketing: nextMarketing,
      forceSyncFromServer: true
    });
    setConsent(saved);
    setAnalytics(saved.analytics);
    setMarketing(saved.marketing);
    setIsOpen(false);
    setShowPrefs(false);
    sendCookieConsentToBackend(saved);
  };

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        title="Manage Cookie Preferences"
        className="fixed bottom-4 left-4 z-40 px-3 py-1.5 rounded-full bg-slate-900/90 hover:bg-slate-800 text-white text-[11px] font-semibold shadow-lg border border-white/15 backdrop-blur-xs flex items-center gap-1.5 cursor-pointer transition-all"
      >
        <span aria-hidden="true">🍪</span>
        <span>{cfg.reopen_pill_label || 'Cookies'}</span>
      </button>
    );
  }

  const bottomBannerCard = (
    <div
      role="dialog"
      aria-modal={isGateModal ? 'true' : 'false'}
      aria-label="SolarKits Cookie Preferences"
      className="w-full bg-white text-slate-800 border-t-4 border-[#1E3A8A] shadow-[0_-16px_50px_rgba(15,23,42,0.32)]"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-5 sm:py-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 lg:gap-8">
          <div className="flex items-start gap-3.5 max-w-4xl">
            <div
              className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#1E3A8A] to-blue-700 text-white text-xl flex items-center justify-center shrink-0 shadow-md"
              aria-hidden="true"
            >
              🍪
            </div>
            <div>
              <div className="inline-block text-[10px] font-extrabold tracking-widest uppercase text-amber-600 bg-amber-50 border border-amber-200/80 px-2 py-0.5 rounded-full mb-1">
                {cfg.badge_text}
              </div>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 leading-snug">
                {cfg.title}
              </h2>
              <p className="text-xs sm:text-[13px] text-slate-600 mt-1 leading-relaxed">
                {cfg.description}{' '}
                <a
                  href={cfg.privacy_policy_url || privacyHref}
                  target={String(cfg.privacy_policy_url || privacyHref).startsWith('http') ? '_blank' : undefined}
                  rel={String(cfg.privacy_policy_url || privacyHref).startsWith('http') ? 'noreferrer' : undefined}
                  className="text-blue-600 font-bold underline hover:text-blue-700"
                >
                  Privacy Policy
                </a>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowPrefs((p) => !p)}
              className="px-4 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer transition-colors"
            >
              {showPrefs ? 'Hide Options' : cfg.customize_button_label}
            </button>

            {!cfg.require_accept_all_to_enter && (
              <button
                type="button"
                onClick={() => persistChoice(false, false)}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer transition-colors"
              >
                {cfg.essential_button_label}
              </button>
            )}

            {showPrefs ? (
              <button
                type="button"
                onClick={() =>
                  persistChoice(
                    cfg.require_accept_all_to_enter ? true : analytics,
                    cfg.require_accept_all_to_enter ? true : marketing
                  )
                }
                className="px-6 py-2.5 rounded-xl bg-[#1E3A8A] hover:bg-blue-800 text-white text-xs sm:text-sm font-extrabold cursor-pointer shadow-lg shadow-blue-900/20 transition-all"
              >
                Save &amp; Enter Website
              </button>
            ) : (
              <button
                type="button"
                onClick={() => persistChoice(true, true)}
                className="px-6 py-2.5 rounded-xl bg-[#1E3A8A] hover:bg-blue-800 text-white text-xs sm:text-sm font-extrabold cursor-pointer shadow-lg shadow-blue-900/20 transition-all"
              >
                {cfg.accept_button_label}
              </button>
            )}

            {consent.hasSaved && (
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title="Close"
                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold flex items-center justify-center cursor-pointer"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {showPrefs && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-4 mt-4 border-t border-slate-200 text-xs">
            {(cfg.categories || FALLBACK_POLICY.categories).map((cat) => {
              const isLocked = cat.locked || cat.key === 'necessary';
              const checkedVal = cat.key === 'marketing' ? marketing : cat.key === 'analytics' ? analytics : true;
              const onToggle = (val) => {
                if (cat.key === 'analytics') setAnalytics(val);
                if (cat.key === 'marketing') setMarketing(val);
              };
              return (
                <label
                  key={cat.key}
                  className={`flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 ${isLocked ? '' : 'cursor-pointer hover:border-blue-300'}`}
                >
                  <div>
                    <div className="font-bold text-slate-900">{cat.label}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{cat.description}</div>
                  </div>
                  {isLocked ? (
                    <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 shrink-0">
                      Always On
                    </span>
                  ) : (
                    <input
                      type="checkbox"
                      checked={Boolean(checkedVal)}
                      onChange={(e) => onToggle(e.target.checked)}
                      className="w-4 h-4 accent-[#1E3A8A] shrink-0"
                    />
                  )}
                </label>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  if (isGateModal) {
    return (
      <div className="fixed inset-0 z-[9999] bg-slate-950/65 backdrop-blur-xs flex items-end justify-center">
        {bottomBannerCard}
      </div>
    );
  }

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50">
      {bottomBannerCard}
    </div>
  );
}
