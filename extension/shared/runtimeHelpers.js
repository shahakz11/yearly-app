/**
 * Shared runtime utility for Chrome Extension MV3 content script, popup,
 * storage, import parser, and background service worker.
 *
 * Centralizes:
 * - UMD/global/CommonJS module resolvers (CoreEngine, Telemetry, A11yHelpers,
 *   AriaCompositeController, GreetingShareProfileUI)
 * - HTTPS URL normalization and FloristOne affiliate ID resolution
 * - Shared Gregorian calendar constants (MONTH_NAMES, MONTH_SHORT,
 *   MAX_DAYS_PER_MONTH) and leap-year calculation
 */
(function (root, factory) {
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = factory(root);
  } else if (typeof define === 'function' && define.amd) {
    define([], function () {
      return factory(root);
    });
  } else {
    var helpersModule = factory(root);
    root.AutoGifterRuntimeHelpers = helpersModule;
    if (typeof globalThis !== 'undefined') {
      globalThis.AutoGifterRuntimeHelpers = helpersModule;
    }
  }
})(
  typeof globalThis !== 'undefined'
    ? globalThis
    : typeof self !== 'undefined'
      ? self
      : typeof window !== 'undefined'
        ? window
        : this,
  function (root) {
    'use strict';

    var DEFAULT_FLORIST_ONE_AFFILIATE_ID = '2026097209';

    var MONTH_NAMES = Object.freeze([
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December',
    ]);

    var MONTH_SHORT = Object.freeze([
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ]);

    var MAX_DAYS_PER_MONTH = Object.freeze([31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);

    function isLeapYear(year) {
      return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    }

    function normalizeHttpsUrl(url) {
      if (!url) return '';
      return String(url)
        .trim()
        .replace(/^http:\/\//i, 'https://');
    }

    function trimNonEmpty(value) {
      if (value === null || value === undefined) return '';
      var trimmed = String(value).trim();
      return trimmed || '';
    }

    function resolveConfiguredAffiliateId(options) {
      var opts = options && typeof options === 'object' ? options : {};
      var explicitId = trimNonEmpty(opts.explicitAffiliateId);
      if (explicitId) return explicitId;

      var cachedId = trimNonEmpty(opts.cachedAffiliateId);
      if (cachedId) return cachedId;

      var settingsId = trimNonEmpty(opts.settings && opts.settings.floristAffiliateId);
      if (settingsId) return settingsId;

      var coreId = trimNonEmpty(opts.core && opts.core.FLORIST_ONE_AFFILIATE_ID);
      if (coreId) return coreId;

      return DEFAULT_FLORIST_ONE_AFFILIATE_ID;
    }

    function resolveGlobal(globalName, targetRoot) {
      if (targetRoot && targetRoot[globalName]) return targetRoot[globalName];
      if (root && root[globalName]) return root[globalName];
      if (typeof window !== 'undefined' && window[globalName]) return window[globalName];
      if (typeof globalThis !== 'undefined' && globalThis[globalName]) {
        return globalThis[globalName];
      }
      if (typeof self !== 'undefined' && self[globalName]) return self[globalName];
      return null;
    }

    function getCoreEngine(options) {
      var opts = typeof options === 'boolean' ? { required: options } : options || {};
      var globalCore = resolveGlobal('AutoGifterCore', opts.root);
      if (globalCore) return globalCore;

      if (typeof require === 'function') {
        try {
          return require('../core/CoreEngine.js');
        } catch (_e) {
          try {
            return require('../../shared/CoreEngine.js');
          } catch (_err) {
            // Fall through to required/null handling below
          }
        }
      }

      if (opts.required) {
        throw new Error('AutoGifterCore not available');
      }
      return null;
    }

    function getTelemetry(options) {
      var opts = options && typeof options === 'object' ? options : {};
      var globalTelemetry = resolveGlobal('AutoGifterTelemetry', opts.root);
      if (globalTelemetry) return globalTelemetry;

      if (typeof require === 'function') {
        try {
          return require('../core/telemetry.js');
        } catch (_e) {
          return null;
        }
      }
      return null;
    }

    function getA11yHelpers(options) {
      var opts = options && typeof options === 'object' ? options : {};
      var globalA11y = resolveGlobal('AutoGifterA11yHelpers', opts.root);
      if (globalA11y) return globalA11y;

      if (typeof require === 'function') {
        try {
          return require('./a11yHelpers.js');
        } catch (_e) {
          return null;
        }
      }
      return null;
    }

    function getAriaCompositeController(options) {
      var opts = options && typeof options === 'object' ? options : {};
      var globalComposite = resolveGlobal('AutoGifterAriaCompositeController', opts.root);
      if (globalComposite) return globalComposite;

      if (typeof require === 'function') {
        try {
          return require('./ariaCompositeController.js');
        } catch (_e) {
          return null;
        }
      }
      return null;
    }

    function getGreetingShareProfileUI(options) {
      var opts = options && typeof options === 'object' ? options : {};
      var globalGreetingUI = resolveGlobal('AutoGifterGreetingShareProfileUI', opts.root);
      if (globalGreetingUI) return globalGreetingUI;

      if (typeof require === 'function') {
        try {
          return require('./greetingShareProfileUI.js');
        } catch (_e) {
          return null;
        }
      }
      return null;
    }

    return {
      MONTH_NAMES: MONTH_NAMES,
      MONTH_SHORT: MONTH_SHORT,
      MAX_DAYS_PER_MONTH: MAX_DAYS_PER_MONTH,
      isLeapYear: isLeapYear,
      normalizeHttpsUrl: normalizeHttpsUrl,
      resolveConfiguredAffiliateId: resolveConfiguredAffiliateId,
      getCoreEngine: getCoreEngine,
      getTelemetry: getTelemetry,
      getA11yHelpers: getA11yHelpers,
      getAriaCompositeController: getAriaCompositeController,
      getGreetingShareProfileUI: getGreetingShareProfileUI,
    };
  }
);
