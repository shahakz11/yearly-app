/**
 * Shared browser detection, adaptive install CTA swapping, and consolidated
 * Google Ads (AW-18531225974) + GA4 store click tracking for yearly.click.
 *
 * Zero external runtime dependencies. Preserves progressive enhancement when
 * JavaScript is disabled.
 */
(function (window, document) {
  'use strict';

  var CHROME_STORE_URL =
    'https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn';
  var WORKSPACE_MARKETPLACE_URL =
    'https://workspace.google.com/marketplace/app/yearly/729862306327';
  var GOOGLE_ADS_CONVERSION_SEND_TO = 'AW-18531225974/JaYtCLP6lKYdEPaisIRF';

  var VALID_PLATFORMS = {
    desktop_chrome: true,
    desktop_edge: true,
    desktop_other_chromium: true,
    desktop_non_chromium: true,
    mobile: true,
  };

  function getNavigator(customNavigator) {
    if (customNavigator) return customNavigator;
    return typeof window !== 'undefined' && window.navigator ? window.navigator : {};
  }

  function hasBrand(brands, regex) {
    if (!Array.isArray(brands)) return false;
    for (var i = 0; i < brands.length; i++) {
      var item = brands[i];
      if (item && typeof item.brand === 'string' && regex.test(item.brand)) {
        return true;
      }
    }
    return false;
  }

  function detectBrowserName(ua, brands, platform) {
    if (platform === 'mobile') {
      if (/iPhone|iPad|iPod/i.test(ua) || /Macintosh/i.test(ua)) return 'iOS';
      if (/Android/i.test(ua)) return 'Android';
      return 'Mobile';
    }
    if (platform === 'desktop_edge') return 'Microsoft Edge';
    if (platform === 'desktop_chrome') return 'Chrome';
    if (platform === 'desktop_other_chromium') {
      if (hasBrand(brands, /\bOpera\b/i) || /\b(?:OPR|Opera)\b/i.test(ua)) return 'Opera';
      if (hasBrand(brands, /\bBrave\b/i) || /\bBrave\b/i.test(ua)) return 'Brave';
      if (hasBrand(brands, /\bVivaldi\b/i) || /\bVivaldi\b/i.test(ua)) return 'Vivaldi';
      return 'Chromium';
    }
    if (/\bFirefox\//i.test(ua)) return 'Firefox';
    if (/\bSafari\//i.test(ua) && !/\bChrome\/|\bChromium\//i.test(ua)) return 'Safari';
    return '';
  }

  /**
   * Classifies visitor environment into one of:
   * - 'mobile'
   * - 'desktop_chrome'
   * - 'desktop_edge'
   * - 'desktop_other_chromium'
   * - 'desktop_non_chromium'
   */
  function detectPlatform(customNavigator) {
    var nav = getNavigator(customNavigator);
    var ua = typeof nav.userAgent === 'string' ? nav.userAgent : '';
    var uaData = nav.userAgentData && typeof nav.userAgentData === 'object' ? nav.userAgentData : null;
    var brands = uaData && Array.isArray(uaData.brands) ? uaData.brands : null;
    var maxTouchPoints = typeof nav.maxTouchPoints === 'number' ? nav.maxTouchPoints : 0;

    var isIPadDesktopMode = /Macintosh/i.test(ua) && maxTouchPoints > 1;
    var isMobileUaData = Boolean(uaData && uaData.mobile === true);
    var isMobileUaString =
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|CriOS|FxiOS|EdgiOS/i.test(
        ua
      );

    var platform = 'desktop_non_chromium';

    if (isMobileUaData || isMobileUaString || isIPadDesktopMode) {
      platform = 'mobile';
    } else if (brands && brands.length > 0) {
      if (hasBrand(brands, /Microsoft Edge/i)) {
        platform = 'desktop_edge';
      } else if (
        hasBrand(brands, /\b(?:Opera|Brave|Vivaldi|Arc|Samsung Internet|Yandex)\b/i) ||
        (nav.brave && typeof nav.brave.isBrave === 'function')
      ) {
        platform = 'desktop_other_chromium';
      } else if (hasBrand(brands, /Google Chrome/i)) {
        platform = 'desktop_chrome';
      } else if (hasBrand(brands, /Chromium/i)) {
        platform = 'desktop_other_chromium';
      } else {
        platform = 'desktop_non_chromium';
      }
    } else {
      if (/\bEdg(?:A|iOS)?\//i.test(ua)) {
        platform = 'desktop_edge';
      } else if (
        /\b(?:OPR|Opera|Vivaldi|Brave|SamsungBrowser|YaBrowser|UCBrowser)\b/i.test(ua) ||
        (nav.brave && typeof nav.brave.isBrave === 'function')
      ) {
        platform = 'desktop_other_chromium';
      } else if (/\bChrome\//i.test(ua) && !/\b(?:Firefox|FxiOS)\b/i.test(ua)) {
        platform = 'desktop_chrome';
      } else if (/\bChromium\//i.test(ua)) {
        platform = 'desktop_other_chromium';
      } else {
        platform = 'desktop_non_chromium';
      }
    }

    var browserName = detectBrowserName(ua, brands, platform);
    return {
      platform: platform,
      browserName: browserName,
      isMobile: platform === 'mobile',
      isDesktopChrome: platform === 'desktop_chrome',
      isDesktopEdge: platform === 'desktop_edge',
      isDesktopChromium:
        platform === 'desktop_chrome' ||
        platform === 'desktop_edge' ||
        platform === 'desktop_other_chromium',
      isNonChromium: platform === 'desktop_non_chromium',
    };
  }

  function isWorkspaceApproved() {
    if (typeof window.YEARLY_GWM_MARKETPLACE_APPROVED === 'boolean') {
      return window.YEARLY_GWM_MARKETPLACE_APPROVED;
    }
    return true;
  }

  function toggleIcons(container, activeIcon) {
    if (!container || typeof container.querySelectorAll !== 'function') return;
    var icons = container.querySelectorAll('[data-install-icon]');
    for (var i = 0; i < icons.length; i++) {
      var icon = icons[i];
      var kind = icon.getAttribute('data-install-icon');
      icon.classList.toggle('hidden', kind !== activeIcon);
    }
  }

  function setLabel(el, text) {
    if (!el) return;
    var labelEl = typeof el.querySelector === 'function' ? el.querySelector('[data-install-label]') : null;
    if (labelEl) {
      labelEl.textContent = text;
    } else {
      el.textContent = text;
    }
  }

  function getHelperNoteText(slotName, context) {
    if (context.platform === 'mobile') {
      if (slotName === 'quiz_results') {
        return 'Works inside Google Calendar on phone or any browser — no Chrome required.';
      }
      return 'Works in Google Calendar on iOS, Android & any browser — no Chrome required.';
    }
    if (context.platform === 'desktop_non_chromium') {
      var prefix = context.browserName
        ? 'Detected ' + context.browserName
        : 'Detected Safari/Firefox';
      return prefix + ' — installs in Google Calendar on any browser & mobile app.';
    }
    if (context.platform === 'desktop_edge') {
      return 'Detected Microsoft Edge — installs directly from the Chrome Web Store.';
    }
    return '';
  }

  function getPrimaryLabel(slotName, platform) {
    if (platform === 'mobile' || platform === 'desktop_non_chromium') {
      return 'Install Workspace Add-on';
    }
    if (platform === 'desktop_edge') {
      return 'Add to Edge (Chrome Store)';
    }
    // desktop_chrome or desktop_other_chromium
    if (slotName === 'mobile_menu' || slotName === 'bottom_install') {
      return 'Add to Chrome (Free)';
    }
    if (slotName === 'quiz_results') {
      return "Add to Chrome — It's Free";
    }
    return 'Add to Chrome';
  }

  function getSecondaryLabel(slotName, platform) {
    if (platform === 'desktop_non_chromium') {
      if (slotName === 'header') {
        return 'Chrome Extension';
      }
      if (slotName === 'quiz_results') {
        return 'Chrome Extension (Desktop Chrome)';
      }
      return 'Using Chrome? Add Chrome Extension';
    }
    if (slotName === 'mobile_menu') {
      return 'Get Google Workspace™ Add-on';
    }
    if (slotName === 'quiz_results') {
      return 'Google Workspace Add-on';
    }
    return 'Google Workspace™ Add-on';
  }

  function splitClasses(str) {
    return String(str || '')
      .split(/\s+/)
      .filter(Boolean);
  }

  function getLabel(el) {
    if (!el) return '';
    var labelEl =
      typeof el.querySelector === 'function' ? el.querySelector('[data-install-label]') : null;
    return labelEl ? String(labelEl.textContent || '').trim() : String(el.textContent || '').trim();
  }

  function snapshotElementDefaults(el) {
    if (!el || el.getAttribute('data-install-snapshotted') === 'true') {
      return;
    }
    el.setAttribute('data-install-snapshotted', 'true');
    el.setAttribute('data-install-default-class', el.className || '');
    el.setAttribute('data-install-default-href', el.getAttribute('href') || '');
    el.setAttribute('data-install-default-target', el.getAttribute('target') || '');
    el.setAttribute('data-install-default-rel', el.getAttribute('rel') || '');
    el.setAttribute('data-install-default-cta-target', el.getAttribute('data-cta-target') || '');
    el.setAttribute('data-install-default-label', getLabel(el));
  }

  function restoreLinkAttrs(el, fallbackHref) {
    var defaultHref = el.getAttribute('data-install-default-href') || fallbackHref || '';
    var defaultTarget = el.getAttribute('data-install-default-target') || '';
    var defaultRel = el.getAttribute('data-install-default-rel') || '';
    var defaultCtaTarget = el.getAttribute('data-install-default-cta-target') || '';

    if (defaultHref) {
      el.setAttribute('href', defaultHref);
    } else {
      el.removeAttribute('href');
    }
    if (defaultTarget) {
      el.setAttribute('target', defaultTarget);
    } else {
      el.removeAttribute('target');
    }
    if (defaultRel) {
      el.setAttribute('rel', defaultRel);
    } else {
      el.removeAttribute('rel');
    }
    if (defaultCtaTarget) {
      el.setAttribute('data-cta-target', defaultCtaTarget);
    } else {
      el.removeAttribute('data-cta-target');
    }
  }

  function applySecondaryClassMode(secondaryEl, mode) {
    if (!secondaryEl) return;
    snapshotElementDefaults(secondaryEl);
    var defaultClass = secondaryEl.getAttribute('data-install-default-class') || '';
    var quietClass = secondaryEl.getAttribute('data-install-quiet-class');
    var responsiveShow = secondaryEl.getAttribute('data-gwm-responsive-show');
    var showClass = secondaryEl.getAttribute('data-gwm-show-class');

    if (mode === 'hidden') {
      secondaryEl.className = defaultClass;
      secondaryEl.classList.add('hidden');
      splitClasses(responsiveShow).forEach(function (cls) {
        secondaryEl.classList.remove(cls);
      });
      splitClasses(showClass).forEach(function (cls) {
        secondaryEl.classList.remove(cls);
      });
      return;
    }

    if (mode === 'quiet' && quietClass) {
      secondaryEl.className = quietClass;
      return;
    }

    secondaryEl.className = defaultClass;
    if (responsiveShow) {
      secondaryEl.classList.add('hidden');
      splitClasses(responsiveShow).forEach(function (cls) {
        secondaryEl.classList.add(cls);
      });
    } else {
      secondaryEl.classList.remove('hidden');
      splitClasses(showClass).forEach(function (cls) {
        secondaryEl.classList.add(cls);
      });
    }
  }

  function updatePrimaryLink(primaryEl, slotName, context, approved) {
    if (!primaryEl) return;
    snapshotElementDefaults(primaryEl);

    var platform = context.platform;
    var promoteWorkspace =
      approved && (platform === 'mobile' || platform === 'desktop_non_chromium');

    if (promoteWorkspace) {
      primaryEl.setAttribute('href', WORKSPACE_MARKETPLACE_URL);
      primaryEl.setAttribute('target', '_blank');
      primaryEl.setAttribute('rel', 'noopener noreferrer');
      primaryEl.setAttribute('data-cta-target', 'workspace_marketplace');
      setLabel(primaryEl, getPrimaryLabel(slotName, platform));
      toggleIcons(primaryEl, 'workspace');
      return;
    }

    if (context.isDesktopChromium) {
      primaryEl.setAttribute('href', CHROME_STORE_URL);
      primaryEl.setAttribute('target', '_blank');
      primaryEl.setAttribute('rel', 'noopener noreferrer');
      primaryEl.setAttribute('data-cta-target', 'chrome_web_store');
      setLabel(primaryEl, getPrimaryLabel(slotName, platform));
      toggleIcons(primaryEl, 'chrome');
      return;
    }

    // Workspace release flag is disabled on mobile / non-Chromium:
    // never promote Workspace Marketplace URLs; restore static HTML fallback.
    restoreLinkAttrs(primaryEl, CHROME_STORE_URL);
    var defaultLabel = primaryEl.getAttribute('data-install-default-label');
    if (defaultLabel) {
      setLabel(primaryEl, defaultLabel);
    }
    toggleIcons(primaryEl, 'chrome');
  }

  function updateSecondaryLink(secondaryEl, slotName, context, approved) {
    if (!secondaryEl) return;
    snapshotElementDefaults(secondaryEl);

    var platform = context.platform;
    var promoteWorkspace =
      approved && (platform === 'mobile' || platform === 'desktop_non_chromium');

    if (promoteWorkspace && platform === 'mobile') {
      applySecondaryClassMode(secondaryEl, 'hidden');
      return;
    }

    if (promoteWorkspace && platform === 'desktop_non_chromium') {
      secondaryEl.setAttribute('href', CHROME_STORE_URL);
      secondaryEl.setAttribute('target', '_blank');
      secondaryEl.setAttribute('rel', 'noopener noreferrer');
      secondaryEl.setAttribute('data-cta-target', 'chrome_web_store');
      setLabel(secondaryEl, getSecondaryLabel(slotName, platform));
      toggleIcons(secondaryEl, '');
      applySecondaryClassMode(secondaryEl, 'quiet');
      return;
    }

    if (approved) {
      secondaryEl.setAttribute('href', WORKSPACE_MARKETPLACE_URL);
      secondaryEl.setAttribute('target', '_blank');
      secondaryEl.setAttribute('rel', 'noopener noreferrer');
      secondaryEl.setAttribute('data-cta-target', 'workspace_marketplace');
      setLabel(secondaryEl, getSecondaryLabel(slotName, platform));
      toggleIcons(secondaryEl, 'workspace');
      applySecondaryClassMode(secondaryEl, 'default');
      return;
    }

    // Workspace release flag disabled: never expose Workspace Marketplace URLs.
    secondaryEl.removeAttribute('href');
    secondaryEl.removeAttribute('target');
    secondaryEl.removeAttribute('rel');
    secondaryEl.removeAttribute('data-cta-target');
    applySecondaryClassMode(secondaryEl, 'hidden');
  }

  function adaptSlot(slotEl, context, approved) {
    var slotName = slotEl.getAttribute('data-install-slot') || '';
    var platform = context.platform;
    var promoteWorkspace =
      approved && (platform === 'mobile' || platform === 'desktop_non_chromium');

    slotEl.setAttribute('data-detected-platform', platform);

    var primaryEl = slotEl.querySelector('[data-install-role="primary"]');
    var secondaryEl = slotEl.querySelector('[data-install-role="secondary"]');
    var noteEl = slotEl.querySelector('[data-install-note]');

    updatePrimaryLink(primaryEl, slotName, context, approved);
    updateSecondaryLink(secondaryEl, slotName, context, approved);

    if (noteEl) {
      var noteText = getHelperNoteText(slotName, context);
      if (noteText && (promoteWorkspace || platform === 'desktop_edge')) {
        noteEl.textContent = noteText;
        noteEl.classList.remove('hidden');
      } else {
        noteEl.classList.add('hidden');
      }
    }
  }

  function adaptStandaloneLink(linkEl, context, approved) {
    var slotName =
      linkEl.getAttribute('data-install-slot') || linkEl.getAttribute('data-cta-location') || '';
    updatePrimaryLink(linkEl, slotName, context, approved);
  }

  function adaptChromeOnlyElement(el, context, approved) {
    snapshotElementDefaults(el);
    var defaultClass = el.getAttribute('data-install-default-class') || '';
    el.className = defaultClass;
    if (approved && context.platform === 'mobile') {
      el.classList.add('hidden');
    }
  }

  var currentContext = detectPlatform();

  function applyAdaptiveCtas(overridePlatform) {
    if (overridePlatform && VALID_PLATFORMS[overridePlatform]) {
      currentContext = {
        platform: overridePlatform,
        browserName:
          overridePlatform === 'desktop_edge'
            ? 'Microsoft Edge'
            : overridePlatform === 'desktop_chrome'
              ? 'Chrome'
              : '',
        isMobile: overridePlatform === 'mobile',
        isDesktopChrome: overridePlatform === 'desktop_chrome',
        isDesktopEdge: overridePlatform === 'desktop_edge',
        isDesktopChromium:
          overridePlatform === 'desktop_chrome' ||
          overridePlatform === 'desktop_edge' ||
          overridePlatform === 'desktop_other_chromium',
        isNonChromium: overridePlatform === 'desktop_non_chromium',
      };
    } else {
      currentContext = detectPlatform();
    }

    var approved = isWorkspaceApproved();

    if (document && document.documentElement) {
      document.documentElement.setAttribute('data-yearly-platform', currentContext.platform);
    }

    var slots = document.querySelectorAll('[data-install-slot]');
    for (var i = 0; i < slots.length; i++) {
      adaptSlot(slots[i], currentContext, approved);
    }

    var singles = document.querySelectorAll('[data-install-role="single"]');
    for (var j = 0; j < singles.length; j++) {
      adaptStandaloneLink(singles[j], currentContext, approved);
    }

    var chromeOnlyEls = document.querySelectorAll('[data-install-visibility="chrome-only"]');
    for (var k = 0; k < chromeOnlyEls.length; k++) {
      adaptChromeOnlyElement(chromeOnlyEls[k], currentContext, approved);
    }

    if (window.YearlyAnalytics) {
      if (typeof window.YearlyAnalytics.setContext === 'function') {
        window.YearlyAnalytics.setContext({
          detected_platform: currentContext.platform,
          device_type: currentContext.platform,
        });
      }
      if (typeof window.YearlyAnalytics.decorateLinks === 'function') {
        window.YearlyAnalytics.decorateLinks();
      }
    }

    return currentContext;
  }

  // ---------------------------------------------------------------------------
  // Consolidated Google Ads (AW-18531225974) & GA4 Store Click Tracking
  // ---------------------------------------------------------------------------
  function isChromeWebStoreUrl(urlObj) {
    return Boolean(urlObj && (urlObj.hostname || '').toLowerCase() === 'chromewebstore.google.com');
  }

  function isWorkspaceMarketplaceUrl(urlObj) {
    if (!urlObj) return false;
    var host = (urlObj.hostname || '').toLowerCase();
    var pathname = (urlObj.pathname || '').toLowerCase();
    return host === 'workspace.google.com' && pathname.indexOf('/marketplace') === 0;
  }

  function inferCtaLocation(anchor) {
    var explicit =
      anchor.getAttribute('data-cta-location') || anchor.getAttribute('data-gwm-cta');
    if (explicit) {
      return explicit.trim();
    }
    if (anchor.closest) {
      var slot = anchor.closest('[data-install-slot]');
      if (slot) {
        var slotName = slot.getAttribute('data-install-slot');
        if (slotName) return slotName.trim();
      }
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
        if (
          Object.prototype.hasOwnProperty.call(base, k) &&
          base[k] !== undefined &&
          base[k] !== null
        ) {
          out[k] = base[k];
        }
      }
    }
    if (extra) {
      for (k in extra) {
        if (
          Object.prototype.hasOwnProperty.call(extra, k) &&
          extra[k] !== undefined &&
          extra[k] !== null
        ) {
          out[k] = extra[k];
        }
      }
    }
    return out;
  }

  function getAttributionUtms() {
    var utms = {};
    if (!window.YearlyAnalytics || typeof window.YearlyAnalytics.getAttributionParams !== 'function') {
      return utms;
    }
    var stored = window.YearlyAnalytics.getAttributionParams() || {};
    var keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      if (stored[key]) {
        utms[key] = stored[key];
      }
    }
    return utms;
  }

  function getAnalyticsPageContext() {
    if (window.YearlyAnalytics && typeof window.YearlyAnalytics.getContext === 'function') {
      return window.YearlyAnalytics.getContext() || {};
    }
    return {};
  }

  function handleStoreClick(event) {
    var target = event && event.target;
    var anchor = target && target.closest ? target.closest('a[href]') : null;
    if (!anchor) return;

    var rawHref = anchor.getAttribute('href');
    if (!rawHref) return;

    var urlObj;
    try {
      urlObj = new URL(rawHref, window.location.href);
    } catch (_err) {
      return;
    }

    var isCws = isChromeWebStoreUrl(urlObj);
    var isWorkspace = isWorkspaceMarketplaceUrl(urlObj);
    if (!isCws && !isWorkspace) return;

    if (typeof window.gtag !== 'function') return;

    var platform = currentContext.platform || detectPlatform().platform;
    var channel = isWorkspace ? 'workspace_marketplace' : 'chrome_web_store';
    var ctaLocation = inferCtaLocation(anchor);
    var slotEl = anchor.closest ? anchor.closest('[data-install-slot]') : null;
    var installSlot = slotEl ? slotEl.getAttribute('data-install-slot') || ctaLocation : ctaLocation;
    var eventLabel =
      (isWorkspace ? 'workspace_addon_' : 'add_to_chrome_') + ctaLocation + '_' + platform;

    var sharedParams = mergeParams(mergeParams(getAttributionUtms(), getAnalyticsPageContext()), {
      event_category: 'engagement',
      event_label: eventLabel,
      cta_channel: channel,
      cta_location: ctaLocation,
      install_slot: installSlot,
      detected_platform: platform,
      device_type: platform,
      link_url: urlObj.toString(),
      page_path: (window.location && window.location.pathname) || '/',
      transport_type: 'beacon',
    });

    window.gtag(
      'event',
      'conversion',
      mergeParams(sharedParams, {
        send_to: GOOGLE_ADS_CONVERSION_SEND_TO,
      })
    );

    window.gtag(
      'event',
      isWorkspace ? 'workspace_addon_click' : 'chrome_web_store_click',
      sharedParams
    );
  }

  document.addEventListener('click', handleStoreClick, true);

  function init() {
    applyAdaptiveCtas();
    if (window.YearlyAnalytics && typeof window.YearlyAnalytics.decorateLinks === 'function') {
      window.YearlyAnalytics.decorateLinks();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.YearlyInstallCta = {
    _initialized: true,
    _handlesStoreClickTracking: true,
    urls: {
      chromeWebStore: CHROME_STORE_URL,
      workspaceMarketplace: WORKSPACE_MARKETPLACE_URL,
    },
    detectPlatform: detectPlatform,
    getPlatform: function () {
      return currentContext;
    },
    applyAdaptiveCtas: applyAdaptiveCtas,
  };
})(window, document);
