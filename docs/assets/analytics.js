/**
 * Shared analytics, Google Consent Mode v2, opt-in consent banner, conversion beacon,
 * and attribution module for yearly.click public web pages (GitHub Pages static site under docs/).
 *
 * Zero external runtime dependencies. Never runs inside the Chrome Extension or
 * Google Workspace Add-on, and never collects or stores PII or Google Calendar data.
 */
(function (window, document) {
  'use strict';

  if (window.YearlyAnalytics && window.YearlyAnalytics._initialized) {
    return;
  }

  var GOOGLE_ADS_ID = 'AW-18531225974';
  var GOOGLE_ADS_CONVERSION_SEND_TO = 'AW-18531225974/JaYtCLP6lKYdEPaisIRF';
  var GOOGLE_ADS_CONVERSION_CURRENCY = 'USD';
  var GOOGLE_ADS_CONVERSION_VALUES = {
    chrome_web_store: 2.0,
    workspace_marketplace: 1.0,
  };
  var GA4_MEASUREMENT_ID = 'G-2KK154DBE3';

  var CONSENT_STORAGE_KEY = 'yearly_consent_choice';
  // EEA (27 EU member states + IS, LI, NO) + United Kingdom (GB) + Switzerland (CH)
  var CONSENT_REQUIRED_REGIONS = [
    'AT',
    'BE',
    'BG',
    'CH',
    'CY',
    'CZ',
    'DE',
    'DK',
    'EE',
    'ES',
    'FI',
    'FR',
    'GB',
    'GR',
    'HR',
    'HU',
    'IE',
    'IS',
    'IT',
    'LI',
    'LT',
    'LU',
    'LV',
    'MT',
    'NL',
    'NO',
    'PL',
    'PT',
    'RO',
    'SE',
    'SI',
    'SK',
  ];
  var ATTRIBUTION_STORAGE_KEY = 'yearly_attribution_params';
  var ATTRIBUTION_KEYS = [
    'gclid',
    'wbraid',
    'gbraid',
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_term',
    'utm_content',
  ];
  var UTM_KEYS = [
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_term',
    'utm_content',
  ];

  var pageContext = {};
  var memoryAttribution = {};
  var memoryConsent = null;

  function hasValidGa4Id() {
    return typeof GA4_MEASUREMENT_ID === 'string' && /^G-[A-Z0-9]+$/i.test(GA4_MEASUREMENT_ID.trim());
  }

  function normalizeConsentChoice(value) {
    if (value === 'granted' || value === 'denied') {
      return value;
    }
    return null;
  }

  function readStoredConsent() {
    try {
      if (window.localStorage && typeof window.localStorage.getItem === 'function') {
        var raw = window.localStorage.getItem(CONSENT_STORAGE_KEY);
        var normalized = normalizeConsentChoice(raw);
        if (normalized) {
          memoryConsent = normalized;
          return normalized;
        }
      }
    } catch (_err) {
      // localStorage may be unavailable in restricted contexts; use in-memory fallback.
    }
    return memoryConsent;
  }

  function writeStoredConsent(choice) {
    var normalized = normalizeConsentChoice(choice);
    if (!normalized) {
      return;
    }
    memoryConsent = normalized;
    try {
      if (window.localStorage && typeof window.localStorage.setItem === 'function') {
        window.localStorage.setItem(CONSENT_STORAGE_KEY, normalized);
      }
    } catch (_err) {
      // localStorage may be unavailable in restricted contexts; in-memory fallback retained.
    }
  }

  function buildConsentSignals(state) {
    var val = state === 'granted' ? 'granted' : 'denied';
    return {
      ad_storage: val,
      ad_user_data: val,
      ad_personalization: 'denied',
      analytics_storage: val,
    };
  }

  // ---------------------------------------------------------------------------
  // 1. Google Consent Mode v2 defaults + gtag.js bootstrap
  // ---------------------------------------------------------------------------
  window.dataLayer = window.dataLayer || [];
  function gtag() {
    window.dataLayer.push(arguments);
  }
  if (typeof window.gtag !== 'function') {
    window.gtag = gtag;
  }

  if (!window.__yearlyConsentBootstrapped) {
    // Must execute BEFORE loading gtag.js and before gtag('js', ...) / gtag('config', ...)
    // 1) Strict opt-in default for EEA, UK (GB), and Switzerland (CH)
    gtag('consent', 'default', {
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied',
      region: CONSENT_REQUIRED_REGIONS.slice(),
      wait_for_update: 500,
    });
    // 2) Global default (non-EEA/UK/CH): aggregate analytics and ad conversion measurement enabled with one-click opt-out; ad_personalization stays denied
    gtag('consent', 'default', {
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'denied',
      analytics_storage: 'granted',
    });
    gtag('set', 'url_passthrough', true);

    var savedConsent = readStoredConsent();
    if (savedConsent) {
      gtag('consent', 'update', buildConsentSignals(savedConsent));
    }
    window.__yearlyConsentBootstrapped = true;
  } else {
    // Hydrate in-memory consent state when the inline <head> bootstrap already queued consent commands.
    readStoredConsent();
  }

  function loadGtagScript() {
    var primaryId = hasValidGa4Id() ? GA4_MEASUREMENT_ID.trim() : GOOGLE_ADS_ID;
    var existing = document.querySelector('script[src*="googletagmanager.com/gtag/js"]');
    if (existing) {
      return;
    }
    var script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(primaryId);
    var head = document.head || document.getElementsByTagName('head')[0] || document.documentElement;
    if (head) {
      head.appendChild(script);
    }
  }

  gtag('js', new Date());
  gtag('config', GOOGLE_ADS_ID);
  if (hasValidGa4Id()) {
    gtag('config', GA4_MEASUREMENT_ID.trim());
  }

  // ---------------------------------------------------------------------------
  // 1b. Consent Banner & Preference Toggle (dependency-free, zero CLS)
  // Unified overlay stacking scale across yearly.click:
  //   Sticky header (40-50) < Confetti (100) < Consent banner (200)
  //   < Modal dialogs (300) < Transient toasts (400) < Skip link (1000).
  // ---------------------------------------------------------------------------
  var bannerEl = null;
  var declineBtnEl = null;
  var toggleWrapEl = null;
  var toggleEl = null;
  var toggleDotEl = null;
  var toggleLabelEl = null;
  var toastEl = null;
  var toastTimer = null;
  var toggleInFooter = false;
  var bannerOpenedByUser = false;
  var consentKeydownBound = false;

  // Explicit IANA timezone allowlist for EEA (27 EU + IS, LI, NO), UK (GB), and Switzerland (CH),
  // including Cyprus (Asia/Nicosia) and EU outermost/overseas territories, while excluding non-EEA
  // European zones such as Europe/Moscow, Europe/Istanbul, and Europe/Kyiv.
  var EEA_UK_CH_TIMEZONES = {
    'Africa/Ceuta': true,
    'America/Cayenne': true,
    'America/Guadeloupe': true,
    'America/Marigot': true,
    'America/Martinique': true,
    'Arctic/Longyearbyen': true,
    'Asia/Nicosia': true,
    'Atlantic/Azores': true,
    'Atlantic/Canary': true,
    'Atlantic/Faeroe': true,
    'Atlantic/Faroe': true,
    'Atlantic/Jan_Mayen': true,
    'Atlantic/Madeira': true,
    'Atlantic/Reykjavik': true,
    'Europe/Amsterdam': true,
    'Europe/Athens': true,
    'Europe/Belfast': true,
    'Europe/Berlin': true,
    'Europe/Bratislava': true,
    'Europe/Brussels': true,
    'Europe/Bucharest': true,
    'Europe/Budapest': true,
    'Europe/Busingen': true,
    'Europe/Copenhagen': true,
    'Europe/Dublin': true,
    'Europe/Gibraltar': true,
    'Europe/Guernsey': true,
    'Europe/Helsinki': true,
    'Europe/Isle_of_Man': true,
    'Europe/Jersey': true,
    'Europe/Lisbon': true,
    'Europe/Ljubljana': true,
    'Europe/London': true,
    'Europe/Luxembourg': true,
    'Europe/Madrid': true,
    'Europe/Malta': true,
    'Europe/Mariehamn': true,
    'Europe/Nicosia': true,
    'Europe/Oslo': true,
    'Europe/Paris': true,
    'Europe/Prague': true,
    'Europe/Riga': true,
    'Europe/Rome': true,
    'Europe/San_Marino': true,
    'Europe/Sofia': true,
    'Europe/Stockholm': true,
    'Europe/Tallinn': true,
    'Europe/Vaduz': true,
    'Europe/Vatican': true,
    'Europe/Vienna': true,
    'Europe/Vilnius': true,
    'Europe/Warsaw': true,
    'Europe/Zagreb': true,
    'Europe/Zurich': true,
    'Indian/Mayotte': true,
    'Indian/Reunion': true,
  };

  function getPrivacyHref() {
    try {
      if (window.location && window.location.protocol === 'file:') {
        return 'privacy.html';
      }
    } catch (_err) {
      // ignore
    }
    return '/privacy.html';
  }

  function isEeaUkChTimezone() {
    try {
      if (
        typeof Intl !== 'undefined' &&
        Intl.DateTimeFormat &&
        typeof Intl.DateTimeFormat === 'function'
      ) {
        var tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (typeof tz === 'string' && tz) {
          return Object.prototype.hasOwnProperty.call(EEA_UK_CH_TIMEZONES, tz);
        }
      }
    } catch (_err) {
      // Fall back to non-EEA when Intl is unavailable.
    }
    return false;
  }

  function isConsentCurrentlyActive() {
    var current = readStoredConsent();
    if (current) {
      return current === 'granted';
    }
    return !isEeaUkChTimezone();
  }

  function showConsentToast(choice) {
    if (!toastEl) {
      if (document && document.getElementById) {
        toastEl = document.getElementById('yearly-consent-toast');
      }
    }
    if (!toastEl) {
      return;
    }
    toastEl.textContent =
      choice === 'granted'
        ? 'Analytics & Ads enabled (ad personalization stays off).'
        : 'Analytics & Ads turned off.';
    toastEl.style.display = 'block';
    if (toastTimer !== null && typeof window.clearTimeout === 'function') {
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (typeof window.setTimeout === 'function') {
      toastTimer = window.setTimeout(function () {
        if (toastEl) {
          toastEl.style.display = 'none';
        }
        toastTimer = null;
      }, 3500);
    }
  }

  function updateConsentUi() {
    var current = readStoredConsent();
    var isEea = isEeaUkChTimezone();
    var shouldShowBanner = !current && isEea;
    if (bannerEl) {
      bannerEl.style.display = shouldShowBanner ? 'block' : 'none';
    }
    if (toggleWrapEl) {
      toggleWrapEl.style.display = shouldShowBanner ? 'none' : 'flex';
    }
    if (toggleEl) {
      toggleEl.style.display = shouldShowBanner ? 'none' : 'inline-flex';
      var isOn = current ? current === 'granted' : !isEea;
      var statusLabel = isOn ? 'Analytics & Ads: On' : 'Analytics & Ads: Off';
      if (toggleLabelEl) {
        toggleLabelEl.textContent = statusLabel;
      } else {
        toggleEl.textContent = statusLabel;
      }
      if (toggleDotEl) {
        toggleDotEl.style.background = isOn ? '#10b981' : '#94a3b8';
      }
      if (toggleInFooter) {
        toggleEl.style.borderColor = isOn ? '#059669' : '#475569';
        toggleEl.style.background = isOn ? 'rgba(6,78,59,0.45)' : 'rgba(30,41,59,0.9)';
        toggleEl.style.color = isOn ? '#d1fae5' : '#e2e8f0';
      } else {
        toggleEl.style.borderColor = isOn ? '#6ee7b7' : '#cbd5e1';
        toggleEl.style.background = isOn ? 'rgba(236,253,245,0.96)' : '#f8fafc';
        toggleEl.style.color = isOn ? '#065f46' : '#1e293b';
      }
      toggleEl.setAttribute('aria-pressed', isOn ? 'true' : 'false');
      toggleEl.setAttribute('data-consent-state', current || 'default');
      toggleEl.setAttribute(
        'aria-label',
        statusLabel +
          (isOn
            ? ' — Click to turn off analytics and ad measurement'
            : ' — Click to turn on analytics and ad measurement')
      );
    }
  }

  function focusElementSafely(el) {
    if (el && typeof el.focus === 'function') {
      try {
        el.focus();
      } catch (_err) {
        // Ignore focus errors in restricted environments.
      }
    }
  }

  function closeConsentBanner() {
    var shouldRestoreFocus = bannerOpenedByUser;
    bannerOpenedByUser = false;
    updateConsentUi();
    if (shouldRestoreFocus && toggleEl && toggleEl.style.display !== 'none') {
      focusElementSafely(toggleEl);
    }
  }

  function handleConsentKeydown(event) {
    if (!event || !bannerOpenedByUser || !bannerEl || bannerEl.style.display === 'none') {
      return;
    }
    var key = event.key || '';
    if (key === 'Escape' || key === 'Esc' || event.keyCode === 27) {
      if (typeof event.preventDefault === 'function') {
        event.preventDefault();
      }
      closeConsentBanner();
    }
  }

  function setConsent(choice) {
    var normalized = normalizeConsentChoice(choice);
    if (!normalized) {
      return null;
    }
    var shouldRestoreFocus = bannerOpenedByUser;
    bannerOpenedByUser = false;
    writeStoredConsent(normalized);
    gtag('consent', 'update', buildConsentSignals(normalized));
    updateConsentUi();
    if (shouldRestoreFocus && toggleEl && toggleEl.style.display !== 'none') {
      focusElementSafely(toggleEl);
    }
    return normalized;
  }

  function openConsentBanner() {
    if (!bannerEl) {
      mountConsentUi();
    }
    bannerOpenedByUser = true;
    if (bannerEl) {
      bannerEl.style.display = 'block';
    }
    if (toggleWrapEl) {
      toggleWrapEl.style.display = 'none';
    }
    if (toggleEl) {
      toggleEl.style.display = 'none';
    }
    if (declineBtnEl && typeof declineBtnEl.focus === 'function') {
      focusElementSafely(declineBtnEl);
    } else if (bannerEl) {
      focusElementSafely(bannerEl);
    }
  }

  function mountConsentUi() {
    if (
      !document ||
      !document.body ||
      typeof document.body.appendChild !== 'function' ||
      typeof document.createElement !== 'function'
    ) {
      return;
    }
    if (document.getElementById && document.getElementById('yearly-consent-banner')) {
      bannerEl = document.getElementById('yearly-consent-banner');
      declineBtnEl = document.getElementById('yearly-consent-decline');
      toggleWrapEl = document.getElementById('yearly-consent-footer-slot');
      toggleEl = document.getElementById('yearly-consent-toggle');
      toastEl = document.getElementById('yearly-consent-toast');
      updateConsentUi();
      return;
    }

    var banner = document.createElement('aside');
    banner.id = 'yearly-consent-banner';
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', 'Cookie and analytics preferences');
    banner.setAttribute('tabindex', '-1');
    banner.style.cssText = [
      'position:fixed',
      'left:0',
      'right:0',
      'bottom:0',
      'z-index:200',
      'box-sizing:border-box',
      'background:#ffffff',
      'color:#0f172a',
      'border-top:1px solid #e2e8f0',
      'padding:10px 16px calc(12px + env(safe-area-inset-bottom, 0px))',
      'box-shadow:0 -4px 20px rgba(15,23,42,0.08)',
      'font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif',
      'font-size:13px',
      'line-height:1.35',
    ].join(';');

    var row = document.createElement('div');
    row.className = 'yearly-consent-inner';
    row.style.cssText =
      'display:flex;flex-direction:column;gap:12px;max-width:1152px;margin:0 auto;';

    var textWrap = document.createElement('p');
    textWrap.className = 'yearly-consent-copy';
    textWrap.style.cssText = 'margin:0;color:#334155;font-size:13px;line-height:1.35;';
    textWrap.appendChild(
      document.createTextNode(
        'Allow optional site analytics? Your Google Calendar data is never tracked. ',
      ),
    );

    var policyLink = document.createElement('a');
    policyLink.className = 'yearly-consent-policy';
    policyLink.href = getPrivacyHref();
    policyLink.textContent = 'Privacy Policy';
    policyLink.style.cssText = [
      'display:inline-flex',
      'align-items:center',
      'min-height:44px',
      'padding:0 4px',
      'margin:-13px -4px -10px 0',
      'color:#e11d48',
      'font-weight:600',
      'text-decoration:underline',
      'text-underline-offset:2px',
    ].join(';');
    textWrap.appendChild(policyLink);

    var actions = document.createElement('div');
    actions.className = 'yearly-consent-actions';
    actions.style.cssText =
      'display:grid;grid-template-columns:1fr 1fr;gap:10px;width:100%;flex-shrink:0;';

    var declineBtn = document.createElement('button');
    declineBtn.type = 'button';
    declineBtn.id = 'yearly-consent-decline';
    declineBtn.textContent = 'Decline';
    declineBtn.style.cssText = [
      'appearance:none',
      'box-sizing:border-box',
      'display:inline-flex',
      'align-items:center',
      'justify-content:center',
      'width:100%',
      'min-height:44px',
      'padding:10px 18px',
      'border:1px solid #cbd5e1',
      'background:#ffffff',
      'color:#1e293b',
      'font-family:inherit',
      'font-size:14px',
      'font-weight:700',
      'line-height:1.2',
      'border-radius:9999px',
      'cursor:pointer',
      'transition:background-color 150ms ease,border-color 150ms ease',
    ].join(';');
    declineBtn.addEventListener('click', function () {
      setConsent('denied');
    });

    var acceptBtn = document.createElement('button');
    acceptBtn.type = 'button';
    acceptBtn.id = 'yearly-consent-accept';
    acceptBtn.textContent = 'Accept';
    acceptBtn.style.cssText = [
      'appearance:none',
      'box-sizing:border-box',
      'display:inline-flex',
      'align-items:center',
      'justify-content:center',
      'width:100%',
      'min-height:44px',
      'padding:10px 18px',
      'border:1px solid #e11d48',
      'background:#e11d48',
      'color:#ffffff',
      'font-family:inherit',
      'font-size:14px',
      'font-weight:700',
      'line-height:1.2',
      'border-radius:9999px',
      'cursor:pointer',
      'transition:background-color 150ms ease,border-color 150ms ease',
    ].join(';');
    acceptBtn.addEventListener('click', function () {
      setConsent('granted');
    });

    actions.appendChild(declineBtn);
    actions.appendChild(acceptBtn);
    row.appendChild(textWrap);
    row.appendChild(actions);
    banner.appendChild(row);

    var footerEl =
      typeof document.querySelector === 'function' ? document.querySelector('footer') : null;
    var hasFooter = Boolean(footerEl && typeof footerEl.appendChild === 'function');

    var toggleWrap = document.createElement('div');
    toggleWrap.id = 'yearly-consent-footer-slot';
    toggleWrap.style.cssText = hasFooter
      ? 'margin-top:12px;display:none;align-items:center;flex-wrap:wrap;gap:8px;'
      : 'margin:16px auto;padding:0 16px;display:none;align-items:center;justify-content:center;flex-wrap:wrap;gap:8px;';

    var consentStyles =
      '#yearly-consent-banner:focus{outline:none;}' +
      '#yearly-consent-decline:hover{background:#f8fafc !important;border-color:#94a3b8 !important;}' +
      '#yearly-consent-accept:hover{background:#be123c !important;border-color:#be123c !important;}' +
      '#yearly-consent-banner .yearly-consent-policy:hover{color:#be123c !important;}' +
      '#yearly-consent-decline:focus-visible,#yearly-consent-accept:focus-visible,#yearly-consent-banner .yearly-consent-policy:focus-visible{outline:2px solid #e11d48;outline-offset:2px;}' +
      '@media (min-width:640px){' +
      '#yearly-consent-banner{padding:12px 24px !important;}' +
      '#yearly-consent-banner .yearly-consent-inner{flex-direction:row !important;align-items:center !important;justify-content:space-between !important;gap:20px !important;}' +
      '#yearly-consent-banner .yearly-consent-copy{flex:1 1 auto !important;font-size:14px !important;line-height:1.4 !important;}' +
      '#yearly-consent-banner .yearly-consent-policy{margin:0 0 0 4px !important;}' +
      '#yearly-consent-banner .yearly-consent-actions{display:flex !important;align-items:center !important;width:auto !important;gap:12px !important;}' +
      '#yearly-consent-decline,#yearly-consent-accept{width:auto !important;min-width:108px !important;padding:10px 22px !important;}' +
      '}';

    var toggleStyle = document.createElement('style');
    toggleStyle.textContent =
      consentStyles +
      (hasFooter
        ? '#yearly-consent-toggle:hover{background:#334155 !important;color:#ffffff !important;border-color:#64748b !important;}' +
          '#yearly-consent-toggle:focus-visible{outline:2px solid #fb7185;outline-offset:2px;box-shadow:0 0 0 2px #0f172a,0 0 0 5px #fb7185;}'
        : '#yearly-consent-toggle:hover{background:#e2e8f0 !important;color:#0f172a !important;border-color:#94a3b8 !important;}' +
          '#yearly-consent-toggle:focus-visible{outline:2px solid #e11d48;outline-offset:2px;box-shadow:0 0 0 2px #ffffff,0 0 0 5px #e11d48;}');

    var toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.id = 'yearly-consent-toggle';
    toggle.style.cssText = (
      hasFooter
        ? [
            'position:static',
            'box-sizing:border-box',
            'display:none',
            'align-items:center',
            'gap:8px',
            'min-height:44px',
            'appearance:none',
            'border:1px solid #475569',
            'background:rgba(30,41,59,0.9)',
            'color:#e2e8f0',
            'font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif',
            'font-size:13px',
            'font-weight:600',
            'line-height:1.25',
            'padding:10px 16px',
            'border-radius:9999px',
            'cursor:pointer',
            'transition:background-color 150ms ease,color 150ms ease,border-color 150ms ease',
          ]
        : [
            'position:static',
            'box-sizing:border-box',
            'display:none',
            'align-items:center',
            'gap:8px',
            'min-height:44px',
            'appearance:none',
            'border:1px solid #cbd5e1',
            'background:#f8fafc',
            'color:#1e293b',
            'font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif',
            'font-size:13px',
            'font-weight:600',
            'line-height:1.25',
            'padding:10px 16px',
            'border-radius:9999px',
            'cursor:pointer',
            'transition:background-color 150ms ease,color 150ms ease,border-color 150ms ease',
          ]
    ).join(';');

    var toggleDot = document.createElement('span');
    toggleDot.setAttribute('aria-hidden', 'true');
    toggleDot.style.cssText =
      'display:inline-block;width:7px;height:7px;border-radius:9999px;background:#94a3b8;flex-shrink:0;';
    var toggleLabel = document.createElement('span');
    toggle.appendChild(toggleDot);
    toggle.appendChild(toggleLabel);

    toggle.addEventListener('click', function () {
      var nextChoice = isConsentCurrentlyActive() ? 'denied' : 'granted';
      setConsent(nextChoice);
      showConsentToast(nextChoice);
    });

    var toast = document.createElement('div');
    toast.id = 'yearly-consent-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.setAttribute('aria-atomic', 'true');
    toast.style.cssText = [
      'position:fixed',
      'left:50%',
      'bottom:calc(16px + env(safe-area-inset-bottom, 0px))',
      'transform:translateX(-50%)',
      'z-index:400',
      'display:none',
      'pointer-events:none',
      'box-sizing:border-box',
      'max-width:calc(100vw - 32px)',
      'padding:10px 16px',
      'border-radius:9999px',
      'background:#0f172a',
      'color:#f8fafc',
      'border:1px solid #334155',
      'box-shadow:0 8px 24px rgba(15,23,42,0.22)',
      'font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif',
      'font-size:13px',
      'font-weight:600',
      'line-height:1.35',
      'text-align:center',
    ].join(';');

    if (!consentKeydownBound && typeof document.addEventListener === 'function') {
      document.addEventListener('keydown', handleConsentKeydown);
      consentKeydownBound = true;
    }

    toggleWrap.appendChild(toggleStyle);
    toggleWrap.appendChild(toggle);
    document.body.appendChild(banner);
    document.body.appendChild(toast);
    if (hasFooter) {
      var footerContainer =
        footerEl.firstElementChild && typeof footerEl.firstElementChild.appendChild === 'function'
          ? footerEl.firstElementChild
          : footerEl;
      footerContainer.appendChild(toggleWrap);
    } else {
      document.body.appendChild(toggleWrap);
    }
    bannerEl = banner;
    declineBtnEl = declineBtn;
    toggleWrapEl = toggleWrap;
    toggleEl = toggle;
    toggleDotEl = toggleDot;
    toggleLabelEl = toggleLabel;
    toastEl = toast;
    toggleInFooter = hasFooter;
    updateConsentUi();
  }

  // ---------------------------------------------------------------------------
  // 2. Attribution capture (gclid/wbraid/gbraid + UTM params in sessionStorage)
  // ---------------------------------------------------------------------------
  function sanitizeParamValue(value) {
    if (typeof value !== 'string') {
      return '';
    }
    var trimmed = value.trim();
    if (!trimmed || trimmed.length > 200) {
      return trimmed.slice(0, 200);
    }
    return trimmed;
  }

  function readStoredAttribution() {
    var stored = {};
    try {
      var raw = window.sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          for (var i = 0; i < ATTRIBUTION_KEYS.length; i++) {
            var key = ATTRIBUTION_KEYS[i];
            var val = sanitizeParamValue(parsed[key]);
            if (val) {
              stored[key] = val;
            }
          }
        }
      }
    } catch (_err) {
      for (var k in memoryAttribution) {
        if (Object.prototype.hasOwnProperty.call(memoryAttribution, k)) {
          stored[k] = memoryAttribution[k];
        }
      }
    }
    return stored;
  }

  function writeStoredAttribution(params) {
    memoryAttribution = {};
    for (var i = 0; i < ATTRIBUTION_KEYS.length; i++) {
      var key = ATTRIBUTION_KEYS[i];
      if (params[key]) {
        memoryAttribution[key] = params[key];
      }
    }
    try {
      if (Object.keys(memoryAttribution).length > 0) {
        window.sessionStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(memoryAttribution));
      }
    } catch (_err) {
      // sessionStorage may be unavailable in restricted contexts; in-memory fallback retained.
    }
  }

  function captureInboundAttribution() {
    var current = readStoredAttribution();
    var hasUpdates = false;
    try {
      var searchParams = new URLSearchParams(window.location.search || '');
      for (var i = 0; i < ATTRIBUTION_KEYS.length; i++) {
        var key = ATTRIBUTION_KEYS[i];
        var val = sanitizeParamValue(searchParams.get(key) || '');
        if (val) {
          current[key] = val;
          hasUpdates = true;
        }
      }
    } catch (_err) {
      // Ignore malformed query strings
    }

    if (hasUpdates) {
      writeStoredAttribution(current);
    } else {
      memoryAttribution = current;
    }
    return current;
  }

  function getAttributionParams() {
    var stored = readStoredAttribution();
    var result = {};
    for (var i = 0; i < ATTRIBUTION_KEYS.length; i++) {
      var key = ATTRIBUTION_KEYS[i];
      if (stored[key]) {
        result[key] = stored[key];
      }
    }
    return result;
  }

  // ---------------------------------------------------------------------------
  // 3. Link decoration (internal yearly.click links & outbound store links)
  // ---------------------------------------------------------------------------
  function isInternalYearlyUrl(urlObj) {
    if (!urlObj || (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:')) {
      return false;
    }
    var host = (urlObj.hostname || '').toLowerCase();
    if (host === 'yearly.click' || host === 'www.yearly.click') {
      return true;
    }
    return urlObj.origin === window.location.origin;
  }

  function isInternalQuizUrl(urlObj) {
    if (!isInternalYearlyUrl(urlObj)) {
      return false;
    }
    var pathname = (urlObj.pathname || '').toLowerCase();
    return pathname === '/quiz' || pathname === '/quiz/' || pathname === '/quiz/index.html';
  }

  function isChromeWebStoreUrl(urlObj) {
    return Boolean(urlObj && (urlObj.hostname || '').toLowerCase() === 'chromewebstore.google.com');
  }

  function isWorkspaceMarketplaceUrl(urlObj) {
    if (!urlObj) return false;
    var host = (urlObj.hostname || '').toLowerCase();
    var pathname = (urlObj.pathname || '').toLowerCase();
    return host === 'workspace.google.com' && pathname.indexOf('/marketplace') === 0;
  }

  function isFloristOneUrl(urlObj) {
    if (!urlObj || (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:')) {
      return false;
    }
    var host = (urlObj.hostname || '').toLowerCase();
    if (host === 'cdn.floristone.com') {
      return false;
    }
    return host === 'floristone.com' || host.slice(-15) === '.floristone.com';
  }

  var MAX_SUB_ID_LENGTH = 100;
  var MAX_SUB_ID_TOKEN_LENGTH = 24;

  function sanitizeSubIdToken(value) {
    if (!value) {
      return '';
    }
    return String(value)
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^[_-]+|[_-]+$/g, '')
      .slice(0, MAX_SUB_ID_TOKEN_LENGTH)
      .replace(/[_-]+$/g, '');
  }

  function buildFloristOneSubId(baseSubId, attribution) {
    var cleanBase = String(baseSubId || '').trim();
    if (!cleanBase) {
      return '';
    }
    var parts = [];
    var sourceToken = sanitizeSubIdToken(attribution && attribution.utm_source);
    var campaignToken = sanitizeSubIdToken(attribution && attribution.utm_campaign);
    if (sourceToken) {
      parts.push('src_' + sourceToken);
    }
    if (campaignToken) {
      parts.push('cmp_' + campaignToken);
    }
    if (parts.length === 0) {
      return cleanBase;
    }
    var suffix = '__' + parts.join('__');
    var remaining = MAX_SUB_ID_LENGTH - cleanBase.length;
    if (remaining <= 2) {
      return cleanBase;
    }
    if (suffix.length > remaining) {
      suffix = suffix.slice(0, remaining).replace(/[_-]+$/g, '');
    }
    return suffix.length > 2 ? cleanBase + suffix : cleanBase;
  }

  var decoratedAnchorCache = typeof WeakMap === 'function' ? new WeakMap() : null;

  function buildAttributionSignature(attribution) {
    var parts = [];
    for (var i = 0; i < ATTRIBUTION_KEYS.length; i++) {
      var key = ATTRIBUTION_KEYS[i];
      if (attribution[key]) {
        parts.push(key + '=' + encodeURIComponent(attribution[key]));
      }
    }
    return parts.join('&');
  }

  function resolveAnchorTargets(target) {
    if (!target) {
      return document.querySelectorAll('a[href]');
    }
    if (typeof target.getAttribute === 'function') {
      var tag = typeof target.tagName === 'string' ? target.tagName.toUpperCase() : '';
      if (tag === 'A' || typeof target.querySelectorAll !== 'function') {
        return [target];
      }
      return target.querySelectorAll('a[href]');
    }
    if (typeof target.querySelectorAll === 'function') {
      return target.querySelectorAll('a[href]');
    }
    if (typeof target.length === 'number') {
      return target;
    }
    return document.querySelectorAll('a[href]');
  }

  function decorateAnchor(anchor, attribution, attributionSignature) {
    if (!anchor || !anchor.getAttribute || !attribution) {
      return;
    }
    var signature =
      typeof attributionSignature === 'string'
        ? attributionSignature
        : buildAttributionSignature(attribution);
    if (!signature) {
      return;
    }
    var rawHref = anchor.getAttribute('href');
    if (!rawHref) {
      return;
    }
    if (decoratedAnchorCache) {
      var cached = decoratedAnchorCache.get(anchor);
      if (cached && cached.href === rawHref && cached.signature === signature) {
        return;
      }
    }
    var trimmedHref = rawHref.trim();
    if (
      !trimmedHref ||
      trimmedHref.charAt(0) === '#' ||
      /^(mailto:|tel:|sms:|javascript:|blob:|data:)/i.test(trimmedHref)
    ) {
      if (decoratedAnchorCache) {
        decoratedAnchorCache.set(anchor, { href: rawHref, signature: signature });
      }
      return;
    }

    var urlObj;
    try {
      urlObj = new URL(trimmedHref, window.location.href);
    } catch (_err) {
      return;
    }

    var finalHref = rawHref;
    if (isInternalYearlyUrl(urlObj)) {
      var changedInternal = false;
      for (var i = 0; i < ATTRIBUTION_KEYS.length; i++) {
        var key = ATTRIBUTION_KEYS[i];
        if (attribution[key] && !urlObj.searchParams.has(key)) {
          urlObj.searchParams.set(key, attribution[key]);
          changedInternal = true;
        }
      }
      if (changedInternal) {
        if (urlObj.origin === window.location.origin && !/^https?:\/\//i.test(trimmedHref)) {
          finalHref = urlObj.pathname + urlObj.search + urlObj.hash;
        } else {
          finalHref = urlObj.toString();
        }
        anchor.setAttribute('href', finalHref);
      }
    } else if (isChromeWebStoreUrl(urlObj) || isWorkspaceMarketplaceUrl(urlObj)) {
      var changedStore = false;
      for (var j = 0; j < UTM_KEYS.length; j++) {
        var utmKey = UTM_KEYS[j];
        if (attribution[utmKey] && !urlObj.searchParams.has(utmKey)) {
          urlObj.searchParams.set(utmKey, attribution[utmKey]);
          changedStore = true;
        }
      }
      if (changedStore) {
        finalHref = urlObj.toString();
        anchor.setAttribute('href', finalHref);
      }
    } else if (isFloristOneUrl(urlObj)) {
      var existingSubId = urlObj.searchParams.get('sub_id');
      if (existingSubId) {
        var baseSubId = anchor.getAttribute('data-base-sub-id') || existingSubId;
        if (!anchor.getAttribute('data-base-sub-id')) {
          anchor.setAttribute('data-base-sub-id', baseSubId);
        }
        var nextSubId = buildFloristOneSubId(baseSubId, attribution);
        if (nextSubId && nextSubId !== existingSubId) {
          urlObj.searchParams.set('sub_id', nextSubId);
          finalHref = urlObj.toString();
          anchor.setAttribute('href', finalHref);
        }
      }
    }

    if (decoratedAnchorCache) {
      decoratedAnchorCache.set(anchor, { href: finalHref, signature: signature });
    }
  }

  function decorateLinks(target) {
    if (target && typeof target.length === 'number' && target.length === 0) {
      return;
    }
    var attribution = getAttributionParams();
    var signature = buildAttributionSignature(attribution);
    if (!signature) {
      return;
    }
    var anchors = resolveAnchorTargets(target);
    for (var i = 0; i < anchors.length; i++) {
      decorateAnchor(anchors[i], attribution, signature);
    }
  }

  // ---------------------------------------------------------------------------
  // 4. Delegated store CTA click tracking with beacon transport
  // ---------------------------------------------------------------------------
  function inferCtaLocation(anchor) {
    var explicit = anchor.getAttribute('data-cta-location') || anchor.getAttribute('data-gwm-cta');
    if (explicit) {
      return explicit.trim();
    }
    if (anchor.closest) {
      var slot = anchor.closest('[data-install-slot]');
      if (slot) {
        var slotName = slot.getAttribute('data-install-slot');
        if (slotName && slotName.trim()) return slotName.trim();
      }
      if (anchor.closest('#mobile-menu')) return 'mobile_menu';
      if (anchor.closest('header') || anchor.closest('nav')) return 'header';
      if (anchor.closest('footer')) return 'footer';
      var section = anchor.closest('section[id]');
      if (section && section.id) return section.id;
    }
    return 'page_body';
  }

  function getDetectedPlatform() {
    var installCta = window.YearlyInstallCta;
    if (installCta) {
      if (typeof installCta.getPlatform === 'function') {
        var current = installCta.getPlatform();
        if (current && typeof current === 'object' && current.platform) {
          return String(current.platform).trim();
        }
        if (typeof current === 'string' && current.trim()) {
          return current.trim();
        }
      }
      if (typeof installCta.detectPlatform === 'function') {
        var detected = installCta.detectPlatform();
        if (detected && typeof detected === 'object' && detected.platform) {
          return String(detected.platform).trim();
        }
        if (typeof detected === 'string' && detected.trim()) {
          return detected.trim();
        }
      }
    }
    if (
      pageContext &&
      typeof pageContext.detected_platform === 'string' &&
      pageContext.detected_platform.trim()
    ) {
      return pageContext.detected_platform.trim();
    }
    if (
      document &&
      document.documentElement &&
      typeof document.documentElement.getAttribute === 'function'
    ) {
      var attr = document.documentElement.getAttribute('data-yearly-platform');
      if (attr && attr.trim()) {
        return attr.trim();
      }
    }
    return '';
  }

  function mergeParams(base, extra) {
    var out = {};
    var k;
    if (base) {
      for (k in base) {
        if (Object.prototype.hasOwnProperty.call(base, k) && base[k] !== undefined && base[k] !== null) {
          out[k] = base[k];
        }
      }
    }
    if (extra) {
      for (k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k) && extra[k] !== undefined && extra[k] !== null) {
          out[k] = extra[k];
        }
      }
    }
    return out;
  }

  function getUtmEventParams() {
    var stored = readStoredAttribution();
    var utms = {};
    for (var i = 0; i < UTM_KEYS.length; i++) {
      var key = UTM_KEYS[i];
      if (stored[key]) {
        utms[key] = stored[key];
      }
    }
    return utms;
  }

  function trackEvent(eventName, params) {
    if (!eventName || typeof window.gtag !== 'function') {
      return;
    }
    var payload = mergeParams(mergeParams(getUtmEventParams(), pageContext), params || {});
    if (!payload.page_path) {
      payload.page_path = window.location.pathname || '/';
    }
    window.gtag('event', eventName, payload);
  }

  function setContext(contextUpdate) {
    if (!contextUpdate || typeof contextUpdate !== 'object') {
      return;
    }
    for (var k in contextUpdate) {
      if (Object.prototype.hasOwnProperty.call(contextUpdate, k)) {
        pageContext[k] = contextUpdate[k];
      }
    }
  }

  function getContext() {
    var copy = {};
    for (var k in pageContext) {
      if (Object.prototype.hasOwnProperty.call(pageContext, k)) {
        copy[k] = pageContext[k];
      }
    }
    return copy;
  }

  function handleDocumentClick(event) {
    var target = event && event.target;
    var anchor = target && target.closest ? target.closest('a[href]') : null;
    if (!anchor) {
      return;
    }

    var attribution = getAttributionParams();
    var signature = buildAttributionSignature(attribution);
    if (signature) {
      decorateAnchor(anchor, attribution, signature);
    }

    var rawHref = anchor.getAttribute('href');
    if (!rawHref) {
      return;
    }

    var urlObj;
    try {
      urlObj = new URL(rawHref, window.location.href);
    } catch (_err) {
      return;
    }

    if (isFloristOneUrl(urlObj)) {
      if (typeof window.gtag === 'function') {
        var floristSubId = urlObj.searchParams.get('sub_id');
        var floristDcode = urlObj.searchParams.get('dcode');
        var floristParams = mergeParams(mergeParams(getUtmEventParams(), pageContext), {
          event_category: 'affiliate',
          cta_location: inferCtaLocation(anchor),
          link_url: urlObj.toString(),
          page_path: window.location.pathname || '/',
          transport_type: 'beacon',
        });
        if (floristSubId) {
          floristParams.sub_id = floristSubId;
        }
        if (floristDcode) {
          floristParams.dcode = floristDcode;
        }
        window.gtag('event', 'floristone_outbound_click', floristParams);
      }
      return;
    }

    if (isInternalQuizUrl(urlObj)) {
      var explicitQuizCtaLocation = anchor.getAttribute('data-cta-location');
      var anchorId = anchor.getAttribute('id') || anchor.id || '';
      if (
        explicitQuizCtaLocation &&
        explicitQuizCtaLocation.trim() &&
        anchorId !== 'hero-mobile-quiz-cta' &&
        anchorId !== 'desktop-quiz-band-cta'
      ) {
        trackEvent('hub_quiz_cta_click', {
          event_category: 'quiz_entry',
          cta_location: explicitQuizCtaLocation.trim(),
          link_url: urlObj.toString(),
          page_path: (window.location && window.location.pathname) || '/',
          transport_type: 'beacon',
        });
      }
      return;
    }

    var isCws = isChromeWebStoreUrl(urlObj);
    var isWorkspace = isWorkspaceMarketplaceUrl(urlObj);
    if (!isCws && !isWorkspace) {
      return;
    }

    if (typeof window.gtag !== 'function') {
      return;
    }

    var channel = isWorkspace ? 'workspace_marketplace' : 'chrome_web_store';
    var ctaLocation = inferCtaLocation(anchor);
    var platform = getDetectedPlatform();
    var eventLabel =
      (isWorkspace ? 'workspace_addon_' : 'add_to_chrome_') +
      ctaLocation +
      (platform ? '_' + platform : '');
    var storePayload = {
      event_category: 'engagement',
      event_label: eventLabel,
      cta_channel: channel,
      cta_location: ctaLocation,
      link_url: urlObj.toString(),
      page_path: (window.location && window.location.pathname) || '/',
      transport_type: 'beacon',
    };
    if (platform) {
      var slotEl = anchor.closest ? anchor.closest('[data-install-slot]') : null;
      var slotAttr = slotEl ? slotEl.getAttribute('data-install-slot') : null;
      storePayload.install_slot = (slotAttr && slotAttr.trim()) || ctaLocation;
      storePayload.detected_platform = platform;
      storePayload.device_type = platform;
    }
    var sharedParams = mergeParams(mergeParams(getUtmEventParams(), pageContext), storePayload);

    var conversionValue = Object.prototype.hasOwnProperty.call(
      GOOGLE_ADS_CONVERSION_VALUES,
      channel
    )
      ? GOOGLE_ADS_CONVERSION_VALUES[channel]
      : 1.0;

    // Fire Google Ads conversion beacon without blocking navigation
    window.gtag(
      'event',
      'conversion',
      mergeParams(sharedParams, {
        send_to: GOOGLE_ADS_CONVERSION_SEND_TO,
        value: conversionValue,
        currency: GOOGLE_ADS_CONVERSION_CURRENCY,
        cta_channel: channel,
      })
    );

    // Fire differentiated GA4 outbound store CTA event
    window.gtag(
      'event',
      isWorkspace ? 'workspace_addon_click' : 'chrome_web_store_click',
      sharedParams
    );
  }

  // ---------------------------------------------------------------------------
  // 5. Initialize attribution capture, consent UI, link decoration & listener
  // ---------------------------------------------------------------------------
  captureInboundAttribution();

  document.addEventListener('click', handleDocumentClick, true);

  function onDomReady() {
    loadGtagScript();
    decorateLinks();
    mountConsentUi();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onDomReady);
  } else {
    onDomReady();
  }

  window.YearlyAnalytics = {
    _initialized: true,
    config: {
      googleAdsId: GOOGLE_ADS_ID,
      googleAdsConversionSendTo: GOOGLE_ADS_CONVERSION_SEND_TO,
      ga4MeasurementId: hasValidGa4Id() ? GA4_MEASUREMENT_ID.trim() : '',
    },
    trackEvent: trackEvent,
    setContext: setContext,
    getContext: getContext,
    getAttributionParams: getAttributionParams,
    decorateLinks: decorateLinks,
    getConsent: readStoredConsent,
    setConsent: setConsent,
    openConsentBanner: openConsentBanner,
    isEeaUkChTimezone: isEeaUkChTimezone,
  };
})(window, document);
