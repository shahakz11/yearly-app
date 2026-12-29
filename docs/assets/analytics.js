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
  var GA4_MEASUREMENT_ID = 'G-2KK154DBE3';

  var ATTRIBUTION_STORAGE_KEY = 'yearly_attribution_params';
  var CONSENT_STORAGE_KEY = 'yearly_consent_choice';
  var CONSENT_BANNER_ID = 'yearly-consent-banner';
  var CONSENT_STYLE_ID = 'yearly-consent-style';

  var ATTRIBUTION_KEYS = [
    'gclid',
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
  var memoryConsentChoice = null; // null ('pending') | 'granted' | 'denied'

  function hasValidGa4Id() {
    return typeof GA4_MEASUREMENT_ID === 'string' && /^G-[A-Z0-9]+$/i.test(GA4_MEASUREMENT_ID.trim());
  }

  function readStoredConsent() {
    try {
      if (window.localStorage && typeof window.localStorage.getItem === 'function') {
        var stored = window.localStorage.getItem(CONSENT_STORAGE_KEY);
        if (stored === 'granted' || stored === 'denied') {
          memoryConsentChoice = stored;
          return stored;
        }
      }
    } catch (_err) {
      // localStorage may be unavailable in restricted contexts; fall back to in-memory choice.
    }
    return memoryConsentChoice;
  }

  function writeStoredConsent(choice) {
    memoryConsentChoice = choice;
    try {
      if (window.localStorage && typeof window.localStorage.setItem === 'function') {
        window.localStorage.setItem(CONSENT_STORAGE_KEY, choice);
      }
    } catch (_err) {
      // Ignore storage write errors in restricted contexts.
    }
  }

  function getConsentState() {
    var choice = readStoredConsent();
    var granted = choice === 'granted';
    var stateVal = granted ? 'granted' : 'denied';
    return {
      status: choice || 'pending',
      ad_storage: stateVal,
      ad_user_data: stateVal,
      ad_personalization: stateVal,
      analytics_storage: stateVal,
    };
  }

  // ---------------------------------------------------------------------------
  // 1. Google Consent Mode v2 defaults + gtag.js bootstrap
  // ---------------------------------------------------------------------------
  window.dataLayer = window.dataLayer || [];
  function gtag() {
    window.dataLayer.push(arguments);
  }
  window.gtag = gtag;

  // Must execute BEFORE loading gtag.js and before gtag('js', ...) / gtag('config', ...)
  gtag('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'denied',
    wait_for_update: 500,
  });
  gtag('set', 'url_passthrough', true);

  // Restore previously accepted opt-in consent without re-prompting
  var initialConsentChoice = readStoredConsent();
  if (initialConsentChoice === 'granted') {
    gtag('consent', 'update', {
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
      analytics_storage: 'granted',
    });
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

  loadGtagScript();
  gtag('js', new Date());
  gtag('config', GOOGLE_ADS_ID);
  if (hasValidGa4Id()) {
    gtag('config', GA4_MEASUREMENT_ID.trim());
  }

  // ---------------------------------------------------------------------------
  // 1b. Opt-in Consent Mode v2 update & lightweight accessible consent control
  // ---------------------------------------------------------------------------
  function removeConsentBanner() {
    if (!document.getElementById) {
      return;
    }
    var existingBanner = document.getElementById(CONSENT_BANNER_ID);
    if (existingBanner && existingBanner.parentNode) {
      existingBanner.parentNode.removeChild(existingBanner);
    }
  }

  function updateConsent(granted) {
    var previous = readStoredConsent();
    if (granted === true) {
      writeStoredConsent('granted');
      gtag('consent', 'update', {
        ad_storage: 'granted',
        ad_user_data: 'granted',
        ad_personalization: 'granted',
        analytics_storage: 'granted',
      });
    } else {
      writeStoredConsent('denied');
      if (previous === 'granted') {
        gtag('consent', 'update', {
          ad_storage: 'denied',
          ad_user_data: 'denied',
          ad_personalization: 'denied',
          analytics_storage: 'denied',
        });
      }
    }
    removeConsentBanner();
    return getConsentState();
  }

  function resolvePrivacyHref() {
    try {
      var scripts = document.querySelectorAll ? document.querySelectorAll('script[src]') : [];
      for (var i = 0; i < scripts.length; i++) {
        var src = scripts[i].getAttribute && scripts[i].getAttribute('src');
        if (src && /(?:^|\/)analytics\.js(?:[?#]|$)/i.test(src)) {
          if (src.indexOf('../') === 0) {
            return '../privacy.html';
          }
          if (src.indexOf('/') === 0) {
            return '/privacy.html';
          }
          return 'privacy.html';
        }
      }
    } catch (_err) {
      // Fallback below
    }
    return '/privacy.html';
  }

  function injectConsentStyles() {
    if (!document.head || !document.createElement || (document.getElementById && document.getElementById(CONSENT_STYLE_ID))) {
      return;
    }
    var style = document.createElement('style');
    style.id = CONSENT_STYLE_ID;
    style.textContent =
      '#' + CONSENT_BANNER_ID + '{' +
        'position:fixed;right:16px;bottom:16px;left:16px;max-width:440px;margin-left:auto;z-index:9999;' +
        'background:#0f172a;color:#f8fafc;border:1px solid rgba(148,163,184,0.28);border-radius:14px;' +
        'padding:14px 16px;box-shadow:0 16px 40px rgba(15,23,42,0.28);' +
        'font-family:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif;font-size:13px;line-height:1.45;' +
      '}' +
      '#' + CONSENT_BANNER_ID + ' p{margin:0 0 10px 0;color:#e2e8f0;}' +
      '#' + CONSENT_BANNER_ID + ' a{color:#fda4af;text-decoration:underline;text-underline-offset:2px;}' +
      '#' + CONSENT_BANNER_ID + ' a:focus-visible,#' + CONSENT_BANNER_ID + ' button:focus-visible{' +
        'outline:2px solid #fda4af;outline-offset:2px;' +
      '}' +
      '#' + CONSENT_BANNER_ID + ' .yearly-consent-actions{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;}' +
      '#' + CONSENT_BANNER_ID + ' button{' +
        'cursor:pointer;border-radius:9px;padding:7px 13px;font-size:12.5px;font-weight:600;line-height:1.2;' +
        'border:1px solid transparent;transition:background-color 120ms ease,border-color 120ms ease;' +
      '}' +
      '#' + CONSENT_BANNER_ID + ' [data-consent-action="decline"]{' +
        'background:transparent;color:#e2e8f0;border-color:rgba(148,163,184,0.45);' +
      '}' +
      '#' + CONSENT_BANNER_ID + ' [data-consent-action="decline"]:hover{background:rgba(148,163,184,0.14);}' +
      '#' + CONSENT_BANNER_ID + ' [data-consent-action="accept"]{' +
        'background:#e11d48;color:#ffffff;border-color:#e11d48;' +
      '}' +
      '#' + CONSENT_BANNER_ID + ' [data-consent-action="accept"]:hover{background:#be123c;}';
    document.head.appendChild(style);
  }

  function mountConsentBanner() {
    if (readStoredConsent() !== null) {
      return;
    }
    if (!document.body || typeof document.body.appendChild !== 'function' || typeof document.createElement !== 'function') {
      return;
    }
    if (document.getElementById && document.getElementById(CONSENT_BANNER_ID)) {
      return;
    }

    injectConsentStyles();

    var banner = document.createElement('aside');
    banner.id = CONSENT_BANNER_ID;
    if (typeof banner.setAttribute === 'function') {
      banner.setAttribute('role', 'region');
      banner.setAttribute('aria-label', 'Analytics and cookie preferences');
      banner.setAttribute('data-consent-status', 'pending');
    }

    var text = document.createElement('p');
    text.textContent =
      'Yearly uses optional analytics on yearly.click to measure quiz and install clicks. ' +
      'Your Google Calendar data is never accessed here. ';

    var policyLink = document.createElement('a');
    policyLink.textContent = 'Privacy Policy';
    if (typeof policyLink.setAttribute === 'function') {
      policyLink.setAttribute('href', resolvePrivacyHref());
    }
    if (typeof text.appendChild === 'function') {
      text.appendChild(policyLink);
    }

    var actions = document.createElement('div');
    if (typeof actions.setAttribute === 'function') {
      actions.setAttribute('class', 'yearly-consent-actions');
    }

    var declineBtn = document.createElement('button');
    declineBtn.textContent = 'Decline';
    if (typeof declineBtn.setAttribute === 'function') {
      declineBtn.setAttribute('type', 'button');
      declineBtn.setAttribute('data-consent-action', 'decline');
    }
    if (typeof declineBtn.addEventListener === 'function') {
      declineBtn.addEventListener('click', function () {
        updateConsent(false);
      });
    }

    var acceptBtn = document.createElement('button');
    acceptBtn.textContent = 'Accept analytics';
    if (typeof acceptBtn.setAttribute === 'function') {
      acceptBtn.setAttribute('type', 'button');
      acceptBtn.setAttribute('data-consent-action', 'accept');
    }
    if (typeof acceptBtn.addEventListener === 'function') {
      acceptBtn.addEventListener('click', function () {
        updateConsent(true);
      });
    }

    if (typeof actions.appendChild === 'function') {
      actions.appendChild(declineBtn);
      actions.appendChild(acceptBtn);
    }
    if (typeof banner.appendChild === 'function') {
      banner.appendChild(text);
      banner.appendChild(actions);
    }

    document.body.appendChild(banner);
  }

  // ---------------------------------------------------------------------------
  // 2. Attribution capture (gclid + UTM params in sessionStorage)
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

  function isChromeWebStoreUrl(urlObj) {
    return Boolean(urlObj && (urlObj.hostname || '').toLowerCase() === 'chromewebstore.google.com');
  }

  function isWorkspaceMarketplaceUrl(urlObj) {
    if (!urlObj) return false;
    var host = (urlObj.hostname || '').toLowerCase();
    var pathname = (urlObj.pathname || '').toLowerCase();
    return host === 'workspace.google.com' && pathname.indexOf('/marketplace') === 0;
  }

  function decorateAnchor(anchor, attribution) {
    if (!anchor || !anchor.getAttribute) {
      return;
    }
    var rawHref = anchor.getAttribute('href');
    if (!rawHref) {
      return;
    }
    var trimmedHref = rawHref.trim();
    if (
      !trimmedHref ||
      trimmedHref.charAt(0) === '#' ||
      /^(mailto:|tel:|sms:|javascript:|blob:|data:)/i.test(trimmedHref)
    ) {
      return;
    }

    var keys = Object.keys(attribution);
    if (keys.length === 0) {
      return;
    }

    var urlObj;
    try {
      urlObj = new URL(trimmedHref, window.location.href);
    } catch (_err) {
      return;
    }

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
          anchor.setAttribute('href', urlObj.pathname + urlObj.search + urlObj.hash);
        } else {
          anchor.setAttribute('href', urlObj.toString());
        }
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
        anchor.setAttribute('href', urlObj.toString());
      }
    }
  }

  function decorateLinks() {
    var attribution = getAttributionParams();
    if (Object.keys(attribution).length === 0) {
      return;
    }
    var anchors = document.querySelectorAll('a[href]');
    for (var i = 0; i < anchors.length; i++) {
      decorateAnchor(anchors[i], attribution);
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
      if (anchor.closest('#mobile-menu')) return 'mobile_menu';
      if (anchor.closest('header') || anchor.closest('nav')) return 'header';
      if (anchor.closest('footer')) return 'footer';
      var section = anchor.closest('section[id]');
      if (section && section.id) return section.id;
    }
    return 'page_body';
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

  function handleDocumentClick(event) {
    var target = event && event.target;
    var anchor = target && target.closest ? target.closest('a[href]') : null;
    if (!anchor) {
      return;
    }

    var attribution = getAttributionParams();
    if (Object.keys(attribution).length > 0) {
      decorateAnchor(anchor, attribution);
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

    var isCws = isChromeWebStoreUrl(urlObj);
    var isWorkspace = isWorkspaceMarketplaceUrl(urlObj);
    if (!isCws && !isWorkspace) {
      return;
    }

    var channel = isWorkspace ? 'workspace_marketplace' : 'chrome_web_store';
    var ctaLocation = inferCtaLocation(anchor);
    var eventLabel = (isWorkspace ? 'workspace_addon_' : 'add_to_chrome_') + ctaLocation;
    var sharedParams = mergeParams(mergeParams(getUtmEventParams(), pageContext), {
      event_category: 'engagement',
      event_label: eventLabel,
      cta_channel: channel,
      cta_location: ctaLocation,
      link_url: urlObj.toString(),
      page_path: window.location.pathname || '/',
      transport_type: 'beacon',
    });

    // Fire Google Ads conversion beacon without blocking navigation
    window.gtag('event', 'conversion', mergeParams(sharedParams, {
      send_to: GOOGLE_ADS_CONVERSION_SEND_TO,
    }));

    // Fire differentiated GA4 outbound store CTA event
    window.gtag('event', isWorkspace ? 'workspace_addon_click' : 'chrome_web_store_click', sharedParams);
  }

  // ---------------------------------------------------------------------------
  // 5. Initialize attribution capture, link decoration, consent UI & listener
  // ---------------------------------------------------------------------------
  captureInboundAttribution();

  document.addEventListener('click', handleDocumentClick, true);

  function onDomReady() {
    decorateLinks();
    mountConsentBanner();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onDomReady);
  } else {
    onDomReady();
  }
  window.addEventListener('load', decorateLinks);

  window.YearlyAnalytics = {
    _initialized: true,
    config: {
      googleAdsId: GOOGLE_ADS_ID,
      googleAdsConversionSendTo: GOOGLE_ADS_CONVERSION_SEND_TO,
      ga4MeasurementId: hasValidGa4Id() ? GA4_MEASUREMENT_ID.trim() : '',
    },
    trackEvent: trackEvent,
    setContext: setContext,
    getAttributionParams: getAttributionParams,
    decorateLinks: decorateLinks,
    getConsentState: getConsentState,
    updateConsent: updateConsent,
  };
})(window, document);
