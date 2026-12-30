/**
 * Shared device-aware install CTA module for all yearly.click static pages (docs/).
 *
 * Classifies visitors into 'mobile', 'desktop_chrome', or 'desktop_non_chrome'
 * and updates declarative [data-install-cta] CTA groups and links so mobile and
 * non-Chrome desktop visitors see the live Google Workspace Add-on first while
 * desktop Chrome visitors keep Chrome Web Store as the primary CTA.
 *
 * Zero external dependencies. Respects window.YEARLY_GWM_MARKETPLACE_APPROVED
 * from docs/assets/gwm-release-flag.js and preserves static HTML fallbacks.
 */
(function (window, document) {
  'use strict';

  var CHROME_STORE_URL =
    'https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn';
  var WORKSPACE_ADDON_URL = 'https://workspace.google.com/marketplace/app/yearly/729862306327';
  var MOBILE_VIEWPORT_BREAKPOINT = 640;

  var VALID_DEVICE_CLASSES = {
    mobile: true,
    desktop_chrome: true,
    desktop_non_chrome: true,
  };

  var lastAppliedDeviceClass = null;
  var resizeTimer = null;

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

  /**
   * Classifies visitor environment into 'mobile', 'desktop_chrome', or 'desktop_non_chrome'.
   * Reuses the browser classification rules from docs/quiz/index.html with optional
   * overrides for deterministic unit testing and viewport-aware mobile detection.
   */
  function detectDeviceContext(options) {
    var opts = options && typeof options === 'object' ? options : {};
    var nav =
      opts.navigator || (typeof window !== 'undefined' && window.navigator ? window.navigator : {});
    var ua =
      typeof opts.userAgent === 'string'
        ? opts.userAgent
        : typeof nav.userAgent === 'string'
          ? nav.userAgent
          : '';
    var uaData =
      opts.userAgentData !== undefined
        ? opts.userAgentData
        : nav.userAgentData && typeof nav.userAgentData === 'object'
          ? nav.userAgentData
          : null;
    var brands = uaData && Array.isArray(uaData.brands) ? uaData.brands : null;
    var maxTouchPoints =
      typeof opts.maxTouchPoints === 'number'
        ? opts.maxTouchPoints
        : typeof nav.maxTouchPoints === 'number'
          ? nav.maxTouchPoints
          : 0;
    var viewportWidth =
      typeof opts.viewportWidth === 'number'
        ? opts.viewportWidth
        : typeof window !== 'undefined' && typeof window.innerWidth === 'number'
          ? window.innerWidth
          : 0;

    var isIPadDesktopMode = /Macintosh/i.test(ua) && maxTouchPoints > 1;
    var isMobileUa =
      Boolean(uaData && uaData.mobile === true) ||
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|CriOS|FxiOS|EdgiOS/i.test(
        ua
      ) ||
      isIPadDesktopMode;
    var isMobileViewport = viewportWidth > 0 && viewportWidth < MOBILE_VIEWPORT_BREAKPOINT;
    var isMobile = isMobileUa || isMobileViewport;

    var isDesktopChrome = false;
    if (!isMobile) {
      var hasChromeUa =
        /Chrome\//i.test(ua) &&
        !/Edg\/|EdgA\/|EdgiOS\/|OPR\/|Opera|Firefox\/|FxiOS|SamsungBrowser|YaBrowser|UCBrowser|Vivaldi|Brave/i.test(
          ua
        ) &&
        !(nav.brave && typeof nav.brave.isBrave === 'function');
      if (hasChromeUa) {
        var isOtherChromiumBrand =
          brands &&
          brands.length > 0 &&
          hasBrand(
            brands,
            /\b(?:Microsoft Edge|Opera|Brave|Vivaldi|Arc|Samsung Internet|Yandex)\b/i
          );
        isDesktopChrome = !isOtherChromiumBrand;
      }
    }

    var browserType = isMobile
      ? 'mobile'
      : isDesktopChrome
        ? 'desktop_chrome'
        : 'desktop_non_chrome';

    return {
      isMobile: isMobile,
      isDesktopChrome: isDesktopChrome,
      isDesktopNonChrome: browserType === 'desktop_non_chrome',
      isDesktopChromium: isDesktopChrome,
      browserType: browserType,
      deviceClass: browserType,
    };
  }

  function isWorkspaceApproved() {
    if (typeof window.YEARLY_GWM_MARKETPLACE_APPROVED === 'boolean') {
      return window.YEARLY_GWM_MARKETPLACE_APPROVED;
    }
    return false;
  }

  function splitClasses(str) {
    return String(str || '')
      .split(/\s+/)
      .filter(Boolean);
  }

  function setLabel(el, text) {
    if (!el || typeof text !== 'string') return;
    var labelEl =
      typeof el.querySelector === 'function'
        ? el.querySelector('[data-install-label], [data-cta-label]')
        : null;
    if (labelEl) {
      labelEl.textContent = text;
    } else {
      el.textContent = text;
    }
  }

  function getLabel(el) {
    if (!el) return '';
    var labelEl =
      typeof el.querySelector === 'function'
        ? el.querySelector('[data-install-label], [data-cta-label]')
        : null;
    return labelEl ? String(labelEl.textContent || '').trim() : String(el.textContent || '').trim();
  }

  function toggleIcons(el, activeIcon) {
    if (!el || typeof el.querySelectorAll !== 'function') return;
    var icons = el.querySelectorAll('[data-install-icon]');
    for (var i = 0; i < icons.length; i++) {
      var icon = icons[i];
      var kind = icon.getAttribute('data-install-icon');
      icon.classList.toggle('hidden', kind !== activeIcon);
    }
  }

  function snapshotElementDefaults(el) {
    if (!el || el.getAttribute('data-device-cta-snapshotted') === 'true') {
      return;
    }
    el.setAttribute('data-device-cta-snapshotted', 'true');
    el.setAttribute('data-device-cta-default-class', el.className || '');
    el.setAttribute('data-device-cta-default-href', el.getAttribute('href') || '');
    el.setAttribute('data-device-cta-default-target', el.getAttribute('target') || '');
    el.setAttribute('data-device-cta-default-rel', el.getAttribute('rel') || '');
    el.setAttribute('data-device-cta-default-label', getLabel(el));
  }

  function restoreLinkAttrs(el, fallbackHref) {
    var defaultHref = el.getAttribute('data-device-cta-default-href') || fallbackHref || '';
    var defaultTarget = el.getAttribute('data-device-cta-default-target') || '';
    var defaultRel = el.getAttribute('data-device-cta-default-rel') || '';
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
  }

  function setExternalStoreLink(el, url, targetKey) {
    el.setAttribute('href', url);
    el.setAttribute('target', '_blank');
    el.setAttribute('rel', 'noopener noreferrer');
    el.setAttribute('data-cta-target', targetKey);
  }

  function showSecondary(el, useQuietStyle) {
    var defaultClass = el.getAttribute('data-device-cta-default-class') || '';
    var quietClass =
      el.getAttribute('data-cta-secondary-class') || el.getAttribute('data-install-quiet-class');
    var responsiveShow = el.getAttribute('data-gwm-responsive-show');
    var showClass = el.getAttribute('data-gwm-show-class');

    if (useQuietStyle && quietClass) {
      el.className = quietClass;
      return;
    }

    el.className = defaultClass;
    if (responsiveShow) {
      el.classList.add('hidden');
      splitClasses(responsiveShow).forEach(function (cls) {
        el.classList.add(cls);
      });
    } else {
      el.classList.remove('hidden');
      splitClasses(showClass).forEach(function (cls) {
        el.classList.add(cls);
      });
    }
  }

  function hideElement(el) {
    var defaultClass = el.getAttribute('data-device-cta-default-class') || el.className || '';
    var responsiveShow = el.getAttribute('data-gwm-responsive-show');
    var showClass = el.getAttribute('data-gwm-show-class');

    el.className = defaultClass;
    el.classList.add('hidden');
    splitClasses(responsiveShow).forEach(function (cls) {
      el.classList.remove(cls);
    });
    splitClasses(showClass).forEach(function (cls) {
      el.classList.remove(cls);
    });
  }

  function getDefaultWorkspaceLabel(slotName) {
    if (slotName === 'header' || slotName === 'quiz_header') {
      return 'Install Workspace Add-on';
    }
    return 'Install Workspace Add-on';
  }

  function getDefaultChromePrimaryLabel(el, slotName) {
    var explicit = el.getAttribute('data-cta-chrome-label');
    if (explicit) return explicit;
    var defaultLabel = el.getAttribute('data-device-cta-default-label');
    if (defaultLabel && defaultLabel !== 'Add to Calendar') return defaultLabel;
    if (slotName === 'mobile_menu' || slotName === 'bottom_install') {
      return 'Add to Chrome (Free)';
    }
    return 'Add to Chrome';
  }

  function getDefaultChromeSecondaryLabel(el, slotName) {
    var explicit = el.getAttribute('data-cta-chrome-secondary-label');
    if (explicit) return explicit;
    if (slotName === 'header' || slotName === 'quiz_header') {
      return 'Chrome Extension';
    }
    if (slotName === 'quiz_results') {
      return 'Chrome Extension (Desktop Chrome)';
    }
    return 'Using Chrome? Add Chrome Extension';
  }

  function getDefaultWorkspaceSecondaryLabel(el, slotName) {
    var explicit = el.getAttribute('data-cta-workspace-secondary-label');
    if (explicit) return explicit;
    var defaultLabel = el.getAttribute('data-device-cta-default-label');
    if (defaultLabel) return defaultLabel;
    if (slotName === 'mobile_menu') {
      return 'Get Google Workspace™ Add-on';
    }
    return 'Google Workspace™ Add-on';
  }

  function getHelperNoteText(slotName, context) {
    if (context.browserType === 'mobile') {
      if (slotName === 'quiz_results') {
        return 'Works inside Google Calendar on phone or any browser — no Chrome required.';
      }
      return 'Works in Google Calendar on iOS, Android & any browser — no Chrome required.';
    }
    if (context.browserType === 'desktop_non_chrome') {
      return 'Installs directly in Google Calendar on Safari, Firefox & mobile — no Chrome required.';
    }
    return '';
  }

  function updatePrimaryLink(primaryEl, slotName, context, approved) {
    if (!primaryEl) return;
    snapshotElementDefaults(primaryEl);

    var promoteWorkspace =
      approved && (context.browserType === 'mobile' || context.browserType === 'desktop_non_chrome');
    var defaultClass = primaryEl.getAttribute('data-device-cta-default-class') || '';
    var primaryOverrideClass = primaryEl.getAttribute('data-cta-primary-class');

    if (promoteWorkspace) {
      if (primaryOverrideClass) {
        primaryEl.className = primaryOverrideClass;
      } else {
        primaryEl.className = defaultClass;
      }
      setExternalStoreLink(primaryEl, WORKSPACE_ADDON_URL, 'workspace_marketplace');
      setLabel(
        primaryEl,
        primaryEl.getAttribute('data-cta-workspace-label') || getDefaultWorkspaceLabel(slotName)
      );
      toggleIcons(primaryEl, 'workspace');
      return;
    }

    // Desktop Chrome or Workspace release flag disabled
    primaryEl.className = defaultClass;
    if (context.browserType === 'desktop_chrome') {
      setExternalStoreLink(primaryEl, CHROME_STORE_URL, 'chrome_web_store');
      setLabel(primaryEl, getDefaultChromePrimaryLabel(primaryEl, slotName));
      toggleIcons(primaryEl, 'chrome');
    } else {
      // Flag is false on mobile / non-Chrome: never promote Workspace URL; keep static fallback or Chrome URL
      restoreLinkAttrs(primaryEl, CHROME_STORE_URL);
      var defaultLabel = primaryEl.getAttribute('data-device-cta-default-label');
      if (defaultLabel) {
        setLabel(primaryEl, defaultLabel);
      }
      toggleIcons(primaryEl, 'chrome');
    }
  }

  function updateSecondaryLink(secondaryEl, slotName, context, approved) {
    if (!secondaryEl) return;
    snapshotElementDefaults(secondaryEl);

    var promoteWorkspace =
      approved && (context.browserType === 'mobile' || context.browserType === 'desktop_non_chrome');

    if (promoteWorkspace && context.browserType === 'mobile') {
      hideElement(secondaryEl);
      return;
    }

    if (promoteWorkspace && context.browserType === 'desktop_non_chrome') {
      setExternalStoreLink(secondaryEl, CHROME_STORE_URL, 'chrome_web_store');
      setLabel(secondaryEl, getDefaultChromeSecondaryLabel(secondaryEl, slotName));
      toggleIcons(secondaryEl, '');
      showSecondary(secondaryEl, true);
      return;
    }

    if (approved) {
      setExternalStoreLink(secondaryEl, WORKSPACE_ADDON_URL, 'workspace_marketplace');
      setLabel(secondaryEl, getDefaultWorkspaceSecondaryLabel(secondaryEl, slotName));
      toggleIcons(secondaryEl, 'workspace');
      showSecondary(secondaryEl, false);
      return;
    }

    // Workspace flag disabled: never expose Workspace Marketplace URL
    secondaryEl.removeAttribute('href');
    secondaryEl.removeAttribute('target');
    secondaryEl.removeAttribute('rel');
    secondaryEl.removeAttribute('data-cta-target');
    hideElement(secondaryEl);
  }

  function adaptCtaGroup(groupEl, context, approved) {
    var slotName =
      groupEl.getAttribute('data-cta-slot') || groupEl.getAttribute('data-install-slot') || '';
    groupEl.setAttribute('data-detected-device', context.browserType);

    var primaryEl = groupEl.querySelector('[data-install-cta="primary"]');
    var secondaryEl = groupEl.querySelector('[data-install-cta="secondary"]');
    var noteEl = groupEl.querySelector('[data-install-cta="note"], [data-install-note]');

    updatePrimaryLink(primaryEl, slotName, context, approved);
    updateSecondaryLink(secondaryEl, slotName, context, approved);

    if (noteEl) {
      var promoteWorkspace =
        approved &&
        (context.browserType === 'mobile' || context.browserType === 'desktop_non_chrome');
      var customNote =
        context.browserType === 'mobile'
          ? noteEl.getAttribute('data-cta-mobile-note')
          : noteEl.getAttribute('data-cta-non-chrome-note');
      var noteText = customNote || getHelperNoteText(slotName, context);
      if (promoteWorkspace && noteText) {
        noteEl.textContent = noteText;
        noteEl.classList.remove('hidden');
      } else {
        noteEl.classList.add('hidden');
      }
    }
  }

  function adaptStandaloneLink(linkEl, context, approved) {
    var slotName =
      linkEl.getAttribute('data-cta-slot') || linkEl.getAttribute('data-cta-location') || '';
    updatePrimaryLink(linkEl, slotName, context, approved);
  }

  function adaptChromeOnlyElement(el, context, approved) {
    snapshotElementDefaults(el);
    if (approved && context.browserType === 'mobile') {
      hideElement(el);
    } else {
      var defaultClass = el.getAttribute('data-device-cta-default-class') || '';
      el.className = defaultClass;
    }
  }

  function resolveContext(options) {
    if (options && typeof options === 'string' && VALID_DEVICE_CLASSES[options]) {
      return {
        isMobile: options === 'mobile',
        isDesktopChrome: options === 'desktop_chrome',
        isDesktopNonChrome: options === 'desktop_non_chrome',
        isDesktopChromium: options === 'desktop_chrome',
        browserType: options,
        deviceClass: options,
      };
    }
    if (options && typeof options === 'object' && options.browserType && VALID_DEVICE_CLASSES[options.browserType]) {
      return {
        isMobile: options.browserType === 'mobile',
        isDesktopChrome: options.browserType === 'desktop_chrome',
        isDesktopNonChrome: options.browserType === 'desktop_non_chrome',
        isDesktopChromium: options.browserType === 'desktop_chrome',
        browserType: options.browserType,
        deviceClass: options.browserType,
      };
    }
    return detectDeviceContext(options);
  }

  function applyDeviceAwareCtas(options) {
    var context = resolveContext(options);
    var approved = isWorkspaceApproved();
    lastAppliedDeviceClass = context.browserType;

    if (document && document.documentElement) {
      document.documentElement.setAttribute('data-yearly-device', context.browserType);
    }

    var groups = document.querySelectorAll('[data-install-cta="group"]');
    for (var i = 0; i < groups.length; i++) {
      adaptCtaGroup(groups[i], context, approved);
    }

    var singles = document.querySelectorAll('[data-install-cta="single"]');
    for (var j = 0; j < singles.length; j++) {
      adaptStandaloneLink(singles[j], context, approved);
    }

    var chromeOnlyEls = document.querySelectorAll('[data-install-cta="chrome-only"]');
    for (var k = 0; k < chromeOnlyEls.length; k++) {
      adaptChromeOnlyElement(chromeOnlyEls[k], context, approved);
    }

    if (window.YearlyAnalytics) {
      if (typeof window.YearlyAnalytics.setContext === 'function') {
        window.YearlyAnalytics.setContext({
          device_type: context.browserType,
          detected_platform: context.browserType,
        });
      }
      if (typeof window.YearlyAnalytics.decorateLinks === 'function') {
        window.YearlyAnalytics.decorateLinks();
      }
    }

    return context;
  }

  function handleResize() {
    if (resizeTimer !== null) {
      clearTimeout(resizeTimer);
    }
    resizeTimer = setTimeout(function () {
      resizeTimer = null;
      var nextContext = detectDeviceContext();
      if (nextContext.browserType !== lastAppliedDeviceClass) {
        applyDeviceAwareCtas(nextContext);
      }
    }, 120);
  }

  function init() {
    applyDeviceAwareCtas();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  if (typeof window.addEventListener === 'function') {
    window.addEventListener('resize', handleResize);
  }

  window.YearlyDeviceCta = {
    _initialized: true,
    urls: {
      chromeWebStore: CHROME_STORE_URL,
      workspaceMarketplace: WORKSPACE_ADDON_URL,
    },
    detectDeviceContext: detectDeviceContext,
    applyDeviceAwareCtas: applyDeviceAwareCtas,
  };
})(window, document);
