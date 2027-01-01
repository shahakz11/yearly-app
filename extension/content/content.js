/**
 * Auto-Gifter Calendar Content Script (Universal Injection & UI)
 *
 * Scans Google Calendar DOM for celebration events (birthdays, anniversaries, milestones),
 * injects responsive 🎁 badges without breaking calendar layout, and opens a
 * modal with 1-click FloristOne bouquets, gift cards, greeting generator, and 1-tap WhatsApp/Email sharing.
 */
(function (root, factory) {
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = factory(root);
  } else if (typeof define === 'function' && define.amd) {
    define([], function () {
      return factory(root);
    });
  } else {
    var contentModule = factory(root);
    root.AutoGifterContent = contentModule;
    if (typeof globalThis !== 'undefined') {
      globalThis.AutoGifterContent = contentModule;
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

    var cachedRuntimeHelpers = null;
    try {
      if (typeof require === 'function') {
        cachedRuntimeHelpers = require('../shared/runtimeHelpers.js');
      }
    } catch (_e) {}

    function getRuntimeHelpers() {
      if (typeof AutoGifterRuntimeHelpers !== 'undefined') return AutoGifterRuntimeHelpers;
      if (root && root.AutoGifterRuntimeHelpers) return root.AutoGifterRuntimeHelpers;
      if (typeof window !== 'undefined' && window.AutoGifterRuntimeHelpers) {
        return window.AutoGifterRuntimeHelpers;
      }
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterRuntimeHelpers) {
        return globalThis.AutoGifterRuntimeHelpers;
      }
      if (cachedRuntimeHelpers) return cachedRuntimeHelpers;
      try {
        cachedRuntimeHelpers = require('../shared/runtimeHelpers.js');
        return cachedRuntimeHelpers;
      } catch (_e) {
        return null;
      }
    }

    function normalizeHttpsUrl(url) {
      return getRuntimeHelpers().normalizeHttpsUrl(url);
    }

    function getCoreEngine() {
      return getRuntimeHelpers().getCoreEngine({ required: true, root: root });
    }

    var settledPartnerConfigPromises = [];

    function getPartnerConfig() {
      if (typeof AutoGifterPartnerConfig !== 'undefined' && AutoGifterPartnerConfig) {
        return AutoGifterPartnerConfig;
      }
      if (root && root.AutoGifterPartnerConfig) return root.AutoGifterPartnerConfig;
      if (typeof window !== 'undefined' && window.AutoGifterPartnerConfig) {
        return window.AutoGifterPartnerConfig;
      }
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterPartnerConfig) {
        return globalThis.AutoGifterPartnerConfig;
      }
      return null;
    }

    function isPartnerConfigReadySettled(promise) {
      return settledPartnerConfigPromises.indexOf(promise) !== -1;
    }

    function markPartnerConfigReadySettled(promise) {
      if (promise && settledPartnerConfigPromises.indexOf(promise) === -1) {
        settledPartnerConfigPromises.push(promise);
      }
    }

    (function trackInitialPartnerConfigReady() {
      var initialPartnerConfig = getPartnerConfig();
      if (
        initialPartnerConfig &&
        initialPartnerConfig.ready &&
        typeof initialPartnerConfig.ready.then === 'function'
      ) {
        var trackedPromise = initialPartnerConfig.ready;
        Promise.resolve(trackedPromise)
          .catch(function () {})
          .then(function () {
            markPartnerConfigReadySettled(trackedPromise);
          });
      }
    })();

    function getCalendarDomAdapter() {
      if (typeof AutoGifterCalendarDomAdapter !== 'undefined') return AutoGifterCalendarDomAdapter;
      if (root && root.AutoGifterCalendarDomAdapter) return root.AutoGifterCalendarDomAdapter;
      if (typeof window !== 'undefined' && window.AutoGifterCalendarDomAdapter)
        return window.AutoGifterCalendarDomAdapter;
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterCalendarDomAdapter)
        return globalThis.AutoGifterCalendarDomAdapter;
      try {
        return require('./calendarDomAdapter.js');
      } catch (_e) {
        throw new Error('AutoGifterCalendarDomAdapter not available');
      }
    }

    function getA11yHelpers() {
      return getRuntimeHelpers().getA11yHelpers({ root: root });
    }

    function formatLabelInName(visibleLabel, contextSuffix) {
      var a11y = getA11yHelpers();
      if (a11y && typeof a11y.buildLabelInName === 'function') {
        return a11y.buildLabelInName(visibleLabel, contextSuffix);
      }
      var cleanLabel = String(visibleLabel || '').trim();
      var cleanSuffix = String(contextSuffix || '').trim();
      if (!cleanLabel) return cleanSuffix;
      if (!cleanSuffix) return cleanLabel;
      return cleanLabel.replace(/:+$/, '').trim() + ': ' + cleanSuffix;
    }

    function getAriaCompositeController() {
      return getRuntimeHelpers().getAriaCompositeController({ root: root });
    }

    function getGreetingShareProfileUI() {
      return getRuntimeHelpers().getGreetingShareProfileUI({ root: root });
    }

    function getChromeStorage() {
      if (typeof AutoGifterChromeStorage !== 'undefined') return AutoGifterChromeStorage;
      if (root && root.AutoGifterChromeStorage) return root.AutoGifterChromeStorage;
      if (typeof window !== 'undefined' && window.AutoGifterChromeStorage)
        return window.AutoGifterChromeStorage;
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterChromeStorage)
        return globalThis.AutoGifterChromeStorage;
      try {
        return require('../shared/chromeStorage.js');
      } catch (_e) {
        return null;
      }
    }

    function getFloralControlsUI() {
      if (typeof AutoGifterFloralControlsUI !== 'undefined') return AutoGifterFloralControlsUI;
      if (root && root.AutoGifterFloralControlsUI) return root.AutoGifterFloralControlsUI;
      if (typeof window !== 'undefined' && window.AutoGifterFloralControlsUI)
        return window.AutoGifterFloralControlsUI;
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterFloralControlsUI)
        return globalThis.AutoGifterFloralControlsUI;
      try {
        return require('../shared/floralControlsUI.js');
      } catch (_e) {
        return null;
      }
    }

    var currentObserver = null;
    var mainContainerObserver = null;
    var mainResizeObserver = null;
    var themeMutationObserver = null;
    var observedMainElement = null;
    var debounceTimer = null;
    var cacheRefreshTimer = null;
    var activeObserverScheduleRefresh = null;
    var lastCachedCelebrationsSignature = null;
    var pendingLocalCacheWriteList = null;
    var OAUTH_CACHE_STATUS_UNKNOWN = 'unknown';
    var OAUTH_CACHE_STATUS_DATED = 'oauth_dated';
    var OAUTH_CACHE_STATUS_DOM_FALLBACK = 'dom_fallback';
    var oauthCacheStatus = OAUTH_CACHE_STATUS_UNKNOWN;
    var oauthCacheStateVersion = 0;
    var hasKnownDatedOAuthCache = false;
    var cachedAffiliateId = null;
    var cachedRecipientRegion = null;
    var cachedReminderDays = null;
    var cachedRemindersMuted = false;
    var activeModalRegionController = null;
    var activeModalStatusRenderer = null;
    var MAX_PENDING_SCAN_ROOTS = 50;
    var chipClassificationCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
    var chipToBadgeMap = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
    var badgeToChipMap = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
    var activeBadgePairs = [];
    var chipKeyCounter = 0;
    var resizeListenerAttached = false;
    var colorSchemeMediaListenerAttached = false;
    var pagehideListenerAttached = false;
    var resizeRafScheduled = false;
    var themeRefreshRafScheduled = false;
    var themeRefreshRafId = null;
    var BADGE_TARGET_SIZE_PX = 24;
    var BADGE_RIGHT_INSET_PX = 2;
    var BADGE_TALL_CHIP_THRESHOLD_PX = 34;
    var BADGE_TALL_CHIP_TOP_INSET_PX = 4;
    var IGNORED_EVENTS_KEY = 'autogifter_ignored_events';
    var ignoredEventsCache = [];
    var ignoredEventsLoadedFromSync = false;
    var ignoredEventsVersion = 0;

    function normalizeIgnoredTitle(title) {
      return String(title || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
    }

    function readIgnoredFromLocalStorage() {
      try {
        if (typeof localStorage !== 'undefined') {
          var raw = localStorage.getItem(IGNORED_EVENTS_KEY);
          if (raw) {
            var parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) return parsed;
          }
        }
      } catch (_) {}
      return [];
    }

    function writeIgnoredToLocalStorage(list) {
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(IGNORED_EVENTS_KEY, JSON.stringify(list));
        }
      } catch (_) {}
    }

    function loadIgnoredEvents() {
      var localList = readIgnoredFromLocalStorage();
      if (localList.length > 0 && !ignoredEventsLoadedFromSync) {
        ignoredEventsCache = localList;
        ignoredEventsVersion += 1;
      }

      function applyLoaded(list) {
        ignoredEventsLoadedFromSync = true;
        ignoredEventsCache = list;
        ignoredEventsVersion += 1;
        writeIgnoredToLocalStorage(ignoredEventsCache);
        if (typeof document !== 'undefined' && document.body && activeBadgePairs.length > 0) {
          scanAndInjectBadges(document.body);
        }
      }

      var chromeStorage = getChromeStorage();

      function loadFromSyncFallback() {
        if (chromeStorage && chromeStorage.isAvailable('sync', 'get')) {
          chromeStorage.get('sync', [IGNORED_EVENTS_KEY], function (res) {
            if (!res.ok) return;
            ignoredEventsLoadedFromSync = true;
            if (res.data && Array.isArray(res.data[IGNORED_EVENTS_KEY])) {
              applyLoaded(res.data[IGNORED_EVENTS_KEY]);
            }
          });
        }
      }

      if (chromeStorage && chromeStorage.isAvailable('local', 'get')) {
        var dispatched = chromeStorage.get('local', [IGNORED_EVENTS_KEY], function (res) {
          if (!res.ok) return;
          if (res.data && Array.isArray(res.data[IGNORED_EVENTS_KEY])) {
            applyLoaded(res.data[IGNORED_EVENTS_KEY]);
          } else {
            loadFromSyncFallback();
          }
        });
        if (dispatched) return;
      }

      loadFromSyncFallback();
    }

    function getActiveIgnoredEvents() {
      if (ignoredEventsCache.length > 0 || ignoredEventsLoadedFromSync) {
        return ignoredEventsCache;
      }
      var localList = readIgnoredFromLocalStorage();
      if (localList.length > 0) {
        ignoredEventsCache = localList;
      }
      return ignoredEventsCache;
    }

    function isChipEventIgnored(eventId, title) {
      var list = getActiveIgnoredEvents();
      if (!Array.isArray(list) || list.length === 0) return false;
      var idStr = eventId ? String(eventId).trim() : '';
      var normTitle = normalizeIgnoredTitle(title);
      for (var i = 0; i < list.length; i++) {
        var entry = list[i];
        if (!entry) continue;
        if (idStr && entry.id && String(entry.id).trim() === idStr) {
          return true;
        }
        var entryNorm = entry.normalizedTitle || normalizeIgnoredTitle(entry.title);
        if (normTitle && entryNorm && entryNorm === normTitle) {
          return true;
        }
      }
      return false;
    }

    var GIFT_HISTORY_KEY = 'autogifter_gift_history';
    var cachedGiftHistory = [];
    var CACHED_CELEBRATIONS_KEY = 'autogifter_cached_celebrations';
    var cachedCelebrationsList = [];

    function decodeDomEventId(rawValue) {
      var adapter = null;
      try {
        adapter = getCalendarDomAdapter();
      } catch (_) {}
      if (adapter && typeof adapter.decodeCalendarDomEventId === 'function') {
        return adapter.decodeCalendarDomEventId(rawValue);
      }
      var raw = rawValue === null || rawValue === undefined ? '' : String(rawValue).trim();
      return { eventId: raw, calendarId: '', rawDomEventId: raw };
    }

    function readLocalCachedCelebrationsSync() {
      try {
        if (typeof localStorage !== 'undefined') {
          var raw = localStorage.getItem(CACHED_CELEBRATIONS_KEY);
          if (raw) {
            var parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) return parsed;
          }
        }
      } catch (_) {}
      return null;
    }

    function cancelScheduledCelebrationCacheRefresh() {
      if (cacheRefreshTimer) {
        clearTimeout(cacheRefreshTimer);
        cacheRefreshTimer = null;
      }
    }

    function setOAuthCacheStatus(nextStatus) {
      var prevStatus = oauthCacheStatus;
      oauthCacheStatus = nextStatus;
      hasKnownDatedOAuthCache = nextStatus === OAUTH_CACHE_STATUS_DATED;
      if (nextStatus === OAUTH_CACHE_STATUS_DATED) {
        cancelScheduledCelebrationCacheRefresh();
      }
      return prevStatus;
    }

    function scheduleActiveFallbackCelebrationRefresh(delayMs) {
      if (oauthCacheStatus !== OAUTH_CACHE_STATUS_DOM_FALLBACK || hasKnownDatedOAuthCache) {
        return;
      }
      if (typeof activeObserverScheduleRefresh === 'function') {
        activeObserverScheduleRefresh(typeof delayMs === 'number' ? delayMs : 250);
      }
    }

    function loadCachedCelebrationsCache() {
      var local = readLocalCachedCelebrationsSync();
      if (Array.isArray(local)) {
        cachedCelebrationsList = local;
        if (hasDatedOAuthCache(local)) {
          setOAuthCacheStatus(OAUTH_CACHE_STATUS_DATED);
        }
      }
      var chromeStorage = getChromeStorage();
      if (chromeStorage && chromeStorage.isAvailable('local', 'get')) {
        var loadVersion = oauthCacheStateVersion;
        chromeStorage.get('local', [CACHED_CELEBRATIONS_KEY], function (res) {
          if (loadVersion !== oauthCacheStateVersion) return;
          if (!res.ok) {
            if (oauthCacheStatus === OAUTH_CACHE_STATUS_UNKNOWN) {
              setOAuthCacheStatus(OAUTH_CACHE_STATUS_DOM_FALLBACK);
              scheduleActiveFallbackCelebrationRefresh();
            }
            return;
          }
          var storedList =
            res.data && Array.isArray(res.data[CACHED_CELEBRATIONS_KEY])
              ? res.data[CACHED_CELEBRATIONS_KEY]
              : [];
          cachedCelebrationsList = storedList;
          var nextStatus = hasDatedOAuthCache(storedList)
            ? OAUTH_CACHE_STATUS_DATED
            : OAUTH_CACHE_STATUS_DOM_FALLBACK;
          var prevStatus = setOAuthCacheStatus(nextStatus);
          if (
            nextStatus === OAUTH_CACHE_STATUS_DOM_FALLBACK &&
            prevStatus !== OAUTH_CACHE_STATUS_DOM_FALLBACK
          ) {
            scheduleActiveFallbackCelebrationRefresh();
          }
        });
      } else if (oauthCacheStatus === OAUTH_CACHE_STATUS_UNKNOWN) {
        setOAuthCacheStatus(OAUTH_CACHE_STATUS_DOM_FALLBACK);
      }
    }

    function getActiveCachedCelebrationsList() {
      var syncFromChrome = null;
      var chromeStorage = getChromeStorage();
      if (chromeStorage && chromeStorage.isAvailable('local', 'get')) {
        chromeStorage.get('local', [CACHED_CELEBRATIONS_KEY], function (res) {
          if (!res.ok) return;
          if (res.data && Array.isArray(res.data[CACHED_CELEBRATIONS_KEY])) {
            syncFromChrome = res.data[CACHED_CELEBRATIONS_KEY];
            cachedCelebrationsList = syncFromChrome;
          }
        });
      }
      if (Array.isArray(syncFromChrome) && syncFromChrome.length > 0) {
        return syncFromChrome;
      }
      if (Array.isArray(cachedCelebrationsList) && cachedCelebrationsList.length > 0) {
        return cachedCelebrationsList;
      }
      var storage = getStorageHelper();
      if (storage && typeof storage.getCachedCelebrations === 'function') {
        var fromStorage = storage.getCachedCelebrations();
        if (Array.isArray(fromStorage) && fromStorage.length > 0) {
          return fromStorage;
        }
      }
      var local = readLocalCachedCelebrationsSync();
      if (Array.isArray(local) && local.length > 0) {
        cachedCelebrationsList = local;
        return local;
      }
      return cachedCelebrationsList;
    }

    function findCachedCelebrationForEvent(eventId, calendarId, rawDomEventId) {
      var list = getActiveCachedCelebrationsList();
      if (!Array.isArray(list) || list.length === 0) return null;
      var targetId = String(eventId || '').trim();
      var targetRawId = String(rawDomEventId || '').trim();
      var targetCal = String(calendarId || '')
        .trim()
        .toLowerCase();
      if (!targetId && !targetRawId) return null;

      var fallbackMatch = null;
      for (var i = 0; i < list.length; i++) {
        var item = list[i];
        if (!item) continue;
        var itemId = String(item.id || '').trim();
        var itemMasterId = String(item.recurringEventId || '').trim();
        var idMatches =
          (targetId &&
            (itemId === targetId ||
              (itemMasterId && itemMasterId === targetId) ||
              (itemId && targetId.indexOf(itemId + '_') === 0) ||
              (itemId && itemId.indexOf(targetId + '_') === 0))) ||
          (targetRawId && itemId === targetRawId);
        if (!idMatches) continue;
        var itemCal = String(item.calendarId || '')
          .trim()
          .toLowerCase();
        if (
          !targetCal ||
          targetCal === 'primary' ||
          itemCal === targetCal ||
          itemCal === 'primary'
        ) {
          return item;
        }
        if (!fallbackMatch) {
          fallbackMatch = item;
        }
      }
      return fallbackMatch;
    }

    function getStorageHelper() {
      if (typeof AutoGifterStorage !== 'undefined') return AutoGifterStorage;
      if (root && root.AutoGifterStorage) return root.AutoGifterStorage;
      if (typeof window !== 'undefined' && window.AutoGifterStorage)
        return window.AutoGifterStorage;
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterStorage)
        return globalThis.AutoGifterStorage;
      return null;
    }

    function resolveEventYear(obj) {
      if (obj && typeof obj.year === 'number' && isFinite(obj.year) && obj.year >= 1970) {
        return Math.round(obj.year);
      }
      var dateStr = (obj && (obj.eventDate || obj.date)) || '';
      if (dateStr) {
        var m = String(dateStr)
          .trim()
          .match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (m) return parseInt(m[1], 10);
        var dt = new Date(dateStr);
        if (!isNaN(dt.getTime())) return dt.getFullYear();
      }
      if (obj && obj.timestamp) {
        var ts = new Date(obj.timestamp);
        if (!isNaN(ts.getTime())) return ts.getFullYear();
      }
      return new Date().getFullYear();
    }

    function matchesGiftRecord(record, target) {
      var storage = getStorageHelper();
      if (storage && typeof storage.matchesGiftHistoryRecord === 'function') {
        return storage.matchesGiftHistoryRecord(record, target);
      }
      if (!record || !target || record.status === 'undone') return false;
      if (resolveEventYear(record) !== resolveEventYear(target)) return false;

      var recId = String(record.eventId || '').trim();
      var targetId = String(target.eventId || target.id || '').trim();
      var targetRawId = String(target.rawEventId || target.rawDomEventId || '').trim();
      if (recId && targetId && recId === targetId) return true;
      if (recId && targetRawId && recId === targetRawId) return true;
      if (recId && targetId) {
        var decodedRec = decodeDomEventId(recId);
        if (decodedRec && decodedRec.eventId && decodedRec.eventId === targetId) return true;
      }

      var recName = String(record.recipientName || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
      var targetName = String(target.recipientName || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
      if (!recName || !targetName || recName !== targetName) return false;

      var recDate = String(record.eventDate || record.date || '').trim();
      var targetDate = String(target.eventDate || target.date || '').trim();
      if (recDate && targetDate) return recDate === targetDate;
      return true;
    }

    function readLocalGiftHistorySync() {
      try {
        if (typeof localStorage !== 'undefined') {
          var raw = localStorage.getItem(GIFT_HISTORY_KEY);
          if (raw) {
            var parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) return parsed;
          }
        }
      } catch (_) {}
      return null;
    }

    function loadGiftHistoryCache() {
      var local = readLocalGiftHistorySync();
      if (Array.isArray(local)) {
        cachedGiftHistory = local;
      }
      var chromeStorage = getChromeStorage();
      if (chromeStorage && chromeStorage.isAvailable('local', 'get')) {
        chromeStorage.get('local', [GIFT_HISTORY_KEY], function (res) {
          if (!res.ok) return;
          if (res.data && Array.isArray(res.data[GIFT_HISTORY_KEY])) {
            cachedGiftHistory = res.data[GIFT_HISTORY_KEY];
            refreshTrackedBadgeSentStates();
          }
        });
      }
    }

    var RECIPIENT_PROFILES_KEY = 'autogifter_recipient_profiles';
    var MAX_MODAL_NOTE_LENGTH = 300;
    var MAX_MODAL_PROFILE_TAGS = 10;
    var MAX_MODAL_TAG_LENGTH = 40;
    var MAX_MODAL_SHIPPING_STREET_LENGTH = 100;
    var MAX_MODAL_SHIPPING_UNIT_LENGTH = 30;
    var MAX_MODAL_SHIPPING_CITY_LENGTH = 60;
    var MAX_MODAL_SHIPPING_STATE_LENGTH = 30;
    var MAX_MODAL_SHIPPING_POSTAL_LENGTH = 16;
    var MAX_MODAL_RECIPIENT_PHONE_LENGTH = 30;
    var MODAL_NOTES_DEBOUNCE_MS = 400;
    var VALID_MODAL_TONES = ['warm', 'fun', 'formal'];
    var VALID_MODAL_RELATIONSHIPS = ['friend', 'family', 'partner', 'colleague', 'client'];
    var cachedRecipientProfiles = {};
    var activeModalProfileController = null;

    function normalizeModalRecipientKey(name) {
      var core = getCoreEngine();
      if (core && typeof core.normalizeRecipientKey === 'function') {
        return core.normalizeRecipientKey(name);
      }
      if (name === null || name === undefined) return '';
      var str = String(name).replace(/[’`]/g, "'");
      if (typeof str.normalize === 'function') {
        str = str.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
      }
      return str
        .replace(/'s\b/gi, '')
        .replace(/^[\s.,;:!?~*#_"'()[\]{}<>-]+|[\s.,;:!?~*#_"'()[\]{}<>-]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
    }

    function sanitizeModalTags(tagsInput) {
      if (!Array.isArray(tagsInput)) return [];
      var out = [];
      var seen = {};
      for (var i = 0; i < tagsInput.length && out.length < MAX_MODAL_PROFILE_TAGS; i++) {
        if (typeof tagsInput[i] !== 'string') continue;
        var t = tagsInput[i].replace(/\s+/g, ' ').trim().slice(0, MAX_MODAL_TAG_LENGTH).trim();
        if (!t) continue;
        var lower = t.toLowerCase();
        if (seen[lower]) continue;
        seen[lower] = true;
        out.push(t);
      }
      return out;
    }

    function sanitizeModalShippingField(val, maxLen) {
      if (val === null || val === undefined) return '';
      var raw = String(val);
      var out = '';
      for (var i = 0; i < raw.length; i++) {
        var c = raw.charCodeAt(i);
        out += c < 32 || c === 127 ? ' ' : raw.charAt(i);
      }
      return out.replace(/\s+/g, ' ').trim().slice(0, maxLen).trim();
    }

    function sanitizeModalPostalCode(rawZip, core) {
      var trimmed = sanitizeModalShippingField(rawZip, MAX_MODAL_SHIPPING_POSTAL_LENGTH);
      if (!trimmed) return '';
      if (core && typeof core.validateDeliveryPostalCode === 'function') {
        var zipRes = core.validateDeliveryPostalCode(trimmed);
        if (zipRes.isSupported && zipRes.normalized) {
          return zipRes.normalized;
        }
      }
      return trimmed;
    }

    function sanitizeModalShippingAddress(rawAddress, core) {
      if (!rawAddress || typeof rawAddress !== 'object' || Array.isArray(rawAddress)) {
        return null;
      }
      var street = sanitizeModalShippingField(rawAddress.street, MAX_MODAL_SHIPPING_STREET_LENGTH);
      var unit = sanitizeModalShippingField(rawAddress.unit, MAX_MODAL_SHIPPING_UNIT_LENGTH);
      var city = sanitizeModalShippingField(rawAddress.city, MAX_MODAL_SHIPPING_CITY_LENGTH);
      var state = sanitizeModalShippingField(rawAddress.state, MAX_MODAL_SHIPPING_STATE_LENGTH);
      var postalCode = sanitizeModalPostalCode(rawAddress.postalCode, core);
      if (!street && !unit && !city && !state && !postalCode) {
        return null;
      }
      return {
        street: street,
        unit: unit,
        city: city,
        state: state,
        postalCode: postalCode,
      };
    }

    function sanitizeModalRecipientPhone(rawPhone) {
      return sanitizeModalShippingField(rawPhone, MAX_MODAL_RECIPIENT_PHONE_LENGTH);
    }

    function sanitizeModalProfile(raw) {
      if (!raw || typeof raw !== 'object') return null;
      var rawTone = typeof raw.tone === 'string' ? raw.tone.trim().toLowerCase() : '';
      var tone = VALID_MODAL_TONES.indexOf(rawTone) !== -1 ? rawTone : 'warm';
      var rawRel =
        typeof raw.relationship === 'string' ? raw.relationship.trim().toLowerCase() : '';
      var relationship = VALID_MODAL_RELATIONSHIPS.indexOf(rawRel) !== -1 ? rawRel : 'friend';
      var notes =
        typeof raw.notes === 'string' ? raw.notes.trim().slice(0, MAX_MODAL_NOTE_LENGTH) : '';
      var tags = sanitizeModalTags(raw.tags);
      var core = getCoreEngine();
      var deliveryZip = sanitizeModalPostalCode(raw.deliveryZip, core);
      var shippingAddress = sanitizeModalShippingAddress(raw.shippingAddress, core);
      if (shippingAddress && shippingAddress.postalCode) {
        deliveryZip = shippingAddress.postalCode;
      } else if (shippingAddress && deliveryZip) {
        shippingAddress.postalCode = deliveryZip;
      }
      var recipientPhone = sanitizeModalRecipientPhone(raw.recipientPhone);
      var floralPreferences =
        core && typeof core.sanitizeFloralPreferences === 'function'
          ? core.sanitizeFloralPreferences(raw.floralPreferences)
          : {
              floralCategory:
                raw.floralPreferences && typeof raw.floralPreferences.floralCategory === 'string'
                  ? raw.floralPreferences.floralCategory
                  : '',
              colors:
                raw.floralPreferences && Array.isArray(raw.floralPreferences.colors)
                  ? raw.floralPreferences.colors.slice()
                  : [],
              stemTypes:
                raw.floralPreferences && Array.isArray(raw.floralPreferences.stemTypes)
                  ? raw.floralPreferences.stemTypes.slice()
                  : [],
              vaseIncluded: Boolean(raw.floralPreferences && raw.floralPreferences.vaseIncluded),
              petSafe: Boolean(raw.floralPreferences && raw.floralPreferences.petSafe),
            };
      var profile = {
        tone: tone,
        relationship: relationship,
        notes: notes,
        tags: tags,
        deliveryZip: deliveryZip,
        floralPreferences: floralPreferences,
        updatedAt:
          typeof raw.updatedAt === 'number' && isFinite(raw.updatedAt) ? raw.updatedAt : Date.now(),
      };
      if (shippingAddress) {
        profile.shippingAddress = shippingAddress;
      }
      if (recipientPhone) {
        profile.recipientPhone = recipientPhone;
      }
      if (Array.isArray(raw.giftIdeas) && raw.giftIdeas.length > 0) {
        profile.giftIdeas = raw.giftIdeas.slice(0, 10);
      }
      if (raw.targetBudget !== undefined && raw.targetBudget !== null && raw.targetBudget !== '') {
        profile.targetBudget = raw.targetBudget;
      }
      return profile;
    }

    function loadRecipientProfilesCache() {
      var chromeStorage = getChromeStorage();
      if (chromeStorage && chromeStorage.isAvailable('local', 'get')) {
        chromeStorage.get('local', [RECIPIENT_PROFILES_KEY], function (res) {
          if (!res.ok) return;
          var stored = res.data && res.data[RECIPIENT_PROFILES_KEY];
          if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
            cachedRecipientProfiles = stored;
            if (activeModalProfileController && activeModalProfileController.recipientKey) {
              var prof = stored[activeModalProfileController.recipientKey] || null;
              try {
                activeModalProfileController.applyExternalProfile(prof);
              } catch (_) {}
            }
          }
        });
      }
    }

    function persistModalRecipientProfile(recipientName, patch, onSaved) {
      var key = normalizeModalRecipientKey(recipientName);
      if (!key) return;
      var storageHelper = getStorageHelper();
      if (storageHelper && typeof storageHelper.saveRecipientProfile === 'function') {
        try {
          Promise.resolve(storageHelper.saveRecipientProfile(recipientName, patch))
            .then(function (saved) {
              if (saved) {
                cachedRecipientProfiles[key] = saved;
              }
              if (typeof onSaved === 'function') onSaved(saved);
            })
            .catch(function () {});
          return;
        } catch (_) {}
      }
      var existing = cachedRecipientProfiles[key] || {
        tone: 'warm',
        relationship: 'friend',
        notes: '',
        tags: [],
        deliveryZip: '',
        floralPreferences: {
          floralCategory: '',
          colors: [],
          stemTypes: [],
          vaseIncluded: false,
          petSafe: false,
        },
      };
      var coreForFallback = getCoreEngine();
      var nextShippingAddr =
        patch && patch.shippingAddress !== undefined
          ? sanitizeModalShippingAddress(patch.shippingAddress, coreForFallback)
          : sanitizeModalShippingAddress(existing.shippingAddress, coreForFallback);
      var nextZip =
        patch && patch.deliveryZip !== undefined
          ? sanitizeModalPostalCode(patch.deliveryZip, coreForFallback)
          : existing.deliveryZip;
      if (patch && patch.shippingAddress !== undefined && patch.deliveryZip === undefined) {
        nextZip = nextShippingAddr ? nextShippingAddr.postalCode : '';
      } else if (patch && patch.deliveryZip !== undefined && patch.shippingAddress === undefined) {
        if (nextShippingAddr) {
          nextShippingAddr.postalCode = nextZip;
          nextShippingAddr = sanitizeModalShippingAddress(nextShippingAddr, coreForFallback);
        }
      }
      var nextPhone =
        patch && patch.recipientPhone !== undefined
          ? sanitizeModalRecipientPhone(patch.recipientPhone)
          : sanitizeModalRecipientPhone(existing.recipientPhone);
      var merged = sanitizeModalProfile({
        tone: patch && patch.tone !== undefined ? patch.tone : existing.tone,
        relationship:
          patch && patch.relationship !== undefined ? patch.relationship : existing.relationship,
        notes: patch && patch.notes !== undefined ? patch.notes : existing.notes,
        tags: patch && patch.tags !== undefined ? patch.tags : existing.tags,
        deliveryZip: nextZip,
        shippingAddress: nextShippingAddr,
        recipientPhone: nextPhone,
        floralPreferences:
          patch && patch.floralPreferences !== undefined
            ? patch.floralPreferences
            : existing.floralPreferences,
        giftIdeas: patch && patch.giftIdeas !== undefined ? patch.giftIdeas : existing.giftIdeas,
        targetBudget:
          patch && patch.targetBudget !== undefined ? patch.targetBudget : existing.targetBudget,
        updatedAt: Date.now(),
      });
      cachedRecipientProfiles[key] = merged;

      var chromeStorage = getChromeStorage();
      if (chromeStorage && chromeStorage.isAvailable('local', 'set')) {
        var writeWithLatest = function (baseMap) {
          var nextMap = {};
          if (baseMap && typeof baseMap === 'object' && !Array.isArray(baseMap)) {
            var bKeys = Object.keys(baseMap);
            for (var i = 0; i < bKeys.length; i++) {
              nextMap[bKeys[i]] = baseMap[bKeys[i]];
            }
          }
          nextMap[key] = merged;
          cachedRecipientProfiles = nextMap;
          var payload = {};
          payload[RECIPIENT_PROFILES_KEY] = nextMap;
          chromeStorage.set('local', payload, function () {
            if (typeof onSaved === 'function') onSaved(merged);
          });
        };
        if (chromeStorage.isAvailable('local', 'get')) {
          var readDispatched = chromeStorage.get('local', [RECIPIENT_PROFILES_KEY], function (res) {
            if (!res.ok) {
              if (res.error instanceof Error) return;
              if (typeof onSaved === 'function') onSaved(merged);
              return;
            }
            var stored =
              res.data &&
              res.data[RECIPIENT_PROFILES_KEY] &&
              typeof res.data[RECIPIENT_PROFILES_KEY] === 'object'
                ? res.data[RECIPIENT_PROFILES_KEY]
                : cachedRecipientProfiles;
            writeWithLatest(stored);
          });
          if (readDispatched) return;
        }
        writeWithLatest(cachedRecipientProfiles);
      } else if (typeof onSaved === 'function') {
        onSaved(merged);
      }
    }

    function persistIgnoredEvent(eventId, title) {
      var idStr = eventId ? String(eventId).trim() : '';
      var rawTitle = title ? String(title).trim() : '';
      var normTitle = normalizeIgnoredTitle(rawTitle);
      if (!idStr && !normTitle) return getActiveIgnoredEvents();

      var list = getActiveIgnoredEvents().slice();
      var exists = false;
      for (var i = 0; i < list.length; i++) {
        var entry = list[i];
        if (!entry) continue;
        if (
          (idStr && entry.id && String(entry.id).trim() === idStr) ||
          (normTitle && (entry.normalizedTitle || normalizeIgnoredTitle(entry.title)) === normTitle)
        ) {
          exists = true;
          break;
        }
      }

      if (!exists) {
        list.push({
          id: idStr,
          title: rawTitle || idStr,
          normalizedTitle: normTitle,
          dismissedAt: Date.now(),
        });
      }

      ignoredEventsCache = list;
      ignoredEventsLoadedFromSync = true;
      ignoredEventsVersion += 1;
      writeIgnoredToLocalStorage(list);

      var payload = {};
      payload[IGNORED_EVENTS_KEY] = list;
      var chromeStorage = getChromeStorage();
      if (chromeStorage) {
        if (chromeStorage.isAvailable('local', 'set')) {
          chromeStorage.set('local', payload, function () {});
        }
        if (chromeStorage.isAvailable('sync', 'set')) {
          chromeStorage.set('sync', payload, function () {});
        }
      }

      return list;
    }

    function getActiveGiftHistoryList() {
      var local = readLocalGiftHistorySync();
      if (Array.isArray(local) && local.length > 0 && cachedGiftHistory.length === 0) {
        cachedGiftHistory = local;
      }
      return cachedGiftHistory;
    }

    function findGiftSentRecordForEvent(query) {
      if (!query) return null;
      var storage = getStorageHelper();
      if (storage && typeof storage.getGiftSentRecord === 'function') {
        var foundViaStorage = storage.getGiftSentRecord(query, getActiveGiftHistoryList());
        if (foundViaStorage) return foundViaStorage;
        var foundDefault = storage.getGiftSentRecord(query);
        if (foundDefault) return foundDefault;
        if (query.rawEventId && query.rawEventId !== query.eventId) {
          var legacyQuery = Object.assign({}, query, { eventId: query.rawEventId });
          var foundLegacyViaStorage = storage.getGiftSentRecord(
            legacyQuery,
            getActiveGiftHistoryList()
          );
          if (foundLegacyViaStorage) return foundLegacyViaStorage;
          var foundLegacyDefault = storage.getGiftSentRecord(legacyQuery);
          if (foundLegacyDefault) return foundLegacyDefault;
        }
      }
      var list = getActiveGiftHistoryList();
      for (var i = 0; i < list.length; i++) {
        if (matchesGiftRecord(list[i], query)) {
          return list[i];
        }
      }
      return null;
    }

    function persistGiftHistoryFromContent(nextList) {
      cachedGiftHistory = Array.isArray(nextList) ? nextList.slice(0, 100) : [];
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(GIFT_HISTORY_KEY, JSON.stringify(cachedGiftHistory));
        }
      } catch (_) {}
      var chromeStorage = getChromeStorage();
      if (chromeStorage && chromeStorage.isAvailable('local', 'set')) {
        var payload = {};
        payload[GIFT_HISTORY_KEY] = cachedGiftHistory;
        return chromeStorage.set('local', payload).then(function () {
          return cachedGiftHistory;
        });
      }
      return Promise.resolve(cachedGiftHistory);
    }

    function notifyBackgroundReminderUpdate(actionType, eventPayload) {
      if (
        typeof chrome !== 'undefined' &&
        chrome.runtime &&
        typeof chrome.runtime.sendMessage === 'function'
      ) {
        try {
          chrome.runtime.sendMessage({ type: actionType, event: eventPayload }, function () {
            if (chrome.runtime && chrome.runtime.lastError) {
              captureContentError(
                'notifyBackgroundReminderUpdate',
                chrome.runtime.lastError.message || 'Background reminder update failed',
                { actionType: actionType }
              );
              return;
            }
          });
        } catch (err) {
          captureContentError('notifyBackgroundReminderUpdate', err, { actionType: actionType });
        }
      }
    }

    function sendBackgroundCelebrationMessage(actionType, payload) {
      return new Promise(function (resolve) {
        if (
          typeof chrome === 'undefined' ||
          !chrome.runtime ||
          typeof chrome.runtime.sendMessage !== 'function'
        ) {
          resolve({ ok: false, error: 'Extension background service is unavailable.' });
          return;
        }
        var message = Object.assign({ type: actionType, action: actionType }, payload || {});
        try {
          chrome.runtime.sendMessage(message, function (response) {
            if (chrome.runtime && chrome.runtime.lastError) {
              var runtimeErrMsg =
                chrome.runtime.lastError.message || 'Could not reach extension background service.';
              captureContentError('sendBackgroundCelebrationMessage', runtimeErrMsg, {
                actionType: actionType,
              });
              resolve({
                ok: false,
                error: runtimeErrMsg,
              });
              return;
            }
            if (!response || typeof response !== 'object') {
              resolve({ ok: false, error: 'No response from extension background service.' });
              return;
            }
            resolve(response);
          });
        } catch (err) {
          captureContentError('sendBackgroundCelebrationMessage', err, { actionType: actionType });
          resolve({ ok: false, error: err && err.message ? err.message : String(err) });
        }
      });
    }

    async function markGiftSentFromModal(payload) {
      var storage = getStorageHelper();
      var decoded = decodeDomEventId(payload.eventId || '');
      var resolvedEventId = decoded.eventId || String(payload.eventId || '').trim();
      var resolvedCalendarId =
        String(payload.calendarId || decoded.calendarId || 'primary').trim() || 'primary';
      var isReadOnly = Boolean(payload.isReadOnly);
      var entry = {
        eventId: resolvedEventId,
        calendarId: resolvedCalendarId,
        recipientName: String(payload.recipientName || 'Friend').trim(),
        celebrationType: String(payload.celebrationType || 'birthday').trim(),
        eventDate: String(payload.eventDate || '').trim(),
        year: resolveEventYear(payload),
        giftName: String(payload.giftName || '').trim(),
        brand:
          payload && payload.brand !== undefined && payload.brand !== null
            ? String(payload.brand).trim()
            : '',
        timestamp: new Date().toISOString(),
        status: 'sent',
      };

      if (storage && typeof storage.markCelebrationSent === 'function') {
        var res = await storage.markCelebrationSent(
          {
            id: entry.eventId,
            calendarId: entry.calendarId,
            isReadOnly: isReadOnly,
            recipientName: entry.recipientName,
            celebrationType: entry.celebrationType,
            date: entry.eventDate,
          },
          { interactive: false, giftName: entry.giftName, brand: entry.brand }
        );
        if (typeof storage.getCelebrationHistory === 'function') {
          cachedGiftHistory = await storage.getCelebrationHistory();
        }
        refreshTrackedBadgeSentStates();
        return (res && res.record) || entry;
      }

      var filtered = getActiveGiftHistoryList().filter(function (rec) {
        return !matchesGiftRecord(
          rec,
          Object.assign({}, entry, { rawEventId: payload.rawEventId || decoded.rawDomEventId })
        );
      });
      filtered.unshift(entry);
      await persistGiftHistoryFromContent(filtered);
      notifyBackgroundReminderUpdate('SUPPRESS_EVENT_REMINDERS', {
        id: entry.eventId,
        calendarId: entry.calendarId,
        isReadOnly: isReadOnly,
        recipientName: entry.recipientName,
        date: entry.eventDate,
      });
      refreshTrackedBadgeSentStates();
      return entry;
    }

    async function undoGiftSentFromModal(payload) {
      var storage = getStorageHelper();
      var decoded = decodeDomEventId(payload.eventId || '');
      var resolvedEventId = decoded.eventId || String(payload.eventId || '').trim();
      var resolvedCalendarId =
        String(payload.calendarId || decoded.calendarId || 'primary').trim() || 'primary';
      var isReadOnly = Boolean(payload.isReadOnly);
      var query = {
        eventId: resolvedEventId,
        rawEventId: payload.rawEventId || decoded.rawDomEventId || '',
        calendarId: resolvedCalendarId,
        recipientName: String(payload.recipientName || 'Friend').trim(),
        eventDate: String(payload.eventDate || '').trim(),
        year: resolveEventYear(payload),
      };

      if (storage && typeof storage.undoCelebrationSent === 'function') {
        await storage.undoCelebrationSent(
          {
            id: query.eventId,
            calendarId: query.calendarId,
            isReadOnly: isReadOnly,
            recipientName: query.recipientName,
            date: query.eventDate,
          },
          { interactive: false }
        );
        if (typeof storage.getCelebrationHistory === 'function') {
          cachedGiftHistory = await storage.getCelebrationHistory();
        }
        refreshTrackedBadgeSentStates();
        return true;
      }

      var next = getActiveGiftHistoryList().filter(function (rec) {
        return !matchesGiftRecord(rec, query);
      });
      await persistGiftHistoryFromContent(next);
      notifyBackgroundReminderUpdate('RESTORE_EVENT_REMINDERS', {
        id: query.eventId,
        calendarId: query.calendarId,
        isReadOnly: isReadOnly,
        recipientName: query.recipientName,
        date: query.eventDate,
      });
      refreshTrackedBadgeSentStates();
      return true;
    }

    function applyBadgeSentState(badge, recipientName, sentRecord) {
      if (!badge) return;
      var iconSpan =
        typeof badge.querySelector === 'function' ? badge.querySelector('span') : badge.firstChild;
      var nameLabel = recipientName || 'celebration';
      if (sentRecord) {
        if (badge.classList && typeof badge.classList.add === 'function') {
          badge.classList.add('autogifter-badge--sent');
        }
        badge.setAttribute('data-gift-sent', 'true');
        badge.setAttribute('aria-label', 'Yearly: Gift sent for ' + nameLabel);
        badge.title = '✓ Yearly: Gift sent for ' + nameLabel;
        if (iconSpan) iconSpan.textContent = '✓';
      } else {
        if (badge.classList && typeof badge.classList.remove === 'function') {
          badge.classList.remove('autogifter-badge--sent');
        }
        badge.setAttribute('data-gift-sent', 'false');
        badge.setAttribute('aria-label', 'Yearly: Prepare gift for ' + nameLabel);
        badge.title = '🎁 Yearly: Send a gift to ' + nameLabel;
        if (iconSpan) iconSpan.textContent = '🎁';
      }
    }

    function refreshTrackedBadgeSentStates() {
      for (var i = 0; i < activeBadgePairs.length; i++) {
        var pair = activeBadgePairs[i];
        var badge = pair && pair.badge;
        if (!badge || !badge.dataset) continue;
        var sentRecord = findGiftSentRecordForEvent({
          eventId: badge.dataset.eventId || '',
          rawEventId: badge.dataset.rawEventId || '',
          recipientName: badge.dataset.recipientName || '',
          eventDate: badge.dataset.eventDate || '',
        });
        applyBadgeSentState(badge, badge.dataset.recipientName || '', sentRecord);
      }
    }

    function loadConfiguredAffiliateId() {
      try {
        if (typeof localStorage !== 'undefined') {
          var raw = localStorage.getItem('autogifter_settings');
          if (raw) {
            var parsed = JSON.parse(raw);
            if (parsed && parsed.floristAffiliateId && String(parsed.floristAffiliateId).trim()) {
              cachedAffiliateId = String(parsed.floristAffiliateId).trim();
            }
          }
        }
      } catch (_) {}

      var chromeStorage = getChromeStorage();
      if (chromeStorage) {
        if (chromeStorage.isAvailable('local', 'get')) {
          chromeStorage.get('local', ['floristAffiliateId'], function (res) {
            if (!res.ok) return;
            if (
              res.data &&
              res.data.floristAffiliateId &&
              String(res.data.floristAffiliateId).trim()
            ) {
              cachedAffiliateId = String(res.data.floristAffiliateId).trim();
            }
          });
        }
        if (chromeStorage.isAvailable('sync', 'get')) {
          chromeStorage.get('sync', ['floristAffiliateId'], function (res) {
            if (!res.ok) return;
            if (
              res.data &&
              res.data.floristAffiliateId &&
              String(res.data.floristAffiliateId).trim()
            ) {
              cachedAffiliateId = String(res.data.floristAffiliateId).trim();
            }
          });
        }
      }
    }

    function getConfiguredAffiliateId(core, explicitAffiliateId) {
      return getRuntimeHelpers().resolveConfiguredAffiliateId({
        core: core,
        explicitAffiliateId: explicitAffiliateId,
        cachedAffiliateId: cachedAffiliateId,
      });
    }

    function normalizeModalRecipientRegion(value) {
      if (typeof value !== 'string') return null;
      var upper = value.trim().toUpperCase();
      if (upper === 'US' || upper === 'CA') return 'US';
      if (upper === 'GLOBAL' || upper === 'INTL' || upper === 'INTERNATIONAL') return 'GLOBAL';
      return null;
    }

    function loadConfiguredRecipientRegion() {
      try {
        if (typeof localStorage !== 'undefined') {
          var raw = localStorage.getItem('autogifter_settings');
          if (raw) {
            var parsed = JSON.parse(raw);
            var fromLocal = normalizeModalRecipientRegion(parsed && parsed.recipientRegion);
            if (fromLocal) {
              cachedRecipientRegion = fromLocal;
            }
          }
        }
      } catch (_) {}

      var chromeStorage = getChromeStorage();
      if (chromeStorage) {
        if (chromeStorage.isAvailable('local', 'get')) {
          chromeStorage.get('local', ['recipientRegion'], function (res) {
            if (!res.ok) return;
            var localRegion = normalizeModalRecipientRegion(res.data && res.data.recipientRegion);
            if (localRegion) {
              cachedRecipientRegion = localRegion;
              if (
                activeModalRegionController &&
                typeof activeModalRegionController.applyExternalRegion === 'function'
              ) {
                try {
                  activeModalRegionController.applyExternalRegion(localRegion);
                } catch (_) {}
              }
            }
          });
        }
        if (chromeStorage.isAvailable('sync', 'get')) {
          chromeStorage.get('sync', ['recipientRegion'], function (res) {
            if (!res.ok) return;
            var syncRegion = normalizeModalRecipientRegion(res.data && res.data.recipientRegion);
            if (syncRegion) {
              cachedRecipientRegion = syncRegion;
              if (
                activeModalRegionController &&
                typeof activeModalRegionController.applyExternalRegion === 'function'
              ) {
                try {
                  activeModalRegionController.applyExternalRegion(syncRegion);
                } catch (_) {}
              }
            }
          });
        }
      }
    }

    function persistRecipientRegion(region) {
      var normalized = normalizeModalRecipientRegion(region);
      if (!normalized) return;
      cachedRecipientRegion = normalized;
      try {
        if (typeof localStorage !== 'undefined') {
          var raw = localStorage.getItem('autogifter_settings');
          var parsed = raw ? JSON.parse(raw) : {};
          if (!parsed || typeof parsed !== 'object') parsed = {};
          parsed.recipientRegion = normalized;
          localStorage.setItem('autogifter_settings', JSON.stringify(parsed));
        }
      } catch (_) {}
      var chromeStorage = getChromeStorage();
      if (chromeStorage) {
        if (chromeStorage.isAvailable('local', 'set')) {
          chromeStorage.set('local', { recipientRegion: normalized }, function () {});
        }
        if (chromeStorage.isAvailable('sync', 'set')) {
          chromeStorage.set('sync', { recipientRegion: normalized }, function () {});
        }
      }
    }

    function normalizeModalReminderDays(raw) {
      if (!Array.isArray(raw)) return null;
      var out = [];
      for (var i = 0; i < raw.length; i++) {
        var n = Number(raw[i]);
        if (isFinite(n) && n >= 0) out.push(Math.round(n));
      }
      return out;
    }

    function applyConfiguredReminderState(rawDays, rawMuted) {
      var changed = false;
      if (typeof rawMuted === 'boolean') {
        if (cachedRemindersMuted !== rawMuted) changed = true;
        cachedRemindersMuted = rawMuted;
      }
      if (Array.isArray(rawDays)) {
        var normalized = normalizeModalReminderDays(rawDays);
        cachedReminderDays = normalized;
        if (normalized.length === 0 && typeof rawMuted !== 'boolean') {
          cachedRemindersMuted = true;
        } else if (normalized.length > 0 && typeof rawMuted !== 'boolean') {
          cachedRemindersMuted = false;
        }
        changed = true;
      }
      if (changed && typeof activeModalStatusRenderer === 'function') {
        try {
          activeModalStatusRenderer();
        } catch (_) {}
      }
    }

    function loadConfiguredReminders() {
      try {
        if (typeof localStorage !== 'undefined') {
          var raw = localStorage.getItem('autogifter_settings');
          if (raw) {
            var parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
              applyConfiguredReminderState(parsed.reminders, parsed.remindersMuted);
            }
          }
        }
      } catch (_) {}

      var chromeStorage = getChromeStorage();
      if (chromeStorage) {
        if (chromeStorage.isAvailable('local', 'get')) {
          chromeStorage.get('local', ['reminders', 'remindersMuted'], function (res) {
            if (!res.ok) return;
            if (
              res.data &&
              (Array.isArray(res.data.reminders) || typeof res.data.remindersMuted === 'boolean')
            ) {
              applyConfiguredReminderState(res.data.reminders, res.data.remindersMuted);
            }
          });
        }
        if (chromeStorage.isAvailable('sync', 'get')) {
          chromeStorage.get('sync', ['reminders', 'remindersMuted'], function (res) {
            if (!res.ok) return;
            if (
              res.data &&
              (Array.isArray(res.data.reminders) || typeof res.data.remindersMuted === 'boolean')
            ) {
              applyConfiguredReminderState(res.data.reminders, res.data.remindersMuted);
            }
          });
        }
      }
    }

    function getConfiguredReminderDays(params) {
      if (params && params.remindersMuted === true) return [];
      if (params && Array.isArray(params.reminders)) {
        return normalizeModalReminderDays(params.reminders) || [];
      }
      if (cachedRemindersMuted) return [];
      if (Array.isArray(cachedReminderDays)) return cachedReminderDays;
      try {
        if (typeof localStorage !== 'undefined') {
          var raw = localStorage.getItem('autogifter_settings');
          if (raw) {
            var parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
              if (parsed.remindersMuted === true) return [];
              if (Array.isArray(parsed.reminders)) {
                return normalizeModalReminderDays(parsed.reminders) || [];
              }
            }
          }
        }
      } catch (_) {}
      return [7, 3];
    }

    function formatModalPauseRemindersPrompt(core, days) {
      var summary =
        core && typeof core.formatReminderSummary === 'function'
          ? core.formatReminderSummary(days)
          : Array.isArray(days) && days.length > 0
            ? days.length === 1
              ? days[0] + 'd'
              : days.length === 2
                ? days[0] + 'd & ' + days[1] + 'd'
                : days.join('d, ') + 'd'
            : '';
      if (!summary) {
        return 'Already ordered a gift? Mark it as sent to track it.';
      }
      var noun = Array.isArray(days) && days.length === 1 ? 'reminder' : 'reminders';
      return 'Already ordered a gift? Pause ' + summary + ' ' + noun + '.';
    }

    if (
      typeof chrome !== 'undefined' &&
      chrome.storage &&
      chrome.storage.onChanged &&
      chrome.storage.onChanged.addListener
    ) {
      chrome.storage.onChanged.addListener(function (changes) {
        if (changes && changes.floristAffiliateId && changes.floristAffiliateId.newValue) {
          cachedAffiliateId = String(changes.floristAffiliateId.newValue).trim();
        }
        if (changes && (changes.reminders || changes.remindersMuted)) {
          applyConfiguredReminderState(
            changes.reminders ? changes.reminders.newValue : undefined,
            changes.remindersMuted ? changes.remindersMuted.newValue : undefined
          );
        }
        if (changes && changes.recipientRegion) {
          var nextRegion = normalizeModalRecipientRegion(changes.recipientRegion.newValue);
          if (nextRegion) {
            cachedRecipientRegion = nextRegion;
            if (
              activeModalRegionController &&
              typeof activeModalRegionController.applyExternalRegion === 'function'
            ) {
              try {
                activeModalRegionController.applyExternalRegion(nextRegion);
              } catch (_) {}
            }
          }
        }
        if (changes && changes[IGNORED_EVENTS_KEY]) {
          ignoredEventsLoadedFromSync = true;
          ignoredEventsCache = Array.isArray(changes[IGNORED_EVENTS_KEY].newValue)
            ? changes[IGNORED_EVENTS_KEY].newValue
            : [];
          ignoredEventsVersion += 1;
          writeIgnoredToLocalStorage(ignoredEventsCache);
          if (typeof document !== 'undefined' && document.body) {
            scanAndInjectBadges(document.body);
          }
        }
        if (changes && changes.autogifter_gift_history) {
          var nextHist = changes.autogifter_gift_history.newValue;
          cachedGiftHistory = Array.isArray(nextHist) ? nextHist : [];
          refreshTrackedBadgeSentStates();
        }
        if (changes && changes[RECIPIENT_PROFILES_KEY]) {
          var nextProfiles = changes[RECIPIENT_PROFILES_KEY].newValue;
          cachedRecipientProfiles =
            nextProfiles && typeof nextProfiles === 'object' && !Array.isArray(nextProfiles)
              ? nextProfiles
              : {};
          if (activeModalProfileController && activeModalProfileController.recipientKey) {
            var updatedProfile =
              cachedRecipientProfiles[activeModalProfileController.recipientKey] || null;
            try {
              activeModalProfileController.applyExternalProfile(updatedProfile);
            } catch (_) {}
          }
        }
        if (changes && changes.autogifter_cached_celebrations) {
          var nextCached = changes.autogifter_cached_celebrations.newValue;
          cachedCelebrationsList = Array.isArray(nextCached) ? nextCached : [];
          oauthCacheStateVersion += 1;
          var nextStatus = hasDatedOAuthCache(nextCached)
            ? OAUTH_CACHE_STATUS_DATED
            : OAUTH_CACHE_STATUS_DOM_FALLBACK;
          var prevStatus = setOAuthCacheStatus(nextStatus);
          var matchedSelfWrite = false;
          if (pendingLocalCacheWriteList !== null) {
            matchedSelfWrite = arraysShallowEqualCelebrations(
              cachedCelebrationsList,
              pendingLocalCacheWriteList
            );
            pendingLocalCacheWriteList = null;
          }
          if (!matchedSelfWrite && lastCachedCelebrationsSignature !== null) {
            var nextSignature = serializeCelebrationsSignature(nextCached);
            if (nextSignature !== lastCachedCelebrationsSignature) {
              lastCachedCelebrationsSignature = null;
            }
          }
          if (
            prevStatus === OAUTH_CACHE_STATUS_DATED &&
            nextStatus === OAUTH_CACHE_STATUS_DOM_FALLBACK
          ) {
            scheduleActiveFallbackCelebrationRefresh();
          }
        }
      });
    }
    loadConfiguredAffiliateId();
    loadConfiguredRecipientRegion();
    loadConfiguredReminders();
    loadIgnoredEvents();
    loadGiftHistoryCache();
    loadCachedCelebrationsCache();
    loadRecipientProfilesCache();

    var WEEKDAY_NAMES_PATTERN =
      'monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun|' +
      'lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|' +
      'lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|' +
      'montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|' +
      'segunda-feira|ter[cç]a-feira|quarta-feira|quinta-feira|sexta-feira|segunda|ter[cç]a|quarta|quinta|sexta|' +
      'luned[iì]|marted[iì]|mercoled[iì]|gioved[iì]|venerd[iì]|sabato|domenica|' +
      "יום ראשון|יום שני|יום שלישי|יום רביעי|יום חמישי|יום שישי|שבת|יום [אבגדהו]['׳]?";

    var LEADING_WEEKDAY_REGEX = new RegExp(
      '^(?:' + WEEKDAY_NAMES_PATTERN + ')(?:\\s*[,:–—-]\\s*|\\s+)',
      'i'
    );

    var CALENDAR_PREFIX_REGEX =
      /^(?:calendario|calend[aá]rio|calendar|kalender|agenda|calendrier|יומן)\s*:/i;

    var METADATA_PHRASE_PATTERN =
      'sin ubicaci[oó]n|no location|kein ort|sem local|nessuna posizione|nessun luogo|aucun lieu|pas de lieu|אין מיקום|ללא מיקום|' +
      'sin invitados|no attendees|keine teilnehmer|sem convidados|nessun invitato|nessun partecipante|aucun invit[eé]|אין מוזמנים|ללא מוזמנים|' +
      'organizador|organizer|organisator|organizzatore|organisateur|מארגן';

    var METADATA_PREFIX_REGEX = new RegExp('^(?:' + METADATA_PHRASE_PATTERN + ')', 'i');

    var ALL_DAY_PATTERN =
      'todo el d[ií]a|all[\\s-]?day|ganzt[aä]gig|o dia todo|dia inteiro|tutto il giorno|toute la journ[eé]e|כל היום';

    var ALL_DAY_EMBEDDED_REGEX = new RegExp('(?:' + ALL_DAY_PATTERN + ')', 'gi');
    var ALL_DAY_EXACT_REGEX = new RegExp('^(?:' + ALL_DAY_PATTERN + ')$', 'i');
    var TRAILING_METADATA_REGEX = new RegExp(
      '[\\s–—-]+(?:' + METADATA_PHRASE_PATTERN + '|' + ALL_DAY_PATTERN + ').*$',
      'i'
    );

    function stripTimeAndDatePrefixes(str) {
      if (!str) return '';
      var s = str.trim();
      // 1. Remove range prefixes with multilingual prepositions:
      // e.g. "De 6pm a 7pm ", "De 18:00 a 19:00 ", "Das 18:00 às 19:00 ", "From 6pm to 7pm ", "Von 18:00 bis 19:00 ", "Dalle 18:00 alle 19:00 "
      s = s.replace(
        /^(?:de|from|von|das|dalle|da|du|בין|מ)\s+\d{1,2}(?::\d{2})?\s*(?:[a-z]{0,2})?\s+(?:a|to|bis|[aà]s|à|au|alle|ל|עד|–|-)\s+\d{1,2}(?::\d{2})?\s*(?:[a-z]{0,2})?\s*[,:–—-]?\s*/i,
        ''
      );
      // 2. Remove standard time ranges e.g. "6:00pm - 7:00pm ", "18:00 – 19:00 ", "6pm to 7pm "
      s = s.replace(
        /^\d{1,2}(?::\d{2})?\s*(?:am|pm|AM|PM)?\s*(?:[-–—]|to|a|bis|[aà]s|à|alle)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm|AM|PM)?\s*[,:–—-]?\s*/i,
        ''
      );
      // 3. Remove single time prefix e.g. "6:00 PM, ", "6pm ", "18:00 "
      s = s.replace(/^\d{1,2}(?::\d{2})?\s*(?:am|pm|AM|PM)\s*[,:–—-]?\s*/i, '');
      s = s.replace(/^\d{1,2}:\d{2}(?:\s*uhr)?\s*[,:–—-]?\s*/i, '');
      // 4. Remove leading weekdays e.g. "Wednesday, ", "Montag, ", "יום רביעי, "
      s = s.replace(LEADING_WEEKDAY_REGEX, '');
      return s.trim();
    }

    function cleanCelebrationTitle(str) {
      if (!str) return '';
      var s = String(str).trim();

      // 1. If comma-separated, inspect segments (Google Calendar aria-label pattern: Title, Attendees, Location, Date)
      if (s.indexOf(',') !== -1) {
        var parts = s.split(/,\s*/);
        var candidate = '';
        for (var i = 0; i < parts.length; i++) {
          var seg = parts[i].trim();
          if (!seg) continue;
          // Skip obvious metadata segments
          if (CALENDAR_PREFIX_REGEX.test(seg)) continue;
          if (METADATA_PREFIX_REGEX.test(seg)) continue;
          if (ALL_DAY_EXACT_REGEX.test(seg)) continue;
          if (isDateOnly(seg) || isTimeOnly(seg)) continue;

          // If this segment has celebration emoji or keyword, prioritize it
          if (
            /[\u{1F000}-\u{1FFFF}]|🎂|💍|🎉|🎈|birthday|bday|cumpleaños|anivers[aá]rio|anniversary|anniversaire|geburtstag|hochzeitstag|jubil[aä]um|jubilaeum|compleanno|anniversario|milestone|יום הולדת|יומולדת|יום-הולדת|יום נישואין|יום נישואים/iu.test(
              seg
            )
          ) {
            candidate = seg;
            break;
          }
          if (!candidate && !isMetadataSegment(seg)) {
            candidate = seg;
          }
        }
        s = candidate || parts[0];
      }

      // 2. Strip embedded all-day labels (even attached to words like "Omer ArvivTodo el día")
      s = s.replace(ALL_DAY_EMBEDDED_REGEX, ' ');

      // 3. Strip time and date prefixes
      s = stripTimeAndDatePrefixes(s);

      // 4. Strip trailing metadata patterns
      s = s.replace(TRAILING_METADATA_REGEX, '');
      s = s.replace(/\s+/g, ' ').trim();

      return s;
    }

    function isMetadataSegment(str) {
      if (!str) return true;
      var trimmed = String(str).trim();
      if (!trimmed) return true;
      if (CALENDAR_PREFIX_REGEX.test(trimmed)) return true;
      if (METADATA_PREFIX_REGEX.test(trimmed)) return true;
      if (ALL_DAY_EXACT_REGEX.test(trimmed)) return true;
      if (isDateOnly(trimmed) || isTimeOnly(trimmed)) return true;
      return false;
    }

    function extractTitleFromChip(chip) {
      if (!chip) return '';
      var adapter = getCalendarDomAdapter();
      return adapter.extractTitleFromChip(chip, {
        cleanTitle: cleanCelebrationTitle,
        isTimeOnly: isTimeOnly,
        isDateOnly: isDateOnly,
      });
    }

    function isTimeOnly(str) {
      return /^(\d{1,2}(:\d{2})?\s*(am|pm|AM|PM)?(\s*[-–]\s*\d{1,2}(:\d{2})?\s*(am|pm|AM|PM)?)?)$/.test(
        str.trim()
      );
    }

    var MONTH_NAME_MAP = {
      // English
      jan: 1,
      january: 1,
      feb: 2,
      february: 2,
      mar: 3,
      march: 3,
      apr: 4,
      april: 4,
      may: 5,
      jun: 6,
      june: 6,
      jul: 7,
      july: 7,
      aug: 8,
      august: 8,
      sep: 9,
      sept: 9,
      september: 9,
      oct: 10,
      october: 10,
      nov: 11,
      november: 11,
      dec: 12,
      december: 12,
      // Spanish
      ene: 1,
      enero: 1,
      febrero: 2,
      marzo: 3,
      abr: 4,
      abril: 4,
      mayo: 5,
      junio: 6,
      julio: 7,
      ago: 8,
      agosto: 8,
      septiembre: 9,
      octubre: 10,
      noviembre: 11,
      dic: 12,
      diciembre: 12,
      // French
      janv: 1,
      janvier: 1,
      fev: 2,
      fév: 2,
      fevrier: 2,
      février: 2,
      mars: 3,
      avr: 4,
      avril: 4,
      mai: 5,
      juin: 6,
      juil: 7,
      juillet: 7,
      aout: 8,
      août: 8,
      septembre: 9,
      octobre: 10,
      novembre: 11,
      déc: 12,
      decembre: 12,
      décembre: 12,
      // German
      januar: 1,
      februar: 2,
      mär: 3,
      märz: 3,
      maerz: 3,
      juni: 6,
      juli: 7,
      okt: 10,
      oktober: 10,
      dez: 12,
      dezember: 12,
      // Portuguese
      janeiro: 1,
      fevereiro: 2,
      marco: 3,
      março: 3,
      maio: 5,
      junho: 6,
      julho: 7,
      setembro: 9,
      outubro: 10,
      novembro: 11,
      dezembro: 12,
      // Italian
      gen: 1,
      gennaio: 1,
      febbraio: 2,
      aprile: 4,
      mag: 5,
      maggio: 5,
      giu: 6,
      giugno: 6,
      lug: 7,
      luglio: 7,
      settembre: 9,
      ott: 10,
      ottobre: 10,
      dicembre: 12,
      // Hebrew
      ינו: 1,
      ינואר: 1,
      פבר: 2,
      פברואר: 2,
      מרץ: 3,
      מרס: 3,
      אפר: 4,
      אפריל: 4,
      מאי: 5,
      יונ: 6,
      יוני: 6,
      יול: 7,
      יולי: 7,
      אוג: 8,
      אוגוסט: 8,
      ספט: 9,
      ספטמבר: 9,
      אוק: 10,
      אוקטובר: 10,
      נוב: 11,
      נובמבר: 11,
      דצמ: 12,
      דצמבר: 12,
    };

    var MONTH_NAME_PATTERN = Object.keys(MONTH_NAME_MAP)
      .sort(function (a, b) {
        return b.length - a.length;
      })
      .map(function (k) {
        return k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('|');

    var MONTH_FIRST_DATE_REGEX = new RegExp(
      '(?:^|[\\s,–—(-])(' +
        MONTH_NAME_PATTERN +
        ")[.'׳]?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?(?=$|[\\s,.:;–—/)])",
      'i'
    );

    var DAY_FIRST_DATE_REGEX = new RegExp(
      '(?:^|[\\s,–—(-])(\\d{1,2})(?:\\.|st|nd|rd|th|er)?\\s+(?:de\\s+|ב)?(' +
        MONTH_NAME_PATTERN +
        ")[.'׳]?(?:,?\\s+(?:de\\s+)?(\\d{4}))?(?=$|[\\s,.:;–—/)])",
      'i'
    );

    var DATE_ONLY_REGEX = new RegExp(
      '^(?:' +
        '(?:' +
        WEEKDAY_NAMES_PATTERN +
        ')(?:\\s*[,:–—-]?\\s*(?:' +
        '(?:' +
        MONTH_NAME_PATTERN +
        ")[.'׳]?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s*\\d{4})?|" +
        '\\d{1,2}(?:\\.|st|nd|rd|th|er)?\\s+(?:de\\s+|ב)?(?:' +
        MONTH_NAME_PATTERN +
        ")[.'׳]?(?:,?\\s+(?:de\\s+)?\\d{4})?" +
        '))?|' +
        '(?:' +
        MONTH_NAME_PATTERN +
        ")[.'׳]?(?:\\s+\\d{1,2}(?:st|nd|rd|th)?)?(?:,?\\s*\\d{4})?|" +
        '\\d{1,2}(?:\\.|st|nd|rd|th|er)?(?:\\s+(?:de\\s+|ב)?(?:' +
        MONTH_NAME_PATTERN +
        ")[.'׳]?)?(?:,?\\s*(?:de\\s+)?\\d{4})?|" +
        '\\d{4}-\\d{2}-\\d{2}|' +
        '\\d{1,2}[/.]\\d{1,2}[/.]\\d{4}|' +
        '\\d{4}' +
        ')$',
      'i'
    );

    function isDateOnly(str) {
      return DATE_ONLY_REGEX.test(String(str || '').trim());
    }

    function padTwo(n) {
      return n < 10 ? '0' + n : String(n);
    }

    function formatLocalDateIso(d) {
      return d.getFullYear() + '-' + padTwo(d.getMonth() + 1) + '-' + padTwo(d.getDate());
    }

    function buildValidDateResult(year, month, day, refDate) {
      var core = getCoreEngine();
      if (!core.isValidCalendarDate(year, month, day)) return null;
      var daysUntil = core.computeDaysUntilCalendarDate(year, month, day, refDate);
      return {
        date: year + '-' + padTwo(month) + '-' + padTwo(day),
        daysUntil: daysUntil,
        extracted: true,
      };
    }

    function decodeGoogleCalendarDateKey(rawKey, refDate) {
      if (!rawKey) return null;
      var key = parseInt(String(rawKey).trim(), 10);
      if (!isFinite(key) || key <= 0) return null;
      var day = key & 31;
      var month = (key >> 5) & 15;
      var year = (key >> 9) + 1970;
      if (year < 1970 || year > 2200) return null;
      return buildValidDateResult(year, month, day, refDate);
    }

    function parseDateFromText(rawText, refDate) {
      if (!rawText) return null;
      var text = String(rawText).trim();
      if (!text) return null;

      // 1. ISO YYYY-MM-DD or compact YYYYMMDD
      var isoMatch = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
      if (isoMatch) {
        var isoRes = buildValidDateResult(
          parseInt(isoMatch[1], 10),
          parseInt(isoMatch[2], 10),
          parseInt(isoMatch[3], 10),
          refDate
        );
        if (isoRes) return isoRes;
      }

      var compactMatch = text.match(/^(\d{4})(\d{2})(\d{2})$/);
      if (compactMatch) {
        var compactRes = buildValidDateResult(
          parseInt(compactMatch[1], 10),
          parseInt(compactMatch[2], 10),
          parseInt(compactMatch[3], 10),
          refDate
        );
        if (compactRes) return compactRes;
      }

      // 2. Month-first formats (e.g. "October 2, 2026", "Dec 12", "Oct 16, 2026")
      var enMonthFirst = text.match(MONTH_FIRST_DATE_REGEX);
      if (enMonthFirst) {
        var m1 = MONTH_NAME_MAP[enMonthFirst[1].toLowerCase()];
        var d1 = parseInt(enMonthFirst[2], 10);
        var y1 = enMonthFirst[3] ? parseInt(enMonthFirst[3], 10) : refDate.getFullYear();
        var enRes = buildValidDateResult(y1, m1, d1, refDate);
        if (enRes) return enRes;
      }

      // 3. Multilingual day-first formats (e.g. "14 de octubre de 2026", "14. Oktober 2026", "14 de outubro de 2026", "14 ottobre 2026", "15 octobre 2026", "14 באוקטובר 2026")
      var dayFirst = text.match(DAY_FIRST_DATE_REGEX);
      if (dayFirst) {
        var m2 = MONTH_NAME_MAP[dayFirst[2].toLowerCase()];
        var d2 = parseInt(dayFirst[1], 10);
        var y2 = dayFirst[3] ? parseInt(dayFirst[3], 10) : refDate.getFullYear();
        var dfRes = buildValidDateResult(y2, m2, d2, refDate);
        if (dfRes) return dfRes;
      }

      // 4. Numeric slash date MM/DD/YYYY or YYYY/MM/DD
      var slashYmd = text.match(/\b(\d{4})\/(\d{1,2})\/(\d{1,2})\b/);
      if (slashYmd) {
        var ymdRes = buildValidDateResult(
          parseInt(slashYmd[1], 10),
          parseInt(slashYmd[2], 10),
          parseInt(slashYmd[3], 10),
          refDate
        );
        if (ymdRes) return ymdRes;
      }

      var slashMdy = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
      if (slashMdy) {
        var mdyRes = buildValidDateResult(
          parseInt(slashMdy[3], 10),
          parseInt(slashMdy[1], 10),
          parseInt(slashMdy[2], 10),
          refDate
        );
        if (mdyRes) return mdyRes;
      }

      return null;
    }

    function extractDateFromElementAttrs(el, refDate) {
      if (!el || typeof el.getAttribute !== 'function') return null;
      var dateAttrs = [
        'data-date',
        'data-start-date',
        'data-event-date',
        'data-iso-date',
        'datetime',
      ];
      for (var i = 0; i < dateAttrs.length; i++) {
        var val = el.getAttribute(dateAttrs[i]);
        if (val) {
          var parsed = parseDateFromText(val, refDate);
          if (parsed) return parsed;
        }
      }
      var dateKey = el.getAttribute('data-datekey');
      if (dateKey) {
        var keyParsed = decodeGoogleCalendarDateKey(dateKey, refDate);
        if (keyParsed) return keyParsed;
      }
      return null;
    }

    function resolveReferenceDate(referenceDate) {
      var refDate =
        referenceDate instanceof Date && !isNaN(referenceDate.getTime())
          ? referenceDate
          : referenceDate
            ? new Date(referenceDate)
            : new Date();
      if (isNaN(refDate.getTime())) {
        refDate = new Date();
      }
      return refDate;
    }

    function toCollectionDateInfo(eventDateInfo) {
      if (eventDateInfo && eventDateInfo.extracted && eventDateInfo.date) {
        return {
          date: eventDateInfo.date,
          daysUntil: eventDateInfo.daysUntil,
          dateSource: 'dom_parsed',
        };
      }
      return {
        date: null,
        daysUntil: null,
        dateSource: 'dom_unknown',
      };
    }

    function getChipDateContextKey(chip, refDate) {
      var refKey = formatLocalDateIso(refDate);
      if (!chip || typeof chip.getAttribute !== 'function') return refKey;
      var directAttrs =
        (chip.getAttribute('data-date') || '') +
        '|' +
        (chip.getAttribute('data-start-date') || '') +
        '|' +
        (chip.getAttribute('data-event-date') || '') +
        '|' +
        (chip.getAttribute('data-iso-date') || '') +
        '|' +
        (chip.getAttribute('datetime') || '') +
        '|' +
        (chip.getAttribute('data-datekey') || '');
      var parentAttrs = '';
      if (chip.parentNode && typeof chip.parentNode.getAttribute === 'function') {
        parentAttrs =
          (chip.parentNode.getAttribute('data-date') || '') +
          '|' +
          (chip.parentNode.getAttribute('data-iso-date') || '') +
          '|' +
          (chip.parentNode.getAttribute('data-datekey') || '');
      }
      return refKey + '\u0000' + directAttrs + '\u0000' + parentAttrs;
    }

    function extractEventDateFromChip(chip, referenceDate) {
      var refDate = resolveReferenceDate(referenceDate);

      var fallback = {
        date: formatLocalDateIso(refDate),
        daysUntil: 0,
        extracted: false,
      };
      if (!chip) return fallback;

      // 1. Check direct date attributes on chip
      var directAttrDate = extractDateFromElementAttrs(chip, refDate);
      if (directAttrDate) return directAttrDate;

      // 2. Check chip aria-label (primary Google Calendar metadata source)
      var ariaLabel =
        typeof chip.getAttribute === 'function' ? chip.getAttribute('aria-label') : '';
      if (ariaLabel) {
        var ariaDate = parseDateFromText(ariaLabel, refDate);
        if (ariaDate) return ariaDate;
      }

      // 3. Check child <time datetime="..."> element if present
      if (typeof chip.querySelector === 'function') {
        var timeEl = chip.querySelector('time[datetime]');
        if (timeEl) {
          var timeDate = extractDateFromElementAttrs(timeEl, refDate);
          if (timeDate) return timeDate;
        }
      }

      // 4. Walk up parentNode chain for Google Calendar day cell date metadata
      var ancestor = chip.parentNode;
      var depth = 0;
      while (ancestor && depth < 6) {
        var ancestorAttrDate = extractDateFromElementAttrs(ancestor, refDate);
        if (ancestorAttrDate) return ancestorAttrDate;
        if (typeof ancestor.getAttribute === 'function') {
          var ancestorAria = ancestor.getAttribute('aria-label');
          if (ancestorAria) {
            var ancestorAriaDate = parseDateFromText(ancestorAria, refDate);
            if (ancestorAriaDate) return ancestorAriaDate;
          }
        }
        ancestor = ancestor.parentNode;
        depth++;
      }

      return fallback;
    }

    function getNextSiblingNode(node) {
      if (!node) return null;
      if ('nextSibling' in node) {
        return node.nextSibling;
      }
      var parent = node.parentNode;
      if (parent && parent.children) {
        var idx = Array.prototype.indexOf.call(parent.children, node);
        if (idx !== -1 && idx + 1 < parent.children.length) {
          return parent.children[idx + 1];
        }
      }
      return null;
    }

    function getChipBadgeKey(chip) {
      if (!chip || typeof chip.getAttribute !== 'function') return '';
      var existingKey = chip.getAttribute('data-autogifter-chip-id');
      if (existingKey) return existingKey;

      var eventId = chip.getAttribute('data-eventid');
      var candidateKey = eventId ? String(eventId).trim() : '';
      if (candidateKey && chip.parentNode && chip.parentNode.children) {
        var siblings = chip.parentNode.children;
        for (var i = 0; i < siblings.length; i++) {
          var sib = siblings[i];
          if (
            sib !== chip &&
            sib &&
            typeof sib.getAttribute === 'function' &&
            sib.getAttribute('data-autogifter-chip-id') === candidateKey
          ) {
            candidateKey = candidateKey + '-' + ++chipKeyCounter;
            break;
          }
        }
      }
      if (!candidateKey) {
        candidateKey = 'autogifter-chip-' + ++chipKeyCounter;
      }
      if (typeof chip.setAttribute === 'function') {
        chip.setAttribute('data-autogifter-chip-id', candidateKey);
      }
      return candidateKey;
    }

    function findBadgeForChip(chip) {
      if (!chip || !chip.parentNode) return null;
      if (chipToBadgeMap) {
        var mapped = chipToBadgeMap.get(chip);
        if (mapped && mapped.parentNode === chip.parentNode) {
          return mapped;
        }
      }
      var chipKey =
        typeof chip.getAttribute === 'function'
          ? chip.getAttribute('data-autogifter-chip-id') || chip.getAttribute('data-eventid')
          : null;
      if (chipKey && chip.parentNode.children) {
        var siblings = chip.parentNode.children;
        for (var i = 0; i < siblings.length; i++) {
          var sib = siblings[i];
          if (
            sib &&
            sib.classList &&
            typeof sib.classList.contains === 'function' &&
            sib.classList.contains('autogifter-badge') &&
            typeof sib.getAttribute === 'function' &&
            sib.getAttribute('data-autogifter-for') === chipKey
          ) {
            if (chipToBadgeMap) chipToBadgeMap.set(chip, sib);
            if (badgeToChipMap) badgeToChipMap.set(sib, chip);
            return sib;
          }
        }
      }
      return null;
    }

    function computeBadgePosition(chip) {
      if (!chip) return null;
      var offsetLeft = chip.offsetLeft;
      var offsetTop = chip.offsetTop;
      var offsetWidth = chip.offsetWidth;
      var hasOffsetGeometry =
        typeof offsetLeft === 'number' &&
        typeof offsetTop === 'number' &&
        typeof offsetWidth === 'number';
      if (!hasOffsetGeometry) return null;

      var left = Math.max(
        offsetLeft,
        offsetLeft + offsetWidth - BADGE_TARGET_SIZE_PX - BADGE_RIGHT_INSET_PX
      );
      var top = offsetTop;
      var offsetHeight = chip.offsetHeight;
      if (typeof offsetHeight === 'number' && offsetHeight > 0) {
        if (offsetHeight <= BADGE_TALL_CHIP_THRESHOLD_PX) {
          top = offsetTop + Math.round((offsetHeight - BADGE_TARGET_SIZE_PX) / 2);
        } else {
          top = offsetTop + BADGE_TALL_CHIP_TOP_INSET_PX;
        }
      }

      return {
        left: left + 'px',
        top: top + 'px',
      };
    }

    function applyBadgePosition(badge, coords) {
      if (!badge || !badge.style || !coords) return false;
      var didWrite = false;
      if (badge.style.left !== coords.left) {
        badge.style.left = coords.left;
        didWrite = true;
      }
      if (badge.style.top !== coords.top) {
        badge.style.top = coords.top;
        didWrite = true;
      }
      return didWrite;
    }

    function positionBadgePairsBatched(pairs) {
      if (!pairs || pairs.length === 0) return;
      var measurements = [];
      for (var i = 0; i < pairs.length; i++) {
        var pair = pairs[i];
        if (!pair || !pair.chip || !pair.badge || !pair.badge.style) continue;
        var coords = computeBadgePosition(pair.chip);
        if (coords) {
          measurements.push({ badge: pair.badge, coords: coords });
        }
      }
      for (var j = 0; j < measurements.length; j++) {
        applyBadgePosition(measurements[j].badge, measurements[j].coords);
      }
    }

    function positionBadgeForChip(chip, badge) {
      if (!chip || !badge || !badge.style) return;
      var coords = computeBadgePosition(chip);
      if (!coords) return;
      applyBadgePosition(badge, coords);
    }

    function registerBadgePair(chip, badge) {
      if (chipToBadgeMap) chipToBadgeMap.set(chip, badge);
      if (badgeToChipMap) badgeToChipMap.set(badge, chip);
      for (var i = 0; i < activeBadgePairs.length; i++) {
        if (activeBadgePairs[i].chip === chip) {
          activeBadgePairs[i].badge = badge;
          return;
        }
      }
      activeBadgePairs.push({ chip: chip, badge: badge });
    }

    function unregisterBadgePair(chip, badge) {
      if (chip && chipToBadgeMap) chipToBadgeMap.delete(chip);
      if (badge && badgeToChipMap) badgeToChipMap.delete(badge);
      for (var i = activeBadgePairs.length - 1; i >= 0; i--) {
        if (
          (chip && activeBadgePairs[i].chip === chip) ||
          (badge && activeBadgePairs[i].badge === badge)
        ) {
          activeBadgePairs.splice(i, 1);
        }
      }
    }

    function pruneOrphanedBadges() {
      var pruned = 0;
      var body = typeof document !== 'undefined' ? document.body : null;
      for (var i = activeBadgePairs.length - 1; i >= 0; i--) {
        var pair = activeBadgePairs[i];
        var chip = pair.chip;
        var badge = pair.badge;
        var badgeDetached = !badge || !badge.parentNode;
        var chipDetached =
          !chip ||
          !chip.parentNode ||
          chip.parentNode !== badge.parentNode ||
          (body && typeof body.contains === 'function' && !body.contains(chip));

        if (badgeDetached || chipDetached) {
          if (badge && badge.parentNode) {
            badge.parentNode.removeChild(badge);
            pruned++;
          }
          if (chip && chipToBadgeMap) chipToBadgeMap.delete(chip);
          if (badge && badgeToChipMap) badgeToChipMap.delete(badge);
          activeBadgePairs.splice(i, 1);
        }
      }
      return pruned;
    }

    function applyBadgeTheme(badge, theme) {
      if (!badge || typeof badge.setAttribute !== 'function') return;
      var normalized = theme === 'dark' ? 'dark' : 'light';
      if (
        typeof badge.getAttribute !== 'function' ||
        badge.getAttribute('data-yearly-theme') !== normalized
      ) {
        badge.setAttribute('data-yearly-theme', normalized);
      }
    }

    function applyThemeToTrackedBadges(theme) {
      var normalized = theme === 'dark' ? 'dark' : 'light';
      for (var i = 0; i < activeBadgePairs.length; i++) {
        var pair = activeBadgePairs[i];
        if (pair && pair.badge) {
          applyBadgeTheme(pair.badge, normalized);
        }
      }
      if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
        var host = document.getElementById('autogifter-modal-host');
        if (host && typeof host.setAttribute === 'function') {
          if (
            typeof host.getAttribute !== 'function' ||
            host.getAttribute('data-theme') !== normalized
          ) {
            host.setAttribute('data-theme', normalized);
          }
          var modalEl =
            host.shadowRoot && typeof host.shadowRoot.getElementById === 'function'
              ? host.shadowRoot.getElementById('autogifter-modal')
              : null;
          if (
            modalEl &&
            typeof modalEl.setAttribute === 'function' &&
            (typeof modalEl.getAttribute !== 'function' ||
              modalEl.getAttribute('data-theme') !== normalized)
          ) {
            modalEl.setAttribute('data-theme', normalized);
          }
        }
      }
      return normalized;
    }

    function refreshTrackedBadgeThemes(doc, win) {
      var resolved = detectCalendarTheme(doc, win);
      return applyThemeToTrackedBadges(resolved);
    }

    function scheduleRefreshTrackedBadgeThemes() {
      var raf =
        typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
          ? window.requestAnimationFrame
          : null;
      if (!raf) {
        refreshTrackedBadgeThemes();
        return;
      }
      if (themeRefreshRafScheduled) return;
      themeRefreshRafScheduled = true;
      themeRefreshRafId = raf.call(window, function () {
        themeRefreshRafScheduled = false;
        themeRefreshRafId = null;
        refreshTrackedBadgeThemes();
      });
    }

    function disconnectThemeObserver() {
      if (themeMutationObserver) {
        themeMutationObserver.disconnect();
        themeMutationObserver = null;
      }
      if (
        themeRefreshRafScheduled &&
        themeRefreshRafId !== null &&
        typeof window !== 'undefined' &&
        typeof window.cancelAnimationFrame === 'function'
      ) {
        window.cancelAnimationFrame(themeRefreshRafId);
      }
      themeRefreshRafScheduled = false;
      themeRefreshRafId = null;
    }

    function disconnectCalendarObservers() {
      if (currentObserver) {
        currentObserver.disconnect();
        currentObserver = null;
      }
      if (mainContainerObserver) {
        mainContainerObserver.disconnect();
        mainContainerObserver = null;
      }
      if (mainResizeObserver) {
        mainResizeObserver.disconnect();
        mainResizeObserver = null;
      }
      disconnectThemeObserver();
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      cancelScheduledCelebrationCacheRefresh();
      activeObserverScheduleRefresh = null;
    }

    function repositionTrackedBadges() {
      pruneOrphanedBadges();
      positionBadgePairsBatched(activeBadgePairs);
      if (activeBadgePairs.length > 0) {
        applyThemeToTrackedBadges(detectCalendarTheme());
      }
    }

    function scheduleRepositionTrackedBadges() {
      var raf =
        typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
          ? window.requestAnimationFrame
          : null;
      if (!raf) {
        repositionTrackedBadges();
        return;
      }
      if (resizeRafScheduled) return;
      resizeRafScheduled = true;
      raf.call(window, function () {
        resizeRafScheduled = false;
        repositionTrackedBadges();
      });
    }

    function injectBadge(chip, classification, rawTitle, eventDateInfo, options) {
      if (!chip || !classification || !chip.parentNode) return null;
      var deferPosition = Boolean(options && options.deferPosition);
      var badgeTheme =
        options && (options.theme === 'dark' || options.theme === 'light')
          ? options.theme
          : detectCalendarTheme();

      var existingBadge = findBadgeForChip(chip);
      if (existingBadge) {
        var existingRawEventId =
          typeof chip.getAttribute === 'function' ? chip.getAttribute('data-eventid') || '' : '';
        var decodedExisting = decodeDomEventId(existingRawEventId);
        var existingSentRecord = findGiftSentRecordForEvent({
          eventId: decodedExisting.eventId,
          rawEventId: decodedExisting.rawDomEventId,
          recipientName: classification.recipientName || '',
          eventDate:
            eventDateInfo && eventDateInfo.extracted
              ? eventDateInfo.date
              : existingBadge.dataset && existingBadge.dataset.eventDate
                ? existingBadge.dataset.eventDate
                : '',
        });
        applyBadgeSentState(existingBadge, classification.recipientName || '', existingSentRecord);
        applyBadgeTheme(existingBadge, badgeTheme);
        if (!deferPosition) {
          positionBadgeForChip(chip, existingBadge);
        }
        return null;
      }

      var chipKey = getChipBadgeKey(chip);
      var dateInfo = eventDateInfo || extractEventDateFromChip(chip);
      var rawChipEventId =
        typeof chip.getAttribute === 'function' ? chip.getAttribute('data-eventid') || '' : '';
      var decodedChipEvent = decodeDomEventId(rawChipEventId);
      var sentRecord = findGiftSentRecordForEvent({
        eventId: decodedChipEvent.eventId,
        rawEventId: decodedChipEvent.rawDomEventId,
        recipientName: classification.recipientName || '',
        eventDate: dateInfo && dateInfo.extracted ? dateInfo.date : '',
      });

      var badge = document.createElement('button');
      badge.type = 'button';
      badge.setAttribute('type', 'button');
      badge.className = 'autogifter-badge';
      badge.setAttribute('data-autogifter-for', chipKey);
      applyBadgeTheme(badge, badgeTheme);

      var iconSpan = document.createElement('span');
      iconSpan.setAttribute('aria-hidden', 'true');
      iconSpan.textContent = '🎁';
      badge.appendChild(iconSpan);

      badge.dataset.eventId = decodedChipEvent.eventId;
      badge.dataset.rawEventId = decodedChipEvent.rawDomEventId;
      if (decodedChipEvent.calendarId) {
        badge.dataset.calendarId = decodedChipEvent.calendarId;
      }
      badge.dataset.recipientName = classification.recipientName || '';
      badge.dataset.celebrationType = classification.celebrationType || '';
      badge.dataset.occasionCategory = classification.occasionCategory || '';
      badge.dataset.confidenceScore = String(classification.confidenceScore || 0);
      badge.dataset.eventTitle = rawTitle || '';
      if (classification.milestoneNumber) {
        badge.dataset.milestoneNumber = String(classification.milestoneNumber);
      }
      if (classification.milestoneLabel) {
        badge.dataset.milestoneLabel = String(classification.milestoneLabel);
      }
      if (classification.isMilestone) {
        badge.dataset.isMilestone = 'true';
      }
      if (dateInfo && dateInfo.extracted && dateInfo.date) {
        badge.dataset.eventDate = dateInfo.date;
      }

      applyBadgeSentState(badge, classification.recipientName || '', sentRecord);

      badge.addEventListener('click', function (e) {
        e.stopPropagation();
        e.preventDefault();
        var clickRawEventId =
          typeof chip.getAttribute === 'function' ? chip.getAttribute('data-eventid') || '' : '';
        var decodedClick = decodeDomEventId(clickRawEventId);
        var cachedMatch = findCachedCelebrationForEvent(
          decodedClick.eventId,
          decodedClick.calendarId,
          decodedClick.rawDomEventId
        );
        var modalParams = {
          eventId: (cachedMatch && cachedMatch.id) || decodedClick.eventId,
          rawEventId: decodedClick.rawDomEventId,
          calendarId:
            (cachedMatch && cachedMatch.calendarId) || decodedClick.calendarId || undefined,
          chipElement: chip,
          recipientName: classification.recipientName || 'Friend',
          celebrationType: classification.celebrationType || 'birthday',
          occasionCategory: classification.occasionCategory,
          confidenceScore: classification.confidenceScore,
          ordinalNumber: classification.ordinalNumber,
          originYear: classification.originYear,
          milestoneNumber: classification.milestoneNumber,
          milestoneLabel: classification.milestoneLabel,
          isMilestone: classification.isMilestone,
          rawTitle: rawTitle,
          eventDate:
            dateInfo && dateInfo.extracted
              ? dateInfo.date
              : cachedMatch && cachedMatch.date
                ? cachedMatch.date
                : undefined,
          daysUntil:
            dateInfo && dateInfo.extracted
              ? dateInfo.daysUntil
              : cachedMatch && typeof cachedMatch.daysUntil === 'number'
                ? cachedMatch.daysUntil
                : undefined,
          triggerElement: badge,
        };
        if (cachedMatch) {
          modalParams.isReadOnly = Boolean(cachedMatch.isReadOnly);
          modalParams.recurringEventId = cachedMatch.recurringEventId || null;
          modalParams.recurrence = Array.isArray(cachedMatch.recurrence)
            ? cachedMatch.recurrence.slice()
            : null;
          modalParams.description =
            typeof cachedMatch.description === 'string' ? cachedMatch.description : '';
          modalParams.hasYearlyLinks = Boolean(cachedMatch.hasYearlyLinks);
          if (cachedMatch.htmlLink) {
            modalParams.htmlLink = cachedMatch.htmlLink;
          }
          if (cachedMatch.start) {
            modalParams.start = cachedMatch.start;
          }
          if (cachedMatch.end) {
            modalParams.end = cachedMatch.end;
          }
          modalParams._hydratedFromCache = true;
        }
        openGiftModal(modalParams);
      });

      chip.parentNode.insertBefore(badge, getNextSiblingNode(chip));

      chip.setAttribute('data-autogifter-injected', 'true');
      chip.setAttribute('data-yearly-badge', 'true');
      registerBadgePair(chip, badge);
      if (!deferPosition) {
        positionBadgeForChip(chip, badge);
      }

      return badge;
    }

    function getTelemetry() {
      return getRuntimeHelpers().getTelemetry({ root: root });
    }

    function captureContentError(action, errOrMessage, meta) {
      var telemetry = getTelemetry();
      if (!telemetry || typeof telemetry.captureError !== 'function') return;
      try {
        var err =
          errOrMessage instanceof Error
            ? errOrMessage
            : new Error(String(errOrMessage || 'Content script error'));
        var details = Object.assign({ action: action }, meta || {});
        telemetry.captureError('ContentScript', err, details, 'extension_content');
      } catch (_) {}
    }

    function getChipRawSignature(chip) {
      if (!chip) return '';
      var ariaLabel =
        typeof chip.getAttribute === 'function' ? chip.getAttribute('aria-label') || '' : '';
      var textContent = chip.textContent || '';
      return ariaLabel + '\u0000' + textContent;
    }

    function updateChipCacheEntry(chip, title, result, badged) {
      if (!chipClassificationCache || !chip) return;
      var signature = getChipRawSignature(chip);
      var prev = chipClassificationCache.get(chip);
      var entry = {
        signature: signature,
        ignoreVersion: ignoredEventsVersion,
        title: title,
        result: result,
        badged: Boolean(badged),
      };
      if (prev && prev.signature === signature) {
        if (prev.dateContextKey !== undefined) {
          entry.dateContextKey = prev.dateContextKey;
          entry.dateParent = prev.dateParent;
          entry.eventDateInfo = prev.eventDateInfo;
          entry.collectionDateInfo = prev.collectionDateInfo;
        }
      }
      chipClassificationCache.set(chip, entry);
    }

    function resolveChipEventDateWithCache(chip, refDate) {
      var dateContextKey = getChipDateContextKey(chip, refDate);
      var dateParent = (chip && chip.parentNode) || null;
      var cached = chipClassificationCache && chip ? chipClassificationCache.get(chip) : null;
      if (
        cached &&
        cached.dateContextKey === dateContextKey &&
        cached.dateParent === dateParent &&
        cached.eventDateInfo
      ) {
        return cached.eventDateInfo;
      }

      var eventDateInfo = extractEventDateFromChip(chip, refDate);
      if (cached) {
        cached.dateContextKey = dateContextKey;
        cached.dateParent = dateParent;
        cached.eventDateInfo = eventDateInfo;
        cached.collectionDateInfo = toCollectionDateInfo(eventDateInfo);
      }
      return eventDateInfo;
    }

    function resolveChipCollectionDateWithCache(chip, refDate) {
      var dateContextKey = getChipDateContextKey(chip, refDate);
      var dateParent = (chip && chip.parentNode) || null;
      var cached = chipClassificationCache && chip ? chipClassificationCache.get(chip) : null;
      if (cached && cached.dateContextKey === dateContextKey && cached.dateParent === dateParent) {
        if (cached.collectionDateInfo) {
          return cached.collectionDateInfo;
        }
        if (cached.eventDateInfo) {
          cached.collectionDateInfo = toCollectionDateInfo(cached.eventDateInfo);
          return cached.collectionDateInfo;
        }
      }

      var collectionDateInfo = extractDateFromChip(chip, refDate);
      if (cached) {
        cached.dateContextKey = dateContextKey;
        cached.dateParent = dateParent;
        cached.collectionDateInfo = collectionDateInfo;
      }
      return collectionDateInfo;
    }

    function classifyChipWithCache(chip, core) {
      var signature = getChipRawSignature(chip);
      var activeIgnored = getActiveIgnoredEvents();
      if (chipClassificationCache) {
        var cached = chipClassificationCache.get(chip);
        if (
          cached &&
          cached.signature === signature &&
          cached.ignoreVersion === ignoredEventsVersion
        ) {
          return {
            title: cached.title,
            result: cached.result,
            badged: cached.badged,
            cacheHit: true,
          };
        }
      }

      var title = extractTitleFromChip(chip);
      var result = title ? core.classifyEvent(title, '', activeIgnored) : null;
      var entry = {
        signature: signature,
        ignoreVersion: ignoredEventsVersion,
        title: title,
        result: result,
        badged: false,
      };
      if (chipClassificationCache) {
        chipClassificationCache.set(chip, entry);
      }
      return {
        title: title,
        result: result,
        badged: false,
        cacheHit: false,
      };
    }

    function removeStaleBadge(chip) {
      if (!chip) return false;
      var removed = false;
      var siblingBadge = findBadgeForChip(chip);
      if (siblingBadge) {
        if (siblingBadge.parentNode) {
          siblingBadge.parentNode.removeChild(siblingBadge);
        }
        unregisterBadgePair(chip, siblingBadge);
        removed = true;
      }
      var nestedBadges =
        typeof chip.querySelectorAll === 'function'
          ? chip.querySelectorAll('.autogifter-badge')
          : [];
      for (var i = 0; i < nestedBadges.length; i++) {
        if (nestedBadges[i] && nestedBadges[i].parentNode) {
          nestedBadges[i].parentNode.removeChild(nestedBadges[i]);
          unregisterBadgePair(chip, nestedBadges[i]);
          removed = true;
        }
      }
      if (typeof chip.removeAttribute === 'function') {
        if (chip.getAttribute('data-autogifter-injected') !== null) {
          chip.removeAttribute('data-autogifter-injected');
          removed = true;
        }
        if (chip.getAttribute('data-yearly-badge') !== null) {
          chip.removeAttribute('data-yearly-badge');
          removed = true;
        }
        if (chip.getAttribute('data-autogifter-chip-id') !== null) {
          chip.removeAttribute('data-autogifter-chip-id');
        }
      }
      return removed;
    }

    function isChipElement(node) {
      return getCalendarDomAdapter().isEventChip(node);
    }

    function isAutoGifterUiNode(node) {
      return getCalendarDomAdapter().isYearlyUiNode(node);
    }

    function findChipAncestor(node, stopAt) {
      var current = node;
      while (current && current !== stopAt) {
        if (isChipElement(current)) {
          return current;
        }
        current = current.parentNode;
      }
      return null;
    }

    function serializeCelebrationsSignature(celebrations) {
      if (!Array.isArray(celebrations) || celebrations.length === 0) return '';
      try {
        return JSON.stringify(celebrations);
      } catch (_) {
        return '';
      }
    }

    function isDatedOAuthCelebration(item) {
      return Boolean(
        item &&
        item.date &&
        item.source !== 'dom' &&
        item.dateSource !== 'dom_unknown' &&
        item.dateSource !== 'dom_parsed'
      );
    }

    function normalizeMergeRecipient(name) {
      return String(name || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
    }

    function shallowEqualCelebration(a, b) {
      if (a === b) return true;
      if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
      var aKeys = Object.keys(a);
      var bKeys = Object.keys(b);
      var aDefinedCount = 0;
      for (var i = 0; i < aKeys.length; i++) {
        var key = aKeys[i];
        var aVal = a[key];
        if (aVal === undefined) continue;
        aDefinedCount += 1;
        var bVal = b[key];
        if (aVal === bVal) continue;
        if (
          aVal !== null &&
          bVal !== null &&
          typeof aVal === 'object' &&
          typeof bVal === 'object'
        ) {
          if (JSON.stringify(aVal) === JSON.stringify(bVal)) continue;
        }
        return false;
      }
      var bDefinedCount = 0;
      for (var j = 0; j < bKeys.length; j++) {
        if (b[bKeys[j]] !== undefined) {
          bDefinedCount += 1;
        }
      }
      return aDefinedCount === bDefinedCount;
    }

    function arraysShallowEqualCelebrations(a, b) {
      if (a === b) return true;
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
      for (var i = 0; i < a.length; i++) {
        if (!shallowEqualCelebration(a[i], b[i])) return false;
      }
      return true;
    }

    function getMergeNameTypeDateKey(item) {
      if (!item) return '';
      var name = normalizeMergeRecipient(item.recipientName);
      var date = String(item.date || '').trim();
      if (!name || !date) return '';
      var type = String(item.celebrationType || '')
        .trim()
        .toLowerCase();
      return name + '\x00' + type + '\x00' + date;
    }

    function setLowestCacheIndex(map, key, idx) {
      if (!key) return;
      var existingIdx = map.get(key);
      if (existingIdx === undefined || idx < existingIdx) {
        map.set(key, idx);
      }
    }

    function indexCacheCelebrationEntry(index, item, idx) {
      if (!item) return;
      var exId = String(item.id || '').trim();
      if (exId) {
        setLowestCacheIndex(index.byId, exId, idx);
        var pos = exId.indexOf('_', 1);
        while (pos !== -1) {
          setLowestCacheIndex(index.byIdPrefix, exId.slice(0, pos), idx);
          pos = exId.indexOf('_', pos + 1);
        }
      }
      var exRecurring = String(item.recurringEventId || '').trim();
      if (exRecurring) {
        setLowestCacheIndex(index.byRecurringId, exRecurring, idx);
      }
      var ntdKey = getMergeNameTypeDateKey(item);
      if (ntdKey) {
        setLowestCacheIndex(index.byNameTypeDate, ntdKey, idx);
      }
    }

    function createCacheMergeIndex(list) {
      var index = {
        byId: new Map(),
        byIdPrefix: new Map(),
        byRecurringId: new Map(),
        byNameTypeDate: new Map(),
      };
      if (!Array.isArray(list)) return index;
      for (var i = 0; i < list.length; i++) {
        indexCacheCelebrationEntry(index, list[i], i);
      }
      return index;
    }

    function updateCacheMergeIndexOnReplace(index, list, idx, prev, next) {
      if (
        prev &&
        next &&
        prev.id === next.id &&
        prev.recurringEventId === next.recurringEventId &&
        prev.recipientName === next.recipientName &&
        prev.celebrationType === next.celebrationType &&
        prev.date === next.date
      ) {
        return index;
      }
      var prevId = prev ? String(prev.id || '').trim() : '';
      var nextId = next ? String(next.id || '').trim() : '';
      var prevRecurring = prev ? String(prev.recurringEventId || '').trim() : '';
      var nextRecurring = next ? String(next.recurringEventId || '').trim() : '';
      var prevNtdKey = getMergeNameTypeDateKey(prev);
      var nextNtdKey = getMergeNameTypeDateKey(next);

      if (prevId === nextId && prevRecurring === nextRecurring && prevNtdKey === nextNtdKey) {
        return index;
      }

      var stale = false;
      if (prevId && prevId !== nextId) {
        if (index.byId.get(prevId) === idx) {
          stale = true;
        } else {
          var pos = prevId.indexOf('_', 1);
          while (pos !== -1) {
            if (index.byIdPrefix.get(prevId.slice(0, pos)) === idx) {
              stale = true;
              break;
            }
            pos = prevId.indexOf('_', pos + 1);
          }
        }
      }
      if (!stale && prevRecurring && prevRecurring !== nextRecurring) {
        if (index.byRecurringId.get(prevRecurring) === idx) {
          stale = true;
        }
      }
      if (!stale && prevNtdKey && prevNtdKey !== nextNtdKey) {
        if (index.byNameTypeDate.get(prevNtdKey) === idx) {
          stale = true;
        }
      }

      if (stale) {
        return createCacheMergeIndex(list);
      }

      indexCacheCelebrationEntry(index, next, idx);
      return index;
    }

    function findMatchingCacheIndexInIndex(index, candidate) {
      if (!index || !candidate) return -1;
      var candId = String(candidate.id || '').trim();
      var candRecurring = String(candidate.recurringEventId || '').trim();
      var candIsSynthetic = candId.indexOf('dom_') === 0;

      if (candId && !candIsSynthetic) {
        var bestIdx = -1;
        var idx = index.byId.get(candId);
        if (idx !== undefined) {
          bestIdx = idx;
        }

        var pos = candId.indexOf('_', 1);
        while (pos !== -1) {
          var prefixIdx = index.byId.get(candId.slice(0, pos));
          if (prefixIdx !== undefined && (bestIdx === -1 || prefixIdx < bestIdx)) {
            bestIdx = prefixIdx;
          }
          pos = candId.indexOf('_', pos + 1);
        }

        var revPrefixIdx = index.byIdPrefix.get(candId);
        if (revPrefixIdx !== undefined && (bestIdx === -1 || revPrefixIdx < bestIdx)) {
          bestIdx = revPrefixIdx;
        }

        var recMatchIdx = index.byRecurringId.get(candId);
        if (recMatchIdx !== undefined && (bestIdx === -1 || recMatchIdx < bestIdx)) {
          bestIdx = recMatchIdx;
        }

        if (candRecurring) {
          var candRecIdx = index.byId.get(candRecurring);
          if (candRecIdx !== undefined && (bestIdx === -1 || candRecIdx < bestIdx)) {
            bestIdx = candRecIdx;
          }
        }

        if (bestIdx !== -1) {
          return bestIdx;
        }
      } else if (candId) {
        var syntheticIdx = index.byId.get(candId);
        if (syntheticIdx !== undefined) {
          return syntheticIdx;
        }
      }

      var candNtdKey = getMergeNameTypeDateKey(candidate);
      if (candNtdKey) {
        var ntdIdx = index.byNameTypeDate.get(candNtdKey);
        if (ntdIdx !== undefined) {
          return ntdIdx;
        }
      }

      return -1;
    }

    function mergeDomCelebrationsWithCacheDetailed(existingList, domList) {
      var merged = [];
      if (Array.isArray(existingList)) {
        for (var e = 0; e < existingList.length; e++) {
          if (existingList[e]) {
            merged.push(Object.assign({}, existingList[e]));
          }
        }
      }
      var incoming = Array.isArray(domList) ? domList.filter(Boolean) : [];
      var mergeIndex = createCacheMergeIndex(merged);
      var changed = Array.isArray(existingList) && merged.length !== existingList.length;

      for (var i = 0; i < incoming.length; i++) {
        var domEv = incoming[i];
        var matchIdx = findMatchingCacheIndexInIndex(mergeIndex, domEv);
        if (matchIdx === -1) {
          var newItem = Object.assign({}, domEv);
          var newIdx = merged.length;
          merged.push(newItem);
          indexCacheCelebrationEntry(mergeIndex, newItem, newIdx);
          changed = true;
          continue;
        }
        var existing = merged[matchIdx];
        var nextItem;
        if (isDatedOAuthCelebration(existing)) {
          var mergedOAuth = Object.assign({}, existing);
          if (domEv.rawTitle && String(domEv.rawTitle).trim()) {
            mergedOAuth.rawTitle = domEv.rawTitle;
          }
          if (domEv.recipientName && String(domEv.recipientName).trim()) {
            mergedOAuth.recipientName = domEv.recipientName;
          }
          if (domEv.celebrationType && String(domEv.celebrationType).trim()) {
            mergedOAuth.celebrationType = domEv.celebrationType;
          }
          if (domEv.occasionCategory && String(domEv.occasionCategory).trim()) {
            mergedOAuth.occasionCategory = domEv.occasionCategory;
          }
          mergedOAuth.date = existing.date;
          mergedOAuth.daysUntil = existing.daysUntil;
          if (existing.dateSource !== undefined) {
            mergedOAuth.dateSource = existing.dateSource;
          } else {
            delete mergedOAuth.dateSource;
          }
          if (existing.source !== undefined) {
            mergedOAuth.source = existing.source;
          }
          nextItem = mergedOAuth;
        } else {
          var mergedDom = Object.assign({}, existing, domEv);
          var incomingUndated = !domEv.date || domEv.dateSource === 'dom_unknown';
          if (incomingUndated && existing.date && existing.dateSource !== 'dom_unknown') {
            mergedDom.date = existing.date;
            mergedDom.daysUntil = existing.daysUntil;
            mergedDom.dateSource = existing.dateSource;
          }
          nextItem = mergedDom;
        }
        if (!shallowEqualCelebration(nextItem, existing)) {
          changed = true;
          merged[matchIdx] = nextItem;
          mergeIndex = updateCacheMergeIndexOnReplace(
            mergeIndex,
            merged,
            matchIdx,
            existing,
            nextItem
          );
        }
      }

      return {
        events: merged,
        changed: changed,
      };
    }

    function mergeDomCelebrationsWithCache(existingList, domList) {
      return mergeDomCelebrationsWithCacheDetailed(existingList, domList).events;
    }

    function persistCelebrationsCache(celebrations, options) {
      var opts = options || {};
      var allowMergeWithOAuth = opts.mergeWithOAuthCache !== false;
      var chromeStorage = getChromeStorage();
      if (
        !Array.isArray(celebrations) ||
        celebrations.length === 0 ||
        !chromeStorage ||
        !chromeStorage.isAvailable('local', 'set')
      ) {
        return false;
      }

      if (
        !allowMergeWithOAuth &&
        (hasKnownDatedOAuthCache || oauthCacheStatus === OAUTH_CACHE_STATUS_DATED)
      ) {
        return false;
      }

      var rawSignature = null;
      if (
        !hasKnownDatedOAuthCache &&
        oauthCacheStatus !== OAUTH_CACHE_STATUS_DATED &&
        lastCachedCelebrationsSignature !== null
      ) {
        rawSignature = serializeCelebrationsSignature(celebrations);
        if (rawSignature && rawSignature === lastCachedCelebrationsSignature) {
          return false;
        }
      }

      if (chromeStorage.isAvailable('local', 'get')) {
        return chromeStorage.get('local', ['autogifter_cached_celebrations'], function (res) {
          if (!res.ok) return;
          var existing =
            res.data && Array.isArray(res.data.autogifter_cached_celebrations)
              ? res.data.autogifter_cached_celebrations
              : [];
          var existingHasDatedOAuth = hasDatedOAuthCache(existing);
          if (existingHasDatedOAuth && !allowMergeWithOAuth) {
            setOAuthCacheStatus(OAUTH_CACHE_STATUS_DATED);
            lastCachedCelebrationsSignature =
              rawSignature !== null ? rawSignature : serializeCelebrationsSignature(celebrations);
            return;
          }

          var nextList;
          if (existingHasDatedOAuth) {
            var mergeResult = mergeDomCelebrationsWithCacheDetailed(existing, celebrations);
            nextList = mergeResult.events;
            var mergedStatus = hasDatedOAuthCache(nextList)
              ? OAUTH_CACHE_STATUS_DATED
              : OAUTH_CACHE_STATUS_DOM_FALLBACK;
            setOAuthCacheStatus(mergedStatus);
            if (!mergeResult.changed) {
              cachedCelebrationsList = existing;
              return;
            }
          } else {
            nextList = celebrations;
            var fallbackStatus = hasDatedOAuthCache(nextList)
              ? OAUTH_CACHE_STATUS_DATED
              : OAUTH_CACHE_STATUS_DOM_FALLBACK;
            setOAuthCacheStatus(fallbackStatus);
            if (arraysShallowEqualCelebrations(nextList, existing)) {
              cachedCelebrationsList = existing;
              lastCachedCelebrationsSignature =
                rawSignature !== null ? rawSignature : serializeCelebrationsSignature(nextList);
              return;
            }
          }

          var nextSignature =
            nextList === celebrations && rawSignature !== null
              ? rawSignature
              : serializeCelebrationsSignature(nextList);
          cachedCelebrationsList = nextList;
          lastCachedCelebrationsSignature = nextSignature;
          pendingLocalCacheWriteList = nextList;
          chromeStorage.set(
            'local',
            { autogifter_cached_celebrations: nextList },
            function (writeRes) {
              if (writeRes && !writeRes.ok && pendingLocalCacheWriteList === nextList) {
                pendingLocalCacheWriteList = null;
              }
            }
          );
        });
      }

      var fallbackList =
        allowMergeWithOAuth && hasDatedOAuthCache(cachedCelebrationsList)
          ? mergeDomCelebrationsWithCache(cachedCelebrationsList, celebrations)
          : celebrations;
      var fallbackSignature =
        fallbackList === celebrations && rawSignature !== null
          ? rawSignature
          : serializeCelebrationsSignature(fallbackList);
      cachedCelebrationsList = fallbackList;
      lastCachedCelebrationsSignature = fallbackSignature;
      pendingLocalCacheWriteList = fallbackList;
      chromeStorage.set(
        'local',
        { autogifter_cached_celebrations: fallbackList },
        function (writeRes) {
          if (writeRes && !writeRes.ok && pendingLocalCacheWriteList === fallbackList) {
            pendingLocalCacheWriteList = null;
          }
        }
      );
      return true;
    }

    function scanCalendarChips(rootElement, options) {
      var opts = options || {};
      var shouldInject = opts.injectBadges !== false;
      var shouldCollect = opts.collectCelebrations === true;
      var referenceDate = opts.referenceDate;
      var resolvedRefDate = resolveReferenceDate(referenceDate);
      var rootEl = rootElement || (typeof document !== 'undefined' ? document.body : null);
      if (!rootEl) {
        return {
          injectedCount: 0,
          removedBadgeCount: 0,
          reclassifiedCelebrationCount: 0,
          celebrations: [],
        };
      }

      var chips = getCalendarDomAdapter().findEventChips(rootEl);

      if (shouldInject) {
        pruneOrphanedBadges();
      }

      var core = getCoreEngine();
      var injectedCount = 0;
      var removedBadgeCount = 0;
      var reclassifiedCelebrationCount = 0;
      var celebrations = [];
      var seenKeys = {};
      var seenEventIds = {};
      var seenBadgedEventIds = {};
      var suggestedBrand = null;
      var pairsToPosition = [];
      var activeTheme = shouldInject
        ? detectCalendarTheme(null, null, {
            mainElement:
              rootEl &&
              typeof rootEl.getAttribute === 'function' &&
              rootEl.getAttribute('role') === 'main'
                ? rootEl
                : observedMainElement,
            skipMainQuery: true,
          })
        : null;

      if (shouldInject) {
        for (var p = 0; p < activeBadgePairs.length; p++) {
          var trackedChip = activeBadgePairs[p].chip;
          var trackedEventId =
            trackedChip && typeof trackedChip.getAttribute === 'function'
              ? String(trackedChip.getAttribute('data-eventid') || '').trim()
              : '';
          if (trackedEventId && !seenBadgedEventIds[trackedEventId]) {
            seenBadgedEventIds[trackedEventId] = trackedChip;
          }
        }
      }

      for (var i = 0; i < chips.length; i++) {
        var chip = chips[i];
        var chipEventId =
          chip && typeof chip.getAttribute === 'function'
            ? String(chip.getAttribute('data-eventid') || '').trim()
            : '';
        var classified = classifyChipWithCache(chip, core);
        var title = classified.title;
        var result = classified.result;
        var ignored = Boolean(title && isChipEventIgnored(chipEventId, title));

        if (!title || !result || !result.isCelebration || ignored) {
          if (shouldInject && (ignored || !classified.cacheHit || classified.badged)) {
            var hasStaleBadge =
              Boolean(findBadgeForChip(chip)) ||
              chip.getAttribute('data-autogifter-injected') === 'true' ||
              chip.getAttribute('data-yearly-badge') === 'true';
            if (hasStaleBadge && removeStaleBadge(chip)) {
              removedBadgeCount++;
              updateChipCacheEntry(chip, title, result, false);
            }
          }
          continue;
        }

        if (!classified.cacheHit) {
          reclassifiedCelebrationCount++;
        }

        var needsBadgeInjection = false;
        if (shouldInject) {
          var isDuplicateMultiDayChip = Boolean(
            chipEventId &&
            seenBadgedEventIds[chipEventId] &&
            seenBadgedEventIds[chipEventId] !== chip
          );
          if (isDuplicateMultiDayChip) {
            if (
              Boolean(findBadgeForChip(chip)) ||
              chip.getAttribute('data-autogifter-injected') === 'true' ||
              chip.getAttribute('data-yearly-badge') === 'true'
            ) {
              if (removeStaleBadge(chip)) {
                removedBadgeCount++;
              }
              updateChipCacheEntry(chip, title, result, false);
            }
          } else {
            var existingBadge = findBadgeForChip(chip);
            var hasInjectedAttr =
              chip.getAttribute('data-autogifter-injected') === 'true' ||
              chip.getAttribute('data-yearly-badge') === 'true';
            if (existingBadge && hasInjectedAttr) {
              applyBadgeTheme(existingBadge, activeTheme);
              pairsToPosition.push({ chip: chip, badge: existingBadge });
              if (chipEventId) {
                seenBadgedEventIds[chipEventId] = chip;
              }
              if (!classified.cacheHit || !classified.badged) {
                updateChipCacheEntry(chip, title, result, true);
              }
            } else {
              needsBadgeInjection = true;
            }
          }
        }

        var eventDateInfo = null;
        if (needsBadgeInjection) {
          eventDateInfo = resolveChipEventDateWithCache(chip, resolvedRefDate);
          if (
            eventDateInfo &&
            eventDateInfo.extracted &&
            eventDateInfo.date &&
            (result.celebrationType === 'birthday' || result.celebrationType === 'anniversary') &&
            typeof core.extractMilestoneMetadata === 'function'
          ) {
            var datedMeta = core.extractMilestoneMetadata(
              title,
              '',
              result.celebrationType,
              eventDateInfo.date
            );
            result = Object.assign({}, result, datedMeta);
          }
          var badge = injectBadge(chip, result, title, eventDateInfo, {
            deferPosition: true,
            theme: activeTheme,
          });
          if (badge) {
            injectedCount++;
            pairsToPosition.push({ chip: chip, badge: badge });
            if (chipEventId) {
              seenBadgedEventIds[chipEventId] = chip;
            }
            updateChipCacheEntry(chip, title, result, true);
          } else {
            var fallbackExistingBadge = findBadgeForChip(chip);
            if (fallbackExistingBadge) {
              pairsToPosition.push({ chip: chip, badge: fallbackExistingBadge });
            }
          }
        }

        if (shouldCollect) {
          var eventId = chipEventId || 'dom-evt-' + i;
          if (chipEventId && seenEventIds[chipEventId]) continue;
          var rName = result.recipientName || result.name || 'Friend';
          var cType = result.celebrationType || result.type || 'birthday';
          var occasionCategory =
            result.occasionCategory ||
            (core.resolveOccasionCategory
              ? core.resolveOccasionCategory(cType, title)
              : 'everyday');
          var dateInfo = eventDateInfo
            ? toCollectionDateInfo(eventDateInfo)
            : resolveChipCollectionDateWithCache(chip, resolvedRefDate);
          var entryMilestoneMeta =
            dateInfo &&
            dateInfo.date &&
            (cType === 'birthday' || cType === 'anniversary') &&
            typeof core.extractMilestoneMetadata === 'function'
              ? core.extractMilestoneMetadata(title, '', cType, dateInfo.date)
              : result;
          var dedupKey = rName + '_' + cType + '_' + occasionCategory + '_' + (dateInfo.date || '');
          if (seenKeys[dedupKey]) continue;
          seenKeys[dedupKey] = true;
          if (chipEventId) {
            seenEventIds[chipEventId] = true;
          }

          if (suggestedBrand === null) {
            var activeCards =
              core && typeof core.getActivePartners === 'function'
                ? core.getActivePartners({ category: 'digital_gift_card' })
                : [];
            suggestedBrand = activeCards.length > 0 ? activeCards[0].id : 'giftcards_com';
          }

          celebrations.push({
            id: eventId,
            recipientName: rName,
            celebrationType: cType,
            occasionCategory: occasionCategory,
            ordinalNumber: entryMilestoneMeta.ordinalNumber || null,
            originYear: entryMilestoneMeta.originYear || null,
            milestoneNumber: entryMilestoneMeta.milestoneNumber || null,
            milestoneLabel: entryMilestoneMeta.milestoneLabel || null,
            isMilestone: Boolean(entryMilestoneMeta.isMilestone),
            rawTitle: title,
            suggestedBrandId: suggestedBrand,
            suggestedAmount: 25,
            date: dateInfo.date,
            daysUntil: dateInfo.daysUntil,
            dateSource: dateInfo.dateSource,
            source: 'dom',
          });
        }
      }

      if (pairsToPosition.length > 0) {
        positionBadgePairsBatched(pairsToPosition);
      }

      if (shouldCollect) {
        persistCelebrationsCache(celebrations, {
          mergeWithOAuthCache: opts.mergeWithOAuthCache !== false,
        });
      }

      return {
        injectedCount: injectedCount,
        removedBadgeCount: removedBadgeCount,
        reclassifiedCelebrationCount: reclassifiedCelebrationCount,
        celebrations: celebrations,
      };
    }

    function scanAndInjectBadges(rootElement) {
      var telemetry = getTelemetry();
      var rootEl = rootElement || (typeof document !== 'undefined' ? document.body : null);
      if (!rootEl) return 0;

      function doScan() {
        return scanCalendarChips(rootEl, {
          injectBadges: true,
          collectCelebrations: false,
        }).injectedCount;
      }

      if (telemetry && typeof telemetry.measure === 'function') {
        return telemetry.measure('ContentScript', 'scanAndInjectBadges', doScan);
      }
      return doScan();
    }

    function getDialogController() {
      if (typeof AutoGifterDialogController !== 'undefined') return AutoGifterDialogController;
      if (typeof window !== 'undefined' && window.AutoGifterDialogController)
        return window.AutoGifterDialogController;
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterDialogController)
        return globalThis.AutoGifterDialogController;
      try {
        return require('./dialogController.js');
      } catch (_e) {
        return null;
      }
    }

    var activeDialogController = null;

    function parseRgbColor(colorStr) {
      if (!colorStr || typeof colorStr !== 'string') return null;
      var trimmed = colorStr.trim().toLowerCase();
      if (!trimmed || trimmed === 'transparent' || trimmed === 'none') return null;
      var match = trimmed.match(
        /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?))?\s*\)$/
      );
      if (!match) return null;
      var alpha = match[4] !== undefined ? parseFloat(match[4]) : 1;
      if (!isFinite(alpha) || alpha === 0) return null;
      return {
        r: Math.max(0, Math.min(255, parseFloat(match[1]))),
        g: Math.max(0, Math.min(255, parseFloat(match[2]))),
        b: Math.max(0, Math.min(255, parseFloat(match[3]))),
      };
    }

    function getRelativeLuminance(r, g, b) {
      var channels = [r, g, b];
      var linearized = [];
      for (var i = 0; i < channels.length; i++) {
        var srgb = channels[i] / 255;
        linearized.push(srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4));
      }
      return 0.2126 * linearized[0] + 0.7152 * linearized[1] + 0.0722 * linearized[2];
    }

    function detectCalendarTheme(doc, win, options) {
      var targetDoc = doc || (typeof document !== 'undefined' ? document : null);
      var targetWin = win || (typeof window !== 'undefined' ? window : null);
      var opts = options || {};

      if (targetDoc) {
        var candidates = [];
        if (opts.mainElement) {
          candidates.push(opts.mainElement);
        } else if (!opts.skipMainQuery && typeof targetDoc.querySelector === 'function') {
          var mainEl = targetDoc.querySelector('[role="main"]');
          if (mainEl) candidates.push(mainEl);
        }
        if (targetDoc.body) candidates.push(targetDoc.body);
        if (targetDoc.documentElement) candidates.push(targetDoc.documentElement);

        for (var i = 0; i < candidates.length; i++) {
          var el = candidates[i];
          var bgColor = '';
          if (targetWin && typeof targetWin.getComputedStyle === 'function') {
            try {
              var computed = targetWin.getComputedStyle(el);
              if (computed && computed.backgroundColor) {
                bgColor = computed.backgroundColor;
              }
            } catch (_) {}
          }
          if (!bgColor && el && el.style && el.style.backgroundColor) {
            bgColor = el.style.backgroundColor;
          }
          var rgb = parseRgbColor(bgColor);
          if (rgb) {
            return getRelativeLuminance(rgb.r, rgb.g, rgb.b) < 0.2 ? 'dark' : 'light';
          }
        }
      }

      if (targetWin && typeof targetWin.matchMedia === 'function') {
        try {
          var mq = targetWin.matchMedia('(prefers-color-scheme: dark)');
          if (mq && mq.matches) {
            return 'dark';
          }
        } catch (_) {}
      }

      return 'light';
    }

    function getModalShadowStyles() {
      return [
        ':host {',
        '  all: initial;',
        '  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;',
        '  color-scheme: light dark;',
        '  --ag-modal-gutter: 16px;',
        '  --ag-thumb-size: 96px;',
        '  --ag-modal-bg: #ffffff;',
        '  --ag-surface-bg: #f8fafc;',
        '  --ag-surface-low: #f1f5f9;',
        '  --ag-surface-muted: #e2e8f0;',
        '  --ag-border: #cbd5e1;',
        '  --ag-border-strong: #64748b;',
        '  --ag-text-primary: #0f172a;',
        '  --ag-text-body: #1e293b;',
        '  --ag-text-secondary: #334155;',
        '  --ag-text-muted: #475569;',
        '  --ag-accent: #be123c;',
        '  --ag-accent-hover: #9f1239;',
        '  --ag-accent-text: #be123c;',
        '  --ag-price-bg: #ffe4e6;',
        '  --ag-hero-border: #e11d48;',
        '  --ag-hero-bg: #fff5f6;',
        '  --ag-cta-bg: linear-gradient(135deg, #e11d48 0%, #be123c 100%);',
        '  --ag-cta-bg-hover: linear-gradient(135deg, #be123c 0%, #9f1239 100%);',
        '  --ag-cta-text: #ffffff;',
        '  --ag-focus-ring: #be123c;',
        '  --ag-focus-ring-inner: #ffffff;',
        '  --ag-target-min: 24px;',
        '  --ag-backdrop: rgba(15, 23, 42, 0.65);',
        '  --ag-card-shadow: 0 25px 60px -15px rgba(0, 0, 0, 0.35), 0 0 0 1px rgba(15, 23, 42, 0.08);',
        '  --ag-whatsapp-bg: #117a3e;',
        '  --ag-whatsapp-fg: #ffffff;',
        '  --ag-email-bg: #1e293b;',
        '  --ag-email-fg: #ffffff;',
        '  --ag-notice-bg: #f0fdf4;',
        '  --ag-notice-border: #bbf7d0;',
        '  --ag-notice-text: #166534;',
        '  --ag-warning-bg: #fffbeb;',
        '  --ag-warning-border: #fde68a;',
        '  --ag-warning-text: #92400e;',
        '  --ag-copied-bg: #ecfdf5;',
        '  --ag-copied-border: #047857;',
        '  --ag-copied-text: #065f46;',
        '  --ag-brand-pill-bg: #ffe4e6;',
        '  --ag-brand-pill-text: #9f1239;',
        '  --ag-milestone-bg: #fef3c7;',
        '  --ag-milestone-border: #fde68a;',
        '  --ag-milestone-text: #92400e;',
        '  --ag-error-text: #9f1239;',
        '  --ag-addressless-border: #fecdd3;',
        '  --ag-addressless-active-bg: #ffe4e6;',
        '  --ag-addressless-active-border: #e11d48;',
        '  --ag-addressless-active-text: #9f1239;',
        '  --ag-primary-btn-bg: #e11d48;',
        '  --ag-primary-btn-hover: #be123c;',
        '  --ag-primary-btn-text: #ffffff;',
        '  --ag-danger-bg: #fef2f2;',
        '  --ag-danger-border: #fecaca;',
        '  --ag-danger-text: #b91c1c;',
        '  --ag-danger-text-strong: #7f1d1d;',
        '  --ag-danger-btn-bg: var(--ag-surface-bg);',
        '  --ag-danger-btn-hover: #fef2f2;',
        '  --ag-danger-btn-border: #b91c1c;',
        '  --ag-danger-confirm-bg: #b91c1c;',
        '  --ag-danger-confirm-hover: #991b1b;',
        '  --ag-danger-confirm-text: #ffffff;',
        '  --ag-undo-bg: #1e293b;',
        '  --ag-undo-border: #334155;',
        '  --ag-undo-text: #f8fafc;',
        '  --ag-undo-accent: #fda4af;',
        '}',
        ':host([data-theme="dark"]), .autogifter-modal-backdrop[data-theme="dark"] {',
        '  --ag-modal-bg: #1e2025;',
        '  --ag-surface-bg: #282a2f;',
        '  --ag-surface-low: #191c20;',
        '  --ag-surface-muted: #33353a;',
        '  --ag-border: #4b4e57;',
        '  --ag-border-strong: #7b808c;',
        '  --ag-text-primary: #f1f3f9;',
        '  --ag-text-body: #e2e2e9;',
        '  --ag-text-secondary: #d4d6df;',
        '  --ag-text-muted: #c2c5d0;',
        '  --ag-accent: #ff516a;',
        '  --ag-accent-hover: #ff6b81;',
        '  --ag-accent-text: #ffb2b7;',
        '  --ag-price-bg: rgba(255, 81, 106, 0.22);',
        '  --ag-hero-border: #ff516a;',
        '  --ag-hero-bg: #282a2f;',
        '  --ag-cta-bg: linear-gradient(135deg, #ff516a 0%, #ffb2b9 100%);',
        '  --ag-cta-bg-hover: linear-gradient(135deg, #ff6b81 0%, #ffc7cc 100%);',
        '  --ag-cta-text: #40000d;',
        '  --ag-focus-ring: #ffb2b7;',
        '  --ag-focus-ring-inner: #0f172a;',
        '  --ag-backdrop: rgba(12, 14, 19, 0.8);',
        '  --ag-card-shadow: 0 25px 60px -15px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(91, 64, 65, 0.6);',
        '  --ag-whatsapp-bg: #117a3e;',
        '  --ag-whatsapp-fg: #ffffff;',
        '  --ag-email-bg: #33353a;',
        '  --ag-email-fg: #f1f3f9;',
        '  --ag-notice-bg: rgba(6, 78, 59, 0.55);',
        '  --ag-notice-border: rgba(52, 211, 153, 0.45);',
        '  --ag-notice-text: #a7f3d0;',
        '  --ag-warning-bg: rgba(120, 53, 15, 0.55);',
        '  --ag-warning-border: rgba(251, 191, 36, 0.45);',
        '  --ag-warning-text: #fde68a;',
        '  --ag-copied-bg: rgba(6, 78, 59, 0.6);',
        '  --ag-copied-border: #34d399;',
        '  --ag-copied-text: #a7f3d0;',
        '  --ag-brand-pill-bg: rgba(159, 18, 57, 0.55);',
        '  --ag-brand-pill-text: #fecdd3;',
        '  --ag-milestone-bg: #452a08;',
        '  --ag-milestone-border: #b45309;',
        '  --ag-milestone-text: #fde68a;',
        '  --ag-error-text: #ffb4ab;',
        '  --ag-addressless-border: #4b4e57;',
        '  --ag-addressless-active-bg: #4c1629;',
        '  --ag-addressless-active-border: #fb7185;',
        '  --ag-addressless-active-text: #ffe4e6;',
        '  --ag-primary-btn-bg: #e11d48;',
        '  --ag-primary-btn-hover: #be123c;',
        '  --ag-primary-btn-text: #ffffff;',
        '  --ag-danger-bg: #3b131c;',
        '  --ag-danger-border: #f87171;',
        '  --ag-danger-text: #fda4af;',
        '  --ag-danger-text-strong: #fecaca;',
        '  --ag-danger-btn-bg: var(--ag-surface-bg);',
        '  --ag-danger-btn-hover: #4c1629;',
        '  --ag-danger-btn-border: #fb7185;',
        '  --ag-danger-confirm-bg: #b91c1c;',
        '  --ag-danger-confirm-hover: #dc2626;',
        '  --ag-danger-confirm-text: #ffffff;',
        '  --ag-undo-bg: #282a2f;',
        '  --ag-undo-border: #7b808c;',
        '  --ag-undo-text: #f1f3f9;',
        '  --ag-undo-accent: #ffb2b7;',
        '}',
        '@media (prefers-color-scheme: dark) {',
        '  :host(:not([data-theme="light"])), .autogifter-modal-backdrop:not([data-theme="light"]) {',
        '    --ag-modal-bg: #1e2025;',
        '    --ag-surface-bg: #282a2f;',
        '    --ag-surface-low: #191c20;',
        '    --ag-surface-muted: #33353a;',
        '    --ag-border: #4b4e57;',
        '    --ag-border-strong: #7b808c;',
        '    --ag-text-primary: #f1f3f9;',
        '    --ag-text-body: #e2e2e9;',
        '    --ag-text-secondary: #d4d6df;',
        '    --ag-text-muted: #c2c5d0;',
        '    --ag-accent: #ff516a;',
        '    --ag-accent-hover: #ff6b81;',
        '    --ag-accent-text: #ffb2b7;',
        '    --ag-price-bg: rgba(255, 81, 106, 0.22);',
        '    --ag-hero-border: #ff516a;',
        '    --ag-hero-bg: #282a2f;',
        '    --ag-cta-bg: linear-gradient(135deg, #ff516a 0%, #ffb2b9 100%);',
        '    --ag-cta-bg-hover: linear-gradient(135deg, #ff6b81 0%, #ffc7cc 100%);',
        '    --ag-cta-text: #40000d;',
        '    --ag-focus-ring: #ffb2b7;',
        '    --ag-focus-ring-inner: #0f172a;',
        '    --ag-backdrop: rgba(12, 14, 19, 0.8);',
        '    --ag-card-shadow: 0 25px 60px -15px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(91, 64, 65, 0.6);',
        '    --ag-email-bg: #33353a;',
        '    --ag-email-fg: #f1f3f9;',
        '    --ag-notice-bg: rgba(6, 78, 59, 0.55);',
        '    --ag-notice-border: rgba(52, 211, 153, 0.45);',
        '    --ag-notice-text: #a7f3d0;',
        '    --ag-warning-bg: rgba(120, 53, 15, 0.55);',
        '    --ag-warning-border: rgba(251, 191, 36, 0.45);',
        '    --ag-warning-text: #fde68a;',
        '    --ag-copied-bg: rgba(6, 78, 59, 0.6);',
        '    --ag-copied-border: #34d399;',
        '    --ag-copied-text: #a7f3d0;',
        '    --ag-brand-pill-bg: rgba(159, 18, 57, 0.55);',
        '    --ag-brand-pill-text: #fecdd3;',
        '    --ag-milestone-bg: #452a08;',
        '    --ag-milestone-border: #b45309;',
        '    --ag-milestone-text: #fde68a;',
        '    --ag-error-text: #ffb4ab;',
        '    --ag-addressless-border: #4b4e57;',
        '    --ag-addressless-active-bg: #4c1629;',
        '    --ag-addressless-active-border: #fb7185;',
        '    --ag-addressless-active-text: #ffe4e6;',
        '    --ag-primary-btn-bg: #e11d48;',
        '    --ag-primary-btn-hover: #be123c;',
        '    --ag-primary-btn-text: #ffffff;',
        '    --ag-danger-bg: #3b131c;',
        '    --ag-danger-border: #f87171;',
        '    --ag-danger-text: #fda4af;',
        '    --ag-danger-text-strong: #fecaca;',
        '    --ag-danger-btn-bg: var(--ag-surface-bg);',
        '    --ag-danger-btn-hover: #4c1629;',
        '    --ag-danger-btn-border: #fb7185;',
        '    --ag-danger-confirm-bg: #b91c1c;',
        '    --ag-danger-confirm-hover: #dc2626;',
        '    --ag-danger-confirm-text: #ffffff;',
        '    --ag-undo-bg: #282a2f;',
        '    --ag-undo-border: #7b808c;',
        '    --ag-undo-text: #f1f3f9;',
        '    --ag-undo-accent: #ffb2b7;',
        '  }',
        '}',
        '*, *::before, *::after { box-sizing: border-box; }',
        'dialog#autogifter-modal { margin: auto; padding: 0; border: none; background: transparent; max-width: calc(100vw - 2 * var(--ag-modal-gutter)); max-height: calc(100vh - 2 * var(--ag-modal-gutter)); max-height: calc(100dvh - 2 * var(--ag-modal-gutter)); overflow: visible; color: var(--ag-text-body); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }',
        'dialog#autogifter-modal:not([open]) { display: none; }',
        'dialog#autogifter-modal::backdrop { background: var(--ag-backdrop); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); }',
        'dialog#autogifter-modal[data-autogifter-fallback="true"] { position: fixed; inset: 0; width: 100%; height: 100%; max-width: 100vw; max-height: 100vh; padding: var(--ag-modal-gutter); background: var(--ag-backdrop); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); display: flex; align-items: center; justify-content: center; overflow: hidden; z-index: 999999; }',
        '.autogifter-modal-card { position: relative; display: flex; flex-direction: column; width: min(500px, calc(100vw - 2 * var(--ag-modal-gutter))); max-width: 100%; max-height: calc(100vh - 2 * var(--ag-modal-gutter)); max-height: calc(100dvh - 2 * var(--ag-modal-gutter)); overflow: hidden; background: var(--ag-modal-bg); border: 1px solid var(--ag-border); border-radius: 16px; box-shadow: var(--ag-card-shadow); padding: 16px 20px 14px; font-family: inherit; color: var(--ag-text-body); animation: autogifter-fade-in 0.2s cubic-bezier(0.16, 1, 0.3, 1); }',
        '@keyframes autogifter-fade-in { from { opacity: 0; transform: scale(0.96) translateY(8px); } to { opacity: 1; transform: scale(1) translateY(0); } }',
        '.autogifter-modal-close { position: absolute; top: 12px; right: 12px; z-index: 2; background: var(--ag-surface-low); border: 1px solid transparent; font-size: 20px; line-height: 1; color: var(--ag-text-muted); cursor: pointer; padding: 0; border-radius: 8px; width: 30px; height: 30px; display: flex; align-items: center; justify-content: center; transition: background-color 0.15s ease, color 0.15s ease; }',
        '.autogifter-modal-close:hover { background: var(--ag-surface-muted); color: var(--ag-text-primary); }',
        '.autogifter-modal-header { display: flex; align-items: center; flex-shrink: 0; gap: 10px; margin-bottom: 10px; padding-bottom: 10px; padding-right: 36px; border-bottom: 1px solid var(--ag-border); }',
        '.autogifter-modal-header-text { flex: 1; min-width: 0; }',
        '.autogifter-modal-title-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }',
        '.autogifter-brand-pill { display: inline-flex; align-items: center; padding: 2px 9px; border-radius: 9999px; background: var(--ag-brand-pill-bg); color: var(--ag-brand-pill-text); font-size: 11px; font-weight: 700; letter-spacing: 0.2px; flex-shrink: 0; }',
        '.autogifter-occasion-pill { display: inline-flex; align-items: center; padding: 2px 9px; border-radius: 9999px; background: var(--ag-brand-pill-bg); color: var(--ag-brand-pill-text); font-size: 11px; font-weight: 600; flex-shrink: 0; }',
        '.autogifter-milestone-pill { display: inline-flex; align-items: center; padding: 2px 9px; border-radius: 9999px; background: var(--ag-milestone-bg); color: var(--ag-milestone-text); border: 1px solid var(--ag-milestone-border); font-size: 11px; font-weight: 600; flex-shrink: 0; }',
        '.autogifter-modal-icon { font-size: 20px; line-height: 1; flex-shrink: 0; }',
        '.autogifter-modal-title { margin: 0; font-size: 18px; font-weight: 700; color: var(--ag-text-primary); line-height: 1.25; white-space: normal; word-break: break-word; }',
        '.autogifter-modal-subtitle { margin: 3px 0 0; font-size: 12.5px; color: var(--ag-text-muted); font-weight: 500; line-height: 1.35; }',
        '.autogifter-region-bar { display: flex; align-items: center; justify-content: space-between; flex-shrink: 0; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; padding: 5px 10px; background: var(--ag-surface-low); border: 1px solid var(--ag-border); border-radius: 10px; }',
        '.autogifter-region-label, .autogifter-tier-label { font-size: 11.5px; font-weight: 600; color: var(--ag-text-muted); }',
        '.autogifter-region-pills, .autogifter-tier-pills, .autogifter-tone-pills { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }',
        '.autogifter-region-pill, .autogifter-tier-pill, .autogifter-tone-pill { padding: 4px 10px; font-size: 11.5px; font-weight: 600; border-radius: 9999px; border: 1px solid var(--ag-border-strong); background: var(--ag-surface-bg); color: var(--ag-text-secondary); cursor: pointer; transition: all 0.15s ease; }',
        '.autogifter-region-pill:hover, .autogifter-tier-pill:hover, .autogifter-tone-pill:hover { border-color: var(--ag-accent); color: var(--ag-text-primary); }',
        '.autogifter-region-pill.active, .autogifter-tier-pill.active, .autogifter-tone-pill.active { background: var(--ag-accent); border-color: var(--ag-accent); color: var(--ag-cta-text); }',
        '.autogifter-tabs-row { display: flex; flex-wrap: wrap; flex-shrink: 0; align-items: center; gap: 6px; padding-bottom: 10px; border-bottom: 1px solid var(--ag-border); }',
        '.autogifter-tab-btn { flex: 1 1 auto; min-width: 0; padding: 6px 10px; font-size: 12px; font-weight: 700; border-radius: 10px; border: 1.5px solid var(--ag-border-strong); background: var(--ag-surface-low); color: var(--ag-text-secondary); cursor: pointer; white-space: nowrap; transition: all 0.15s ease; }',
        '.autogifter-tab-btn.active { background: var(--ag-accent); border-color: var(--ag-accent); color: var(--ag-cta-text); }',
        '.autogifter-tab-btn:disabled { cursor: not-allowed; opacity: 0.5; }',
        '.autogifter-sort-select { margin-left: auto; flex-shrink: 0; padding: 4px 8px; font-size: 11px; font-weight: 600; font-family: inherit; color: var(--ag-text-secondary); background: var(--ag-surface-bg); border: 1px solid var(--ag-border-strong); border-radius: 8px; cursor: pointer; transition: border-color 0.15s ease; }',
        '.autogifter-sort-select:hover { border-color: var(--ag-accent); }',
        '.autogifter-budget-bar { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; padding: 6px 10px; background: var(--ag-surface-low); border: 1px solid var(--ag-border); border-radius: 10px; }',
        '.autogifter-budget-label { font-size: 11.5px; font-weight: 600; color: var(--ag-text-muted); }',
        '.autogifter-budget-chips { display: flex; flex-wrap: wrap; gap: 5px; }',
        '.autogifter-budget-chip { display: inline-flex; align-items: center; justify-content: center; min-width: var(--ag-target-min, 24px); min-height: var(--ag-target-min, 24px); padding: 3px 10px; font-size: 11.5px; font-weight: 600; border-radius: 9999px; border: 1px solid var(--ag-border-strong); background: var(--ag-surface-bg); color: var(--ag-text-secondary); cursor: pointer; transition: all 0.15s ease; }',
        '.autogifter-budget-chip:hover { border-color: var(--ag-accent); color: var(--ag-text-primary); }',
        '.autogifter-budget-chip.active { background: var(--ag-accent); border-color: var(--ag-accent); color: var(--ag-cta-text); }',
        '.autogifter-zip-strip { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; padding: 8px 10px; background: var(--ag-surface-low); border: 1px solid var(--ag-border); border-radius: 10px; }',
        '.autogifter-zip-row { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }',
        '.autogifter-zip-label { font-size: 11.5px; font-weight: 600; color: var(--ag-text-muted); }',
        '.autogifter-zip-input { flex: 1 1 140px; min-width: 110px; max-width: 200px; padding: 4px 8px; font-size: 12px; font-family: inherit; border: 1px solid var(--ag-border-strong); border-radius: 7px; background: var(--ag-surface-bg); color: var(--ag-text-primary); }',
        '.autogifter-zip-save-btn { padding: 4px 10px; font-size: 11.5px; font-weight: 600; border-radius: 7px; border: 1px solid var(--ag-accent); background: var(--ag-surface-bg); color: var(--ag-accent-text); cursor: pointer; }',
        '.autogifter-zip-save-btn:hover { background: var(--ag-accent); color: var(--ag-cta-text); }',
        '.autogifter-zip-status { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 11.5px; line-height: 1.4; padding: 5px 9px; border-radius: 8px; }',
        '.autogifter-zip-status.is-supported { background: var(--ag-notice-bg); border: 1px solid var(--ag-notice-border); color: var(--ag-notice-text); }',
        '.autogifter-zip-status.is-warning { background: var(--ag-warning-bg); border: 1px solid var(--ag-warning-border); color: var(--ag-warning-text); }',
        '.autogifter-zip-fallback-btn { display: inline-flex; align-items: center; justify-content: center; min-width: var(--ag-target-min, 24px); min-height: var(--ag-target-min, 24px); padding: 3px 9px; border-radius: 9999px; border: 1px solid currentColor; background: transparent; color: inherit; font-size: 11px; font-weight: 700; cursor: pointer; }',
        '.autogifter-floral-facets { margin-bottom: 10px; }',
        '.autogifter-floral-facets-toggle { width: 100%; text-align: left; padding: 6px 10px; border-radius: 9px; border: 1px solid var(--ag-border-strong); background: var(--ag-surface-bg); color: var(--ag-text-secondary); font-size: 12px; font-weight: 600; cursor: pointer; }',
        '.autogifter-floral-facets-body { margin-top: 6px; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--ag-border); background: var(--ag-surface-low); display: flex; flex-direction: column; gap: 8px; }',
        '.autogifter-facet-group { display: flex; flex-direction: column; gap: 4px; }',
        '.autogifter-facet-group-label { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; color: var(--ag-text-muted); }',
        '.autogifter-facet-pills { display: flex; flex-wrap: wrap; gap: 5px; }',
        '.autogifter-facet-pill { display: inline-flex; align-items: center; justify-content: center; min-width: var(--ag-target-min, 24px); min-height: var(--ag-target-min, 24px); padding: 3px 9px; font-size: 11px; font-weight: 600; border-radius: 9999px; border: 1px solid var(--ag-border-strong); background: var(--ag-surface-bg); color: var(--ag-text-secondary); cursor: pointer; }',
        '.autogifter-facet-pill.active { background: var(--ag-accent); border-color: var(--ag-accent); color: var(--ag-cta-text); }',
        '.autogifter-facet-actions { display: flex; justify-content: flex-end; gap: 6px; padding-top: 4px; border-top: 1px solid var(--ag-border); }',
        '.autogifter-bouquet-attr-tags { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 2px; }',
        '.autogifter-bouquet-attr-tag { font-size: 10px; font-weight: 600; padding: 1px 6px; border-radius: 9999px; background: var(--ag-surface-low); border: 1px solid var(--ag-border-strong); color: var(--ag-text-secondary); }',
        '.autogifter-empty-state { padding: 14px 12px; border-radius: 10px; background: var(--ag-surface-low); border: 1px dashed var(--ag-border-strong); color: var(--ag-text-muted); font-size: 12px; text-align: center; line-height: 1.5; }',
        '.autogifter-empty-reset-btn { display: inline-flex; align-items: center; justify-content: center; min-width: var(--ag-target-min, 24px); min-height: var(--ag-target-min, 24px); margin-left: 6px; padding: 3px 9px; border-radius: 6px; border: 1px solid var(--ag-accent); background: var(--ag-surface-bg); color: var(--ag-accent-text); font-size: 11.5px; font-weight: 700; cursor: pointer; }',
        '.autogifter-intl-empty-state { display: flex; flex-direction: column; gap: 8px; padding: 16px 14px; border-radius: 12px; background: var(--ag-surface-low); border: 1px solid var(--ag-border-strong); color: var(--ag-text-secondary); }',
        '.autogifter-intl-empty-title { margin: 0; font-size: 13.5px; font-weight: 700; color: var(--ag-text-primary); }',
        '.autogifter-intl-empty-desc { margin: 0; font-size: 12px; line-height: 1.45; color: var(--ag-text-muted); }',
        '.autogifter-intl-switch-btn { align-self: flex-start; margin-top: 2px; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--ag-accent); background: var(--ag-surface-bg); color: var(--ag-accent-text); font-size: 12px; font-weight: 600; cursor: pointer; transition: all 0.15s ease; }',
        '.autogifter-intl-switch-btn:hover { background: var(--ag-accent); color: var(--ag-cta-text); }',
        '.autogifter-panel-hidden { display: none !important; }',
        '.autogifter-gift-column.autogifter-sort-price-asc { display: flex; flex-direction: column; }',
        '.autogifter-gift-column.autogifter-sort-price-asc .autogifter-budget-bar { order: 0; }',
        '.autogifter-gift-column.autogifter-sort-price-asc .autogifter-giftcards-panel { order: 1; }',
        '.autogifter-gift-column.autogifter-sort-price-asc .autogifter-flowers-panel { order: 2; }',
        '.autogifter-modal-body { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 12px 4px 6px; margin: 0 -4px; }',
        '.autogifter-modal-body::-webkit-scrollbar { width: 6px; }',
        '.autogifter-modal-body::-webkit-scrollbar-track { background: transparent; }',
        '.autogifter-modal-body::-webkit-scrollbar-thumb { background: var(--ag-border-strong); border-radius: 9999px; }',
        '.autogifter-modal-columns { display: flex; flex-direction: column; gap: 14px; flex: 0 0 auto; overflow: visible; }',
        '.autogifter-gift-column, .autogifter-section { display: flex; flex-direction: column; flex: 0 0 auto; overflow: visible; }',
        '.autogifter-delivery-policy-banner { flex-shrink: 0; margin-bottom: 10px; padding: 8px 12px; border-radius: 10px; background: var(--ag-surface-low); border: 1px solid var(--ag-border); color: var(--ag-text-muted); font-size: 11.5px; line-height: 1.45; display: flex; flex-direction: column; gap: 4px; }',
        '.autogifter-delivery-policy-banner.warning { background: var(--ag-warning-bg); border-color: var(--ag-warning-border); color: var(--ag-warning-text); }',
        '.autogifter-policy-line { display: flex; align-items: center; gap: 6px; }',
        '.autogifter-policy-dot { width: 6px; height: 6px; border-radius: 9999px; flex-shrink: 0; }',
        '.autogifter-policy-dot.scope { background: #10b981; }',
        '.autogifter-policy-dot.cutoff { background: var(--ag-accent); }',
        '.autogifter-policy-dot.warning { background: #f59e0b; }',
        '.autogifter-delivery-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-top: 2px; }',
        '.autogifter-delivery-date-input { flex: 1 1 130px; min-width: 120px; height: 28px; padding: 2px 8px; border-radius: 7px; border: 1px solid var(--ag-border-strong, var(--ag-border)); background: var(--ag-modal-bg); color: var(--ag-text-primary); font-family: inherit; font-size: 11.5px; font-variant-numeric: tabular-nums; }',
        '.autogifter-delivery-date-input:focus-visible { outline: 2px solid var(--ag-accent); outline-offset: 1px; border-color: var(--ag-accent); }',
        '.autogifter-delivery-shift-chips { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 5px; }',
        '.autogifter-delivery-shift-chip { height: 28px; padding: 0 9px; border-radius: 7px; border: 1px solid var(--ag-border-strong, var(--ag-border)); background: var(--ag-modal-bg); color: var(--ag-text-primary); font-family: inherit; font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; cursor: pointer; white-space: nowrap; transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease; }',
        '.autogifter-delivery-shift-chip:hover { background: var(--ag-surface-low); }',
        '.autogifter-delivery-shift-chip.active { background: var(--ag-cta-bg, #e11d48); border-color: var(--ag-cta-bg, #e11d48); color: var(--ag-cta-text, #ffffff); }',
        '.autogifter-delivery-shift-chip:focus-visible { outline: 2px solid var(--ag-accent); outline-offset: 1px; }',
        '.autogifter-policy-countdown { font-size: 11px; font-weight: 600; color: var(--ag-accent-text, #be123c); font-variant-numeric: tabular-nums; margin-top: 1px; }',
        '.autogifter-panel-hidden { display: none !important; }',
        '.autogifter-region-notice { flex-shrink: 0; margin-bottom: 10px; padding: 7px 10px; border-radius: 8px; background: var(--ag-notice-bg); border: 1px solid var(--ag-notice-border); color: var(--ag-notice-text); font-size: 11.5px; font-weight: 600; }',
        '.autogifter-region-notice.warning { background: var(--ag-warning-bg); border-color: var(--ag-warning-border); color: var(--ag-warning-text); }',
        /* Featured Hero Card */
        '.autogifter-bouquet-hero { display: flex; align-items: center; gap: 14px; padding: 12px; border-radius: 12px; background: var(--ag-hero-bg); border: 2px solid var(--ag-hero-border); margin-bottom: 12px; transition: border-color 0.2s ease, background-color 0.2s ease; }',
        '.autogifter-bouquet-hero-img-wrap { width: var(--ag-thumb-size); height: var(--ag-thumb-size); min-width: var(--ag-thumb-size); border-radius: 10px; overflow: hidden; background: var(--ag-surface-low); border: 1px solid var(--ag-border); flex-shrink: 0; }',
        '.autogifter-bouquet-hero-thumb { width: 100%; height: 100%; object-fit: cover; display: block; }',
        '.autogifter-bouquet-hero-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }',
        '.autogifter-bouquet-hero-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
        '.autogifter-bouquet-hero-name { margin: 0; font-size: 15px; font-weight: 700; color: var(--ag-text-primary); line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; }',
        '.autogifter-bouquet-price { font-size: 12.5px; font-weight: 700; color: var(--ag-accent-text); background: var(--ag-price-bg); padding: 2px 9px; border-radius: 9999px; white-space: nowrap; flex-shrink: 0; }',
        '.autogifter-bouquet-hero-desc { margin: 0; font-size: 12.5px; color: var(--ag-text-muted); line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }',
        '.autogifter-bouquet-action-row { display: flex; justify-content: flex-end; margin-top: 2px; }',
        '.autogifter-btn-order { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 8px 14px; border-radius: 10px; background: var(--ag-cta-bg); color: var(--ag-cta-text); font-size: 12.5px; font-weight: 700; text-decoration: none; white-space: nowrap; transition: filter 0.15s ease, transform 0.1s ease; }',
        '.autogifter-btn-order:hover { background: var(--ag-cta-bg-hover); filter: brightness(1.05); transform: translateY(-1px); }',
        '.autogifter-btn-order:active { transform: translateY(0); }',
        /* Compact Bouquet Selector Strip */
        '.autogifter-bouquet-strip { display: grid; grid-auto-flow: column; grid-auto-columns: calc((100% - 20px) / 3); gap: 10px; overflow-x: auto; overflow-y: visible; padding-bottom: 4px; scroll-snap-type: x proximity; }',
        '.autogifter-bouquet-strip::-webkit-scrollbar { height: 5px; }',
        '.autogifter-bouquet-strip::-webkit-scrollbar-thumb { background: var(--ag-border-strong); border-radius: 9999px; }',
        '.autogifter-bouquet-card { scroll-snap-align: start; border-radius: 12px; background: var(--ag-surface-bg); border: 1.5px solid var(--ag-border); transition: border-color 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease; overflow: hidden; display: flex; flex-direction: column; }',
        '.autogifter-bouquet-card:hover { border-color: var(--ag-accent); transform: translateY(-1px); }',
        '.autogifter-bouquet-card.active { border-color: var(--ag-hero-border); box-shadow: 0 0 0 1px var(--ag-hero-border); }',
        '.autogifter-bouquet-toggle { width: 100%; height: 100%; display: flex; flex-direction: column; gap: 8px; padding: 8px; background: transparent; border: none; text-align: left; font-family: inherit; cursor: pointer; color: inherit; }',
        '.autogifter-bouquet-img-wrap { width: 100%; height: 76px; border-radius: 8px; overflow: hidden; background: var(--ag-surface-low); flex-shrink: 0; }',
        '.autogifter-bouquet-thumb { width: 100%; height: 100%; object-fit: cover; display: block; transition: transform 0.2s ease; }',
        '.autogifter-bouquet-card:hover .autogifter-bouquet-thumb { transform: scale(1.04); }',
        '.autogifter-bouquet-tile-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; }',
        '.autogifter-bouquet-name { font-size: 12px; font-weight: 600; color: var(--ag-text-primary); line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }',
        '.autogifter-bouquet-tile-price { font-size: 11.5px; font-weight: 700; color: var(--ag-accent-text); }',
        /* Gift Cards Panel */
        '.autogifter-tier-row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }',
        '.autogifter-partners-list { display: flex; flex-direction: column; gap: 9px; margin-top: 8px; }',
        '.autogifter-partner-card { display: flex; flex-direction: column; align-items: stretch; gap: 9px; padding: 11px 12px; border: 1.5px solid var(--ag-border); border-radius: 12px; background: var(--ag-surface-bg); cursor: pointer; transition: border-color 0.15s ease; }',
        '.autogifter-partner-top-row { display: flex; align-items: center; gap: 10px; }',
        '.autogifter-partner-icon { display: inline-flex; align-items: center; justify-content: center; width: 38px; height: 38px; border-radius: 10px; background: var(--ag-brand-pill-bg); font-size: 18px; flex-shrink: 0; }',
        '.autogifter-card-denominations { display: flex; flex-wrap: wrap; gap: 6px; }',
        '.autogifter-denom-pill { padding: 4px 10px; font-size: 12px; font-weight: 700; border-radius: 8px; border: 1.5px solid var(--ag-border-strong); background: var(--ag-surface-bg); color: var(--ag-text-secondary); cursor: pointer; transition: all 0.15s ease; }',
        '.autogifter-denom-pill:hover { border-color: var(--ag-accent); color: var(--ag-text-primary); }',
        '.autogifter-denom-pill.active { background: var(--ag-brand-pill-bg); border-color: var(--ag-accent); color: var(--ag-brand-pill-text); }',
        '.autogifter-partner-card:hover, .autogifter-partner-card.active { border-color: var(--ag-accent); }',
        '.autogifter-partner-info { flex: 1; min-width: 0; }',
        '.autogifter-partner-head { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: 3px; }',
        '.autogifter-partner-name { font-size: 13.5px; font-weight: 700; color: var(--ag-text-primary); }',
        '.autogifter-partner-region { font-size: 10.5px; font-weight: 600; padding: 2px 6px; border-radius: 9999px; background: var(--ag-surface-muted); color: var(--ag-text-secondary); }',
        '.autogifter-partner-region.global { background: var(--ag-brand-pill-bg); color: var(--ag-brand-pill-text); }',
        '.autogifter-partner-tagline { font-size: 11.5px; color: var(--ag-text-muted); line-height: 1.35; }',
        '.autogifter-btn-giftcard { flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; padding: 8px 12px; border-radius: 9px; background: var(--ag-cta-bg); color: var(--ag-cta-text); font-size: 12px; font-weight: 700; text-decoration: none; white-space: nowrap; }',
        /* Greeting Composer */
        '.autogifter-greeting-section { padding-top: 12px; border-top: 1px solid var(--ag-border); }',
        '.autogifter-column-title { margin: 0 0 8px; font-size: 14px; font-weight: 700; color: var(--ag-text-primary); }',
        '.autogifter-greeting-controls { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }',
        '.autogifter-relationship-select { padding: 5px 10px; border-radius: 8px; border: 1px solid var(--ag-border-strong); background: var(--ag-surface-bg); color: var(--ag-text-primary); font-family: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }',
        '.autogifter-message-card { display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--ag-border); background: var(--ag-surface-low); }',
        '.autogifter-greeting-header { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; }',
        '.autogifter-section-label { font-size: 11.5px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; color: var(--ag-text-muted); }',
        '.autogifter-btn-regenerate { background: var(--ag-surface-bg); border: 1px solid var(--ag-border-strong); border-radius: 7px; padding: 4px 10px; font-size: 12px; font-weight: 600; color: var(--ag-text-secondary); cursor: pointer; }',
        '.autogifter-btn-regenerate:hover { background: var(--ag-surface-muted); color: var(--ag-text-primary); }',
        '.autogifter-greeting-input { width: 100%; border: none; border-radius: 6px; padding: 4px 2px; font-family: inherit; font-size: 13px; line-height: 1.45; color: var(--ag-text-primary); background: transparent; resize: none; }',
        '.autogifter-share-toggle-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 2px 0; }',
        '.autogifter-share-toggle-label { display: inline-flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 600; color: var(--ag-text-secondary); cursor: pointer; user-select: none; }',
        '.autogifter-share-toggle-label.is-disabled { opacity: 0.6; cursor: not-allowed; }',
        '.autogifter-include-gift-checkbox { width: 15px; height: 15px; margin: 0; accent-color: var(--ag-accent); cursor: pointer; }',
        '.autogifter-include-gift-checkbox:disabled { cursor: not-allowed; }',
        '.autogifter-include-gift-checkbox:focus-visible { outline: 2px solid var(--ag-focus-ring); outline-offset: 2px; }',
        '.autogifter-share-status-badge { display: inline-flex; align-items: center; padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 600; line-height: 1.4; background: var(--ag-copied-bg); color: var(--ag-copied-text); border: 1px solid var(--ag-copied-border); white-space: nowrap; }',
        '.autogifter-share-status-badge.greeting-only { background: var(--ag-surface-muted); color: var(--ag-text-muted); border-color: var(--ag-border-strong); }',
        '.autogifter-share-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; padding-top: 8px; }',
        '.autogifter-claim-link-wrap { display: flex; flex-direction: column; gap: 4px; margin-top: 6px; }',
        '.autogifter-claim-link-label { font-size: 11px; font-weight: 600; color: var(--ag-text-secondary); }',
        '.autogifter-claim-link-input { width: 100%; box-sizing: border-box; padding: 7px 10px; border-radius: 8px; border: 1px solid var(--ag-border-strong); background: var(--ag-surface-bg); color: var(--ag-text-primary); font-size: 12px; font-family: inherit; }',
        '.autogifter-claim-link-input:focus { border-color: var(--ag-accent); }',
        '.autogifter-share-hint { margin: 4px 0 0; font-size: 11px; color: var(--ag-text-muted); text-align: center; }',
        '.autogifter-share-hint.error { color: var(--ag-error-text); }',
        '.autogifter-addressless-panel { display: flex; flex-direction: column; gap: 12px; padding: 14px; border-radius: 12px; background: var(--ag-surface-bg); border: 1px solid var(--ag-addressless-border); }',
        '.autogifter-addressless-helper { margin: 0; font-size: 13px; line-height: 1.45; color: var(--ag-text-secondary); }',
        '.autogifter-addressless-budget-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }',
        '.autogifter-addressless-chip { appearance: none; padding: 9px 6px; border-radius: 8px; border: 1px solid var(--ag-border-strong); background: var(--ag-surface-bg); color: var(--ag-text-primary); font-size: 13px; font-weight: 600; font-family: inherit; cursor: pointer; }',
        '.autogifter-addressless-chip.active { border-color: var(--ag-addressless-active-border); background: var(--ag-addressless-active-bg); color: var(--ag-addressless-active-text); }',
        '.autogifter-btn-addressless-cta { display: inline-flex; align-items: center; justify-content: center; gap: 6px; width: 100%; box-sizing: border-box; padding: 11px 16px; border-radius: 9px; background: var(--ag-cta-bg); color: var(--ag-cta-text); font-size: 13px; font-weight: 600; text-decoration: none; }',
        '.autogifter-btn-addressless-cta:hover { background: var(--ag-cta-bg-hover); }',
        '.autogifter-btn-copy, .autogifter-btn-whatsapp, .autogifter-btn-email { display: flex; align-items: center; justify-content: center; gap: 5px; padding: 8px 10px; border-radius: 9px; font-size: 12.5px; font-weight: 700; text-decoration: none; cursor: pointer; white-space: nowrap; }',
        '.autogifter-btn-copy { background: var(--ag-surface-bg); color: var(--ag-text-primary); border: 1px solid var(--ag-border-strong); }',
        '.autogifter-btn-copy:hover { background: var(--ag-surface-muted); }',
        '.autogifter-btn-copy.copied { background: var(--ag-copied-bg); border-color: var(--ag-copied-border); color: var(--ag-copied-text); }',
        '.autogifter-btn-whatsapp { background: var(--ag-whatsapp-bg); color: var(--ag-whatsapp-fg); border: none; }',
        '.autogifter-btn-email { background: var(--ag-email-bg); color: var(--ag-email-fg); border: 1px solid var(--ag-border); }',
        /* Recipient Notes & Gift Ideas */
        '.autogifter-notes-section { margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--ag-border); display: flex; flex-direction: column; gap: 7px; }',
        '.autogifter-notes-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
        '.autogifter-notes-title { font-size: 12.5px; font-weight: 700; color: var(--ag-text-primary); }',
        '.autogifter-notes-saved { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 600; color: var(--ag-notice-text); white-space: nowrap; }',
        '.autogifter-notes-saved.hidden { display: none; }',
        '.autogifter-tags-row { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }',
        '.autogifter-tag-chip { display: inline-flex; align-items: center; gap: 2px; padding: 2px 3px 2px 9px; border-radius: 9999px; font-size: 11.5px; font-weight: 500; background: var(--ag-surface-muted); color: var(--ag-text-secondary); }',
        '.autogifter-tag-chip--accent { background: var(--ag-brand-pill-bg); color: var(--ag-brand-pill-text); }',
        '.autogifter-tag-remove { display: inline-flex; align-items: center; justify-content: center; min-width: var(--ag-target-min, 24px); min-height: var(--ag-target-min, 24px); width: var(--ag-target-min, 24px); height: var(--ag-target-min, 24px); padding: 0; border: none; border-radius: 9999px; background: transparent; color: inherit; font-size: 12px; line-height: 1; cursor: pointer; opacity: 0.75; }',
        '.autogifter-tag-remove:hover { opacity: 1; background: rgba(15, 23, 42, 0.1); }',
        '.autogifter-sr-only { position: absolute !important; width: 1px !important; height: 1px !important; padding: 0 !important; margin: -1px !important; overflow: hidden !important; clip: rect(0, 0, 0, 0) !important; clip-path: inset(50%) !important; white-space: nowrap !important; border: 0 !important; }',
        '.autogifter-add-tag-btn { display: inline-flex; align-items: center; justify-content: center; gap: 3px; min-width: var(--ag-target-min, 24px); min-height: var(--ag-target-min, 24px); padding: 3px 10px; border-radius: 9999px; border: 1px dashed var(--ag-border-strong); background: transparent; color: var(--ag-text-muted); font-family: inherit; font-size: 11.5px; font-weight: 500; cursor: pointer; }',
        '.autogifter-add-tag-btn:hover { border-color: var(--ag-accent); color: var(--ag-accent-text); }',
        '.autogifter-add-tag-btn.hidden { display: none; }',
        '.autogifter-tag-input { width: 130px; min-height: var(--ag-target-min, 24px); padding: 3px 9px; border-radius: 9999px; border: 1px solid var(--ag-accent); background: var(--ag-surface-bg); color: var(--ag-text-primary); font-family: inherit; font-size: 11.5px; }',
        '.autogifter-tag-input.hidden { display: none; }',
        '.autogifter-target-budget-section { display: flex; flex-direction: column; gap: 5px; margin-top: 2px; }',
        '.autogifter-target-budget-label { font-size: 11px; font-weight: 600; color: var(--ag-text-muted); }',
        '.autogifter-target-budget-row { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; }',
        '.autogifter-target-budget-chip { display: inline-flex; align-items: center; justify-content: center; min-height: var(--ag-target-min, 24px); padding: 2px 9px; border-radius: 9999px; border: 1px solid var(--ag-border-strong); background: var(--ag-surface-bg); color: var(--ag-text-secondary); font-family: inherit; font-size: 11px; font-weight: 500; cursor: pointer; }',
        '.autogifter-target-budget-chip:hover { border-color: var(--ag-accent); color: var(--ag-text-primary); }',
        '.autogifter-target-budget-chip.active { background: var(--ag-accent); border-color: var(--ag-accent); color: var(--ag-cta-text); font-weight: 600; }',
        '.autogifter-custom-budget-input { width: 58px; min-height: var(--ag-target-min, 24px); padding: 2px 7px; border-radius: 9999px; border: 1px solid var(--ag-border-strong); background: var(--ag-surface-bg); color: var(--ag-text-primary); font-family: inherit; font-size: 11px; font-variant-numeric: tabular-nums; text-align: center; box-sizing: border-box; }',
        '.autogifter-custom-budget-input.active, .autogifter-custom-budget-input:focus { border-color: var(--ag-accent); outline: none; }',
        '.autogifter-wishlist-list { display: flex; flex-direction: column; gap: 6px; }',
        '.autogifter-wishlist-list.hidden { display: none; }',
        '.autogifter-wishlist-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 7px 9px; border-radius: 8px; border: 1px solid var(--ag-border); background: var(--ag-surface-bg); min-width: 0; box-sizing: border-box; }',
        '.autogifter-wishlist-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }',
        '.autogifter-wishlist-title-line { display: flex; align-items: baseline; gap: 4px; min-width: 0; }',
        '.autogifter-wishlist-name { font-size: 12px; font-weight: 600; color: var(--ag-text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
        '.autogifter-wishlist-price { font-size: 11.5px; font-weight: 600; color: var(--ag-text-primary); font-variant-numeric: tabular-nums; flex-shrink: 0; }',
        '.autogifter-wishlist-meta-line { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; min-width: 0; }',
        '.autogifter-wishlist-link { font-size: 11px; color: var(--ag-text-muted); text-decoration: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 140px; }',
        '.autogifter-wishlist-link:hover { text-decoration: underline; color: var(--ag-accent-text); }',
        '.autogifter-wishlist-status-pill { display: inline-flex; align-items: center; justify-content: center; padding: 1px 7px; border-radius: 9999px; border: none; font-family: inherit; font-size: 10px; font-weight: 600; cursor: pointer; flex-shrink: 0; }',
        '.autogifter-wishlist-status-pill.is-planned { background: var(--ag-brand-pill-bg); color: var(--ag-brand-pill-text); }',
        '.autogifter-wishlist-status-pill.is-idea { background: var(--ag-surface-muted); color: var(--ag-text-secondary); }',
        '.autogifter-wishlist-status-pill.is-ordered { background: var(--ag-copied-bg); color: var(--ag-copied-text); cursor: default; }',
        '.autogifter-wishlist-note { font-size: 10.5px; color: var(--ag-text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
        '.autogifter-wishlist-actions { display: flex; align-items: center; gap: 3px; flex-shrink: 0; }',
        '.autogifter-wishlist-order-btn { display: inline-flex; align-items: center; justify-content: center; min-height: var(--ag-target-min, 24px); padding: 2px 7px; border-radius: 6px; border: 1px solid var(--ag-border-strong); background: var(--ag-surface-bg); color: var(--ag-text-primary); font-family: inherit; font-size: 10.5px; font-weight: 600; white-space: nowrap; cursor: pointer; }',
        '.autogifter-wishlist-order-btn:hover:not(:disabled) { border-color: var(--ag-accent); }',
        '.autogifter-wishlist-order-btn.is-ordered { background: var(--ag-copied-bg); border-color: var(--ag-copied-border); color: var(--ag-copied-text); cursor: default; }',
        '.autogifter-wishlist-icon-btn { display: inline-flex; align-items: center; justify-content: center; min-width: var(--ag-target-min, 24px); min-height: var(--ag-target-min, 24px); width: var(--ag-target-min, 24px); height: var(--ag-target-min, 24px); padding: 0; border: none; border-radius: 6px; background: transparent; color: var(--ag-text-muted); font-size: 12px; line-height: 1; cursor: pointer; }',
        '.autogifter-wishlist-icon-btn:hover { background: var(--ag-surface-muted); color: var(--ag-text-primary); }',
        '.autogifter-wishlist-icon-btn.is-danger:hover { background: var(--ag-danger-bg); color: var(--ag-danger-text); }',
        '.autogifter-wishlist-form { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--ag-border); background: var(--ag-surface-low); box-sizing: border-box; }',
        '.autogifter-wishlist-form.hidden { display: none; }',
        '.autogifter-wishlist-form-header { display: flex; align-items: center; justify-content: space-between; gap: 6px; }',
        '.autogifter-wishlist-form-title { font-size: 11.5px; font-weight: 600; color: var(--ag-text-primary); }',
        '.autogifter-wishlist-cancel-btn { border: none; background: transparent; color: var(--ag-text-muted); font-family: inherit; font-size: 11px; font-weight: 500; cursor: pointer; padding: 2px 4px; }',
        '.autogifter-wishlist-cancel-btn.hidden { display: none; }',
        '.autogifter-wishlist-input { width: 100%; box-sizing: border-box; padding: 5px 8px; border-radius: 7px; border: 1px solid var(--ag-border-strong); background: var(--ag-surface-bg); color: var(--ag-text-primary); font-family: inherit; font-size: 11.5px; min-width: 0; }',
        '.autogifter-wishlist-input:focus { border-color: var(--ag-accent); outline: none; }',
        '.autogifter-wishlist-meta-row { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: 6px; }',
        '.autogifter-wishlist-price-input { font-variant-numeric: tabular-nums; }',
        '.autogifter-wishlist-error { margin: 0; font-size: 11px; font-weight: 500; color: var(--ag-danger-text); }',
        '.autogifter-wishlist-error.hidden { display: none; }',
        '.autogifter-wishlist-form-footer { display: flex; align-items: center; justify-content: space-between; gap: 6px; }',
        '.autogifter-wishlist-status-toggle { display: inline-flex; align-items: center; padding: 2px; border-radius: 7px; border: 1px solid var(--ag-border-strong); background: var(--ag-surface-bg); gap: 2px; }',
        '.autogifter-wishlist-status-btn { padding: 3px 8px; border-radius: 5px; border: none; background: transparent; color: var(--ag-text-muted); font-family: inherit; font-size: 11px; font-weight: 500; cursor: pointer; }',
        '.autogifter-wishlist-status-btn.active { background: var(--ag-brand-pill-bg); color: var(--ag-brand-pill-text); font-weight: 600; }',
        '.autogifter-wishlist-save-btn { padding: 5px 11px; border-radius: 7px; border: none; background: var(--ag-accent); color: var(--ag-cta-text); font-family: inherit; font-size: 11.5px; font-weight: 600; cursor: pointer; white-space: nowrap; }',
        '.autogifter-wishlist-save-btn:hover { background: var(--ag-accent-hover); }',
        '.autogifter-gift-notes-input { width: 100%; box-sizing: border-box; padding: 8px 10px; border-radius: 9px; border: 1px solid var(--ag-border-strong); background: var(--ag-surface-low); color: var(--ag-text-primary); font-family: inherit; font-size: 12.5px; line-height: 1.45; resize: none; }',
        '.autogifter-gift-notes-input:focus { border-color: var(--ag-accent); }',
        /* Collapsible Delivery Details Editor */
        '.autogifter-delivery-section { margin-top: 10px; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--ag-border); background: var(--ag-surface-bg); display: flex; flex-direction: column; gap: 8px; }',
        '.autogifter-delivery-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
        '.autogifter-delivery-toggle-btn { display: inline-flex; align-items: center; gap: 6px; padding: 0; border: none; background: transparent; color: var(--ag-text-primary); font-family: inherit; font-size: 12.5px; font-weight: 700; cursor: pointer; text-align: left; }',
        '.autogifter-delivery-toggle-btn:hover { color: var(--ag-accent-text); }',
        '.autogifter-delivery-chevron { font-size: 11px; color: var(--ag-text-muted); width: 12px; display: inline-block; }',
        '.autogifter-delivery-saved-badge { display: inline-flex; align-items: center; gap: 3px; padding: 2px 8px; border-radius: 9999px; background: var(--ag-copied-bg); color: var(--ag-copied-text); font-size: 11px; font-weight: 600; white-space: nowrap; }',
        '.autogifter-delivery-saved-badge.hidden { display: none; }',
        '.autogifter-delivery-body.hidden { display: none; }',
        '.autogifter-delivery-grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 7px; }',
        '.autogifter-delivery-field { display: flex; flex-direction: column; gap: 2px; min-width: 0; }',
        '.autogifter-delivery-field.is-span-street { grid-column: span 8; }',
        '.autogifter-delivery-field.is-span-unit { grid-column: span 4; }',
        '.autogifter-delivery-field.is-span-city { grid-column: span 5; }',
        '.autogifter-delivery-field.is-span-state { grid-column: span 3; }',
        '.autogifter-delivery-field.is-span-postal { grid-column: span 4; }',
        '.autogifter-delivery-field.is-span-phone { grid-column: span 12; }',
        '.autogifter-delivery-label { font-size: 10.5px; font-weight: 600; color: var(--ag-text-muted); }',
        '.autogifter-delivery-input { width: 100%; box-sizing: border-box; padding: 5px 8px; border-radius: 7px; border: 1px solid var(--ag-border-strong); background: var(--ag-surface-low); color: var(--ag-text-primary); font-family: inherit; font-size: 12px; }',
        '.autogifter-delivery-input:focus { border-color: var(--ag-accent); outline: none; }',
        /* FloristOne Checkout Copy Bar */
        '.autogifter-checkout-copy-bar { display: flex; flex-direction: column; gap: 7px; margin: 10px 0 0; padding: 10px 12px; border-radius: 10px; background: var(--ag-brand-pill-bg); border: 1px solid var(--ag-border-strong); }',
        '.autogifter-checkout-copy-bar.is-pinned { margin: 0 0 10px; }',
        '.autogifter-checkout-copy-header { display: flex; align-items: center; justify-content: space-between; gap: 6px; }',
        '.autogifter-checkout-copy-title { font-size: 11.5px; font-weight: 700; color: var(--ag-brand-pill-text); }',
        '.autogifter-checkout-copy-actions { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }',
        '.autogifter-checkout-copy-btn { display: inline-flex; align-items: center; justify-content: center; gap: 4px; padding: 6px 8px; border-radius: 8px; border: 1px solid var(--ag-border-strong); background: var(--ag-surface-bg); color: var(--ag-text-primary); font-family: inherit; font-size: 11.5px; font-weight: 600; cursor: pointer; white-space: nowrap; transition: background-color 0.15s ease, border-color 0.15s ease; }',
        '.autogifter-checkout-copy-btn:hover:not(:disabled) { border-color: var(--ag-accent); background: var(--ag-surface-low); }',
        '.autogifter-checkout-copy-btn:disabled { opacity: 0.52; cursor: not-allowed; }',
        '.autogifter-checkout-copy-btn.copied { background: var(--ag-copied-bg); border-color: var(--ag-copied-border); color: var(--ag-copied-text); }',
        '.autogifter-checkout-copy-error { margin: 0; font-size: 11px; font-weight: 600; color: var(--ag-danger-text); }',
        '.autogifter-checkout-copy-error.hidden { display: none; }',
        /* Gift Status Bar & Quick Log Prompt */
        '.autogifter-gift-status-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 0 0 10px; padding: 8px 12px; border-radius: 10px; background: var(--ag-surface-low); border: 1px solid var(--ag-border); font-size: 12px; }',
        '.autogifter-gift-status-bar.is-sent { background: var(--ag-notice-bg); border-color: var(--ag-notice-border); }',
        '.autogifter-gift-status-text { color: var(--ag-text-secondary); font-weight: 500; }',
        '.autogifter-gift-status-bar.is-sent .autogifter-gift-status-text { color: var(--ag-notice-text); font-weight: 600; }',
        '.autogifter-btn-mark-sent, .autogifter-btn-quick-log { flex-shrink: 0; padding: 5px 10px; border-radius: 8px; border: 1px solid var(--ag-copied-border); background: var(--ag-surface-bg); color: var(--ag-notice-text); font-family: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }',
        '.autogifter-btn-mark-sent:hover:not(:disabled), .autogifter-btn-quick-log:hover:not(:disabled) { background: var(--ag-copied-bg); }',
        '.autogifter-btn-undo-sent { display: inline-flex; align-items: center; justify-content: center; min-width: var(--ag-target-min, 24px); min-height: var(--ag-target-min, 24px); flex-shrink: 0; background: transparent; border: none; color: var(--ag-notice-text); font-family: inherit; font-size: 12px; font-weight: 600; cursor: pointer; padding: 2px 6px; }',
        '.autogifter-btn-undo-sent:hover:not(:disabled) { text-decoration: underline; }',
        '.autogifter-quick-log-prompt { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 0 0 10px; padding: 7px 12px; border-radius: 8px; background: var(--ag-warning-bg); border: 1px solid var(--ag-warning-border); font-size: 12px; color: var(--ag-warning-text); }',
        /* Inline Event Edit & Delete Controls */
        '.autogifter-event-actions-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin: 0 0 10px; padding: 7px 10px; border-radius: 8px; background: var(--ag-surface-low); border: 1px solid var(--ag-border); font-size: 12px; }',
        '.autogifter-event-actions-group { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
        '.autogifter-btn-modal-edit, .autogifter-btn-modal-cancel, .autogifter-btn-modal-link { padding: 5px 10px; border-radius: 7px; border: 1px solid var(--ag-border-strong); background: var(--ag-surface-bg); color: var(--ag-text-primary); font-family: inherit; font-size: 12px; font-weight: 600; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; gap: 4px; }',
        '.autogifter-btn-modal-edit:hover, .autogifter-btn-modal-cancel:hover, .autogifter-btn-modal-link:hover { background: var(--ag-surface-muted); }',
        '.autogifter-btn-modal-delete { padding: 5px 10px; border-radius: 7px; border: 1px solid var(--ag-danger-btn-border); background: var(--ag-danger-btn-bg); color: var(--ag-danger-text); font-family: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }',
        '.autogifter-btn-modal-delete:hover { background: var(--ag-danger-btn-hover); }',
        '.autogifter-modal-readonly-label { color: var(--ag-text-muted); font-size: 12px; font-weight: 600; }',
        '.autogifter-modal-edit-host { margin: 0 0 10px; }',
        '.autogifter-modal-edit-form { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border-radius: 10px; background: var(--ag-surface-low); border: 1px solid var(--ag-border-strong); }',
        '.autogifter-modal-edit-field { display: flex; flex-direction: column; gap: 3px; }',
        '.autogifter-modal-edit-label { font-size: 11px; font-weight: 600; color: var(--ag-text-muted); }',
        '.autogifter-modal-edit-input, .autogifter-modal-edit-select { height: 32px; padding: 0 9px; border-radius: 7px; border: 1px solid var(--ag-border-strong); background: var(--ag-surface-bg); color: var(--ag-text-primary); font-family: inherit; font-size: 12.5px; }',
        '.autogifter-modal-edit-date-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }',
        '.autogifter-modal-occasion-pills { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; padding: 3px; border-radius: 999px; background: var(--ag-surface-muted); }',
        '.autogifter-modal-occasion-pill { padding: 5px 8px; border-radius: 999px; border: none; background: transparent; color: var(--ag-text-muted); font-family: inherit; font-size: 12px; font-weight: 500; cursor: pointer; }',
        '.autogifter-modal-occasion-pill.active { background: var(--ag-hero-bg); color: var(--ag-accent-text); font-weight: 600; }',
        '.autogifter-modal-checkbox-row { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--ag-text-primary); cursor: pointer; }',
        '.autogifter-modal-edit-actions { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }',
        '.autogifter-btn-modal-save { padding: 6px 12px; border-radius: 7px; border: none; background: var(--ag-primary-btn-bg); color: var(--ag-primary-btn-text); font-family: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }',
        '.autogifter-btn-modal-save:hover:not(:disabled) { background: var(--ag-primary-btn-hover); }',
        '.autogifter-btn-modal-save:disabled { opacity: 0.65; cursor: not-allowed; }',
        '.autogifter-modal-edit-error { padding: 6px 8px; border-radius: 6px; background: var(--ag-danger-bg); border: 1px solid var(--ag-danger-border); color: var(--ag-danger-text); font-size: 11.5px; font-weight: 500; }',
        '.autogifter-modal-delete-confirm { padding: 9px 10px; border-radius: 8px; background: var(--ag-danger-bg); border: 1px solid var(--ag-danger-border); display: flex; flex-direction: column; gap: 8px; }',
        '.autogifter-modal-delete-text { margin: 0; font-size: 12px; color: var(--ag-danger-text-strong); font-weight: 500; line-height: 1.4; }',
        '.autogifter-btn-modal-confirm-delete { padding: 5px 10px; border-radius: 7px; border: none; background: var(--ag-danger-confirm-bg); color: var(--ag-danger-confirm-text); font-family: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }',
        '.autogifter-btn-modal-confirm-delete:hover:not(:disabled) { background: var(--ag-danger-confirm-hover); }',
        '.autogifter-modal-undo-banner { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 0 0 10px; padding: 8px 12px; border-radius: 8px; background: var(--ag-undo-bg); border: 1px solid var(--ag-undo-border); color: var(--ag-undo-text); font-size: 12px; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2); }',
        '.autogifter-btn-modal-undo { background: transparent; border: none; color: var(--ag-undo-accent); display: inline-flex; align-items: center; justify-content: center; min-width: var(--ag-target-min, 24px); min-height: var(--ag-target-min, 24px); font-family: inherit; font-size: 12px; font-weight: 700; cursor: pointer; padding: 2px 6px; }',
        '.autogifter-btn-modal-undo:hover { text-decoration: underline; }',
        /* Footer & Disclosure */
        '.autogifter-modal-footer { flex-shrink: 0; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--ag-border); text-align: center; }',
        '.autogifter-digital-fallback-wrap { margin-top: 8px; margin-bottom: 0; text-align: left; }',
        '.autogifter-digital-fallback-link { display: inline-flex; align-items: center; min-width: var(--ag-target-min, 24px); min-height: var(--ag-target-min, 24px); padding: 0; background: transparent; border: none; font-family: inherit; font-size: 12px; font-weight: 600; color: var(--ag-text-muted); text-align: left; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; transition: color 0.15s ease; }',
        '.autogifter-digital-fallback-link:hover { color: var(--ag-accent-text); }',
        '.autogifter-digital-fallback-link:focus-visible { outline: 2px solid var(--ag-focus-ring); outline-offset: 2px; border-radius: 4px; }',
        '.autogifter-browse-all-link { display: inline-flex; align-items: center; justify-content: center; gap: 6px; width: 100%; padding: 10px 14px; background: var(--ag-surface-bg); border: 1.5px solid var(--ag-border-strong); border-radius: 10px; color: var(--ag-text-primary); font-size: 13px; font-weight: 600; text-decoration: none; text-align: center; transition: background-color 0.15s ease; }',
        '.autogifter-browse-all-link:hover { background: var(--ag-surface-muted); }',
        '.autogifter-dismiss-wrap { display: flex; justify-content: center; margin-bottom: 8px; }',
        '.autogifter-btn-dismiss { appearance: none; background: transparent; border: 1px solid var(--ag-border-strong); color: var(--ag-text-muted); font-family: inherit; font-size: 12px; font-weight: 600; padding: 5px 12px; border-radius: 6px; cursor: pointer; transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease; }',
        '.autogifter-btn-dismiss:hover { background: var(--ag-surface-muted); color: var(--ag-text-primary); border-color: var(--ag-border-strong); }',
        '.autogifter-modal-disclosure { margin: 10px 0 0; padding: 6px 10px; background: var(--ag-surface-low); border: 1px solid var(--ag-border); border-radius: 8px; font-size: 11px; line-height: 1.4; color: var(--ag-text-muted); text-align: left; display: flex; align-items: flex-start; gap: 6px; }',
        '.autogifter-disclosure-icon { font-size: 12px; line-height: 1.2; flex-shrink: 0; }',
        /* Focus-visible outlines (two-color ring, WCAG 2.2 C40/C45) */
        'button:focus-visible, a:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--ag-focus-ring); outline-offset: 2px; box-shadow: 0 0 0 2px var(--ag-focus-ring-inner); }',
        '@media (max-width: 440px) {',
        '  .autogifter-tabs-row { gap: 5px; padding-bottom: 8px; }',
        '  .autogifter-tab-btn { padding: 5px 8px; font-size: 11.5px; }',
        '}',
        '@media (max-width: 420px) {',
        '  :host { --ag-modal-gutter: 8px; --ag-thumb-size: 72px; }',
        '  .autogifter-modal-card { padding: 12px 14px 10px; border-radius: 14px; }',
        '  .autogifter-bouquet-hero { flex-direction: column; align-items: stretch; }',
        '  .autogifter-bouquet-strip { grid-auto-columns: calc((100% - 10px) / 2); }',
        '  .autogifter-btn-order { width: 100%; }',
        '}',
        '@media (max-height: 420px) {',
        '  :host { --ag-modal-gutter: 8px; }',
        '  .autogifter-modal-card { padding: 10px 14px 8px; }',
        '  .autogifter-modal-header { margin-bottom: 6px; padding-bottom: 6px; }',
        '}',
        '@media (prefers-reduced-motion: reduce) {',
        '  .autogifter-modal-card { animation: none; }',
        '  .autogifter-modal-close, .autogifter-region-pill, .autogifter-tier-pill, .autogifter-tone-pill, .autogifter-tab-btn, .autogifter-sort-select, .autogifter-budget-chip, .autogifter-intl-switch-btn, .autogifter-delivery-shift-chip, .autogifter-bouquet-hero, .autogifter-btn-order, .autogifter-bouquet-card, .autogifter-bouquet-thumb, .autogifter-partner-card, .autogifter-denom-pill, .autogifter-checkout-copy-btn, .autogifter-digital-fallback-link, .autogifter-browse-all-link, .autogifter-btn-dismiss { transition: none; }',
        '}',
      ].join('\n');
    }

    function removeModalHost() {
      if (typeof document === 'undefined') return;
      var host = document.getElementById('autogifter-modal-host');
      if (host && host.parentNode) {
        host.parentNode.removeChild(host);
      }
      var legacy = document.getElementById('autogifter-modal');
      if (legacy && legacy.parentNode) {
        legacy.parentNode.removeChild(legacy);
      }
    }

    function closeGiftModal() {
      activeModalProfileController = null;
      activeModalRegionController = null;
      activeModalStatusRenderer = null;
      if (activeDialogController) {
        var controllerToClose = activeDialogController;
        activeDialogController = null;
        controllerToClose.close();
      } else {
        var controllerLib = getDialogController();
        if (controllerLib && typeof controllerLib.closeActiveDialog === 'function') {
          controllerLib.closeActiveDialog();
        }
      }
      removeModalHost();
    }

    function formatFloristOneOrderLabelFallback(item) {
      var name = item && typeof item.name === 'string' ? item.name.trim() : '';
      var rawPrice = item ? item.price : undefined;
      var priceNum =
        typeof rawPrice === 'number'
          ? rawPrice
          : typeof rawPrice === 'string' && rawPrice.trim() !== ''
            ? Number(rawPrice)
            : NaN;
      var priceText = isFinite(priceNum) && priceNum >= 0 ? '$' + priceNum.toFixed(2) : '';
      if (name && priceText) {
        return 'Order on FloristOne: ' + name + ' (' + priceText + ')';
      }
      if (name) {
        return 'Order on FloristOne: ' + name;
      }
      if (priceText) {
        return 'Order on FloristOne (' + priceText + ')';
      }
      return 'Order on FloristOne';
    }

    function openGiftModal(params) {
      closeGiftModal();

      var core = getCoreEngine();
      var recipientName = params.recipientName || 'Friend';
      var celebrationType = params.celebrationType || 'birthday';
      var occasionCategory =
        params.occasionCategory ||
        (core.resolveOccasionCategory
          ? core.resolveOccasionCategory(celebrationType, params.rawTitle)
          : celebrationType);
      var explicitRegion = normalizeModalRecipientRegion(params.region);
      var activeRegion =
        explicitRegion ||
        cachedRecipientRegion ||
        (core && typeof core.detectUserRegion === 'function'
          ? core.detectUserRegion(params.region || params.locale)
          : 'US');
      var disclosureNote = null;
      var selectedAmount = params.suggestedAmount || (core && core.DEFAULT_GIFT_CARD_AMOUNT) || 25;
      var standardAmounts =
        core && Array.isArray(core.STANDARD_AMOUNTS) ? core.STANDARD_AMOUNTS : [15, 25, 50, 100];
      var affiliateId = getConfiguredAffiliateId(core, params.affiliateId);
      var rawEventIdInput = params.eventId || params.id || '';
      var decodedEventInput = decodeDomEventId(rawEventIdInput);
      var rawDomEventIdParam = params.rawEventId || decodedEventInput.rawDomEventId || '';
      var cachedCelebration = params._hydratedFromCache
        ? null
        : findCachedCelebrationForEvent(
            decodedEventInput.eventId,
            params.calendarId || decodedEventInput.calendarId,
            rawDomEventIdParam
          );
      var eventIdParam = (cachedCelebration && cachedCelebration.id) || decodedEventInput.eventId;
      var calendarIdParam =
        params.calendarId ||
        (cachedCelebration && cachedCelebration.calendarId) ||
        decodedEventInput.calendarId ||
        'primary';
      var eventDateParam =
        params.eventDate || params.date || (cachedCelebration && cachedCelebration.date) || '';
      var hasResolvedMetadata = Boolean(
        params._hydratedFromCache || cachedCelebration || typeof params.isReadOnly === 'boolean'
      );
      var metadataResolvePromise = null;
      var fallbackModalMeta =
        params.milestoneNumber === undefined &&
        params.milestoneLabel === undefined &&
        core &&
        typeof core.extractMilestoneMetadata === 'function'
          ? core.extractMilestoneMetadata(
              params.rawTitle || '',
              '',
              celebrationType,
              eventDateParam
            )
          : null;
      var milestoneNumber =
        params.milestoneNumber !== undefined
          ? params.milestoneNumber
          : fallbackModalMeta
            ? fallbackModalMeta.milestoneNumber
            : null;
      var milestoneLabel =
        params.milestoneLabel !== undefined
          ? params.milestoneLabel
          : fallbackModalMeta
            ? fallbackModalMeta.milestoneLabel
            : null;
      var isMilestone =
        typeof params.isMilestone === 'boolean'
          ? params.isMilestone
          : Boolean(fallbackModalMeta && fallbackModalMeta.isMilestone);
      var nowParam = params.now;
      var modalSentRecord = findGiftSentRecordForEvent({
        eventId: eventIdParam,
        rawEventId: rawDomEventIdParam,
        recipientName: recipientName,
        eventDate: eventDateParam,
      });

      var modalEvaluatedAtMs = Date.now();
      var baseModalNowDate =
        nowParam instanceof Date && !isNaN(nowParam.getTime())
          ? nowParam
          : nowParam !== undefined && nowParam !== null && nowParam !== ''
            ? new Date(nowParam)
            : null;
      if (baseModalNowDate && isNaN(baseModalNowDate.getTime())) {
        baseModalNowDate = null;
      }

      function getModalPolicyNow() {
        if (baseModalNowDate) {
          var elapsed = Math.max(0, Date.now() - modalEvaluatedAtMs);
          return new Date(baseModalNowDate.getTime() + elapsed);
        }
        return new Date();
      }

      function getModalDeliveryPolicy(targetDate, nowOverride) {
        var resolvedTargetDate = targetDate !== undefined ? targetDate : eventDateParam;
        var effectiveNow = nowOverride || (baseModalNowDate ? baseModalNowDate : undefined);
        if (core && typeof core.evaluateDeliveryPolicy === 'function') {
          return core.evaluateDeliveryPolicy({
            eventDate: resolvedTargetDate,
            region: activeRegion,
            now: effectiveNow,
          });
        }
        return {
          region: activeRegion,
          isNorthAmerica: activeRegion === 'US' || activeRegion === 'CA',
          regionScope: 'US and Canada',
          serviceFeeDisclosure: 'Service fee applies at checkout',
          scopeAndFeeNotice: 'US & Canada local florist delivery · Service fee applies at checkout',
          eventDate: resolvedTargetDate || '',
          holidayName: null,
          isBlockedDate: false,
          suggestedDeliveryDate: resolvedTargetDate || '',
          alternativeDates: [],
          cutoffStatus: 'unknown',
          cutoffNotice:
            'Same-day delivery available Mon–Fri before 3:00 PM & Sat before 2:00 PM recipient time',
          minutesUntilCutoff: null,
          cutoffCountdownLabel: '',
          isPastCutoff: false,
          recommendDigitalGiftCard: activeRegion !== 'US' && activeRegion !== 'CA',
          digitalFallbackCta: 'Delivering outside US or Canada? Switch to digital gift cards',
        };
      }

      var initialDeliveryPolicy = getModalDeliveryPolicy(eventDateParam);
      var selectedDeliveryDate =
        initialDeliveryPolicy &&
        initialDeliveryPolicy.isBlockedDate &&
        initialDeliveryPolicy.suggestedDeliveryDate
          ? initialDeliveryPolicy.suggestedDeliveryDate
          : initialDeliveryPolicy && initialDeliveryPolicy.eventDate
            ? initialDeliveryPolicy.eventDate
            : '';
      var deliveryDateForUrls = selectedDeliveryDate || undefined;
      var modalCountdownTimerId = null;

      function stopModalCountdownTimer() {
        if (modalCountdownTimerId !== null) {
          clearInterval(modalCountdownTimerId);
          modalCountdownTimerId = null;
        }
      }

      var initialIsNorthAmerica =
        core && typeof core.isNorthAmericaRegion === 'function'
          ? core.isNorthAmericaRegion(activeRegion)
          : activeRegion === 'US' || activeRegion === 'CA';
      var bestsellers = core.getBestsellers ? core.getBestsellers(occasionCategory, 5) : [];
      var selectedItem = initialIsNorthAmerica && bestsellers.length > 0 ? bestsellers[0] : null;
      var selectedItemId = selectedItem ? selectedItem.id : initialIsNorthAmerica ? 'B07' : '';
      var selectedPartner = null;
      var activeTab = 'all';
      var activeBudget = 'all';
      var activeSort = 'recommended';
      var cardAmounts = {};
      var browseLink = null;

      var dialog = document.createElement('dialog');
      dialog.id = 'autogifter-modal';
      dialog.className = 'autogifter-modal-backdrop';
      dialog.setAttribute('aria-labelledby', 'autogifter-modal-title');
      dialog.setAttribute('aria-describedby', 'autogifter-modal-subtitle');

      var card = document.createElement('div');
      card.className = 'autogifter-modal-card';
      card.addEventListener('click', function (e) {
        e.stopPropagation();
      });

      // Close button
      var closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'autogifter-modal-close';
      closeBtn.innerHTML = '&times;';
      closeBtn.setAttribute('aria-label', 'Close');
      closeBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        closeGiftModal();
      });

      // Header: Yearly Pill + Pure Event Title
      var header = document.createElement('div');
      header.className = 'autogifter-modal-header';
      var cleanTitle =
        cleanCelebrationTitle(params.rawTitle || '') ||
        (recipientName ? recipientName + "'s Celebration" : 'Celebration');
      if (!cleanTitle || cleanTitle.length < 2) {
        cleanTitle = recipientName || 'Celebration';
      }

      var brandPill = document.createElement('span');
      brandPill.className = 'autogifter-brand-pill';
      brandPill.textContent = 'Yearly';

      var iconSpan = document.createElement('span');
      iconSpan.className = 'autogifter-modal-icon';
      iconSpan.setAttribute('aria-hidden', 'true');
      iconSpan.textContent =
        core && typeof core.getCelebrationEmoji === 'function'
          ? core.getCelebrationEmoji(celebrationType)
          : celebrationType === 'anniversary'
            ? '💍'
            : '🎂';

      var headerTextWrap = document.createElement('div');
      headerTextWrap.className = 'autogifter-modal-header-text';
      var titleRow = document.createElement('div');
      titleRow.className = 'autogifter-modal-title-row';
      var titleH3 = document.createElement('h3');
      titleH3.id = 'autogifter-modal-title';
      titleH3.className = 'autogifter-modal-title';
      titleH3.textContent = cleanTitle;
      titleRow.appendChild(brandPill);
      titleRow.appendChild(iconSpan);
      titleRow.appendChild(titleH3);
      if (milestoneLabel) {
        var occasionPill = document.createElement('span');
        occasionPill.className = 'autogifter-occasion-pill';
        occasionPill.textContent =
          (celebrationType === 'anniversary' ? '💍 ' : '🎂 ') + milestoneLabel;
        titleRow.appendChild(occasionPill);
      }
      if (isMilestone) {
        var modalMilestonePill = document.createElement('span');
        modalMilestonePill.className = 'autogifter-milestone-pill';
        modalMilestonePill.textContent = '✨ Milestone';
        titleRow.appendChild(modalMilestonePill);
      }

      var subP = document.createElement('p');
      subP.id = 'autogifter-modal-subtitle';
      subP.className = 'autogifter-modal-subtitle';
      subP.textContent =
        'Personalized local greeting, 1-tap share & optional gift for ' +
        (recipientName || 'celebration') +
        ':';
      headerTextWrap.appendChild(titleRow);
      headerTextWrap.appendChild(subP);

      header.appendChild(headerTextWrap);

      // Gift Sent Status Banner & 1-Click Toggle Bar
      var giftStatusBar = document.createElement('div');
      giftStatusBar.className = 'autogifter-gift-status-bar';
      giftStatusBar.dataset.giftSent = modalSentRecord ? 'true' : 'false';

      var quickLogPrompt = document.createElement('div');
      quickLogPrompt.className = 'autogifter-quick-log-prompt autogifter-panel-hidden';
      quickLogPrompt.setAttribute('role', 'status');

      var pinnedCheckoutCopyBar = null;
      var bouquetCheckoutCopyBar = null;

      function syncModalCheckoutCopyBars() {
        if (pinnedCheckoutCopyBar) pinnedCheckoutCopyBar.sync();
        if (bouquetCheckoutCopyBar) bouquetCheckoutCopyBar.sync();
      }

      function isModalNorthAmericaRegion() {
        return core && typeof core.isNorthAmericaRegion === 'function'
          ? core.isNorthAmericaRegion(activeRegion)
          : activeRegion === 'US' || activeRegion === 'CA';
      }

      function isUsFloralBrandLabel(value) {
        return /florist\s*one/i.test(String(value || ''));
      }

      function resolveModalGiftAttribution(overrideGiftName, opts) {
        var options = opts || {};
        var isNA = isModalNorthAmericaRegion();
        var explicitName =
          overrideGiftName !== undefined && overrideGiftName !== null
            ? String(overrideGiftName).trim()
            : '';

        if (selectedPartner && selectedPartner.name) {
          var partnerName = String(selectedPartner.name).trim();
          return {
            giftName: explicitName || partnerName,
            brand: partnerName || 'Digital Gift',
          };
        }

        if (!isNA) {
          var safeIntlName = isUsFloralBrandLabel(explicitName) ? '' : explicitName;
          return {
            giftName: safeIntlName,
            brand: 'Digital Gift',
          };
        }

        if (activeTab === 'giftcards' && !options.isFloralOrder) {
          return {
            giftName: explicitName,
            brand: 'Digital Gift',
          };
        }

        if (selectedItem || options.isFloralOrder) {
          var floralName =
            explicitName ||
            (selectedItem && selectedItem.name ? String(selectedItem.name).trim() : '');
          return {
            giftName: floralName,
            brand: 'FloristOne',
          };
        }

        return {
          giftName: explicitName,
          brand: '',
        };
      }

      function showQuickLogPrompt(bouquetName) {
        if (pinnedCheckoutCopyBar) {
          pinnedCheckoutCopyBar.sync();
          pinnedCheckoutCopyBar.element.classList.remove('autogifter-panel-hidden');
        }
        if (modalSentRecord) return;
        var labelName = bouquetName || 'this gift';
        quickLogPrompt.innerHTML = '';
        quickLogPrompt.classList.remove('autogifter-panel-hidden');

        var promptText = document.createElement('span');
        promptText.className = 'autogifter-quick-log-text';
        promptText.textContent = 'Ordered ' + labelName + '?';

        var quickLogBtn = document.createElement('button');
        quickLogBtn.type = 'button';
        quickLogBtn.className = 'autogifter-btn-quick-log';
        quickLogBtn.dataset.action = 'modal-quick-log-sent';
        quickLogBtn.textContent = '✓ Log as Sent';
        quickLogBtn.addEventListener('click', async function (ev) {
          ev.stopPropagation();
          quickLogBtn.disabled = true;
          quickLogBtn.textContent = 'Saving...';
          if (metadataResolvePromise) {
            await metadataResolvePromise;
          }
          var attribution = resolveModalGiftAttribution(bouquetName || '', {
            isFloralOrder: isModalNorthAmericaRegion() && !selectedPartner,
          });
          modalSentRecord = await markGiftSentFromModal({
            eventId: modalEventState.id,
            rawEventId: rawDomEventIdParam,
            calendarId: modalEventState.calendarId,
            isReadOnly: modalEventState.isReadOnly,
            recipientName: recipientName,
            celebrationType: celebrationType,
            eventDate: modalEventState.date || eventDateParam,
            giftName: attribution.giftName,
            brand: attribution.brand,
          });
          quickLogPrompt.classList.add('autogifter-panel-hidden');
          renderGiftStatusBar();
        });

        quickLogPrompt.appendChild(promptText);
        quickLogPrompt.appendChild(quickLogBtn);
      }

      function renderGiftStatusBar() {
        giftStatusBar.innerHTML = '';
        giftStatusBar.dataset.giftSent = modalSentRecord ? 'true' : 'false';
        if (modalSentRecord) {
          giftStatusBar.classList.add('is-sent');
          var sentText = document.createElement('span');
          sentText.className = 'autogifter-gift-status-text';
          var isNA = isModalNorthAmericaRegion();
          var rawGiftName = String(modalSentRecord.giftName || '').trim();
          var rawBrand = String(modalSentRecord.brand || '').trim();
          var visibleGiftName = !isNA && isUsFloralBrandLabel(rawGiftName) ? '' : rawGiftName;
          var visibleBrand = !isNA && isUsFloralBrandLabel(rawBrand) ? '' : rawBrand;
          var sentDetail = visibleGiftName || visibleBrand || '';
          sentText.textContent = sentDetail
            ? '✓ Gift Sent · Reminders paused · ' + sentDetail
            : '✓ Gift Sent · Reminders paused';

          var undoBtn = document.createElement('button');
          undoBtn.type = 'button';
          undoBtn.className = 'autogifter-btn-undo-sent';
          undoBtn.dataset.action = 'modal-undo-sent';
          undoBtn.textContent = 'Undo';
          undoBtn.addEventListener('click', async function (ev) {
            ev.stopPropagation();
            undoBtn.disabled = true;
            undoBtn.textContent = 'Undoing...';
            if (metadataResolvePromise) {
              await metadataResolvePromise;
            }
            await undoGiftSentFromModal({
              eventId: modalEventState.id,
              rawEventId: rawDomEventIdParam,
              calendarId: modalEventState.calendarId,
              isReadOnly: modalEventState.isReadOnly,
              recipientName: recipientName,
              eventDate: modalEventState.date || eventDateParam,
            });
            modalSentRecord = null;
            renderGiftStatusBar();
          });

          giftStatusBar.appendChild(sentText);
          giftStatusBar.appendChild(undoBtn);
        } else {
          giftStatusBar.classList.remove('is-sent');
          var pendingText = document.createElement('span');
          pendingText.className = 'autogifter-gift-status-text';
          pendingText.textContent = formatModalPauseRemindersPrompt(
            core,
            getConfiguredReminderDays(params)
          );

          var markBtn = document.createElement('button');
          markBtn.type = 'button';
          markBtn.className = 'autogifter-btn-mark-sent';
          markBtn.dataset.action = 'modal-mark-sent';
          markBtn.textContent = '✓ Mark as Sent';
          markBtn.addEventListener('click', async function (ev) {
            ev.stopPropagation();
            markBtn.disabled = true;
            markBtn.textContent = 'Saving...';
            if (metadataResolvePromise) {
              await metadataResolvePromise;
            }
            var attribution = resolveModalGiftAttribution();
            modalSentRecord = await markGiftSentFromModal({
              eventId: modalEventState.id,
              rawEventId: rawDomEventIdParam,
              calendarId: modalEventState.calendarId,
              isReadOnly: modalEventState.isReadOnly,
              recipientName: recipientName,
              celebrationType: celebrationType,
              eventDate: modalEventState.date || eventDateParam,
              giftName: attribution.giftName,
              brand: attribution.brand,
            });
            quickLogPrompt.classList.add('autogifter-panel-hidden');
            renderGiftStatusBar();
          });

          giftStatusBar.appendChild(pendingText);
          giftStatusBar.appendChild(markBtn);
        }
      }

      activeModalStatusRenderer = renderGiftStatusBar;
      renderGiftStatusBar();

      // Region Bar (auto-detected with 1-click toggle)
      var regionBar = document.createElement('div');
      regionBar.className = 'autogifter-region-bar';

      var regionLabel = document.createElement('span');
      regionLabel.className = 'autogifter-region-label';
      regionLabel.textContent = 'Recipient Region:';
      regionBar.appendChild(regionLabel);

      var regionToggleGroup = document.createElement('div');
      regionToggleGroup.className = 'autogifter-region-pills';
      regionToggleGroup.setAttribute('role', 'group');
      regionToggleGroup.setAttribute('aria-label', 'Recipient region');

      var usRegionBtn = document.createElement('button');
      usRegionBtn.type = 'button';
      usRegionBtn.className = 'autogifter-region-pill';
      usRegionBtn.dataset.region = 'US';
      usRegionBtn.setAttribute('aria-pressed', 'true');
      usRegionBtn.textContent = '🇺🇸🇨🇦 US & Canada';

      var intlRegionBtn = document.createElement('button');
      intlRegionBtn.type = 'button';
      intlRegionBtn.className = 'autogifter-region-pill';
      intlRegionBtn.dataset.region = 'GLOBAL';
      intlRegionBtn.setAttribute('aria-pressed', 'false');
      intlRegionBtn.textContent = '🌍 International';

      regionToggleGroup.appendChild(usRegionBtn);
      regionToggleGroup.appendChild(intlRegionBtn);
      regionBar.appendChild(regionToggleGroup);

      // Compact Delivery Policy Strip (US & Canada scope, checkout service fee & cutoff guidance)
      var deliveryPolicyBanner = document.createElement('div');
      deliveryPolicyBanner.className = 'autogifter-delivery-policy-banner';
      deliveryPolicyBanner.setAttribute('role', 'note');

      var scopePolicyLine = document.createElement('div');
      scopePolicyLine.className = 'autogifter-policy-line';
      var scopeDot = document.createElement('span');
      scopeDot.className = 'autogifter-policy-dot scope';
      scopeDot.setAttribute('aria-hidden', 'true');
      var scopePolicyText = document.createElement('span');
      scopePolicyText.className = 'autogifter-policy-scope-text';
      scopePolicyLine.appendChild(scopeDot);
      scopePolicyLine.appendChild(scopePolicyText);

      var cutoffPolicyLine = document.createElement('div');
      cutoffPolicyLine.className = 'autogifter-policy-line';
      var cutoffDot = document.createElement('span');
      cutoffDot.className = 'autogifter-policy-dot cutoff';
      cutoffDot.setAttribute('aria-hidden', 'true');
      var cutoffPolicyText = document.createElement('span');
      cutoffPolicyText.className = 'autogifter-policy-cutoff-text';
      cutoffPolicyLine.appendChild(cutoffDot);
      cutoffPolicyLine.appendChild(cutoffPolicyText);

      deliveryPolicyBanner.appendChild(scopePolicyLine);
      deliveryPolicyBanner.appendChild(cutoffPolicyLine);

      var modalDeliveryControls = document.createElement('div');
      modalDeliveryControls.className = 'autogifter-delivery-controls';

      var modalDeliveryDateInput = document.createElement('input');
      modalDeliveryDateInput.type = 'date';
      modalDeliveryDateInput.className = 'autogifter-delivery-date-input';
      modalDeliveryDateInput.setAttribute('aria-label', 'Delivery date');
      modalDeliveryDateInput.value = selectedDeliveryDate || '';
      modalDeliveryDateInput.addEventListener('click', function (e) {
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      });
      modalDeliveryDateInput.addEventListener('change', function (e) {
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
        if (modalDeliveryDateInput.value) {
          applyModalDeliveryDate(modalDeliveryDateInput.value);
        }
      });
      modalDeliveryControls.appendChild(modalDeliveryDateInput);

      var modalShiftChipsWrap = document.createElement('div');
      modalShiftChipsWrap.className = 'autogifter-delivery-shift-chips';
      modalShiftChipsWrap.setAttribute('role', 'group');
      modalShiftChipsWrap.setAttribute('aria-label', 'Quick shift delivery date');
      modalDeliveryControls.appendChild(modalShiftChipsWrap);

      var modalCountdownLine = document.createElement('div');
      modalCountdownLine.className = 'autogifter-policy-countdown autogifter-panel-hidden';
      modalCountdownLine.setAttribute('aria-live', 'polite');

      deliveryPolicyBanner.appendChild(modalDeliveryControls);
      deliveryPolicyBanner.appendChild(modalCountdownLine);

      function applyModalDeliveryDate(nextDateIso) {
        var normalized =
          core && typeof core.formatDeliveryDateIso === 'function'
            ? core.formatDeliveryDateIso(nextDateIso)
            : String(nextDateIso || '').trim();
        if (!normalized) return;
        selectedDeliveryDate = normalized;
        deliveryDateForUrls = normalized;
        renderCatalog();
      }

      var browseUrl = normalizeHttpsUrl(
        core && typeof core.getFloristOneBrowseUrl === 'function'
          ? core.getFloristOneBrowseUrl({
              surface: 'ext_modal',
              occasion: occasionCategory || celebrationType,
              slot: 'browse',
              affiliateId: affiliateId,
            })
          : 'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=' +
              encodeURIComponent(affiliateId)
      );

      // =========================================================================
      // LEFT COLUMN (TOP): PERSONALIZED GREETING COMPOSER & 1-TAP SHARE BAR
      // =========================================================================
      var modalRecipientKey = normalizeModalRecipientKey(recipientName);
      var initialModalProfile =
        modalRecipientKey && cachedRecipientProfiles[modalRecipientKey]
          ? cachedRecipientProfiles[modalRecipientKey]
          : null;

      function buildGiftCardHref(cardItem, amount) {
        if (!cardItem) return '';
        var partnerId = cardItem.partnerId || cardItem.id;
        var modalOccasion = occasionCategory || celebrationType;
        var url = '';
        if (cardItem.isVerifiedAffiliate && core && typeof core.buildPartnerUrl === 'function') {
          url = core.buildPartnerUrl(partnerId, {
            amount: amount,
            surface: 'ext_modal',
            occasion: modalOccasion,
            recipientName: recipientName,
          });
        }
        if (!url && core && typeof core.buildGiftUrl === 'function') {
          url = core.buildGiftUrl(
            cardItem.id,
            amount,
            'ext_modal__' + modalOccasion,
            recipientName
          );
        }
        if (!url && cardItem.checkoutUrl) {
          url = cardItem.checkoutUrl;
        }
        return normalizeHttpsUrl(url || '');
      }

      function announceModalCopy(message) {
        var a11yCopy = getA11yHelpers();
        if (a11yCopy && typeof a11yCopy.announcePolite === 'function') {
          a11yCopy.announcePolite(message, {
            container: dialog,
            id: 'autogifter-modal-a11y-live-region',
            className: 'autogifter-sr-only',
          });
        }
      }

      var sharedUiFactory = getGreetingShareProfileUI();
      var greetingProfileUi = sharedUiFactory.createGreetingShareProfileUI({
        core: core,
        recipientName: recipientName,
        recipientKey: modalRecipientKey,
        celebrationType: celebrationType,
        milestoneNumber: milestoneNumber,
        initialProfile: initialModalProfile,
        greetingRows: 4,
        greetingAriaLabel: 'Personalized greeting',
        includeGiftAriaLabel: 'Include gift link in Copy, WhatsApp, and Email share',
        maxNoteLength: MAX_MODAL_NOTE_LENGTH,
        maxProfileTags: MAX_MODAL_PROFILE_TAGS,
        maxTagLength: MAX_MODAL_TAG_LENGTH,
        notesDebounceMs: MODAL_NOTES_DEBOUNCE_MS,
        classes: {
          tonePillsGroup: 'autogifter-tone-pills',
          tonePill: 'autogifter-tone-pill',
          relationshipSelect: 'autogifter-relationship-select',
          regenerateBtn: 'autogifter-btn-regenerate',
          greetingTextarea: 'autogifter-greeting-input',
          claimLinkWrap: 'autogifter-claim-link-wrap',
          claimLinkLabel: 'autogifter-claim-link-label',
          claimLinkInput: 'autogifter-claim-link-input',
          shareToggleRow: 'autogifter-share-toggle-row',
          shareToggleLabel: 'autogifter-share-toggle-label',
          includeGiftCheckbox: 'autogifter-include-gift-checkbox',
          shareStatusBadge: 'autogifter-share-status-badge',
          shareHint: 'autogifter-share-hint',
          shareRow: 'autogifter-share-row',
          copyBtn: 'autogifter-btn-copy',
          whatsappLink: 'autogifter-btn-whatsapp',
          emailLink: 'autogifter-btn-email',
          notesSection: 'autogifter-notes-section',
          notesHeader: 'autogifter-notes-header',
          notesTitle: 'autogifter-notes-title',
          notesSaved: 'autogifter-notes-saved',
          tagsRow: 'autogifter-tags-row',
          tagChip: 'autogifter-tag-chip',
          tagChipAccent: 'autogifter-tag-chip--accent',
          tagRemove: 'autogifter-tag-remove',
          addTagBtn: 'autogifter-add-tag-btn',
          tagInput: 'autogifter-tag-input',
          giftNotesInput: 'autogifter-gift-notes-input',
          deliverySection: 'autogifter-delivery-section',
          deliveryHeader: 'autogifter-delivery-header',
          deliveryToggleBtn: 'autogifter-delivery-toggle-btn',
          deliveryChevron: 'autogifter-delivery-chevron',
          deliveryTitle: 'autogifter-delivery-title',
          deliverySavedBadge: 'autogifter-delivery-saved-badge',
          deliveryBody: 'autogifter-delivery-body',
          deliveryGrid: 'autogifter-delivery-grid',
          deliveryField: 'autogifter-delivery-field',
          deliveryLabel: 'autogifter-delivery-label',
          deliveryInput: 'autogifter-delivery-input',
        },
        buildShareStateParams: function (ctx) {
          var selectedSlot = 'slot1';
          if (selectedItem) {
            for (var bi = 0; bi < bestsellers.length; bi++) {
              if (bestsellers[bi] && bestsellers[bi].id === selectedItem.id) {
                selectedSlot = 'slot' + (bi + 1);
                break;
              }
            }
          }
          var effectiveAmount =
            selectedPartner && cardAmounts[selectedPartner.id]
              ? cardAmounts[selectedPartner.id]
              : selectedAmount;
          var fallbackGiftContext = null;
          if (selectedPartner && (activeTab === 'giftcards' || activeTab === 'all')) {
            var partnerShareUrl = buildGiftCardHref(selectedPartner, effectiveAmount);
            if (partnerShareUrl) {
              fallbackGiftContext = {
                giftLink: partnerShareUrl,
                brandName: selectedPartner.name,
                amount: effectiveAmount,
                source: 'giftcard',
                isNorthAmerica: activeRegion === 'US' || activeRegion === 'CA',
              };
            }
          }
          return {
            greeting: ctx.greeting,
            subject: ctx.subject,
            region: activeRegion,
            activeTab: activeTab,
            includeGiftLink: ctx.includeGiftLink,
            claimUrl: ctx.claimUrl,
            selectedPartner: selectedPartner,
            selectedAmount: effectiveAmount,
            selectedItem: selectedItem,
            fallbackGiftContext: fallbackGiftContext,
            surface: 'ext_modal',
            partnerSurface: 'ext_modal',
            occasion: celebrationType,
            recipientName: recipientName,
            affiliateId: affiliateId,
            slot: selectedSlot,
          };
        },
        onPersistProfile: function (payload, onSaved) {
          saveModalProfileNow(payload, onSaved);
        },
        onDeliveryZipChange: function (nextZip) {
          activeDeliveryZip = sanitizeModalPostalCode(nextZip, core);
          if (typeof syncModalFloralControls === 'function') {
            syncModalFloralControls();
          }
        },
        onCheckoutDetailsChange: function () {
          syncModalCheckoutCopyBars();
        },
        getActiveElement: function () {
          return (
            (shadowRoot && shadowRoot.activeElement) ||
            (typeof document !== 'undefined' ? document.activeElement : null)
          );
        },
        getA11yHelpers: getA11yHelpers,
        onCopyAnnounce: announceModalCopy,
      });

      var floralControlsUI = getFloralControlsUI();
      var activeDeliveryZip =
        initialModalProfile && typeof initialModalProfile.deliveryZip === 'string'
          ? initialModalProfile.deliveryZip
          : '';
      var activeFloralPrefs = floralControlsUI.sanitizeFloralPrefs(
        initialModalProfile && initialModalProfile.floralPreferences,
        core
      );
      var syncModalFloralControls = null;

      function saveModalProfileNow(patch, onSaved) {
        if (!modalRecipientKey) return;
        var baseState = greetingProfileUi
          ? greetingProfileUi.getProfileState()
          : {
              tone: 'warm',
              relationship: 'friend',
              notes: '',
              tags: [],
              giftIdeas: [],
              targetBudget: null,
              shippingAddress: null,
              recipientPhone: '',
              deliveryZip: '',
            };
        var payload = {
          tone: baseState.tone,
          relationship: baseState.relationship,
          notes: baseState.notes,
          tags: baseState.tags.slice(),
          giftIdeas: Array.isArray(baseState.giftIdeas) ? baseState.giftIdeas.slice() : [],
          targetBudget: baseState.targetBudget !== undefined ? baseState.targetBudget : null,
          deliveryZip: activeDeliveryZip,
          shippingAddress: baseState.shippingAddress,
          recipientPhone: baseState.recipientPhone,
          floralPreferences: floralControlsUI.sanitizeFloralPrefs(activeFloralPrefs, core),
        };
        if (patch && typeof patch === 'object') {
          if (patch.tone !== undefined) payload.tone = patch.tone;
          if (patch.relationship !== undefined) payload.relationship = patch.relationship;
          if (patch.notes !== undefined) payload.notes = patch.notes;
          if (patch.tags !== undefined) payload.tags = patch.tags.slice();
          if (patch.giftIdeas !== undefined) {
            payload.giftIdeas = Array.isArray(patch.giftIdeas) ? patch.giftIdeas.slice() : [];
          }
          if (patch.targetBudget !== undefined) {
            payload.targetBudget = patch.targetBudget;
          }
          if (patch.shippingAddress !== undefined) {
            payload.shippingAddress = patch.shippingAddress;
          }
          if (patch.recipientPhone !== undefined) {
            payload.recipientPhone = patch.recipientPhone;
          }
          if (patch.deliveryZip !== undefined) {
            payload.deliveryZip = sanitizeModalPostalCode(patch.deliveryZip, core);
            activeDeliveryZip = payload.deliveryZip;
          }
          if (patch.floralPreferences !== undefined) {
            payload.floralPreferences = floralControlsUI.sanitizeFloralPrefs(
              patch.floralPreferences,
              core
            );
          }
        }
        var notifySaved =
          typeof onSaved === 'function'
            ? onSaved
            : function () {
                if (greetingProfileUi) {
                  greetingProfileUi.showSavedBadge();
                  if (typeof greetingProfileUi.showDeliverySavedBadge === 'function') {
                    greetingProfileUi.showDeliverySavedBadge();
                  }
                }
              };
        persistModalRecipientProfile(recipientName, payload, notifySaved);
      }

      var updateShareLinks = greetingProfileUi.updateShareLinks;
      var uiEls = greetingProfileUi.elements;

      var greetingSection = document.createElement('section');
      greetingSection.className = 'autogifter-section autogifter-greeting-section';

      var greetingTitle = document.createElement('h4');
      greetingTitle.className = 'autogifter-column-title';
      greetingTitle.textContent = 'Personalized Greeting';
      greetingSection.appendChild(greetingTitle);

      // Tone Pills + Relationship Dropdown Row
      var controlsRow = document.createElement('div');
      controlsRow.className = 'autogifter-greeting-controls';
      controlsRow.appendChild(uiEls.tonePillsGroup);
      controlsRow.appendChild(uiEls.relationshipSelect);
      greetingSection.appendChild(controlsRow);

      // Editable Message Card with Regenerate Button
      var messageCard = document.createElement('div');
      messageCard.className = 'autogifter-message-card';

      var greetingHeaderRow = document.createElement('div');
      greetingHeaderRow.className = 'autogifter-greeting-header';
      var greetingLabel = document.createElement('span');
      greetingLabel.className = 'autogifter-section-label';
      greetingLabel.textContent = 'Message';
      greetingHeaderRow.appendChild(greetingLabel);
      greetingHeaderRow.appendChild(uiEls.regenerateBtn);

      messageCard.appendChild(greetingHeaderRow);
      messageCard.appendChild(uiEls.greetingTextarea);
      greetingSection.appendChild(messageCard);

      greetingSection.appendChild(uiEls.claimLinkWrap);
      greetingSection.appendChild(uiEls.shareToggleRow);
      greetingSection.appendChild(uiEls.shareRow);
      greetingSection.appendChild(uiEls.shareHint);
      greetingSection.appendChild(uiEls.notesSection);
      if (uiEls.deliverySection) {
        greetingSection.appendChild(uiEls.deliverySection);
      }

      if (typeof sharedUiFactory.createCheckoutCopyBar === 'function') {
        var buildModalCopyBarOptions = function (isPinned) {
          return {
            titleText: 'Ready for FloristOne Checkout',
            classes: {
              container:
                'autogifter-checkout-copy-bar' +
                (isPinned ? ' is-pinned autogifter-panel-hidden' : ''),
              header: 'autogifter-checkout-copy-header',
              title: 'autogifter-checkout-copy-title',
              actions: 'autogifter-checkout-copy-actions',
              button: 'autogifter-checkout-copy-btn',
              error: 'autogifter-checkout-copy-error',
            },
            getShippingAddress: function () {
              return greetingProfileUi.getProfileState().shippingAddress;
            },
            getRecipientPhone: function () {
              return greetingProfileUi.getProfileState().recipientPhone;
            },
            getCardNote: function () {
              return uiEls.greetingTextarea ? uiEls.greetingTextarea.value || '' : '';
            },
            onCopyAnnounce: announceModalCopy,
          };
        };
        pinnedCheckoutCopyBar = sharedUiFactory.createCheckoutCopyBar(
          buildModalCopyBarOptions(true)
        );
        bouquetCheckoutCopyBar = sharedUiFactory.createCheckoutCopyBar(
          buildModalCopyBarOptions(false)
        );
      }

      function applyExternalModalProfile(profile) {
        greetingProfileUi.applyExternalProfile(profile);
        var nextDeliveryZip =
          profile && typeof profile.deliveryZip === 'string' ? profile.deliveryZip : '';
        var nextFloralPrefs = floralControlsUI.sanitizeFloralPrefs(
          profile && profile.floralPreferences,
          core
        );
        var floralChanged =
          nextDeliveryZip !== activeDeliveryZip ||
          JSON.stringify(nextFloralPrefs) !== JSON.stringify(activeFloralPrefs);
        activeDeliveryZip = nextDeliveryZip;
        activeFloralPrefs = nextFloralPrefs;
        if (floralChanged && typeof syncModalFloralControls === 'function') {
          syncModalFloralControls();
        }
        syncModalCheckoutCopyBars();
      }

      activeModalProfileController = modalRecipientKey
        ? {
            recipientKey: modalRecipientKey,
            applyExternalProfile: applyExternalModalProfile,
          }
        : null;
      if (modalRecipientKey) {
        loadRecipientProfilesCache();
      }

      // =========================================================================
      // UNIFIED GIFT CATALOG (CATEGORY TABS, BUDGET CHIPS & SORT)
      // =========================================================================
      var giftColumn = document.createElement('section');
      giftColumn.className = 'autogifter-gift-column';

      var allGiftsPanel = document.createElement('div');
      allGiftsPanel.id = 'autogifter-panel-all';
      allGiftsPanel.className = 'autogifter-all-panel';
      allGiftsPanel.dataset.panel = 'all';
      allGiftsPanel.setAttribute('role', 'tabpanel');
      allGiftsPanel.setAttribute('aria-labelledby', 'autogifter-tab-all');

      // Pinned Category Tabs (above .autogifter-modal-body)
      var tabsRow = document.createElement('div');
      tabsRow.className = 'autogifter-tabs-row';
      tabsRow.setAttribute('role', 'tablist');
      tabsRow.setAttribute('aria-label', 'Gift categories');

      var allTabBtn = document.createElement('button');
      allTabBtn.id = 'autogifter-tab-all';
      allTabBtn.type = 'button';
      allTabBtn.className = 'autogifter-tab-btn active';
      allTabBtn.dataset.tab = 'all';
      allTabBtn.setAttribute('role', 'tab');
      allTabBtn.setAttribute('aria-selected', 'true');
      allTabBtn.setAttribute('aria-controls', 'autogifter-panel-all');
      allTabBtn.setAttribute('tabindex', '0');
      allTabBtn.textContent = '✨ All Gifts';

      var giftCardsTabBtn = document.createElement('button');
      giftCardsTabBtn.id = 'autogifter-tab-giftcards';
      giftCardsTabBtn.type = 'button';
      giftCardsTabBtn.className = 'autogifter-tab-btn';
      giftCardsTabBtn.dataset.tab = 'giftcards';
      giftCardsTabBtn.setAttribute('role', 'tab');
      giftCardsTabBtn.setAttribute('aria-selected', 'false');
      giftCardsTabBtn.setAttribute('aria-controls', 'autogifter-panel-giftcards');
      giftCardsTabBtn.setAttribute('tabindex', '-1');
      giftCardsTabBtn.textContent = '🎁 Gift Cards';

      var flowersTabBtn = document.createElement('button');
      flowersTabBtn.id = 'autogifter-tab-flowers';
      flowersTabBtn.type = 'button';
      flowersTabBtn.className = 'autogifter-tab-btn';
      flowersTabBtn.dataset.tab = 'flowers';
      flowersTabBtn.setAttribute('role', 'tab');
      flowersTabBtn.setAttribute('aria-selected', 'false');
      flowersTabBtn.setAttribute('aria-controls', 'autogifter-panel-flowers');
      flowersTabBtn.setAttribute('tabindex', '-1');
      flowersTabBtn.textContent = '💐 Flowers';

      tabsRow.appendChild(allTabBtn);
      tabsRow.appendChild(giftCardsTabBtn);
      tabsRow.appendChild(flowersTabBtn);

      // Optional "No Address Needed" tab & panel when an address-less partner is enabled
      var addresslessPartners =
        core && typeof core.getAddresslessPartners === 'function'
          ? core.getAddresslessPartners({ region: activeRegion })
          : [];
      var addresslessPartner = addresslessPartners.length > 0 ? addresslessPartners[0] : null;
      var addresslessTabBtn = null;
      var addresslessSection = null;

      if (addresslessPartner) {
        addresslessTabBtn = document.createElement('button');
        addresslessTabBtn.id = 'autogifter-tab-addressless';
        addresslessTabBtn.type = 'button';
        addresslessTabBtn.className = 'autogifter-tab-btn';
        addresslessTabBtn.dataset.tab = 'addressless';
        addresslessTabBtn.setAttribute('role', 'tab');
        addresslessTabBtn.setAttribute('aria-selected', 'false');
        addresslessTabBtn.setAttribute('aria-controls', 'autogifter-panel-addressless');
        addresslessTabBtn.setAttribute('tabindex', '-1');
        addresslessTabBtn.textContent = '🎁 No Address Needed';
        tabsRow.appendChild(addresslessTabBtn);

        var modalAddrAmounts =
          Array.isArray(addresslessPartner.supportedAmounts) &&
          addresslessPartner.supportedAmounts.length > 0
            ? addresslessPartner.supportedAmounts
            : [25, 50, 75, 100];
        var selectedModalAddrAmount =
          modalAddrAmounts.indexOf(addresslessPartner.defaultAmount) !== -1
            ? addresslessPartner.defaultAmount
            : modalAddrAmounts[0];

        addresslessSection = document.createElement('div');
        addresslessSection.id = 'autogifter-panel-addressless';
        addresslessSection.className =
          'autogifter-section autogifter-addressless-panel autogifter-panel-hidden';
        addresslessSection.dataset.panel = 'addressless';
        addresslessSection.setAttribute('role', 'tabpanel');
        addresslessSection.setAttribute('aria-labelledby', 'autogifter-tab-addressless');

        var modalAddrHelper = document.createElement('p');
        modalAddrHelper.className = 'autogifter-addressless-helper';
        modalAddrHelper.textContent =
          addresslessPartner.tagline ||
          'Recipient enters their own address and can swap their gift';
        addresslessSection.appendChild(modalAddrHelper);

        var modalAddrBudgetRow = document.createElement('div');
        modalAddrBudgetRow.className = 'autogifter-addressless-budget-row';
        modalAddrBudgetRow.setAttribute('role', 'radiogroup');
        modalAddrBudgetRow.setAttribute('aria-label', 'Gift budget');

        var modalAddrCta = document.createElement('a');
        modalAddrCta.className = 'autogifter-btn-addressless-cta';
        modalAddrCta.target = '_blank';
        modalAddrCta.rel = 'noopener noreferrer';
        modalAddrCta.textContent = 'Open Partner Gift Link ↗';

        var modalAddrBudgetController = null;
        var modalCompositeApi = getAriaCompositeController();

        function syncModalAddressless() {
          var chips = modalAddrBudgetRow.querySelectorAll('.autogifter-addressless-chip');
          var matchedChip = null;
          for (var ci = 0; ci < chips.length; ci++) {
            if (Number(chips[ci].dataset.amount) === selectedModalAddrAmount) {
              matchedChip = chips[ci];
              break;
            }
          }
          if (modalAddrBudgetController) {
            modalAddrBudgetController.sync(matchedChip || chips[0]);
          } else {
            for (var cj = 0; cj < chips.length; cj++) {
              var isSel = chips[cj] === matchedChip;
              if (isSel) {
                chips[cj].classList.add('active');
                chips[cj].setAttribute('aria-checked', 'true');
                chips[cj].setAttribute('tabindex', '0');
              } else {
                chips[cj].classList.remove('active');
                chips[cj].setAttribute('aria-checked', 'false');
                chips[cj].setAttribute('tabindex', '-1');
              }
            }
          }
          var href =
            core && typeof core.buildAddresslessGiftUrl === 'function'
              ? core.buildAddresslessGiftUrl(addresslessPartner.id, {
                  amount: selectedModalAddrAmount,
                  surface: 'ext_modal',
                  occasion: occasionCategory || celebrationType,
                  slot: 'addressless',
                })
              : '';
          modalAddrCta.href = href;
          modalAddrCta.setAttribute('href', href);
        }

        modalAddrAmounts.forEach(function (amt) {
          var chip = document.createElement('button');
          chip.type = 'button';
          chip.className =
            'autogifter-addressless-chip' + (amt === selectedModalAddrAmount ? ' active' : '');
          chip.dataset.amount = String(amt);
          chip.setAttribute('role', 'radio');
          chip.setAttribute('aria-checked', amt === selectedModalAddrAmount ? 'true' : 'false');
          chip.setAttribute('tabindex', amt === selectedModalAddrAmount ? '0' : '-1');
          chip.textContent = '$' + amt;
          modalAddrBudgetRow.appendChild(chip);
        });

        if (
          modalCompositeApi &&
          typeof modalCompositeApi.createCompositeController === 'function'
        ) {
          modalAddrBudgetController = modalCompositeApi.createCompositeController({
            container: modalAddrBudgetRow,
            mode: 'radiogroup',
            itemSelector: '.autogifter-addressless-chip',
            stopPropagation: true,
            onSelect: function (chipEl) {
              var chosenAmt = Number(chipEl && chipEl.dataset && chipEl.dataset.amount);
              if (isFinite(chosenAmt) && chosenAmt > 0) {
                selectedModalAddrAmount = chosenAmt;
                syncModalAddressless();
              }
            },
          });
        }

        modalAddrCta.addEventListener('click', function (e) {
          e.stopPropagation();
          var telemetry = getTelemetry();
          if (telemetry && typeof telemetry.logOutboundClick === 'function') {
            try {
              telemetry.logOutboundClick({
                surface: 'ext_modal',
                occasion: celebrationType,
                slot: 'addressless',
                actionType: 'addressless_gift',
                sku: addresslessPartner.id,
              });
            } catch (_) {}
          }
        });

        syncModalAddressless();
        addresslessSection.appendChild(modalAddrBudgetRow);
        addresslessSection.appendChild(modalAddrCta);
      }

      var sortSelect = document.createElement('select');
      sortSelect.id = 'autogifter-sort-select';
      sortSelect.className = 'autogifter-sort-select';
      sortSelect.setAttribute('aria-label', 'Sort gifts');
      [
        { value: 'recommended', label: 'Recommended' },
        { value: 'price_asc', label: 'Price: Low to High' },
        { value: 'price_desc', label: 'Price: High to Low' },
      ].forEach(function (opt) {
        var optionEl = document.createElement('option');
        optionEl.value = opt.value;
        optionEl.textContent = opt.label;
        sortSelect.appendChild(optionEl);
      });
      sortSelect.addEventListener('change', function (e) {
        e.stopPropagation();
        activeSort = sortSelect.value || 'recommended';
        renderCatalog();
      });

      // Budget Filter Chips + Sort Row (compact, inside giftColumn so modal body height stays generous)
      var budgetBar = document.createElement('div');
      budgetBar.className = 'autogifter-budget-bar';

      var budgetLabel = document.createElement('span');
      budgetLabel.className = 'autogifter-budget-label';
      budgetLabel.textContent = 'Budget:';
      budgetBar.appendChild(budgetLabel);

      var budgetChipsWrap = document.createElement('div');
      budgetChipsWrap.className = 'autogifter-budget-chips';
      budgetChipsWrap.setAttribute('role', 'group');
      budgetChipsWrap.setAttribute('aria-label', 'Filter gifts by budget');

      function renderModalBudgetChips() {
        var presets =
          core && typeof core.getActiveBudgetPresets === 'function'
            ? core.getActiveBudgetPresets({
                region: activeRegion,
                activeBudget: activeBudget,
                surface: 'modal',
              })
            : [
                { value: 'all', label: 'All' },
                { value: 'under_90', label: 'Under $90' },
                { value: '90_to_110', label: '$90-$110' },
                { value: '110_plus', label: '$110+' },
              ];
        var existingChips = budgetChipsWrap.querySelectorAll('.autogifter-budget-chip');
        var sameOrder = existingChips.length === presets.length;
        if (sameOrder) {
          for (var ei = 0; ei < presets.length; ei++) {
            if (existingChips[ei].dataset.budget !== presets[ei].value) {
              sameOrder = false;
              break;
            }
          }
        }
        if (sameOrder) {
          for (var si = 0; si < existingChips.length; si++) {
            var isSelected = existingChips[si].dataset.budget === activeBudget;
            existingChips[si].textContent = presets[si].label;
            if (isSelected) {
              existingChips[si].classList.add('active');
              existingChips[si].setAttribute('aria-pressed', 'true');
            } else {
              existingChips[si].classList.remove('active');
              existingChips[si].setAttribute('aria-pressed', 'false');
            }
          }
          return;
        }
        budgetChipsWrap.innerHTML = '';
        presets.forEach(function (preset) {
          var chip = document.createElement('button');
          chip.type = 'button';
          chip.className =
            'autogifter-budget-chip' + (preset.value === activeBudget ? ' active' : '');
          chip.dataset.budget = preset.value;
          chip.setAttribute('aria-pressed', preset.value === activeBudget ? 'true' : 'false');
          chip.textContent = preset.label;
          chip.addEventListener('click', function (e) {
            e.stopPropagation();
            activeBudget = preset.value;
            renderCatalog();
            updateShareLinks();
          });
          budgetChipsWrap.appendChild(chip);
        });
      }
      renderModalBudgetChips();
      budgetBar.appendChild(budgetChipsWrap);
      budgetBar.appendChild(sortSelect);
      giftColumn.appendChild(budgetBar);

      // Destination ZIP & Collapsible Floral Facet Controls
      var floralControls = floralControlsUI.createFloralControlsController({
        core: core,
        recipientName: recipientName,
        shadowRoot: shadowRoot,
        hiddenClass: 'autogifter-panel-hidden',
        classes: {
          zipStrip: 'autogifter-zip-strip',
          zipRow: 'autogifter-zip-row',
          zipLabel: 'autogifter-zip-label',
          zipInput: 'autogifter-zip-input',
          zipSaveBtn: 'autogifter-zip-save-btn',
          zipStatus: 'autogifter-zip-status',
          zipStatusText: 'autogifter-zip-status-text',
          zipFallbackBtn: 'autogifter-zip-fallback-btn',
          facetsWrap: 'autogifter-floral-facets',
          facetsToggle: 'autogifter-floral-facets-toggle',
          facetsBody: 'autogifter-floral-facets-body',
          facetGroup: 'autogifter-facet-group',
          facetGroupLabel: 'autogifter-facet-group-label',
          facetPills: 'autogifter-facet-pills',
          facetPill: 'autogifter-facet-pill',
          facetActions: 'autogifter-facet-actions',
          facetResetBtn: 'autogifter-empty-reset-btn',
        },
        zipInputId: 'autogifter-zip-input',
        facetsBodyId: 'autogifter-modal-facets-body',
        zipPlaceholder: 'US ZIP or Canadian postal (e.g. 10001)',
        zipSaveLabel: 'Save ZIP & Prefs',
        showFacetSaveButton: false,
        facetResetLabel: 'Clear all filters',
        getDeliveryZip: function () {
          return activeDeliveryZip;
        },
        setDeliveryZip: function (nextZip) {
          activeDeliveryZip = nextZip;
          if (greetingProfileUi && typeof greetingProfileUi.setDeliveryZipExternal === 'function') {
            greetingProfileUi.setDeliveryZipExternal(activeDeliveryZip);
          }
        },
        getFloralPrefs: function () {
          return activeFloralPrefs;
        },
        setFloralPrefs: function (nextPrefs) {
          activeFloralPrefs = nextPrefs;
        },
        onFilterChange: function () {
          renderCatalog();
        },
        onSave: function (payload) {
          saveModalProfileNow(payload);
        },
        onReset: function () {
          activeBudget = 'all';
          renderCatalog();
        },
        onFallbackToGiftCards: function () {
          activateTabButton(giftCardsTabBtn, true);
        },
      });
      var zipStrip = floralControls.elements.zipStrip;
      var modalFacetsWrap = floralControls.elements.facetsWrap;
      syncModalFloralControls = floralControls.syncControls;

      // --- PANEL 1: DIGITAL GIFT CARDS ($15-$100) ---
      var giftCardsSection = document.createElement('div');
      giftCardsSection.id = 'autogifter-panel-giftcards';
      giftCardsSection.className = 'autogifter-section autogifter-giftcards-panel';
      giftCardsSection.dataset.panel = 'giftcards';
      giftCardsSection.setAttribute('role', 'tabpanel');
      giftCardsSection.setAttribute('aria-labelledby', 'autogifter-tab-giftcards');

      var tierRow = document.createElement('div');
      tierRow.className = 'autogifter-tier-row';
      var tierLabel = document.createElement('span');
      tierLabel.className = 'autogifter-tier-label';
      tierLabel.textContent = 'Default Amount:';
      tierRow.appendChild(tierLabel);

      var tierBtnsWrap = document.createElement('div');
      tierBtnsWrap.className = 'autogifter-tier-pills';
      tierBtnsWrap.setAttribute('role', 'group');
      tierBtnsWrap.setAttribute('aria-label', 'Gift card budget');
      standardAmounts.forEach(function (amt) {
        var pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'autogifter-tier-pill' + (amt === selectedAmount ? ' active' : '');
        pill.dataset.amount = String(amt);
        pill.setAttribute('aria-pressed', amt === selectedAmount ? 'true' : 'false');
        pill.textContent = '$' + amt;
        pill.addEventListener('click', function (e) {
          e.stopPropagation();
          selectedAmount = amt;
          cardAmounts = {};
          renderCatalog();
          updateShareLinks();
        });
        tierBtnsWrap.appendChild(pill);
      });
      tierRow.appendChild(tierBtnsWrap);
      giftCardsSection.appendChild(tierRow);

      var partnersList = document.createElement('div');
      partnersList.className = 'autogifter-partners-list';
      giftCardsSection.appendChild(partnersList);

      // --- PANEL 2: FLORISTONE BOUQUETS & BALLOONS ($79.95+) ---
      var bouquetSection = document.createElement('div');
      bouquetSection.id = 'autogifter-panel-flowers';
      bouquetSection.className = 'autogifter-section autogifter-flowers-panel';
      bouquetSection.dataset.panel = 'flowers';
      bouquetSection.setAttribute('role', 'tabpanel');
      bouquetSection.setAttribute('aria-labelledby', 'autogifter-tab-flowers');

      bouquetSection.appendChild(deliveryPolicyBanner);

      var FLORAL_PLACEHOLDER_SVG =
        'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">' +
            '<rect width="96" height="96" rx="10" fill="#fff1f2"/>' +
            '<g transform="translate(48 48)" fill="#e11d48">' +
            '<circle cx="0" cy="-14" r="10" opacity="0.85"/>' +
            '<circle cx="13.3" cy="-4.3" r="10" opacity="0.85"/>' +
            '<circle cx="8.2" cy="11.3" r="10" opacity="0.85"/>' +
            '<circle cx="-8.2" cy="11.3" r="10" opacity="0.85"/>' +
            '<circle cx="-13.3" cy="-4.3" r="10" opacity="0.85"/>' +
            '<circle cx="0" cy="0" r="7" fill="#ffe4e6"/>' +
            '</g>' +
            '</svg>'
        );

      var currentFlowerItems = bestsellers.slice();

      function buildBouquetOrderUrl(item, index) {
        var slot = 'slot' + (index + 1);
        var zipCheck = floralControlsUI.validateDeliveryZip(activeDeliveryZip, core);
        var validZip = zipCheck.isSupported ? zipCheck.normalized : undefined;
        var cartOccasion = occasionCategory || celebrationType;
        var rawOrderUrl =
          core && typeof core.getFloristOneCartUrl === 'function'
            ? core.getFloristOneCartUrl(item.id, {
                affiliateId: affiliateId,
                surface: 'ext_modal',
                occasion: cartOccasion,
                slot: slot,
                deliveryDate: deliveryDateForUrls,
                now: baseModalNowDate || undefined,
                region: activeRegion,
                deliveryZip: validZip,
              })
            : core && typeof core.buildGiftUrl === 'function'
              ? core.buildGiftUrl(
                  item.id,
                  undefined,
                  'ext_modal__' + cartOccasion + '__' + slot,
                  undefined,
                  affiliateId,
                  undefined,
                  deliveryDateForUrls || validZip
                    ? {
                        deliveryDate: deliveryDateForUrls,
                        deliveryZip: validZip,
                        now: baseModalNowDate || undefined,
                        region: activeRegion,
                      }
                    : undefined
                )
              : item.cartUrl || '';
        return normalizeHttpsUrl(rawOrderUrl || item.cartUrl || '');
      }

      // Featured Selected Bouquet Hero Card
      var heroCard = document.createElement('div');
      heroCard.className = 'autogifter-bouquet-hero';

      var heroImgWrap = document.createElement('div');
      heroImgWrap.className = 'autogifter-bouquet-hero-img-wrap';
      var heroThumb = document.createElement('img');
      heroThumb.className = 'autogifter-bouquet-hero-thumb';
      heroThumb.loading = 'lazy';
      heroThumb.decoding = 'async';
      heroThumb.width = 96;
      heroThumb.height = 96;
      heroImgWrap.appendChild(heroThumb);

      var heroInfo = document.createElement('div');
      heroInfo.className = 'autogifter-bouquet-hero-info';

      var heroHead = document.createElement('div');
      heroHead.className = 'autogifter-bouquet-hero-head';
      var heroName = document.createElement('h4');
      heroName.className = 'autogifter-bouquet-hero-name';
      var heroPrice = document.createElement('span');
      heroPrice.className = 'autogifter-bouquet-hero-price autogifter-bouquet-price';
      heroHead.appendChild(heroName);
      heroHead.appendChild(heroPrice);

      var heroDesc = document.createElement('p');
      heroDesc.className = 'autogifter-bouquet-hero-desc';

      var heroActionRow = document.createElement('div');
      heroActionRow.className = 'autogifter-bouquet-action-row';
      var heroOrderLink = document.createElement('a');
      heroOrderLink.className = 'autogifter-btn-order';
      heroOrderLink.target = '_blank';
      heroOrderLink.rel = 'noopener noreferrer';
      heroOrderLink.textContent = '🛒 Order on FloristOne';
      heroOrderLink.addEventListener('click', function (e) {
        e.stopPropagation();
        var activeItem = selectedItem || currentFlowerItems[0] || bestsellers[0];
        if (!activeItem) return;
        var activeIdx = currentFlowerItems.indexOf(activeItem);
        var slot = 'slot' + (activeIdx >= 0 ? activeIdx + 1 : 1);
        var telemetry = getTelemetry();
        if (telemetry && typeof telemetry.logOutboundClick === 'function') {
          try {
            telemetry.logOutboundClick({
              surface: 'ext_modal',
              occasion: celebrationType,
              slot: slot,
              actionType: 'order',
              sku: activeItem.id,
            });
          } catch (_) {}
        }
        showQuickLogPrompt(activeItem && activeItem.name ? activeItem.name : 'FloristOne bouquet');
      });
      heroActionRow.appendChild(heroOrderLink);

      heroInfo.appendChild(heroHead);
      heroInfo.appendChild(heroDesc);
      heroInfo.appendChild(heroActionRow);
      heroCard.appendChild(heroImgWrap);
      heroCard.appendChild(heroInfo);

      bouquetSection.appendChild(heroCard);
      if (bouquetCheckoutCopyBar) {
        bouquetSection.appendChild(bouquetCheckoutCopyBar.element);
      }

      // Compact Bouquet Selector Strip
      var bouquetsContainer = document.createElement('div');
      bouquetsContainer.className = 'autogifter-bouquet-strip autogifter-bouquets-list';

      function updateHeroCard(item, index) {
        if (!item) return;
        heroCard.dataset.itemId = item.id;
        var imgSrc = item.thumbnailImage || item.detailImage || FLORAL_PLACEHOLDER_SVG;
        heroThumb.src = imgSrc;
        heroThumb.setAttribute('src', imgSrc);
        heroThumb.alt = item.name || 'Bouquet';
        heroThumb.onerror = function () {
          heroThumb.onerror = null;
          heroThumb.src = FLORAL_PLACEHOLDER_SVG;
          heroThumb.setAttribute('src', FLORAL_PLACEHOLDER_SVG);
        };
        heroName.textContent = item.name || '';
        heroPrice.textContent =
          typeof item.price === 'number' && isFinite(item.price) ? '$' + item.price.toFixed(2) : '';
        heroDesc.textContent = item.description || '';
        var orderUrl = buildBouquetOrderUrl(item, index);
        heroOrderLink.href = orderUrl;
        heroOrderLink.setAttribute('href', orderUrl);
        var orderAriaLabel =
          core && typeof core.formatFloristOneOrderLabel === 'function'
            ? core.formatFloristOneOrderLabel(item)
            : formatFloristOneOrderLabelFallback(item);
        heroOrderLink.setAttribute('aria-label', orderAriaLabel);
      }

      function selectBouquet(item) {
        selectedPartner = null;
        if (selectedItemId === item.id) {
          selectedItemId = null;
          selectedItem = null;
        } else {
          selectedItemId = item.id;
          selectedItem = item;
        }
        updateBouquetSelection();
      }

      function renderBouquetItems(flowerItems) {
        currentFlowerItems = flowerItems ? flowerItems.slice() : [];
        bouquetsContainer.innerHTML = '';
        if (currentFlowerItems.length === 0) {
          heroCard.classList.add('autogifter-panel-hidden');
          heroOrderLink.removeAttribute('href');
          var emptyDiv = document.createElement('div');
          emptyDiv.className = 'autogifter-empty-state';
          var hasFacets = floralControlsUI.countActiveFloralFacets(activeFloralPrefs, core) > 0;
          emptyDiv.textContent = hasFacets
            ? 'No flower bouquets match your active filters. '
            : 'No flower bouquets match this budget filter (bouquets start at $79.95). ';
          var resetBtn = document.createElement('button');
          resetBtn.type = 'button';
          resetBtn.className = 'autogifter-empty-reset-btn';
          resetBtn.textContent = hasFacets ? 'Clear all filters' : 'Show All Budgets';
          resetBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            activeBudget = 'all';
            activeFloralPrefs = floralControlsUI.sanitizeFloralPrefs(null, core);
            renderCatalog();
            var a11y = getA11yHelpers();
            if (a11y && typeof a11y.restoreFocusAfterRender === 'function') {
              a11y.restoreFocusAfterRender({
                rootNode: shadowRoot,
                candidates: [
                  floralControls.elements.facetsToggle,
                  '.autogifter-budget-chip.active',
                  '.autogifter-hero-cta',
                ],
                fallback: closeBtn,
              });
            }
          });
          emptyDiv.appendChild(resetBtn);
          bouquetsContainer.appendChild(emptyDiv);
          return;
        }

        heroCard.classList.remove('autogifter-panel-hidden');
        var heroIdx = 0;
        var heroItem = currentFlowerItems[0];
        if (selectedItemId) {
          for (var hi = 0; hi < currentFlowerItems.length; hi++) {
            if (currentFlowerItems[hi].id === selectedItemId) {
              heroIdx = hi;
              heroItem = currentFlowerItems[hi];
              break;
            }
          }
        }
        updateHeroCard(heroItem, heroIdx);

        currentFlowerItems.forEach(function (item) {
          var isSelected = item.id === selectedItemId;
          var itemCard = document.createElement('div');
          itemCard.className = 'autogifter-bouquet-card' + (isSelected ? ' active' : '');
          itemCard.dataset.itemId = item.id;

          var toggleBtn = document.createElement('button');
          toggleBtn.type = 'button';
          toggleBtn.className = 'autogifter-bouquet-toggle';
          toggleBtn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');

          var imgWrap = document.createElement('div');
          imgWrap.className = 'autogifter-bouquet-img-wrap';
          var thumb = document.createElement('img');
          thumb.className = 'autogifter-bouquet-thumb';
          thumb.src = item.thumbnailImage || item.detailImage || FLORAL_PLACEHOLDER_SVG;
          thumb.alt = item.name;
          thumb.loading = 'lazy';
          thumb.decoding = 'async';
          thumb.width = 96;
          thumb.height = 96;
          thumb.onerror = function () {
            thumb.onerror = null;
            thumb.src = FLORAL_PLACEHOLDER_SVG;
            thumb.setAttribute('src', FLORAL_PLACEHOLDER_SVG);
          };
          imgWrap.appendChild(thumb);

          var tileMeta = document.createElement('div');
          tileMeta.className = 'autogifter-bouquet-tile-meta';

          var nameSpan = document.createElement('span');
          nameSpan.className = 'autogifter-bouquet-name';
          nameSpan.textContent = item.name;

          var priceSpan = document.createElement('span');
          priceSpan.className = 'autogifter-bouquet-tile-price';
          priceSpan.textContent =
            typeof item.price === 'number' && isFinite(item.price)
              ? '$' + item.price.toFixed(2)
              : '';

          tileMeta.appendChild(nameSpan);
          tileMeta.appendChild(priceSpan);
          var tileAttrs = [];
          if (item.vaseIncluded) tileAttrs.push('Vase');
          if (item.petSafe) tileAttrs.push('Pet-Safe');
          if (item.floralCategory && item.floralCategory !== 'bouquet') {
            tileAttrs.push(
              item.floralCategory.charAt(0).toUpperCase() + item.floralCategory.slice(1)
            );
          }
          if (tileAttrs.length > 0) {
            var attrsWrap = document.createElement('div');
            attrsWrap.className = 'autogifter-bouquet-attr-tags';
            tileAttrs.forEach(function (tagTxt) {
              var tagEl = document.createElement('span');
              tagEl.className = 'autogifter-bouquet-attr-tag';
              tagEl.textContent = tagTxt;
              attrsWrap.appendChild(tagEl);
            });
            tileMeta.appendChild(attrsWrap);
          }
          toggleBtn.appendChild(imgWrap);
          toggleBtn.appendChild(tileMeta);

          toggleBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            selectBouquet(item);
          });

          itemCard.appendChild(toggleBtn);
          itemCard.addEventListener('click', function () {
            selectBouquet(item);
          });

          bouquetsContainer.appendChild(itemCard);
        });
      }

      bouquetSection.appendChild(zipStrip);
      bouquetSection.appendChild(modalFacetsWrap);
      bouquetSection.appendChild(bouquetsContainer);
      giftColumn.appendChild(allGiftsPanel);
      giftColumn.appendChild(bouquetSection);
      giftColumn.appendChild(giftCardsSection);
      if (addresslessSection) {
        giftColumn.appendChild(addresslessSection);
      }

      function updateBouquetSelection() {
        var cards = bouquetsContainer.querySelectorAll('.autogifter-bouquet-card');
        for (var i = 0; i < cards.length; i++) {
          var isActive = Boolean(selectedItemId && cards[i].dataset.itemId === selectedItemId);
          if (isActive) {
            cards[i].classList.add('active');
          } else {
            cards[i].classList.remove('active');
          }
          var toggle = cards[i].querySelector('.autogifter-bouquet-toggle');
          if (toggle) {
            toggle.setAttribute('aria-pressed', isActive ? 'true' : 'false');
          }
        }
        if (selectedItem) {
          var activeIdx = currentFlowerItems.indexOf(selectedItem);
          updateHeroCard(selectedItem, activeIdx >= 0 ? activeIdx : 0);
        }
        updateShareLinks();
      }

      var lastFlowerCount = bestsellers.length;
      var lastGiftCardCount = 0;

      var modalTabsController = null;

      function updateTabVisibility() {
        var allSelected = activeTab === 'all';
        var gcSelected = activeTab === 'giftcards';
        var flSelected = activeTab === 'flowers';
        var addrSelected = activeTab === 'addressless' && Boolean(addresslessSection);

        var activeTabEl = addrSelected
          ? addresslessTabBtn
          : gcSelected
            ? giftCardsTabBtn
            : flSelected
              ? flowersTabBtn
              : allTabBtn;

        if (modalTabsController) {
          modalTabsController.sync(activeTabEl);
        } else {
          var tabEntries = [
            { btn: allTabBtn, active: allSelected },
            { btn: giftCardsTabBtn, active: gcSelected },
            { btn: flowersTabBtn, active: flSelected },
          ];
          if (addresslessTabBtn) {
            tabEntries.push({ btn: addresslessTabBtn, active: addrSelected });
          }
          tabEntries.forEach(function (entry) {
            if (entry.active) {
              entry.btn.classList.add('active');
              entry.btn.setAttribute('aria-selected', 'true');
              entry.btn.setAttribute('tabindex', '0');
            } else {
              entry.btn.classList.remove('active');
              entry.btn.setAttribute('aria-selected', 'false');
              entry.btn.setAttribute('tabindex', '-1');
            }
          });
        }

        // Show/hide panels based on activeTab and budget matches
        if (addrSelected) {
          if (addresslessSection) addresslessSection.classList.remove('autogifter-panel-hidden');
          bouquetSection.classList.add('autogifter-panel-hidden');
          giftCardsSection.classList.add('autogifter-panel-hidden');
          tierRow.classList.add('autogifter-panel-hidden');
        } else if (allSelected) {
          if (addresslessSection) addresslessSection.classList.add('autogifter-panel-hidden');
          if (
            lastFlowerCount > 0 ||
            floralControlsUI.countActiveFloralFacets(activeFloralPrefs, core) > 0
          ) {
            bouquetSection.classList.remove('autogifter-panel-hidden');
          } else {
            bouquetSection.classList.add('autogifter-panel-hidden');
          }
          if (lastGiftCardCount > 0) {
            giftCardsSection.classList.remove('autogifter-panel-hidden');
          } else {
            giftCardsSection.classList.add('autogifter-panel-hidden');
          }
          tierRow.classList.add('autogifter-panel-hidden');
          // Order sections by sort preference using CSS flex order (no DOM reparenting)
          if (activeSort === 'price_asc') {
            giftColumn.classList.add('autogifter-sort-price-asc');
          } else {
            giftColumn.classList.remove('autogifter-sort-price-asc');
          }
        } else if (gcSelected) {
          if (addresslessSection) addresslessSection.classList.add('autogifter-panel-hidden');
          giftCardsSection.classList.remove('autogifter-panel-hidden');
          bouquetSection.classList.add('autogifter-panel-hidden');
          tierRow.classList.remove('autogifter-panel-hidden');
        } else {
          if (addresslessSection) addresslessSection.classList.add('autogifter-panel-hidden');
          bouquetSection.classList.remove('autogifter-panel-hidden');
          giftCardsSection.classList.add('autogifter-panel-hidden');
          tierRow.classList.add('autogifter-panel-hidden');
        }
      }

      var digitalFallbackWrap = document.createElement('div');
      digitalFallbackWrap.className = 'autogifter-digital-fallback-wrap';
      var digitalFallbackBtn = document.createElement('button');
      digitalFallbackBtn.type = 'button';
      digitalFallbackBtn.className = 'autogifter-digital-fallback-link';
      digitalFallbackBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        activateTabButton(giftCardsTabBtn, true);
      });
      digitalFallbackWrap.appendChild(digitalFallbackBtn);

      function renderCatalog() {
        var surfaceInfo =
          core && typeof core.getPartnersForSurface === 'function'
            ? core.getPartnersForSurface({ region: activeRegion })
            : { isNorthAmerica: true, digitalGiftCards: [], floralNotice: 'US & Canada delivery' };
        var baseDeliveryPolicy = getModalDeliveryPolicy(eventDateParam);
        var deliveryPolicy = selectedDeliveryDate
          ? getModalDeliveryPolicy(selectedDeliveryDate)
          : baseDeliveryPolicy;
        var bannerPolicy =
          baseDeliveryPolicy &&
          baseDeliveryPolicy.isBlockedDate &&
          deliveryPolicy &&
          !deliveryPolicy.isBlockedDate
            ? baseDeliveryPolicy
            : deliveryPolicy;

        // Update delivery policy strip
        scopePolicyText.textContent = deliveryPolicy.scopeAndFeeNotice;
        cutoffPolicyText.textContent =
          bannerPolicy && bannerPolicy.cutoffNotice
            ? bannerPolicy.cutoffNotice
            : deliveryPolicy.cutoffNotice;
        scopeDot.className =
          'autogifter-policy-dot ' + (deliveryPolicy.isNorthAmerica ? 'scope' : 'warning');
        var isModalCutoffWarning = Boolean(
          (deliveryPolicy &&
            (deliveryPolicy.isPastCutoff ||
              deliveryPolicy.isBlockedDate ||
              deliveryPolicy.cutoffStatus === 'scheduled_sunday' ||
              deliveryPolicy.cutoffStatus === 'scheduled_holiday')) ||
          (bannerPolicy && bannerPolicy.isBlockedDate)
        );
        cutoffDot.className =
          'autogifter-policy-dot ' + (isModalCutoffWarning ? 'warning' : 'cutoff');
        var isModalBannerWarning = Boolean(
          (deliveryPolicy && deliveryPolicy.recommendDigitalGiftCard) ||
          (deliveryPolicy && deliveryPolicy.isBlockedDate) ||
          (baseDeliveryPolicy && baseDeliveryPolicy.isBlockedDate)
        );
        deliveryPolicyBanner.className =
          'autogifter-delivery-policy-banner' + (isModalBannerWarning ? ' warning' : '');
        deliveryPolicyBanner.dataset.cutoffStatus =
          (bannerPolicy && bannerPolicy.cutoffStatus) ||
          (deliveryPolicy && deliveryPolicy.cutoffStatus) ||
          'unknown';
        deliveryPolicyBanner.dataset.deliveryDate = selectedDeliveryDate || '';

        // Update inline delivery date input, shift chips, and live countdown
        if (deliveryPolicy.isNorthAmerica) {
          modalDeliveryControls.classList.remove('autogifter-panel-hidden');
          modalDeliveryDateInput.value = selectedDeliveryDate || '';
          var minNow = baseModalNowDate || new Date();
          if (core && typeof core.formatDeliveryDateIso === 'function') {
            modalDeliveryDateInput.min = core.formatDeliveryDateIso(minNow);
          }

          modalShiftChipsWrap.innerHTML = '';
          var modalAlternatives =
            deliveryPolicy &&
            Array.isArray(deliveryPolicy.alternativeDates) &&
            deliveryPolicy.alternativeDates.length > 0
              ? deliveryPolicy.alternativeDates
              : baseDeliveryPolicy &&
                  Array.isArray(baseDeliveryPolicy.alternativeDates) &&
                  baseDeliveryPolicy.alternativeDates.length > 0
                ? baseDeliveryPolicy.alternativeDates
                : [];
          if (modalAlternatives.length > 0) {
            modalShiftChipsWrap.classList.remove('autogifter-panel-hidden');
            modalAlternatives.forEach(function (alt) {
              if (!alt || !alt.date) return;
              var chip = document.createElement('button');
              chip.type = 'button';
              var isSelected = selectedDeliveryDate === alt.date;
              chip.className = 'autogifter-delivery-shift-chip' + (isSelected ? ' active' : '');
              chip.dataset.deliveryDate = alt.date;
              chip.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
              var visibleChipText =
                alt.kind === 'next_available'
                  ? 'Next available'
                  : alt.label || alt.shortLabel || alt.date;
              chip.setAttribute(
                'aria-label',
                alt.kind === 'next_available'
                  ? 'Next available (' + (alt.label || alt.date) + ')'
                  : 'Shift delivery date to ' + visibleChipText
              );
              chip.textContent = visibleChipText;
              chip.addEventListener('click', function (e) {
                if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
                applyModalDeliveryDate(alt.date);
              });
              modalShiftChipsWrap.appendChild(chip);
            });
          } else {
            modalShiftChipsWrap.classList.add('autogifter-panel-hidden');
          }
        } else {
          modalDeliveryControls.classList.add('autogifter-panel-hidden');
        }

        if (deliveryPolicy && deliveryPolicy.cutoffCountdownLabel) {
          modalCountdownLine.textContent = deliveryPolicy.cutoffCountdownLabel;
          modalCountdownLine.classList.remove('autogifter-panel-hidden');
        } else {
          modalCountdownLine.textContent = '';
          modalCountdownLine.classList.add('autogifter-panel-hidden');
        }

        if (deliveryPolicy && deliveryPolicy.cutoffStatus === 'same_day_open') {
          if (modalCountdownTimerId === null) {
            modalCountdownTimerId = setInterval(function () {
              var tickNow = getModalPolicyNow();
              var refreshed = getModalDeliveryPolicy(
                selectedDeliveryDate || eventDateParam,
                tickNow
              );
              if (refreshed && refreshed.cutoffCountdownLabel) {
                modalCountdownLine.textContent = refreshed.cutoffCountdownLabel;
                modalCountdownLine.classList.remove('autogifter-panel-hidden');
              }
              if (!refreshed || refreshed.cutoffStatus !== 'same_day_open') {
                stopModalCountdownTimer();
                if (
                  refreshed &&
                  refreshed.isBlockedDate &&
                  refreshed.suggestedDeliveryDate &&
                  refreshed.suggestedDeliveryDate !== selectedDeliveryDate
                ) {
                  selectedDeliveryDate = refreshed.suggestedDeliveryDate;
                  deliveryDateForUrls = selectedDeliveryDate;
                }
                baseModalNowDate = tickNow;
                modalEvaluatedAtMs = Date.now();
                renderCatalog();
              }
            }, 60000);
            if (modalCountdownTimerId && typeof modalCountdownTimerId.unref === 'function') {
              modalCountdownTimerId.unref();
            }
          }
        } else {
          stopModalCountdownTimer();
        }

        // Query unified catalog for flowers and gift cards
        var isNorthAmerica = Boolean(surfaceInfo && surfaceInfo.isNorthAmerica);
        var zipCheck = floralControls.updateZipStatus();
        var validZip = zipCheck.isSupported ? zipCheck.normalized : undefined;
        var flowerItems = [];
        var giftCardItems = [];
        if (isNorthAmerica) {
          var hasModalFloralOrBudgetFilter =
            activeBudget !== 'all' ||
            activeSort !== 'recommended' ||
            Boolean(
              activeFloralPrefs.floralCategory ||
              activeFloralPrefs.colors.length > 0 ||
              activeFloralPrefs.stemTypes.length > 0 ||
              activeFloralPrefs.vaseIncluded ||
              activeFloralPrefs.petSafe
            );
          if (
            hasModalFloralOrBudgetFilter &&
            core &&
            typeof core.queryUnifiedCatalog === 'function'
          ) {
            flowerItems = core.queryUnifiedCatalog({
              occasion: occasionCategory,
              category: 'flowers',
              budget: activeBudget,
              sort: activeSort,
              region: activeRegion,
              surface: 'ext_modal',
              affiliateId: affiliateId,
              deliveryDate: deliveryDateForUrls,
              now: baseModalNowDate || undefined,
              deliveryZip: validZip,
              floralCategory: activeFloralPrefs.floralCategory,
              colors: activeFloralPrefs.colors,
              stemTypes: activeFloralPrefs.stemTypes,
              vaseIncluded: activeFloralPrefs.vaseIncluded,
              petSafe: activeFloralPrefs.petSafe,
              flowerLimit: 5,
            });
          } else if (bestsellers && bestsellers.length > 0) {
            flowerItems = bestsellers.slice();
          } else if (core && typeof core.queryUnifiedCatalog === 'function') {
            flowerItems = core.queryUnifiedCatalog({
              occasion: occasionCategory,
              category: 'flowers',
              budget: activeBudget,
              sort: activeSort,
              region: activeRegion,
              surface: 'ext_modal',
              affiliateId: affiliateId,
              deliveryDate: deliveryDateForUrls,
              now: baseModalNowDate || undefined,
              deliveryZip: validZip,
              flowerLimit: 5,
            });
          } else {
            flowerItems = [];
          }
          var modalFacetCounts =
            flowerItems && flowerItems.facetCounts
              ? flowerItems.facetCounts
              : core && typeof core.getCatalogFacetCounts === 'function'
                ? core.getCatalogFacetCounts(
                    core.getBestsellers ? core.getBestsellers(occasionCategory, 100) : []
                  )
                : null;
          zipStrip.classList.remove('autogifter-panel-hidden');
          modalFacetsWrap.classList.remove('autogifter-panel-hidden');
          floralControls.updateFacetsToggleLabel();
          floralControls.renderFacetControls(modalFacetCounts);
        } else {
          zipStrip.classList.add('autogifter-panel-hidden');
          modalFacetsWrap.classList.add('autogifter-panel-hidden');
        }
        if (core && typeof core.queryUnifiedCatalog === 'function') {
          giftCardItems = core.queryUnifiedCatalog({
            occasion: occasionCategory,
            category: 'gift_card',
            budget: activeBudget,
            sort: activeSort,
            region: activeRegion,
            surface: 'ext_modal',
            recipientName: recipientName,
            amount: selectedAmount,
          });
        } else {
          giftCardItems = (surfaceInfo.digitalGiftCards || []).map(function (p) {
            return {
              id: p.id,
              partnerId: p.id,
              type: 'gift_card',
              name: p.name,
              subtitle: p.tagline || 'Digital Gift Card',
              logoEmoji: p.logoEmoji || '🎁',
              primaryColor: p.primaryColor || '#E11D48',
              matchingAmounts: standardAmounts,
              defaultAmount: selectedAmount,
              isGlobal: Boolean(p.isGlobal),
              regionLabel: p.regionLabel || 'US & Canada',
              isVerifiedAffiliate: true,
            };
          });
        }

        lastFlowerCount = flowerItems.length;
        lastGiftCardCount = giftCardItems.length;

        // Update secondary digital gift card in-UI tab switch button (Flowers panel only)
        digitalFallbackBtn.textContent = deliveryPolicy.digitalFallbackCta;
        if (giftCardItems.length > 0) {
          if (!digitalFallbackWrap.parentNode) {
            bouquetSection.appendChild(digitalFallbackWrap);
          }
        } else if (digitalFallbackWrap.parentNode) {
          digitalFallbackWrap.parentNode.removeChild(digitalFallbackWrap);
        }

        // Update region pills & FloristOne footer visibility
        if (surfaceInfo.isNorthAmerica) {
          usRegionBtn.classList.add('active');
          intlRegionBtn.classList.remove('active');
          usRegionBtn.setAttribute('aria-pressed', 'true');
          intlRegionBtn.setAttribute('aria-pressed', 'false');
        } else {
          intlRegionBtn.classList.add('active');
          usRegionBtn.classList.remove('active');
          intlRegionBtn.setAttribute('aria-pressed', 'true');
          usRegionBtn.setAttribute('aria-pressed', 'false');
        }
        if (browseLink) {
          if (isNorthAmerica) {
            browseLink.href = browseUrl;
            browseLink.setAttribute('href', browseUrl);
            browseLink.classList.remove('autogifter-panel-hidden');
            browseLink.hidden = false;
          } else {
            browseLink.removeAttribute('href');
            browseLink.classList.add('autogifter-panel-hidden');
            browseLink.hidden = true;
          }
        }
        if (disclosureNote) {
          if (isNorthAmerica) {
            disclosureNote.classList.remove('autogifter-panel-hidden');
            disclosureNote.hidden = false;
          } else {
            disclosureNote.classList.add('autogifter-panel-hidden');
            disclosureNote.hidden = true;
          }
        }
        if (flowersTabBtn) {
          if (isNorthAmerica) {
            flowersTabBtn.classList.remove('autogifter-panel-hidden');
            flowersTabBtn.disabled = false;
          } else {
            flowersTabBtn.classList.add('autogifter-panel-hidden');
            flowersTabBtn.disabled = true;
          }
        }

        // Update budget filter chips visibility & active state based on active partner tiers
        var modalBudgetTiers =
          core && typeof core.getAvailableBudgetTiers === 'function'
            ? core.getAvailableBudgetTiers({ region: activeRegion })
            : null;
        var hideModalBudgetBar = Boolean(
          modalBudgetTiers &&
          !isNorthAmerica &&
          !modalBudgetTiers.hasAnyGift &&
          activeBudget === 'all'
        );
        if (hideModalBudgetBar) {
          budgetBar.classList.add('autogifter-panel-hidden');
          budgetBar.hidden = true;
        } else {
          budgetBar.classList.remove('autogifter-panel-hidden');
          budgetBar.hidden = false;
        }
        renderModalBudgetChips();

        // Update tier pills active state
        var pills = tierBtnsWrap.querySelectorAll('.autogifter-tier-pill');
        for (var p = 0; p < pills.length; p++) {
          var isSelectedTier = Number(pills[p].dataset.amount) === selectedAmount;
          if (isSelectedTier) {
            pills[p].classList.add('active');
            pills[p].setAttribute('aria-pressed', 'true');
          } else {
            pills[p].classList.remove('active');
            pills[p].setAttribute('aria-pressed', 'false');
          }
        }

        // Render bouquets
        renderBouquetItems(flowerItems);

        // Render gift cards with inline denomination pills
        partnersList.innerHTML = '';
        if (!isNorthAmerica) {
          giftCardsTabBtn.classList.remove('autogifter-panel-hidden');
          giftCardsTabBtn.disabled = false;
          if (activeTab === 'flowers' || activeTab === 'all') {
            activeTab =
              giftCardItems.length === 0 && addresslessSection ? 'addressless' : 'giftcards';
          }
        } else {
          var hideGiftCardsTab = giftCardItems.length === 0;
          if (hideGiftCardsTab) {
            giftCardsTabBtn.classList.add('autogifter-panel-hidden');
          } else {
            giftCardsTabBtn.classList.remove('autogifter-panel-hidden');
          }
          giftCardsTabBtn.disabled = hideGiftCardsTab;
          if (hideGiftCardsTab && activeTab === 'giftcards') {
            activeTab = 'all';
          }
        }

        if (!isNorthAmerica && giftCardItems.length === 0) {
          var intlEmptyBox = document.createElement('div');
          intlEmptyBox.className = 'autogifter-intl-empty-state';
          intlEmptyBox.setAttribute('role', 'status');

          var intlEmptyTitle = document.createElement('p');
          intlEmptyTitle.className = 'autogifter-intl-empty-title';
          intlEmptyTitle.textContent = '🌍 Global Digital Gifts';

          var intlEmptyDesc = document.createElement('p');
          intlEmptyDesc.className = 'autogifter-intl-empty-desc';
          intlEmptyDesc.textContent =
            'Available worldwide · US & Canada floral delivery is hidden in International mode.';

          var intlSwitchBtn = document.createElement('button');
          intlSwitchBtn.type = 'button';
          intlSwitchBtn.className = 'autogifter-intl-switch-btn';
          intlSwitchBtn.textContent = 'Sending to US or Canada? Switch to US & Canada';
          intlSwitchBtn.addEventListener('click', function (e) {
            if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
            applyModalRegionChange('US', true);
          });

          intlEmptyBox.appendChild(intlEmptyTitle);
          intlEmptyBox.appendChild(intlEmptyDesc);
          intlEmptyBox.appendChild(intlSwitchBtn);
          partnersList.appendChild(intlEmptyBox);
        }

        giftCardItems.forEach(function (gcItem, partnerIdx) {
          var amounts =
            Array.isArray(gcItem.matchingAmounts) && gcItem.matchingAmounts.length > 0
              ? gcItem.matchingAmounts
              : standardAmounts;
          var currentAmt = cardAmounts[gcItem.id];
          if (!currentAmt || amounts.indexOf(currentAmt) === -1) {
            currentAmt =
              amounts.indexOf(selectedAmount) !== -1
                ? selectedAmount
                : gcItem.defaultAmount && amounts.indexOf(gcItem.defaultAmount) !== -1
                  ? gcItem.defaultAmount
                  : amounts[0];
            cardAmounts[gcItem.id] = currentAmt;
          }

          var isPartnerSelected = Boolean(selectedPartner && selectedPartner.id === gcItem.id);
          var pCard = document.createElement('div');
          pCard.className = 'autogifter-partner-card' + (isPartnerSelected ? ' active' : '');
          pCard.dataset.partnerId = gcItem.partnerId || gcItem.id;
          pCard.dataset.brandId = gcItem.id;

          var headerRow = document.createElement('div');
          headerRow.className = 'autogifter-partner-top-row';

          var iconBadge = document.createElement('span');
          iconBadge.className = 'autogifter-partner-icon';
          iconBadge.setAttribute('aria-hidden', 'true');
          iconBadge.textContent = gcItem.logoEmoji || '🎁';
          headerRow.appendChild(iconBadge);

          var leftCol = document.createElement('div');
          leftCol.className = 'autogifter-partner-info';

          var topLine = document.createElement('div');
          topLine.className = 'autogifter-partner-head';

          var nameSpan = document.createElement('span');
          nameSpan.className = 'autogifter-partner-name';
          nameSpan.textContent = gcItem.name;

          var regionBadge = document.createElement('span');
          regionBadge.className = 'autogifter-partner-region' + (gcItem.isGlobal ? ' global' : '');
          regionBadge.textContent =
            (gcItem.isGlobal ? '🌍 ' : '🇺🇸 ') + (gcItem.regionLabel || 'US & Canada');

          topLine.appendChild(nameSpan);
          topLine.appendChild(regionBadge);
          leftCol.appendChild(topLine);

          var tagP = document.createElement('div');
          tagP.className = 'autogifter-partner-tagline';
          tagP.textContent = gcItem.subtitle || gcItem.description || 'Instant digital delivery';
          leftCol.appendChild(tagP);

          headerRow.appendChild(leftCol);
          pCard.appendChild(headerRow);

          // Inline denomination pills ($15, $25, $50, $100 filtered by budget)
          var denomRow = document.createElement('div');
          denomRow.className = 'autogifter-card-denominations';
          denomRow.setAttribute('role', 'group');
          denomRow.setAttribute('aria-label', gcItem.name + ' amount');

          var ctaLink = document.createElement('a');
          var initialUrl = buildGiftCardHref(gcItem, currentAmt);
          ctaLink.href = initialUrl;
          ctaLink.setAttribute('href', initialUrl);
          ctaLink.target = '_blank';
          ctaLink.rel = 'noopener noreferrer';
          ctaLink.className = 'autogifter-btn-giftcard';
          ctaLink.textContent = 'Send $' + currentAmt + ' Gift Card →';

          amounts.forEach(function (amt) {
            var dPill = document.createElement('button');
            dPill.type = 'button';
            dPill.className = 'autogifter-denom-pill' + (amt === currentAmt ? ' active' : '');
            dPill.dataset.amount = String(amt);
            dPill.setAttribute('aria-pressed', amt === currentAmt ? 'true' : 'false');
            dPill.textContent = '$' + amt;
            dPill.addEventListener('click', function (e) {
              e.stopPropagation();
              cardAmounts[gcItem.id] = amt;
              selectedPartner = gcItem;
              var siblings = denomRow.querySelectorAll('.autogifter-denom-pill');
              for (var s = 0; s < siblings.length; s++) {
                var isMatch = Number(siblings[s].dataset.amount) === amt;
                if (isMatch) {
                  siblings[s].classList.add('active');
                  siblings[s].setAttribute('aria-pressed', 'true');
                } else {
                  siblings[s].classList.remove('active');
                  siblings[s].setAttribute('aria-pressed', 'false');
                }
              }
              var nextUrl = buildGiftCardHref(gcItem, amt);
              ctaLink.href = nextUrl;
              ctaLink.setAttribute('href', nextUrl);
              ctaLink.textContent = 'Send $' + amt + ' Gift Card →';
              updateShareLinks();
            });
            denomRow.appendChild(dPill);
          });

          ctaLink.addEventListener('click', function (e) {
            e.stopPropagation();
            var telemetry = getTelemetry();
            if (telemetry && typeof telemetry.logOutboundClick === 'function') {
              try {
                telemetry.logOutboundClick({
                  surface: 'ext_modal',
                  occasion: celebrationType,
                  slot: 'giftcard_' + (partnerIdx + 1),
                  actionType: 'giftcard',
                  sku: gcItem.partnerId || gcItem.id,
                });
              } catch (_) {}
            }
          });

          pCard.addEventListener('click', function () {
            selectedPartner = gcItem;
            renderCatalog();
            updateShareLinks();
          });

          pCard.appendChild(denomRow);
          pCard.appendChild(ctaLink);
          partnersList.appendChild(pCard);
        });

        updateTabVisibility();
      }

      var tabButtons = [allTabBtn, giftCardsTabBtn, flowersTabBtn];
      // All gift tabpanels (#autogifter-panel-all, #autogifter-panel-giftcards,
      // #autogifter-panel-flowers, and optional #autogifter-panel-addressless) are flat
      // siblings inside giftColumn so no role="tabpanel" nests inside another role="tabpanel".
      var tabPanels = [allGiftsPanel, giftCardsSection, bouquetSection];
      if (addresslessTabBtn) {
        tabButtons.push(addresslessTabBtn);
        tabPanels.push(addresslessSection);
      }

      function activateTabButton(targetBtn, shouldFocus) {
        if (!targetBtn || targetBtn.disabled) return;
        activeTab = targetBtn.dataset.tab || 'all';
        updateTabVisibility();
        updateShareLinks();
        if (shouldFocus && typeof targetBtn.focus === 'function') {
          targetBtn.focus();
        }
      }

      var tabsCompositeApi = getAriaCompositeController();
      if (tabsCompositeApi && typeof tabsCompositeApi.createCompositeController === 'function') {
        modalTabsController = tabsCompositeApi.createCompositeController({
          container: tabsRow,
          mode: 'tablist',
          items: tabButtons,
          panels: tabPanels,
          stopPropagation: true,
          onSelect: function (selectedBtn) {
            if (!selectedBtn || selectedBtn.disabled) return;
            activeTab = selectedBtn.dataset.tab || 'all';
            updateTabVisibility();
            updateShareLinks();
          },
        });
      }

      function applyModalRegionChange(nextRegion, shouldPersist) {
        var normalized = normalizeModalRecipientRegion(nextRegion) || 'US';
        activeRegion = normalized;
        if (activeBudget !== 'all' && core && typeof core.getAvailableBudgetTiers === 'function') {
          var nextRegionTiers = core.getAvailableBudgetTiers({ region: activeRegion });
          if (nextRegionTiers && !nextRegionTiers[activeBudget]) {
            activeBudget = 'all';
          }
        }
        if (shouldPersist) {
          persistRecipientRegion(normalized);
        }
        if (normalized === 'US') {
          if (!selectedItem && bestsellers.length > 0) {
            selectedItem = bestsellers[0];
            selectedItemId = selectedItem.id;
          }
          if (!selectedPartner && activeTab === 'giftcards') {
            activeTab = 'all';
          }
        } else {
          selectedItem = null;
          selectedItemId = '';
          activeTab = 'giftcards';
          quickLogPrompt.classList.add('autogifter-panel-hidden');
        }
        renderGiftStatusBar();
        renderCatalog();
        updateTabVisibility();
        updateShareLinks();
      }

      var modalRegionController = {
        applyExternalRegion: function (nextRegion) {
          var normalized = normalizeModalRecipientRegion(nextRegion);
          if (!normalized || normalized === activeRegion) return;
          applyModalRegionChange(normalized, false);
        },
      };
      activeModalRegionController = modalRegionController;

      usRegionBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        applyModalRegionChange('US', true);
      });

      intlRegionBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        applyModalRegionChange('GLOBAL', true);
      });

      var partnerConfig = getPartnerConfig();
      if (
        partnerConfig &&
        partnerConfig.ready &&
        typeof partnerConfig.ready.then === 'function' &&
        !isPartnerConfigReadySettled(partnerConfig.ready)
      ) {
        var readyPromise = partnerConfig.ready;
        Promise.resolve(readyPromise)
          .catch(function () {})
          .then(function () {
            markPartnerConfigReadySettled(readyPromise);
            if (activeModalRegionController !== modalRegionController) return;
            renderCatalog();
            updateTabVisibility();
            updateShareLinks();
          });
      } else {
        renderCatalog();
        updateTabVisibility();
      }
      if (!explicitRegion) {
        loadConfiguredRecipientRegion();
      }
      if (!params || (params.reminders === undefined && params.remindersMuted === undefined)) {
        loadConfiguredReminders();
      }

      var columnsContainer = document.createElement('div');
      columnsContainer.className = 'autogifter-modal-columns';
      columnsContainer.appendChild(giftColumn);
      columnsContainer.appendChild(greetingSection);

      var modalBody = document.createElement('div');
      modalBody.className = 'autogifter-modal-body';
      modalBody.appendChild(giftStatusBar);
      if (pinnedCheckoutCopyBar) {
        modalBody.appendChild(pinnedCheckoutCopyBar.element);
      }
      modalBody.appendChild(quickLogPrompt);

      // Inline Event Edit / Delete Bar (proxies Calendar writes through background.js)
      var modalEventState = {
        id: eventIdParam,
        calendarId: calendarIdParam,
        rawTitle: params.rawTitle || cleanTitle,
        recipientName: recipientName,
        celebrationType: celebrationType,
        occasionCategory: occasionCategory,
        date: eventDateParam,
        start: params.start || (cachedCelebration && cachedCelebration.start) || null,
        end: params.end || (cachedCelebration && cachedCelebration.end) || null,
        description:
          typeof params.description === 'string'
            ? params.description
            : cachedCelebration && typeof cachedCelebration.description === 'string'
              ? cachedCelebration.description
              : '',
        recurringEventId:
          params.recurringEventId !== undefined
            ? params.recurringEventId
            : (cachedCelebration && cachedCelebration.recurringEventId) || null,
        recurrence: Array.isArray(params.recurrence)
          ? params.recurrence.slice()
          : cachedCelebration && Array.isArray(cachedCelebration.recurrence)
            ? cachedCelebration.recurrence.slice()
            : null,
        isReadOnly:
          typeof params.isReadOnly === 'boolean'
            ? params.isReadOnly
            : Boolean(cachedCelebration && cachedCelebration.isReadOnly),
        hasYearlyLinks:
          params.hasYearlyLinks !== undefined
            ? Boolean(params.hasYearlyLinks)
            : Boolean(cachedCelebration && cachedCelebration.hasYearlyLinks),
        htmlLink:
          params.htmlLink ||
          (cachedCelebration && cachedCelebration.htmlLink) ||
          'https://calendar.google.com/',
      };

      var modalUndoBanner = document.createElement('div');
      modalUndoBanner.className = 'autogifter-modal-undo-banner autogifter-panel-hidden';
      modalUndoBanner.setAttribute('role', 'status');
      modalUndoBanner.setAttribute('aria-live', 'polite');

      var modalEditHost = document.createElement('div');
      modalEditHost.className = 'autogifter-modal-edit-host autogifter-panel-hidden';

      var eventActionsBar = document.createElement('div');
      eventActionsBar.className = 'autogifter-event-actions-bar';

      function showModalUndoBanner(messageText, onUndoClick) {
        modalUndoBanner.innerHTML = '';
        modalUndoBanner.classList.remove('autogifter-panel-hidden');
        var msgSpan = document.createElement('span');
        msgSpan.textContent = messageText;
        var undoActionBtn = document.createElement('button');
        undoActionBtn.type = 'button';
        undoActionBtn.className = 'autogifter-btn-modal-undo';
        undoActionBtn.dataset.action = 'modal-undo-event';
        undoActionBtn.textContent = 'Undo';
        undoActionBtn.setAttribute('aria-label', 'Undo ' + messageText);
        undoActionBtn.addEventListener('click', async function (ev) {
          ev.stopPropagation();
          undoActionBtn.disabled = true;
          undoActionBtn.textContent = 'Undoing...';
          await onUndoClick();
        });
        modalUndoBanner.appendChild(msgSpan);
        modalUndoBanner.appendChild(undoActionBtn);
      }

      function parseModalMonthDay(dateStr) {
        var match = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (match) {
          return { month: parseInt(match[2], 10), day: parseInt(match[3], 10) };
        }
        var nowD = new Date();
        return { month: nowD.getMonth() + 1, day: nowD.getDate() };
      }

      function restoreModalFocus(candidates, fallback) {
        var a11y = getA11yHelpers();
        if (a11y && typeof a11y.restoreFocusAfterRender === 'function') {
          return a11y.restoreFocusAfterRender({
            rootNode: shadowRoot,
            candidates: candidates,
            fallback: fallback !== undefined ? fallback : closeBtn,
          });
        }
        var list = Array.isArray(candidates) ? candidates : [candidates];
        for (var i = 0; i < list.length; i++) {
          var el =
            typeof list[i] === 'string' &&
            shadowRoot &&
            typeof shadowRoot.querySelector === 'function'
              ? shadowRoot.querySelector(list[i])
              : list[i];
          if (el && typeof el.focus === 'function') {
            el.focus();
            return el;
          }
        }
        if (fallback && typeof fallback.focus === 'function') {
          fallback.focus();
          return fallback;
        }
        return null;
      }

      function openModalEditForm(startWithDeleteConfirm, triggerBtn) {
        if (modalEventState.isReadOnly) return;
        modalEditHost.innerHTML = '';
        modalEditHost.classList.remove('autogifter-panel-hidden');

        var form = document.createElement('form');
        form.className = 'autogifter-modal-edit-form';
        form.setAttribute('novalidate', '');
        form.setAttribute('aria-label', 'Edit celebration event');

        var parsedDate = parseModalMonthDay(modalEventState.date);
        var selectedOcc =
          modalEventState.celebrationType === 'anniversary'
            ? 'anniversary'
            : modalEventState.celebrationType === 'birthday'
              ? 'birthday'
              : 'other';
        var initialCleanNotes =
          core && typeof core.cleanExistingNotes === 'function'
            ? core.cleanExistingNotes(modalEventState.description || '')
            : String(modalEventState.description || '').trim();
        var isRecurringModal = Boolean(
          modalEventState.recurringEventId ||
          (Array.isArray(modalEventState.recurrence) && modalEventState.recurrence.length > 0)
        );

        var nameWrap = document.createElement('div');
        nameWrap.className = 'autogifter-modal-edit-field';
        var nameLbl = document.createElement('label');
        nameLbl.className = 'autogifter-modal-edit-label';
        nameLbl.setAttribute('for', 'autogifter-modal-edit-name');
        nameLbl.textContent = 'Recipient Name';
        var nameInp = document.createElement('input');
        nameInp.type = 'text';
        nameInp.id = 'autogifter-modal-edit-name';
        nameInp.className = 'autogifter-modal-edit-input';
        nameInp.maxLength = 120;
        nameInp.value = modalEventState.recipientName || '';
        nameWrap.appendChild(nameLbl);
        nameWrap.appendChild(nameInp);
        form.appendChild(nameWrap);

        var occWrap = document.createElement('div');
        occWrap.className = 'autogifter-modal-edit-field';
        var occLbl = document.createElement('span');
        occLbl.className = 'autogifter-modal-edit-label';
        occLbl.textContent = 'Occasion';
        var occPills = document.createElement('div');
        occPills.className = 'autogifter-modal-occasion-pills';
        occPills.setAttribute('role', 'radiogroup');
        occPills.setAttribute('aria-label', 'Occasion');
        var occDefs = [
          { val: 'birthday', label: 'Birthday' },
          { val: 'anniversary', label: 'Anniversary' },
          { val: 'other', label: 'Other' },
        ];
        var occBtns = [];
        var occController = null;
        function syncModalOcc() {
          var matchedBtn = null;
          occBtns.forEach(function (b) {
            var active = b.dataset.occasion === selectedOcc;
            if (active) matchedBtn = b;
            b.classList.toggle('active', active);
            b.setAttribute('aria-checked', active ? 'true' : 'false');
            b.setAttribute('tabindex', active ? '0' : '-1');
          });
          if (occController) {
            occController.sync(matchedBtn || occBtns[0]);
          }
        }
        occDefs.forEach(function (def) {
          var b = document.createElement('button');
          b.type = 'button';
          b.className = 'autogifter-modal-occasion-pill';
          b.dataset.occasion = def.val;
          b.setAttribute('role', 'radio');
          b.textContent = def.label;
          occBtns.push(b);
          occPills.appendChild(b);
        });
        syncModalOcc();
        var occCompositeApi = getAriaCompositeController();
        if (occCompositeApi && typeof occCompositeApi.createCompositeController === 'function') {
          occController = occCompositeApi.createCompositeController({
            container: occPills,
            mode: 'radiogroup',
            items: occBtns,
            stopPropagation: true,
            onSelect: function (selectedBtn) {
              if (!selectedBtn || !selectedBtn.dataset) return;
              selectedOcc = selectedBtn.dataset.occasion || 'other';
            },
          });
        } else {
          occBtns.forEach(function (b) {
            b.addEventListener('click', function (ev) {
              ev.stopPropagation();
              selectedOcc = b.dataset.occasion || 'other';
              syncModalOcc();
            });
          });
        }
        occWrap.appendChild(occLbl);
        occWrap.appendChild(occPills);
        form.appendChild(occWrap);

        var dateGrid = document.createElement('div');
        dateGrid.className = 'autogifter-modal-edit-date-grid';
        var mWrap = document.createElement('div');
        mWrap.className = 'autogifter-modal-edit-field';
        var mLbl = document.createElement('label');
        mLbl.className = 'autogifter-modal-edit-label';
        mLbl.setAttribute('for', 'autogifter-modal-edit-month');
        mLbl.textContent = 'Month';
        var mSel = document.createElement('select');
        mSel.id = 'autogifter-modal-edit-month';
        mSel.className = 'autogifter-modal-edit-select';
        var monthList = getRuntimeHelpers().MONTH_NAMES;
        for (var mIdx = 1; mIdx <= 12; mIdx++) {
          var mo = document.createElement('option');
          mo.value = String(mIdx);
          mo.textContent = monthList[mIdx - 1];
          if (mIdx === parsedDate.month) mo.selected = true;
          mSel.appendChild(mo);
        }
        mSel.value = String(parsedDate.month);
        mWrap.appendChild(mLbl);
        mWrap.appendChild(mSel);

        var dWrap = document.createElement('div');
        dWrap.className = 'autogifter-modal-edit-field';
        var dLbl = document.createElement('label');
        dLbl.className = 'autogifter-modal-edit-label';
        dLbl.setAttribute('for', 'autogifter-modal-edit-day');
        dLbl.textContent = 'Day';
        var dSel = document.createElement('select');
        dSel.id = 'autogifter-modal-edit-day';
        dSel.className = 'autogifter-modal-edit-select';
        for (var dIdx = 1; dIdx <= 31; dIdx++) {
          var doOpt = document.createElement('option');
          doOpt.value = String(dIdx);
          doOpt.textContent = String(dIdx);
          if (dIdx === parsedDate.day) doOpt.selected = true;
          dSel.appendChild(doOpt);
        }
        dSel.value = String(parsedDate.day);
        dWrap.appendChild(dLbl);
        dWrap.appendChild(dSel);
        dateGrid.appendChild(mWrap);
        dateGrid.appendChild(dWrap);
        form.appendChild(dateGrid);

        var repeatLbl = document.createElement('label');
        repeatLbl.className = 'autogifter-modal-checkbox-row';
        var repeatCb = document.createElement('input');
        repeatCb.type = 'checkbox';
        repeatCb.checked = isRecurringModal;
        var repeatTxt = document.createElement('span');
        repeatTxt.textContent = 'Repeat yearly';
        repeatLbl.appendChild(repeatCb);
        repeatLbl.appendChild(repeatTxt);
        form.appendChild(repeatLbl);

        var notesWrap = document.createElement('div');
        notesWrap.className = 'autogifter-modal-edit-field';
        var notesLbl = document.createElement('label');
        notesLbl.className = 'autogifter-modal-edit-label';
        notesLbl.setAttribute('for', 'autogifter-modal-edit-notes');
        notesLbl.textContent = 'Personal Notes';
        var notesInp = document.createElement('input');
        notesInp.type = 'text';
        notesInp.id = 'autogifter-modal-edit-notes';
        notesInp.className = 'autogifter-modal-edit-input';
        notesInp.value = initialCleanNotes;
        notesWrap.appendChild(notesLbl);
        notesWrap.appendChild(notesInp);
        form.appendChild(notesWrap);

        var errBox = document.createElement('div');
        errBox.id = 'autogifter-modal-edit-error';
        errBox.className = 'autogifter-modal-edit-error autogifter-panel-hidden';
        errBox.setAttribute('role', 'alert');
        form.appendChild(errBox);

        function clearModalEditErrors() {
          var a11y = getA11yHelpers();
          if (a11y && typeof a11y.clearFieldValidationError === 'function') {
            a11y.clearFieldValidationError([nameInp, mSel, dSel], errBox, {
              hiddenClass: 'autogifter-panel-hidden',
            });
          } else {
            nameInp.removeAttribute('aria-invalid');
            nameInp.removeAttribute('aria-describedby');
            mSel.removeAttribute('aria-invalid');
            mSel.removeAttribute('aria-describedby');
            dSel.removeAttribute('aria-invalid');
            dSel.removeAttribute('aria-describedby');
            errBox.textContent = '';
            errBox.classList.add('autogifter-panel-hidden');
          }
        }

        function setModalEditError(fieldEl, message) {
          var a11y = getA11yHelpers();
          if (a11y && typeof a11y.setFieldValidationError === 'function') {
            a11y.setFieldValidationError(fieldEl, errBox, message, {
              errorId: 'autogifter-modal-edit-error',
              hiddenClass: 'autogifter-panel-hidden',
            });
          } else {
            errBox.textContent = message;
            errBox.classList.remove('autogifter-panel-hidden');
            if (fieldEl && typeof fieldEl.setAttribute === 'function') {
              fieldEl.setAttribute('aria-invalid', 'true');
              fieldEl.setAttribute('aria-describedby', errBox.id);
            }
            if (fieldEl && typeof fieldEl.focus === 'function') {
              fieldEl.focus();
            }
          }
        }

        nameInp.addEventListener('input', clearModalEditErrors);
        mSel.addEventListener('change', clearModalEditErrors);
        dSel.addEventListener('change', clearModalEditErrors);

        var btnRow = document.createElement('div');
        btnRow.className = 'autogifter-modal-edit-actions';
        var leftGroup = document.createElement('div');
        leftGroup.className = 'autogifter-event-actions-group';

        var saveEditBtn = document.createElement('button');
        saveEditBtn.type = 'submit';
        saveEditBtn.className = 'autogifter-btn-modal-save';
        saveEditBtn.dataset.action = 'modal-save-edit';
        saveEditBtn.textContent = 'Save Changes';

        var cancelEditBtn = document.createElement('button');
        cancelEditBtn.type = 'button';
        cancelEditBtn.className = 'autogifter-btn-modal-cancel';
        cancelEditBtn.dataset.action = 'modal-cancel-edit';
        cancelEditBtn.textContent = 'Cancel';
        cancelEditBtn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          modalEditHost.classList.add('autogifter-panel-hidden');
          modalEditHost.innerHTML = '';
          restoreModalFocus([triggerBtn, '.autogifter-btn-modal-edit'], closeBtn);
        });

        leftGroup.appendChild(saveEditBtn);
        leftGroup.appendChild(cancelEditBtn);
        btnRow.appendChild(leftGroup);

        var delTriggerBtn = document.createElement('button');
        delTriggerBtn.type = 'button';
        delTriggerBtn.className = 'autogifter-btn-modal-delete';
        delTriggerBtn.dataset.action = 'modal-delete-event';
        delTriggerBtn.textContent = 'Delete Event';
        delTriggerBtn.setAttribute(
          'aria-label',
          formatLabelInName('Delete Event', modalEventState.rawTitle)
        );
        btnRow.appendChild(delTriggerBtn);
        form.appendChild(btnRow);

        var delConfirm = document.createElement('div');
        delConfirm.className =
          'autogifter-modal-delete-confirm' +
          (startWithDeleteConfirm ? '' : ' autogifter-panel-hidden');
        delConfirm.setAttribute('role', 'alertdialog');
        delConfirm.setAttribute('aria-label', 'Confirm delete celebration');
        var delConfirmTxt = document.createElement('p');
        delConfirmTxt.className = 'autogifter-modal-delete-text';
        delConfirmTxt.textContent =
          'Permanently delete "' +
          modalEventState.rawTitle +
          '" from Google Calendar?' +
          (isRecurringModal ? ' This removes the entire recurring yearly series.' : '');
        var delConfirmBtns = document.createElement('div');
        delConfirmBtns.className = 'autogifter-event-actions-group';
        var confirmDelBtn = document.createElement('button');
        confirmDelBtn.type = 'button';
        confirmDelBtn.className = 'autogifter-btn-modal-confirm-delete';
        confirmDelBtn.dataset.action = 'modal-confirm-delete';
        confirmDelBtn.textContent = isRecurringModal ? 'Delete Series' : 'Confirm Delete';
        var keepBtn = document.createElement('button');
        keepBtn.type = 'button';
        keepBtn.className = 'autogifter-btn-modal-cancel';
        keepBtn.dataset.action = 'modal-cancel-delete';
        keepBtn.textContent = 'Keep Event';
        function dismissModalDeleteConfirm() {
          delConfirm.classList.add('autogifter-panel-hidden');
          restoreModalFocus([delTriggerBtn, cancelEditBtn], closeBtn);
        }
        keepBtn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          dismissModalDeleteConfirm();
        });
        delConfirm.addEventListener('keydown', function (ev) {
          if (ev && ev.key === 'Escape') {
            ev.preventDefault();
            ev.stopPropagation();
            dismissModalDeleteConfirm();
          }
        });
        delConfirmBtns.appendChild(confirmDelBtn);
        delConfirmBtns.appendChild(keepBtn);
        delConfirm.appendChild(delConfirmTxt);
        delConfirm.appendChild(delConfirmBtns);
        form.appendChild(delConfirm);

        delTriggerBtn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          delConfirm.classList.remove('autogifter-panel-hidden');
          restoreModalFocus([confirmDelBtn, keepBtn], delTriggerBtn);
        });

        confirmDelBtn.addEventListener('click', async function (ev) {
          ev.stopPropagation();
          confirmDelBtn.disabled = true;
          confirmDelBtn.textContent = 'Deleting...';
          clearModalEditErrors();
          var delRes = await sendBackgroundCelebrationMessage('DELETE_CELEBRATION_EVENT', {
            event: modalEventState,
            interactive: true,
          });
          if (delRes && delRes.ok) {
            modalEditHost.classList.add('autogifter-panel-hidden');
            modalEditHost.innerHTML = '';
            eventActionsBar.classList.add('autogifter-panel-hidden');
            var deletedTitle = modalEventState.rawTitle || modalEventState.recipientName;
            showModalUndoBanner('Deleted ' + deletedTitle, async function () {
              var restoreRes = await sendBackgroundCelebrationMessage(
                'RESTORE_DELETED_CELEBRATION',
                {
                  snapshot: delRes.undoSnapshot,
                  interactive: true,
                }
              );
              if (restoreRes && restoreRes.ok) {
                if (restoreRes.celebration) {
                  modalEventState = Object.assign({}, modalEventState, restoreRes.celebration);
                }
                modalUndoBanner.classList.add('autogifter-panel-hidden');
                eventActionsBar.classList.remove('autogifter-panel-hidden');
                restoreModalFocus(['.autogifter-btn-modal-edit'], closeBtn);
              } else {
                modalUndoBanner.textContent =
                  (restoreRes && restoreRes.error) || 'Could not restore event.';
                restoreModalFocus([closeBtn]);
              }
            });
            restoreModalFocus(['.autogifter-btn-modal-undo'], closeBtn);
          } else {
            errBox.textContent = (delRes && delRes.error) || 'Could not delete celebration.';
            errBox.classList.remove('autogifter-panel-hidden');
            confirmDelBtn.disabled = false;
            confirmDelBtn.textContent = isRecurringModal ? 'Delete Series' : 'Confirm Delete';
            restoreModalFocus([confirmDelBtn, keepBtn], closeBtn);
          }
        });

        form.addEventListener('submit', async function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          clearModalEditErrors();
          var nextName = String(nameInp.value || '').trim();
          if (!nextName) {
            setModalEditError(nameInp, 'Recipient name is required.');
            return;
          }
          var mVal = parseInt(mSel.value, 10);
          var dVal = parseInt(dSel.value, 10);
          var maxDaysByMonth = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
          if (
            isNaN(mVal) ||
            isNaN(dVal) ||
            mVal < 1 ||
            mVal > 12 ||
            dVal < 1 ||
            dVal > maxDaysByMonth[mVal - 1]
          ) {
            setModalEditError(dSel, 'Please choose a valid calendar date.');
            return;
          }
          var nextNotes = String(notesInp.value || '').trim();
          var notesChanged = nextNotes !== initialCleanNotes;
          saveEditBtn.disabled = true;
          saveEditBtn.textContent = 'Saving...';

          var updRes = await sendBackgroundCelebrationMessage('UPDATE_CELEBRATION_EVENT', {
            event: modalEventState,
            updates: {
              recipientName: nextName,
              occasion: selectedOcc,
              month: mVal,
              day: dVal,
              repeatYearly: Boolean(repeatCb.checked),
              notes: nextNotes,
              notesModified: notesChanged,
            },
            interactive: true,
          });

          if (updRes && updRes.ok) {
            if (updRes.celebration) {
              modalEventState = Object.assign({}, modalEventState, updRes.celebration);
            } else {
              modalEventState.recipientName = nextName;
            }
            var newTitle = modalEventState.rawTitle || nextName;
            titleH3.textContent = cleanCelebrationTitle(newTitle) || newTitle;
            subP.textContent =
              'Personalized local greeting, 1-tap share & optional gift for ' +
              (modalEventState.recipientName || nextName) +
              ':';
            modalEditHost.classList.add('autogifter-panel-hidden');
            modalEditHost.innerHTML = '';
            showModalUndoBanner('Updated ' + titleH3.textContent, async function () {
              var revertRes = await sendBackgroundCelebrationMessage('UNDO_CELEBRATION_EDIT', {
                snapshot: updRes.undoSnapshot,
                interactive: true,
              });
              if (revertRes && revertRes.ok && revertRes.celebration) {
                modalEventState = Object.assign({}, modalEventState, revertRes.celebration);
                titleH3.textContent =
                  cleanCelebrationTitle(modalEventState.rawTitle || '') ||
                  modalEventState.recipientName;
                subP.textContent =
                  'Personalized local greeting, 1-tap share & optional gift for ' +
                  modalEventState.recipientName +
                  ':';
                modalUndoBanner.classList.add('autogifter-panel-hidden');
                restoreModalFocus(['.autogifter-btn-modal-edit'], closeBtn);
              } else {
                modalUndoBanner.textContent =
                  (revertRes && revertRes.error) || 'Could not undo edit.';
                restoreModalFocus([closeBtn]);
              }
            });
            restoreModalFocus(
              ['.autogifter-btn-modal-undo', '.autogifter-btn-modal-edit'],
              closeBtn
            );
          } else {
            errBox.textContent = (updRes && updRes.error) || 'Could not update celebration.';
            errBox.classList.remove('autogifter-panel-hidden');
            saveEditBtn.disabled = false;
            saveEditBtn.textContent = 'Save Changes';
            restoreModalFocus([saveEditBtn, nameInp], closeBtn);
          }
        });

        modalEditHost.appendChild(form);
        if (startWithDeleteConfirm) {
          restoreModalFocus([confirmDelBtn, keepBtn], closeBtn);
        } else {
          restoreModalFocus([nameInp, saveEditBtn], closeBtn);
        }
      }

      modalBody.appendChild(columnsContainer);

      function renderEventActionsBar() {
        eventActionsBar.innerHTML = '';
        if (modalEventState.isReadOnly) {
          modalEditHost.classList.add('autogifter-panel-hidden');
          modalEditHost.innerHTML = '';
          var roLabel = document.createElement('span');
          roLabel.className = 'autogifter-modal-readonly-label';
          roLabel.textContent =
            '🔒 Read-only calendar · Edit in source calendar or Google Contacts';
          var roLinks = document.createElement('div');
          roLinks.className = 'autogifter-event-actions-group';
          var contactsLink = document.createElement('a');
          contactsLink.className = 'autogifter-btn-modal-link';
          contactsLink.href = 'https://contacts.google.com/';
          contactsLink.target = '_blank';
          contactsLink.rel = 'noopener noreferrer';
          contactsLink.textContent = '↗ Google Contacts';
          roLinks.appendChild(contactsLink);
          eventActionsBar.appendChild(roLabel);
          eventActionsBar.appendChild(roLinks);
        } else if (modalEventState.id) {
          var manageLabel = document.createElement('span');
          manageLabel.className = 'autogifter-modal-readonly-label';
          manageLabel.textContent = 'Calendar Event';
          var manageBtns = document.createElement('div');
          manageBtns.className = 'autogifter-event-actions-group';

          var modalEditBtn = document.createElement('button');
          modalEditBtn.type = 'button';
          modalEditBtn.className = 'autogifter-btn-modal-edit';
          modalEditBtn.dataset.action = 'modal-edit-event';
          modalEditBtn.textContent = '✎ Edit Event';
          modalEditBtn.setAttribute('aria-label', formatLabelInName('Edit Event', cleanTitle));
          modalEditBtn.addEventListener('click', async function (ev) {
            ev.stopPropagation();
            if (metadataResolvePromise) {
              await metadataResolvePromise;
            }
            if (modalEventState.isReadOnly) return;
            openModalEditForm(false, modalEditBtn);
            if (typeof modalEditHost.scrollIntoView === 'function') {
              modalEditHost.scrollIntoView({ block: 'nearest' });
            }
          });

          var modalDeleteBtn = document.createElement('button');
          modalDeleteBtn.type = 'button';
          modalDeleteBtn.className = 'autogifter-btn-modal-delete';
          modalDeleteBtn.dataset.action = 'modal-delete-event';
          modalDeleteBtn.textContent = '🗑 Delete Event';
          modalDeleteBtn.setAttribute('aria-label', formatLabelInName('Delete Event', cleanTitle));
          modalDeleteBtn.addEventListener('click', async function (ev) {
            ev.stopPropagation();
            if (metadataResolvePromise) {
              await metadataResolvePromise;
            }
            if (modalEventState.isReadOnly) return;
            openModalEditForm(true, modalDeleteBtn);
            if (typeof modalEditHost.scrollIntoView === 'function') {
              modalEditHost.scrollIntoView({ block: 'nearest' });
            }
          });

          manageBtns.appendChild(modalEditBtn);
          manageBtns.appendChild(modalDeleteBtn);
          eventActionsBar.appendChild(manageLabel);
          eventActionsBar.appendChild(manageBtns);
        }
      }

      if (modalEventState.isReadOnly || modalEventState.id) {
        renderEventActionsBar();
        modalBody.appendChild(eventActionsBar);
        modalBody.appendChild(modalEditHost);
        modalBody.appendChild(modalUndoBanner);
      }

      if (!hasResolvedMetadata && modalEventState.id) {
        metadataResolvePromise = sendBackgroundCelebrationMessage('RESOLVE_CELEBRATION_EVENT', {
          eventId: modalEventState.id,
          calendarId: modalEventState.calendarId,
          interactive: false,
        })
          .then(function (resolveRes) {
            if (resolveRes && resolveRes.ok && resolveRes.celebration) {
              var resolved = resolveRes.celebration;
              if (resolved.id) modalEventState.id = resolved.id;
              if (resolved.calendarId) modalEventState.calendarId = resolved.calendarId;
              if (typeof resolved.isReadOnly === 'boolean') {
                modalEventState.isReadOnly = resolved.isReadOnly;
              }
              if (resolved.recurringEventId !== undefined) {
                modalEventState.recurringEventId = resolved.recurringEventId || null;
              }
              if (Array.isArray(resolved.recurrence)) {
                modalEventState.recurrence = resolved.recurrence.slice();
              }
              if (typeof resolved.description === 'string') {
                modalEventState.description = resolved.description;
              }
              if (typeof resolved.hasYearlyLinks === 'boolean') {
                modalEventState.hasYearlyLinks = resolved.hasYearlyLinks;
              }
              if (resolved.htmlLink) {
                modalEventState.htmlLink = resolved.htmlLink;
              }
              if (resolved.start) {
                modalEventState.start = resolved.start;
              }
              if (resolved.end) {
                modalEventState.end = resolved.end;
              }
              if (resolved.date && !modalEventState.date) {
                modalEventState.date = resolved.date;
              }
              renderEventActionsBar();
            }
          })
          .catch(function () {})
          .finally(function () {
            metadataResolvePromise = null;
          });
      }

      card.appendChild(closeBtn);
      card.appendChild(header);
      card.appendChild(regionBar);
      card.appendChild(tabsRow);
      card.appendChild(modalBody);

      // Browse all other flowers and gifts link (US & Canada only)
      var browseFooter = document.createElement('div');
      browseFooter.className = 'autogifter-modal-footer';
      browseLink = document.createElement('a');
      browseLink.target = '_blank';
      browseLink.rel = 'noopener noreferrer';
      browseLink.className = 'autogifter-browse-all-link';
      browseLink.textContent = '💐 Browse All Flowers on FloristOne (US & Canada)';
      var isInitialNorthAmerica =
        core && typeof core.isNorthAmericaRegion === 'function'
          ? core.isNorthAmericaRegion(activeRegion)
          : activeRegion === 'US' || activeRegion === 'CA';
      if (isInitialNorthAmerica) {
        browseLink.href = browseUrl;
        browseLink.setAttribute('href', browseUrl);
      } else {
        browseLink.removeAttribute('href');
        browseLink.classList.add('autogifter-panel-hidden');
        browseLink.hidden = true;
      }
      browseLink.addEventListener('click', function (e) {
        e.stopPropagation();
        var telemetry = getTelemetry();
        if (telemetry && typeof telemetry.logOutboundClick === 'function') {
          try {
            telemetry.logOutboundClick({
              surface: 'ext_modal',
              occasion: celebrationType,
              slot: 'browse',
              actionType: 'browse',
              sku: null,
            });
          } catch (_) {}
        }
      });
      var dismissActionWrap = document.createElement('div');
      dismissActionWrap.className = 'autogifter-dismiss-wrap';
      var notCelebrationBtn = document.createElement('button');
      notCelebrationBtn.type = 'button';
      notCelebrationBtn.id = 'autogifter-not-celebration-btn';
      notCelebrationBtn.className = 'autogifter-btn-dismiss';
      notCelebrationBtn.textContent = 'Not a celebration';
      notCelebrationBtn.addEventListener('click', function (e) {
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
        var dismissEventId = (params && params.eventId) || '';
        var dismissTitle = (params && params.rawTitle) || cleanTitle;
        persistIgnoredEvent(dismissEventId, dismissTitle);
        if (params && params.chipElement) {
          removeStaleBadge(params.chipElement);
        }
        if (
          params &&
          params.triggerElement &&
          params.triggerElement.parentNode &&
          params.triggerElement.classList &&
          params.triggerElement.classList.contains('autogifter-badge')
        ) {
          params.triggerElement.parentNode.removeChild(params.triggerElement);
          unregisterBadgePair(params.chipElement || null, params.triggerElement);
        }
        if (typeof document !== 'undefined' && document.body) {
          scanAndInjectBadges(document.body);
        }
        closeGiftModal();
      });
      dismissActionWrap.appendChild(notCelebrationBtn);
      browseFooter.appendChild(dismissActionWrap);
      browseFooter.appendChild(browseLink);

      disclosureNote = document.createElement('div');
      disclosureNote.className = 'autogifter-modal-disclosure';
      if (!isInitialNorthAmerica) {
        disclosureNote.classList.add('autogifter-panel-hidden');
        disclosureNote.hidden = true;
      }
      var modalDisclosureText =
        core && typeof core.buildAffiliateDisclosure === 'function'
          ? core.buildAffiliateDisclosure({ variant: 'modal' })
          : 'Yearly is free & supported by our FloristOne affiliate partnership. We may earn a commission on qualifying purchases at no extra cost to you.';
      var disclosureIcon = document.createElement('span');
      disclosureIcon.className = 'autogifter-disclosure-icon';
      disclosureIcon.setAttribute('aria-hidden', 'true');
      disclosureIcon.textContent = 'ℹ️';
      var disclosureTextSpan = document.createElement('span');
      disclosureTextSpan.className = 'autogifter-disclosure-text';
      disclosureTextSpan.textContent = modalDisclosureText;
      disclosureNote.appendChild(disclosureIcon);
      disclosureNote.appendChild(disclosureTextSpan);
      browseFooter.appendChild(disclosureNote);

      modalBody.appendChild(browseFooter);

      dialog.appendChild(card);

      var detectedTheme = detectCalendarTheme();
      applyThemeToTrackedBadges(detectedTheme);
      dialog.setAttribute('data-theme', detectedTheme);

      var modalHost = document.createElement('div');
      modalHost.id = 'autogifter-modal-host';
      modalHost.setAttribute('data-theme', detectedTheme);

      var shadowRoot =
        typeof modalHost.attachShadow === 'function'
          ? modalHost.attachShadow({ mode: 'open' })
          : modalHost;

      var shadowStyle = document.createElement('style');
      shadowStyle.textContent = getModalShadowStyles();
      shadowRoot.appendChild(shadowStyle);
      shadowRoot.appendChild(dialog);

      document.body.appendChild(modalHost);

      dialog.addEventListener('close', stopModalCountdownTimer);

      var controllerLib = getDialogController();
      if (controllerLib && typeof controllerLib.createDialogController === 'function') {
        activeDialogController = controllerLib.createDialogController(dialog, {
          triggerElement: params && params.triggerElement ? params.triggerElement : undefined,
          initialFocus: closeBtn,
          onClose: function (closedDialog) {
            stopModalCountdownTimer();
            if (activeDialogController && activeDialogController.dialog === closedDialog) {
              activeDialogController = null;
            }
            if (closedDialog && closedDialog.parentNode) {
              closedDialog.parentNode.removeChild(closedDialog);
            }
            if (modalHost && modalHost.parentNode) {
              modalHost.parentNode.removeChild(modalHost);
            }
          },
        });
        activeDialogController.open();
      } else if (typeof dialog.showModal === 'function') {
        dialog.showModal();
        if (typeof closeBtn.focus === 'function') {
          closeBtn.focus();
        }
      }

      return dialog;
    }

    function initCalendarObserver(targetNode) {
      disconnectCalendarObservers();
      lastCachedCelebrationsSignature = null;
      pendingLocalCacheWriteList = null;

      var adapter = getCalendarDomAdapter();
      var doc = typeof document !== 'undefined' ? document : null;
      var target = adapter.resolveObserverTarget(targetNode, doc);
      if (!target) return null;

      var isAutoScoped = !targetNode;
      var calendarMain = isAutoScoped && doc ? adapter.findCalendarMain(doc) : null;
      var isObservingMain = Boolean(calendarMain && target === calendarMain);
      observedMainElement =
        calendarMain ||
        (target &&
        typeof target.getAttribute === 'function' &&
        target.getAttribute('role') === 'main'
          ? target
          : null);

      var scheduleCelebrationCacheRefresh = function (delayMs) {
        if (oauthCacheStatus === OAUTH_CACHE_STATUS_DATED || hasKnownDatedOAuthCache) {
          cancelScheduledCelebrationCacheRefresh();
          return;
        }
        if (oauthCacheStatus !== OAUTH_CACHE_STATUS_DOM_FALLBACK) {
          return;
        }
        if (cacheRefreshTimer) return;
        var delay = typeof delayMs === 'number' ? delayMs : 400;
        cacheRefreshTimer = setTimeout(function () {
          cacheRefreshTimer = null;
          if (oauthCacheStatus !== OAUTH_CACHE_STATUS_DOM_FALLBACK || hasKnownDatedOAuthCache) {
            return;
          }
          var refreshRoot = target;
          if (isAutoScoped && doc) {
            var latestMain = adapter.findCalendarMain(doc);
            if (latestMain && latestMain !== target) {
              initCalendarObserver();
              return;
            }
            if (!adapter.isNodeConnected(target, doc)) {
              initCalendarObserver();
              return;
            }
            refreshRoot = latestMain || target;
          }
          scanCalendarChips(refreshRoot, {
            injectBadges: false,
            collectCelebrations: true,
            mergeWithOAuthCache: false,
          });
        }, delay);
      };
      activeObserverScheduleRefresh = scheduleCelebrationCacheRefresh;

      var shouldCollectInitial = oauthCacheStatus === OAUTH_CACHE_STATUS_DOM_FALLBACK;
      scanCalendarChips(target, {
        injectBadges: true,
        collectCelebrations: shouldCollectInitial,
        mergeWithOAuthCache: false,
      });

      if (typeof MutationObserver !== 'undefined') {
        var pendingRoots = typeof Set !== 'undefined' ? new Set() : null;
        var pendingRootsList = [];
        var fallbackToFullTarget = false;
        var pendingChipRemoval = false;

        var addPendingRoot = function (node) {
          if (!node) {
            fallbackToFullTarget = true;
            return;
          }
          var rootToScan = findChipAncestor(node, target) || node;
          if (typeof rootToScan.querySelectorAll !== 'function' && !isChipElement(rootToScan)) {
            fallbackToFullTarget = true;
            return;
          }
          if (rootToScan === target) {
            fallbackToFullTarget = true;
            return;
          }
          if (pendingRoots) {
            pendingRoots.add(rootToScan);
          } else if (pendingRootsList.indexOf(rootToScan) === -1) {
            pendingRootsList.push(rootToScan);
          }
        };

        var scanRootForBadgesWithStats = function (rootEl) {
          var telemetry = getTelemetry();
          function doScan() {
            return scanCalendarChips(rootEl, {
              injectBadges: true,
              collectCelebrations: false,
            });
          }
          if (telemetry && typeof telemetry.measure === 'function') {
            return telemetry.measure('ContentScript', 'scanAndInjectBadges', doScan);
          }
          return doScan();
        };

        var flushPendingScans = function () {
          debounceTimer = null;
          var prunedCount = pruneOrphanedBadges();
          if (isAutoScoped && doc) {
            var latestMain = adapter.findCalendarMain(doc);
            if (latestMain && latestMain !== target) {
              initCalendarObserver();
              return;
            }
            if (!adapter.isNodeConnected(target, doc)) {
              initCalendarObserver();
              return;
            }
          }

          var shouldScanFull = fallbackToFullTarget;
          var hadChipRemoval = pendingChipRemoval;
          var roots = pendingRoots ? Array.from(pendingRoots) : pendingRootsList.slice();
          fallbackToFullTarget = false;
          pendingChipRemoval = false;
          if (pendingRoots) {
            pendingRoots.clear();
          } else {
            pendingRootsList = [];
          }

          var totalInjected = 0;
          var totalRemovedBadges = 0;
          var totalReclassified = 0;

          if (shouldScanFull || roots.length > MAX_PENDING_SCAN_ROOTS) {
            var fullRes = scanRootForBadgesWithStats(target);
            totalInjected += fullRes.injectedCount;
            totalRemovedBadges += fullRes.removedBadgeCount;
            totalReclassified += fullRes.reclassifiedCelebrationCount;
          } else {
            var rootSet = typeof Set !== 'undefined' ? new Set(roots) : null;
            for (var r = 0; r < roots.length; r++) {
              var rootNode = roots[r];
              if (!rootNode) continue;
              var coveredByAncestor = false;
              var ancestor = rootNode.parentNode;
              while (ancestor && ancestor !== target) {
                if (rootSet ? rootSet.has(ancestor) : roots.indexOf(ancestor) !== -1) {
                  coveredByAncestor = true;
                  break;
                }
                ancestor = ancestor.parentNode;
              }
              if (coveredByAncestor || ancestor !== target) {
                continue;
              }
              var subRes = scanRootForBadgesWithStats(rootNode);
              totalInjected += subRes.injectedCount;
              totalRemovedBadges += subRes.removedBadgeCount;
              totalReclassified += subRes.reclassifiedCelebrationCount;
            }
          }

          if (
            oauthCacheStatus === OAUTH_CACHE_STATUS_DOM_FALLBACK &&
            !hasKnownDatedOAuthCache &&
            (hadChipRemoval ||
              prunedCount > 0 ||
              totalInjected > 0 ||
              totalRemovedBadges > 0 ||
              totalReclassified > 0)
          ) {
            scheduleCelebrationCacheRefresh(250);
          }
        };

        currentObserver = new MutationObserver(function (mutations) {
          if (!mutations || mutations.length === 0) return;

          var hasRelevantMutation = false;
          var hasNonSelfMutation = false;

          for (var m = 0; m < mutations.length; m++) {
            var mutation = mutations[m];
            if (!mutation || adapter.isSelfMutationRecord(mutation)) continue;
            hasNonSelfMutation = true;

            var addedNodes = mutation.addedNodes || [];
            var removedNodes = mutation.removedNodes || [];
            var hasNodeLists = addedNodes.length > 0 || removedNodes.length > 0;

            if (hasNodeLists) {
              var recordHasRelevantNode = false;
              var recordAddedRoot = false;

              var nodeHasRelevantChip = function (node) {
                if (!node) return false;
                if (isChipElement(node)) return true;
                if (findChipAncestor(node, target)) return true;
                if (typeof node.querySelector === 'function') {
                  try {
                    if (node.querySelector(adapter.EVENT_CHIP_SELECTOR)) return true;
                  } catch (_) {}
                }
                return false;
              };

              for (var a = 0; a < addedNodes.length; a++) {
                var added = addedNodes[a];
                if (isAutoGifterUiNode(added)) continue;
                if (nodeHasRelevantChip(added)) {
                  recordHasRelevantNode = true;
                  if (
                    added &&
                    (typeof added.querySelectorAll === 'function' || isChipElement(added))
                  ) {
                    addPendingRoot(added);
                    recordAddedRoot = true;
                  } else if (mutation.target && !isAutoGifterUiNode(mutation.target)) {
                    addPendingRoot(mutation.target);
                    recordAddedRoot = true;
                  }
                } else if (
                  mutation.target &&
                  !isAutoGifterUiNode(mutation.target) &&
                  findChipAncestor(mutation.target, target)
                ) {
                  recordHasRelevantNode = true;
                  addPendingRoot(mutation.target);
                  recordAddedRoot = true;
                }
              }

              for (var rm = 0; rm < removedNodes.length; rm++) {
                var removed = removedNodes[rm];
                if (isAutoGifterUiNode(removed)) continue;
                if (nodeHasRelevantChip(removed)) {
                  recordHasRelevantNode = true;
                  pendingChipRemoval = true;
                  if (mutation.target && !isAutoGifterUiNode(mutation.target)) {
                    addPendingRoot(mutation.target);
                    recordAddedRoot = true;
                  }
                } else if (
                  mutation.target &&
                  !isAutoGifterUiNode(mutation.target) &&
                  findChipAncestor(mutation.target, target)
                ) {
                  recordHasRelevantNode = true;
                  addPendingRoot(mutation.target);
                  recordAddedRoot = true;
                }
              }

              if (recordHasRelevantNode) {
                hasRelevantMutation = true;
                if (!recordAddedRoot) {
                  fallbackToFullTarget = true;
                }
              }
            } else {
              if (mutation.target && isAutoGifterUiNode(mutation.target)) {
                continue;
              }
              if (mutation.target) {
                if (isChipElement(mutation.target) || findChipAncestor(mutation.target, target)) {
                  hasRelevantMutation = true;
                  addPendingRoot(mutation.target);
                }
              } else {
                hasRelevantMutation = true;
                fallbackToFullTarget = true;
              }
            }
          }

          if (hasNonSelfMutation && isAutoScoped && !isObservingMain && doc) {
            var appearedMain = adapter.findCalendarMain(doc);
            if (appearedMain && appearedMain !== target) {
              initCalendarObserver();
              return;
            }
          }

          if (!hasRelevantMutation) return;

          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(flushPendingScans, 150);
        });

        currentObserver.observe(target, {
          childList: true,
          subtree: true,
        });

        if (isObservingMain && doc && doc.body) {
          mainContainerObserver = new MutationObserver(function (mutations) {
            if (!mutations || mutations.length === 0) return;
            var hasNonSelf = false;
            var hasStructuralChange = false;
            for (var i = 0; i < mutations.length; i++) {
              var m = mutations[i];
              if (!m || adapter.isSelfMutationRecord(m)) continue;
              hasNonSelf = true;
              var removed = m.removedNodes || [];
              if (removed.length > 0) {
                hasStructuralChange = true;
                break;
              }
              if (
                m.target !== target &&
                !(typeof target.contains === 'function' && target.contains(m.target))
              ) {
                var added = m.addedNodes || [];
                for (var a = 0; a < added.length; a++) {
                  var addedNode = added[a];
                  if (!addedNode || isAutoGifterUiNode(addedNode)) continue;
                  if (
                    (typeof addedNode.getAttribute === 'function' &&
                      addedNode.getAttribute('role') === 'main') ||
                    (typeof addedNode.querySelector === 'function' &&
                      addedNode.querySelector('[role="main"]'))
                  ) {
                    hasStructuralChange = true;
                    break;
                  }
                }
              }
              if (hasStructuralChange) break;
            }
            if (!hasNonSelf) return;

            if (!adapter.isNodeConnected(target, doc)) {
              initCalendarObserver();
              return;
            }
            if (!hasStructuralChange) return;

            var latestMain = adapter.findCalendarMain(doc);
            if (latestMain && latestMain !== target) {
              initCalendarObserver();
            }
          });
          mainContainerObserver.observe(doc.body, {
            childList: true,
            subtree: true,
          });
        }
      }

      var resizeTarget = calendarMain || target;
      if (typeof ResizeObserver === 'function' && resizeTarget) {
        try {
          mainResizeObserver = new ResizeObserver(function () {
            if (doc && !adapter.isNodeConnected(resizeTarget, doc)) {
              if (mainResizeObserver) {
                mainResizeObserver.disconnect();
                mainResizeObserver = null;
              }
              return;
            }
            scheduleRepositionTrackedBadges();
          });
          mainResizeObserver.observe(resizeTarget);
        } catch (err) {
          captureContentError('resizeObserverInit', err);
          mainResizeObserver = null;
        }
      }

      if (
        !resizeListenerAttached &&
        typeof window !== 'undefined' &&
        typeof window.addEventListener === 'function'
      ) {
        resizeListenerAttached = true;
        window.addEventListener('resize', scheduleRepositionTrackedBadges);
      }

      if (
        !colorSchemeMediaListenerAttached &&
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function'
      ) {
        try {
          var colorSchemeQuery = window.matchMedia('(prefers-color-scheme: dark)');
          if (colorSchemeQuery && typeof colorSchemeQuery.addEventListener === 'function') {
            colorSchemeMediaListenerAttached = true;
            colorSchemeQuery.addEventListener('change', function () {
              refreshTrackedBadgeThemes();
            });
          }
        } catch (err) {
          captureContentError('colorSchemeListenerInit', err);
        }
      }

      if (typeof MutationObserver !== 'undefined' && doc) {
        try {
          var themeTargets = [];
          if (doc.documentElement) themeTargets.push(doc.documentElement);
          if (doc.body && themeTargets.indexOf(doc.body) === -1) themeTargets.push(doc.body);
          if (observedMainElement && themeTargets.indexOf(observedMainElement) === -1) {
            themeTargets.push(observedMainElement);
          }

          if (themeTargets.length > 0) {
            themeMutationObserver = new MutationObserver(function () {
              scheduleRefreshTrackedBadgeThemes();
            });
            var themeObserveOptions = {
              attributes: true,
              attributeFilter: ['class', 'style', 'data-theme'],
              subtree: false,
            };
            for (var t = 0; t < themeTargets.length; t++) {
              themeMutationObserver.observe(themeTargets[t], themeObserveOptions);
            }
          }
        } catch (err) {
          captureContentError('themeObserverInit', err);
          themeMutationObserver = null;
        }
      }

      if (
        !pagehideListenerAttached &&
        typeof window !== 'undefined' &&
        typeof window.addEventListener === 'function'
      ) {
        pagehideListenerAttached = true;
        window.addEventListener('pagehide', disconnectCalendarObservers);
      }

      return currentObserver;
    }

    function extractDateFromChip(chip, referenceNow) {
      if (!chip) {
        return toCollectionDateInfo(null);
      }
      return toCollectionDateInfo(extractEventDateFromChip(chip, referenceNow));
    }

    function hasDatedOAuthCache(list) {
      if (!Array.isArray(list) || list.length === 0) return false;
      for (var i = 0; i < list.length; i++) {
        var item = list[i];
        if (
          item &&
          item.date &&
          item.source !== 'dom' &&
          item.dateSource !== 'dom_unknown' &&
          item.dateSource !== 'dom_parsed'
        ) {
          return true;
        }
      }
      return false;
    }

    function scanCelebrationEvents(rootElement, referenceDate) {
      return scanCalendarChips(rootElement, {
        injectBadges: false,
        collectCelebrations: true,
        referenceDate: referenceDate,
      }).celebrations;
    }

    function handleRuntimeMessage(request, sender, sendResponse) {
      if (request && request.action === 'scan_calendar') {
        var detected = scanCalendarChips(null, {
          injectBadges: true,
          collectCelebrations: true,
        }).celebrations;
        if (typeof sendResponse === 'function') {
          sendResponse({ ok: true, celebrations: detected, count: detected.length });
        }
        return true;
      }
    }

    if (
      typeof chrome !== 'undefined' &&
      chrome.runtime &&
      chrome.runtime.onMessage &&
      chrome.runtime.onMessage.addListener
    ) {
      chrome.runtime.onMessage.addListener(handleRuntimeMessage);
    }

    if (typeof document !== 'undefined') {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () {
          initCalendarObserver();
        });
      } else {
        initCalendarObserver();
      }
    }

    var exportedApi = {
      decodeDomEventId: decodeDomEventId,
      findCachedCelebrationForEvent: findCachedCelebrationForEvent,
      extractTitleFromChip: extractTitleFromChip,
      extractDateFromChip: extractDateFromChip,
      extractEventDateFromChip: extractEventDateFromChip,
      injectBadge: injectBadge,
      refreshTrackedBadgeSentStates: refreshTrackedBadgeSentStates,
      refreshTrackedBadgeThemes: refreshTrackedBadgeThemes,
      positionBadgeForChip: positionBadgeForChip,
      repositionTrackedBadges: repositionTrackedBadges,
      pruneOrphanedBadges: pruneOrphanedBadges,
      scanAndInjectBadges: scanAndInjectBadges,
      scanCelebrationEvents: scanCelebrationEvents,
      handleRuntimeMessage: handleRuntimeMessage,
      openGiftModal: openGiftModal,
      closeGiftModal: closeGiftModal,
      detectCalendarTheme: detectCalendarTheme,
      getRelativeLuminance: getRelativeLuminance,
      getModalShadowStyles: getModalShadowStyles,
      initCalendarObserver: initCalendarObserver,
      isChipEventIgnored: isChipEventIgnored,
      persistIgnoredEvent: persistIgnoredEvent,
      loadIgnoredEvents: loadIgnoredEvents,
      resetIgnoredEventsCacheForTest: function () {
        ignoredEventsCache = [];
        ignoredEventsLoadedFromSync = false;
      },
    };

    if (typeof exports === 'object' && typeof module !== 'undefined') {
      exportedApi.resetOAuthCacheStateForTest = function (initialStatus) {
        cancelScheduledCelebrationCacheRefresh();
        oauthCacheStateVersion += 1;
        cachedCelebrationsList = [];
        lastCachedCelebrationsSignature = null;
        pendingLocalCacheWriteList = null;
        var status =
          initialStatus === OAUTH_CACHE_STATUS_DATED ||
          initialStatus === OAUTH_CACHE_STATUS_DOM_FALLBACK ||
          initialStatus === OAUTH_CACHE_STATUS_UNKNOWN
            ? initialStatus
            : OAUTH_CACHE_STATUS_UNKNOWN;
        oauthCacheStatus = status;
        hasKnownDatedOAuthCache = status === OAUTH_CACHE_STATUS_DATED;
      };
      exportedApi.getOAuthCacheStateForTest = function () {
        return {
          status: oauthCacheStatus,
          hasKnownDatedOAuthCache: hasKnownDatedOAuthCache,
          hasPendingRefreshTimer: Boolean(cacheRefreshTimer),
        };
      };
      exportedApi.loadCachedCelebrationsCacheForTest = loadCachedCelebrationsCache;
      exportedApi.mergeDomCelebrationsWithCacheForTest = mergeDomCelebrationsWithCache;
      exportedApi.persistCelebrationsCacheForTest = persistCelebrationsCache;
    }

    return exportedApi;
  }
);
