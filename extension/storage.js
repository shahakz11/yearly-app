/**
 * Auto-Gifter Storage & Settings Helper (Pure Client-Side Architecture)
 *
 * Direct Google Calendar OAuth2 integration via chrome.identity (getAuthToken + launchWebAuthFlow)
 * with fallback to in-tab DOM scanning. Zero external server dependencies.
 */
(function (root, factory) {
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = factory(root);
  } else if (typeof define === 'function' && define.amd) {
    define([], function () {
      return factory(root);
    });
  } else {
    var storageModule = factory(root);
    root.AutoGifterStorage = storageModule;
    if (typeof globalThis !== 'undefined') {
      globalThis.AutoGifterStorage = storageModule;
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

    var FALLBACK_OAUTH_CLIENT_ID =
      '729862306327-an80jd949sgt4j0crmleunlhm024ffd6.apps.googleusercontent.com';
    var DEFAULT_OAUTH_SCOPES = [
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
    ];
    var SESSION_TOKEN_KEY = 'yearly_oauth_session_token';
    var OAUTH_CONSENTED_KEY = 'yearly_oauth_consented';
    var TOKEN_EXPIRY_MARGIN_MS = 60 * 1000;
    var MAX_BACKOFF_RETRIES = 3;
    var BACKOFF_BASE_DELAY_MS = 200;
    var FETCH_TIMEOUT_MS = 15000;
    var MAX_PAGES_PER_CALENDAR = 20;
    var MAX_FETCH_CONCURRENCY = 5;
    var MAX_PATCH_CONCURRENCY = 5;
    var CELEBRATION_UNDO_SNAPSHOT_KEY = 'autogifter_celebration_undo_snapshot';
    var CELEBRATION_UNDO_TTL_MS = 5 * 60 * 1000;
    var celebrationUndoSnapshotMemory = null;
    var ENRICH_PROGRESS_THROTTLE_MS = 150;
    var EVENTS_LIST_FIELDS = 'nextPageToken,items(id,summary,description,start,reminders)';
    var CALENDAR_LIST_FIELDS =
      'nextPageToken,items(id,summary,summaryOverride,primary,accessRole,selected,deleted,hidden)';

    var cachedRuntimeHelpers = null;
    try {
      if (typeof require === 'function') {
        cachedRuntimeHelpers = require('./shared/runtimeHelpers.js');
      }
    } catch (_e) {}

    function getRuntimeHelpers() {
      if (typeof AutoGifterRuntimeHelpers !== 'undefined') return AutoGifterRuntimeHelpers;
      if (root && root.AutoGifterRuntimeHelpers) return root.AutoGifterRuntimeHelpers;
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterRuntimeHelpers) {
        return globalThis.AutoGifterRuntimeHelpers;
      }
      if (cachedRuntimeHelpers) return cachedRuntimeHelpers;
      try {
        cachedRuntimeHelpers = require('./shared/runtimeHelpers.js');
        return cachedRuntimeHelpers;
      } catch (_e) {
        return null;
      }
    }

    function getTelemetry() {
      var helpers = getRuntimeHelpers();
      return helpers ? helpers.getTelemetry({ root: root }) : null;
    }

    function getChromeStorage() {
      if (typeof AutoGifterChromeStorage !== 'undefined') return AutoGifterChromeStorage;
      if (root && root.AutoGifterChromeStorage) return root.AutoGifterChromeStorage;
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterChromeStorage) {
        return globalThis.AutoGifterChromeStorage;
      }
      if (typeof require === 'function') {
        try {
          return require('./shared/chromeStorage.js');
        } catch (_) {}
      }
      return null;
    }

    function reportStorageError(component, errorOrMessage, meta) {
      var telemetry = getTelemetry();
      if (!telemetry) return;
      try {
        var err =
          errorOrMessage instanceof Error
            ? errorOrMessage
            : new Error(String(errorOrMessage || 'Storage operation failed'));
        if (typeof telemetry.captureError === 'function') {
          telemetry.captureError(component || 'Storage', err, meta || {});
        } else if (typeof telemetry.log === 'function') {
          telemetry.log('ERROR', component || 'Storage', err.message, meta || {}, err);
        }
      } catch (_) {}
    }

    function reportStorageWarning(component, message, meta) {
      var telemetry = getTelemetry();
      if (!telemetry || typeof telemetry.log !== 'function') return;
      try {
        telemetry.log('WARN', component || 'Storage', String(message || ''), meta || {});
      } catch (_) {}
    }

    async function runStorageMutation(action, options, fn) {
      var opts = options || {};
      var suppressTelemetry = opts.suppressTelemetry === true;
      var meta = Object.assign({ action: action }, opts.meta || {});
      try {
        var result = await fn();
        if (!suppressTelemetry) {
          if (typeof opts.onResult === 'function') {
            try {
              opts.onResult(result, meta);
            } catch (_) {}
          } else if (!result || !result.ok) {
            reportStorageError('Storage', (result && result.error) || action + ' failed', meta);
          }
        }
        return result;
      } catch (err) {
        if (!suppressTelemetry) {
          reportStorageError('Storage', err, meta);
        }
        if (typeof opts.onThrow === 'function') {
          return opts.onThrow(err);
        }
        return { ok: false, error: err && err.message ? err.message : String(err) };
      }
    }

    function sanitizeCalendarApiEndpoint(rawUrl) {
      if (!rawUrl || typeof rawUrl !== 'string') return 'unknown';
      var base = rawUrl.split('#')[0].split('?')[0];
      return base
        .replace(/\/calendars\/[^/]+/gi, '/calendars/[REDACTED_CALENDAR]')
        .replace(/\/events\/[^/]+/gi, '/events/[REDACTED_EVENT]');
    }

    var OAUTH_CLIENT_MAP = {
      bgdgkpagkiklhpphioaoncmiajeglfeg:
        '729862306327-jfbak715o5bep9nhsd19uiqt3135raqf.apps.googleusercontent.com',
      lhifmijfheppabhbjphipdeafeklnpnn:
        '729862306327-an80jd949sgt4j0crmleunlhm024ffd6.apps.googleusercontent.com',
    };

    var hasGrantedConsentInMemory = false;

    function getManifestOAuthConfig() {
      try {
        if (
          typeof chrome !== 'undefined' &&
          chrome.runtime &&
          typeof chrome.runtime.getManifest === 'function'
        ) {
          var manifest = chrome.runtime.getManifest();
          if (manifest && manifest.oauth2) {
            return manifest.oauth2;
          }
        }
      } catch (_) {}
      return null;
    }

    function getOAuthClientId() {
      var runtimeId =
        typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id
          ? chrome.runtime.id
          : '';
      if (runtimeId && OAUTH_CLIENT_MAP[runtimeId]) {
        return OAUTH_CLIENT_MAP[runtimeId];
      }
      var manifestOAuth = getManifestOAuthConfig();
      if (manifestOAuth && manifestOAuth.client_id) {
        return manifestOAuth.client_id;
      }
      return FALLBACK_OAUTH_CLIENT_ID;
    }

    function getOAuthScopes() {
      var manifestOAuth = getManifestOAuthConfig();
      if (manifestOAuth && Array.isArray(manifestOAuth.scopes) && manifestOAuth.scopes.length > 0) {
        return manifestOAuth.scopes.join(' ');
      }
      return DEFAULT_OAUTH_SCOPES.join(' ');
    }

    function getCoreEngine() {
      return getRuntimeHelpers().getCoreEngine({ required: false, root: root });
    }

    var DEFAULT_SETTINGS = {
      defaultTone: 'warm',
      reminders: [7, 3],
      autoEnrichOnSync: false,
      remindersMuted: false,
      alertHour: 11,
      reminderChannel: 'popup',
      showBadge: true,
      desktopNotificationsEnabled: false,
      digestCadence: 'off',
      digestHour: 9,
      quietHoursEnabled: false,
      quietHoursStart: 22,
      quietHoursEnd: 8,
      autoEnrichBackground: false,
      floristAffiliateId: '2026097209',
      syncWindowDays: 365,
      selectedCalendarIds: null,
      recipientRegion: null,
    };

    var CACHE_UPDATED_AT_KEY = 'autogifter_cache_updated_at';
    var LAST_SYNC_AT_KEY = 'autogifter_last_sync_at';
    var CACHED_CALENDARS_KEY = 'autogifter_cached_calendars';
    var IGNORED_EVENTS_KEY = 'autogifter_ignored_events';
    var MAX_IGNORED_EVENTS = 100;
    var ENRICHMENT_SNAPSHOTS_KEY = 'autogifter_enrichment_snapshots';
    var MAX_ENRICHMENT_SNAPSHOTS = 50;
    var enrichmentSnapshotsMemory = null;
    var STORAGE_LOCK_DOMAINS = {
      RECIPIENT_PROFILES: 'recipient-profiles',
      SNOOZED_EVENTS: 'snoozed-events',
      GIFT_HISTORY: 'gift-history',
      ENRICHMENT_SNAPSHOTS: 'enrichment-snapshots',
    };
    var STORAGE_LOCK_NAME_PREFIX = 'yearly_storage_lock:';
    var storageDomainWriteQueues = Object.create(null);

    function getWebLocksApi() {
      var nav =
        typeof navigator !== 'undefined'
          ? navigator
          : typeof globalThis !== 'undefined' && globalThis.navigator
            ? globalThis.navigator
            : root && root.navigator
              ? root.navigator
              : null;
      if (nav && nav.locks && typeof nav.locks.request === 'function') {
        return nav.locks;
      }
      return null;
    }

    function enqueueStorageDomainFallback(domainKey, taskFn) {
      var prev = storageDomainWriteQueues[domainKey];
      var runTask = function () {
        return taskFn();
      };
      var next;
      if (prev) {
        next = prev.then(runTask, runTask);
      } else {
        try {
          next = Promise.resolve(taskFn());
        } catch (err) {
          next = Promise.reject(err);
        }
      }
      var tail = next.then(
        function () {},
        function () {}
      );
      storageDomainWriteQueues[domainKey] = tail;
      tail.then(function () {
        if (storageDomainWriteQueues[domainKey] === tail) {
          delete storageDomainWriteQueues[domainKey];
        }
      });
      return next;
    }

    function withStorageDomainLock(domainName, taskFn) {
      var domainKey = String(domainName || 'default');
      var locksApi = getWebLocksApi();
      if (locksApi) {
        return locksApi.request(
          STORAGE_LOCK_NAME_PREFIX + domainKey,
          { mode: 'exclusive' },
          async function () {
            return await taskFn();
          }
        );
      }
      return enqueueStorageDomainFallback(domainKey, taskFn);
    }
    var GIFT_HISTORY_KEY = 'autogifter_gift_history';
    var MAX_GIFT_HISTORY_ENTRIES = 100;
    var MAX_SYNC_GIFT_HISTORY_ENTRIES = 25;
    var MAX_SYNC_GIFT_HISTORY_BYTES = 7600;
    var GIFT_TRACKER_STATUSES = ['ordered', 'shipped', 'delivered', 'thanked'];
    var MAX_GIFT_THANK_YOU_NOTE_LENGTH = 140;
    var MAX_GIFT_URL_LENGTH = 200;
    var MAX_GIFT_CODE_LENGTH = 32;
    var CONNECTED_ACCOUNT_EMAIL_KEY = 'autogifter_connected_account_email';
    var RECIPIENT_PROFILES_KEY = 'autogifter_recipient_profiles';
    var RECIPIENT_PROFILES_SYNC_BUCKET_PREFIX = 'autogifter_recipient_profiles_sync_';
    var MAX_SYNC_RECIPIENT_PROFILE_BUCKETS = 8;
    var MAX_SYNC_RECIPIENT_PROFILE_BUCKET_BYTES = 7200;
    var BACKUP_SCHEMA_VERSION = 1;
    var NON_SECRET_BACKUP_SETTINGS_KEYS = [
      'defaultTone',
      'reminders',
      'autoEnrichOnSync',
      'remindersMuted',
      'alertHour',
      'reminderChannel',
      'showBadge',
      'desktopNotificationsEnabled',
      'digestCadence',
      'digestHour',
      'quietHoursEnabled',
      'quietHoursStart',
      'quietHoursEnd',
      'autoEnrichBackground',
      'syncWindowDays',
      'selectedCalendarIds',
      'recipientRegion',
    ];
    var MAX_RECIPIENT_NOTE_LENGTH = 300;
    var MAX_RECIPIENT_TAGS = 10;
    var MAX_RECIPIENT_TAG_LENGTH = 40;
    var MAX_RECIPIENT_GIFT_IDEAS = 10;
    var MAX_GIFT_IDEA_NAME_LENGTH = 100;
    var MAX_GIFT_IDEA_NOTE_LENGTH = 120;
    var VALID_GIFT_IDEA_STATUSES = ['idea', 'planned', 'ordered'];
    var VALID_TARGET_BUDGET_TIERS = ['under_30', 'under_60', '80_plus'];
    var MAX_TARGET_BUDGET_AMOUNT = 100000;
    var MAX_SHIPPING_STREET_LENGTH = 100;
    var MAX_SHIPPING_UNIT_LENGTH = 30;
    var MAX_SHIPPING_CITY_LENGTH = 60;
    var MAX_SHIPPING_STATE_LENGTH = 30;
    var MAX_SHIPPING_POSTAL_LENGTH = 16;
    var MAX_RECIPIENT_PHONE_LENGTH = 30;
    var MAX_RECIPIENT_PROFILES = 200;
    var VALID_PROFILE_TONES = ['warm', 'fun', 'formal'];
    var VALID_PROFILE_RELATIONSHIPS = ['friend', 'family', 'partner', 'colleague', 'client'];
    var cachedRecipientProfiles = null;
    var lastRecipientProfilesSyncStatus = {
      syncAvailable: false,
      syncedCount: 0,
      totalCount: 0,
      bucketCount: 0,
      quotaExceeded: false,
      lastSyncError: null,
      updatedAt: 0,
    };
    var OVERDUE_LOOKBACK_DAYS = 7;
    var SNOOZED_EVENTS_KEY = 'autogifter_snoozed_events';
    var SNOOZE_ALARM_PREFIX = 'yearly_snooze_wake_';
    var MAX_SNOOZED_EVENTS = 200;
    var cachedSnoozedEvents = null;

    function pad2(n) {
      return n < 10 ? '0' + n : String(n);
    }

    function parseLocalDateString(dateStr) {
      var core = getCoreEngine();
      if (core && typeof core.parseLocalDateString === 'function') {
        return core.parseLocalDateString(dateStr);
      }
      return null;
    }

    function formatLocalDateString(dateObj) {
      if (!(dateObj instanceof Date) || isNaN(dateObj.getTime())) return null;
      return (
        dateObj.getFullYear() + '-' + pad2(dateObj.getMonth() + 1) + '-' + pad2(dateObj.getDate())
      );
    }

    function computeDaysUntilLocalDate(dateStr, referenceNow) {
      var core = getCoreEngine();
      if (core && typeof core.computeDaysUntilLocalDate === 'function') {
        return core.computeDaysUntilLocalDate(dateStr, referenceNow);
      }
      return null;
    }

    function isDatedOAuthCelebration(entry) {
      return Boolean(
        entry &&
        entry.date &&
        entry.source !== 'dom' &&
        entry.dateSource !== 'dom_unknown' &&
        entry.dateSource !== 'dom_parsed'
      );
    }

    function normalizeMergeName(name) {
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

    function getMergeNameTypeDateKey(item) {
      if (!item) return '';
      var name = normalizeMergeName(item.recipientName);
      var date = String(item.date || '').trim();
      if (!name || !date) return '';
      var type = String(item.celebrationType || '')
        .trim()
        .toLowerCase();
      return name + '\x00' + type + '\x00' + date;
    }

    function setLowestIndex(map, key, idx) {
      if (!key) return;
      var existingIdx = map.get(key);
      if (existingIdx === undefined || idx < existingIdx) {
        map.set(key, idx);
      }
    }

    function indexCelebrationEntry(index, item, idx) {
      if (!item) return;
      var exId = String(item.id || '').trim();
      if (exId) {
        setLowestIndex(index.byId, exId, idx);
        var pos = exId.indexOf('_', 1);
        while (pos !== -1) {
          setLowestIndex(index.byIdPrefix, exId.slice(0, pos), idx);
          pos = exId.indexOf('_', pos + 1);
        }
      }
      var exRecurring = String(item.recurringEventId || '').trim();
      if (exRecurring) {
        setLowestIndex(index.byRecurringId, exRecurring, idx);
      }
      var ntdKey = getMergeNameTypeDateKey(item);
      if (ntdKey) {
        setLowestIndex(index.byNameTypeDate, ntdKey, idx);
      }
    }

    function createCelebrationMergeIndex(list) {
      var index = {
        byId: new Map(),
        byIdPrefix: new Map(),
        byRecurringId: new Map(),
        byNameTypeDate: new Map(),
      };
      if (!Array.isArray(list)) return index;
      for (var i = 0; i < list.length; i++) {
        indexCelebrationEntry(index, list[i], i);
      }
      return index;
    }

    function updateCelebrationMergeIndexOnReplace(index, list, idx, prev, next) {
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
        return createCelebrationMergeIndex(list);
      }

      indexCelebrationEntry(index, next, idx);
      return index;
    }

    function findMatchingCelebrationIndexInIndex(index, candidate) {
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

    function mergeSingleDomCelebration(existing, incoming) {
      if (!existing) return Object.assign({}, incoming);
      if (!incoming) return Object.assign({}, existing);

      if (isDatedOAuthCelebration(existing)) {
        var mergedOAuth = Object.assign({}, existing);
        if (incoming.rawTitle && String(incoming.rawTitle).trim()) {
          mergedOAuth.rawTitle = incoming.rawTitle;
        }
        if (incoming.recipientName && String(incoming.recipientName).trim()) {
          mergedOAuth.recipientName = incoming.recipientName;
        }
        if (incoming.celebrationType && String(incoming.celebrationType).trim()) {
          mergedOAuth.celebrationType = incoming.celebrationType;
        }
        if (incoming.occasionCategory && String(incoming.occasionCategory).trim()) {
          mergedOAuth.occasionCategory = incoming.occasionCategory;
        }
        // Explicitly preserve OAuth date metadata (never overwrite with dom_unknown or DOM-parsed dates)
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
        return mergedOAuth;
      }

      var mergedDom = Object.assign({}, existing, incoming);
      var incomingUndated = !incoming.date || incoming.dateSource === 'dom_unknown';
      if (incomingUndated && existing.date && existing.dateSource !== 'dom_unknown') {
        mergedDom.date = existing.date;
        mergedDom.daysUntil = existing.daysUntil;
        mergedDom.dateSource = existing.dateSource;
      }
      return mergedDom;
    }

    function mergeDomCelebrationsWithCache(existingList, domList) {
      var base = [];
      if (Array.isArray(existingList)) {
        for (var e = 0; e < existingList.length; e++) {
          if (existingList[e]) {
            base.push(Object.assign({}, existingList[e]));
          }
        }
      }
      var incoming = Array.isArray(domList) ? domList.filter(Boolean) : [];
      var mergeIndex = createCelebrationMergeIndex(base);
      var addedCount = 0;
      var updatedCount = 0;
      var preservedOAuthCount = 0;

      for (var i = 0; i < incoming.length; i++) {
        var domEv = incoming[i];
        var matchIdx = findMatchingCelebrationIndexInIndex(mergeIndex, domEv);
        if (matchIdx === -1) {
          var newItem = Object.assign({}, domEv);
          var newIdx = base.length;
          base.push(newItem);
          indexCelebrationEntry(mergeIndex, newItem, newIdx);
          addedCount += 1;
        } else {
          var prev = base[matchIdx];
          if (isDatedOAuthCelebration(prev)) {
            preservedOAuthCount += 1;
          }
          var mergedItem = mergeSingleDomCelebration(prev, domEv);
          if (!shallowEqualCelebration(mergedItem, prev)) {
            updatedCount += 1;
            base[matchIdx] = mergedItem;
            mergeIndex = updateCelebrationMergeIndexOnReplace(
              mergeIndex,
              base,
              matchIdx,
              prev,
              mergedItem
            );
          }
        }
      }

      return {
        events: base,
        addedCount: addedCount,
        updatedCount: updatedCount,
        preservedOAuthCount: preservedOAuthCount,
        domScannedCount: incoming.length,
        changed: addedCount > 0 || updatedCount > 0,
      };
    }

    function pickPreferredCalendarTab(tabs) {
      if (!Array.isArray(tabs) || tabs.length === 0) return null;
      for (var i = 0; i < tabs.length; i++) {
        if (tabs[i] && tabs[i].active === true && tabs[i].id != null) {
          return tabs[i];
        }
      }
      for (var j = 0; j < tabs.length; j++) {
        if (tabs[j] && tabs[j].id != null) {
          return tabs[j];
        }
      }
      return null;
    }

    async function queryPreferredGoogleCalendarTab() {
      if (typeof chrome === 'undefined' || !chrome.tabs || !chrome.tabs.query) {
        return { tab: null, usedActiveTab: false, noCalendarTabOpen: false };
      }
      var queryTabs = function (queryInfo) {
        return new Promise(function (resolve) {
          try {
            chrome.tabs.query(queryInfo, function (result) {
              if (chrome.runtime && chrome.runtime.lastError) {
                resolve([]);
                return;
              }
              resolve(Array.isArray(result) ? result : []);
            });
          } catch (_) {
            resolve([]);
          }
        });
      };

      var activeTabs = await queryTabs({
        url: '*://calendar.google.com/*',
        active: true,
        currentWindow: true,
      });
      var hasExplicitlyInactiveOnly =
        activeTabs.length > 0 &&
        activeTabs.every(function (t) {
          return t && t.active === false;
        });
      if (activeTabs.length > 0 && !hasExplicitlyInactiveOnly) {
        var activeCandidate = pickPreferredCalendarTab(activeTabs);
        if (activeCandidate) {
          return { tab: activeCandidate, usedActiveTab: true, noCalendarTabOpen: false };
        }
      }

      var allTabs = await queryTabs({ url: '*://calendar.google.com/*' });
      var fallbackCandidate = pickPreferredCalendarTab(allTabs);
      if (fallbackCandidate) {
        return {
          tab: fallbackCandidate,
          usedActiveTab: fallbackCandidate.active === true,
          noCalendarTabOpen: false,
        };
      }

      return { tab: null, usedActiveTab: false, noCalendarTabOpen: true };
    }

    function getLastSyncAtAsync() {
      var chromeStorage = getChromeStorage();
      if (!chromeStorage || !chromeStorage.isAvailable('local', 'get')) {
        return Promise.resolve(cachedCelebrationsUpdatedAt || null);
      }
      return chromeStorage
        .get('local', [LAST_SYNC_AT_KEY, CACHE_UPDATED_AT_KEY])
        .then(function (getRes) {
          if (!getRes.ok) {
            return cachedCelebrationsUpdatedAt || null;
          }
          var res = getRes.data;
          var ts =
            res && typeof res[LAST_SYNC_AT_KEY] === 'number' && isFinite(res[LAST_SYNC_AT_KEY])
              ? res[LAST_SYNC_AT_KEY]
              : res &&
                  typeof res[CACHE_UPDATED_AT_KEY] === 'number' &&
                  isFinite(res[CACHE_UPDATED_AT_KEY])
                ? res[CACHE_UPDATED_AT_KEY]
                : cachedCelebrationsUpdatedAt || null;
          return ts;
        });
    }

    // In-memory cache for fast synchronous retrieval
    var memoryStorage = {};
    var cachedCelebrationsData = null;
    var cachedCelebrationsUpdatedAt = 0;
    var deferredLocalCacheTimer = null;
    var deferredLocalCacheTs = 0;
    var cachedCalendarsData = null;

    function cancelDeferredLocalCacheWrite() {
      if (deferredLocalCacheTimer !== null) {
        clearTimeout(deferredLocalCacheTimer);
        deferredLocalCacheTimer = null;
      }
      deferredLocalCacheTs = 0;
    }

    function scheduleDeferredLocalCacheWrite(data, ts) {
      var targetStorage = typeof localStorage !== 'undefined' ? localStorage : null;
      if (!targetStorage) return;
      cancelDeferredLocalCacheWrite();
      deferredLocalCacheTs = ts;
      deferredLocalCacheTimer = setTimeout(function () {
        deferredLocalCacheTimer = null;
        if (
          cachedCelebrationsUpdatedAt !== ts ||
          deferredLocalCacheTs !== ts ||
          ts < readLocalStorageCacheUpdatedAt()
        ) {
          return;
        }
        try {
          targetStorage.setItem('autogifter_cached_celebrations', JSON.stringify(data));
          targetStorage.setItem(CACHE_UPDATED_AT_KEY, String(ts));
        } catch (_) {}
      }, 0);
      if (deferredLocalCacheTimer && typeof deferredLocalCacheTimer.unref === 'function') {
        deferredLocalCacheTimer.unref();
      }
    }

    function cleanCachedDescription(desc, coreEngine) {
      var raw = typeof desc === 'string' ? desc : '';
      if (!raw) return '';
      var engine = coreEngine || getCoreEngine();
      if (engine && typeof engine.cleanExistingNotes === 'function') {
        return engine.cleanExistingNotes(raw);
      }
      return raw.trim();
    }
    var cachedIgnoredEvents = null;
    var cachedGiftHistoryData = null;
    var cachedAccountEmail = null;

    var ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF]/g;
    var ZERO_WIDTH_TEST_RE = /[\u200B-\u200D\uFEFF]/;

    function normalizeEventTitle(title) {
      if (!title) return '';
      return String(title).trim().toLowerCase().replace(/\s+/g, ' ');
    }

    function normalizeIgnoredEntry(raw) {
      if (!raw) return null;
      if (typeof raw === 'string') {
        var str = raw.trim();
        if (!str) return null;
        return {
          id: str,
          title: str,
          normalizedTitle: normalizeEventTitle(str),
          dismissedAt: Date.now(),
        };
      }
      if (typeof raw !== 'object') return null;
      var id = typeof raw.id === 'string' ? raw.id.trim() : '';
      var title = String(raw.rawTitle || raw.title || raw.recipientName || '').trim();
      var normalizedTitle = normalizeEventTitle(raw.normalizedTitle || title);
      if (!id && !normalizedTitle) return null;
      var entry = {
        id: id,
        title: title || id,
        normalizedTitle: normalizedTitle,
        dismissedAt:
          typeof raw.dismissedAt === 'number' && isFinite(raw.dismissedAt)
            ? raw.dismissedAt
            : Date.now(),
      };
      if (raw.recipientName) entry.recipientName = String(raw.recipientName).trim();
      if (raw.celebrationType) entry.celebrationType = String(raw.celebrationType).trim();
      return entry;
    }

    function normalizeIgnoredList(list) {
      if (!Array.isArray(list)) return [];
      var result = [];
      var seenIds = {};
      var seenTitles = {};
      for (var i = 0; i < list.length; i++) {
        var entry = normalizeIgnoredEntry(list[i]);
        if (!entry) continue;
        if (entry.id && seenIds[entry.id]) continue;
        if (!entry.id && entry.normalizedTitle && seenTitles[entry.normalizedTitle]) continue;
        if (entry.id) seenIds[entry.id] = true;
        if (entry.normalizedTitle) seenTitles[entry.normalizedTitle] = true;
        result.push(entry);
      }
      if (result.length > MAX_IGNORED_EVENTS) {
        result = result.slice(result.length - MAX_IGNORED_EVENTS);
      }
      return result;
    }

    function readLocalIgnoredEvents() {
      try {
        if (typeof localStorage !== 'undefined') {
          var raw = localStorage.getItem(IGNORED_EVENTS_KEY);
          if (raw) {
            return normalizeIgnoredList(JSON.parse(raw));
          }
        }
      } catch (_) {}
      return null;
    }

    function persistDualStorageJson(key, value, syncValueOrBuilder) {
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(key, JSON.stringify(value));
        }
      } catch (localErr) {
        reportStorageError('StorageWrite', localErr, { area: 'localStorage', key: key });
      }

      var writes = [];
      var payload = {};
      payload[key] = value;
      var chromeStorage = getChromeStorage();

      if (chromeStorage && chromeStorage.isAvailable('local', 'set')) {
        writes.push(
          chromeStorage.set('local', payload).then(function (setRes) {
            if (!setRes.ok && !setRes.unavailable) {
              reportStorageError(
                'StorageWrite',
                (setRes.error && setRes.error.message) ||
                  setRes.error ||
                  'chrome.storage.local.set failed',
                { area: 'local', key: key }
              );
            }
          })
        );
      }

      if (chromeStorage && chromeStorage.isAvailable('sync', 'set')) {
        writes.push(
          (function () {
            var syncPayload = payload;
            try {
              if (syncValueOrBuilder !== undefined) {
                syncPayload = {};
                syncPayload[key] =
                  typeof syncValueOrBuilder === 'function'
                    ? syncValueOrBuilder(value)
                    : syncValueOrBuilder;
              }
            } catch (err) {
              reportStorageError('StorageWrite', err, { area: 'sync', key: key });
              return Promise.resolve();
            }
            return chromeStorage.set('sync', syncPayload).then(function (setRes) {
              if (!setRes.ok && !setRes.unavailable) {
                reportStorageError(
                  'StorageWrite',
                  (setRes.error && setRes.error.message) ||
                    setRes.error ||
                    'chrome.storage.sync.set failed',
                  { area: 'sync', key: key }
                );
              }
            });
          })()
        );
      }

      if (writes.length > 0) {
        return Promise.all(writes).then(function () {
          return value;
        });
      }
      return Promise.resolve(value);
    }

    function readDualStorageArray(key, getFallback) {
      return new Promise(function (resolve) {
        var chromeStorage = getChromeStorage();

        function resolveFallback() {
          resolve({
            value: typeof getFallback === 'function' ? getFallback() : [],
            fromStorage: false,
          });
        }

        function readFromSyncFallback() {
          if (chromeStorage && chromeStorage.isAvailable('sync', 'get')) {
            chromeStorage.get('sync', [key], function (syncRes) {
              if (!syncRes.ok) {
                resolveFallback();
                return;
              }
              var syncVal = syncRes.data && syncRes.data[key];
              if (Array.isArray(syncVal)) {
                resolve({ value: syncVal, fromStorage: true });
                return;
              }
              resolveFallback();
            });
            return;
          }
          resolveFallback();
        }

        if (chromeStorage && chromeStorage.isAvailable('local', 'get')) {
          chromeStorage.get('local', [key], function (localRes) {
            if (!localRes.ok) {
              readFromSyncFallback();
              return;
            }
            var localVal = localRes.data && localRes.data[key];
            if (Array.isArray(localVal)) {
              resolve({ value: localVal, fromStorage: true });
              return;
            }
            readFromSyncFallback();
          });
          return;
        }

        readFromSyncFallback();
      });
    }

    function clearLocalCacheKeys(localStorageKeys, chromeLocalKeys, fallbackPayload) {
      try {
        if (typeof localStorage !== 'undefined' && Array.isArray(localStorageKeys)) {
          for (var i = 0; i < localStorageKeys.length; i++) {
            localStorage.removeItem(localStorageKeys[i]);
          }
        }
      } catch (_) {}

      var chromeStorage = getChromeStorage();
      if (chromeStorage) {
        if (chromeStorage.isAvailable('local', 'remove')) {
          return chromeStorage.remove('local', chromeLocalKeys).then(function () {});
        }
        if (fallbackPayload && chromeStorage.isAvailable('local', 'set')) {
          return chromeStorage.set('local', fallbackPayload).then(function () {});
        }
      }
      return Promise.resolve();
    }

    function persistIgnoredEvents(list) {
      var normalized = normalizeIgnoredList(list);
      cachedIgnoredEvents = normalized;
      return persistDualStorageJson(IGNORED_EVENTS_KEY, normalized);
    }

    function getIgnoredEvents() {
      var localFallback = readLocalIgnoredEvents();
      return readDualStorageArray(IGNORED_EVENTS_KEY, function () {
        return localFallback || cachedIgnoredEvents || [];
      }).then(function (result) {
        var list = result.fromStorage ? normalizeIgnoredList(result.value) : result.value;
        cachedIgnoredEvents = list;
        return list.slice();
      });
    }

    function isEventIgnored(eventIdOrObj, titleOrList, maybeIgnoredList) {
      var eventId = '';
      var eventTitle = '';
      var ignoredList = null;

      if (eventIdOrObj && typeof eventIdOrObj === 'object') {
        eventId = typeof eventIdOrObj.id === 'string' ? eventIdOrObj.id.trim() : '';
        eventTitle = String(
          eventIdOrObj.rawTitle || eventIdOrObj.title || eventIdOrObj.summary || ''
        ).trim();
        ignoredList = Array.isArray(titleOrList) ? titleOrList : maybeIgnoredList;
      } else {
        eventId = typeof eventIdOrObj === 'string' ? eventIdOrObj.trim() : '';
        eventTitle = typeof titleOrList === 'string' ? titleOrList.trim() : '';
        ignoredList = maybeIgnoredList;
      }

      if (!Array.isArray(ignoredList) || ignoredList.length === 0) return false;
      var normTitle = normalizeEventTitle(eventTitle);

      for (var i = 0; i < ignoredList.length; i++) {
        var entry = ignoredList[i];
        if (!entry) continue;
        if (eventId && entry.id && entry.id === eventId) {
          return true;
        }
        if (normTitle && entry.normalizedTitle && entry.normalizedTitle === normTitle) {
          return true;
        }
      }
      return false;
    }

    function buildIgnoredEventsIndex(ignoredList) {
      var ids = new Set();
      var titles = new Set();
      if (!Array.isArray(ignoredList) || ignoredList.length === 0) {
        return {
          ids: ids,
          titles: titles,
          isEmpty: true,
        };
      }
      for (var i = 0; i < ignoredList.length; i++) {
        var entry = ignoredList[i];
        if (!entry) continue;
        if (typeof entry === 'string') {
          var s = entry.trim();
          if (!s) continue;
          ids.add(s);
          var strNorm = normalizeEventTitle(s);
          if (strNorm) titles.add(strNorm);
        } else if (typeof entry === 'object') {
          var eid = entry.id !== null && entry.id !== undefined ? String(entry.id).trim() : '';
          if (eid) ids.add(eid);
          if (entry.normalizedTitle) {
            var rawNorm = String(entry.normalizedTitle);
            if (rawNorm) titles.add(rawNorm);
            var cleanNorm = normalizeEventTitle(rawNorm);
            if (cleanNorm) titles.add(cleanNorm);
          } else if (entry.title) {
            var cleanTitle = normalizeEventTitle(entry.title);
            if (cleanTitle) titles.add(cleanTitle);
          }
        }
      }
      return {
        ids: ids,
        titles: titles,
        isEmpty: ids.size === 0 && titles.size === 0,
      };
    }

    function isEventIgnoredInIndex(index, eventId, eventTitle) {
      if (!index || index.isEmpty) return false;
      var evId = eventId !== null && eventId !== undefined ? String(eventId).trim() : '';
      if (evId && index.ids.size > 0) {
        if (index.ids.has(evId)) {
          return true;
        }
        var uIdx = evId.indexOf('_');
        while (uIdx !== -1) {
          if (uIdx > 0 && index.ids.has(evId.slice(0, uIdx))) {
            return true;
          }
          uIdx = evId.indexOf('_', uIdx + 1);
        }
      }
      if (index.titles.size > 0 && typeof eventTitle === 'string' && eventTitle) {
        var normTitle = normalizeEventTitle(eventTitle);
        if (normTitle && index.titles.has(normTitle)) {
          return true;
        }
        if (ZERO_WIDTH_TEST_RE.test(eventTitle)) {
          var safeNormTitle = normalizeEventTitle(eventTitle.replace(ZERO_WIDTH_RE, ''));
          if (safeNormTitle && index.titles.has(safeNormTitle)) {
            return true;
          }
        }
      }
      return false;
    }

    function filterIgnoredCelebrations(events, ignoredList) {
      if (!Array.isArray(events) || events.length === 0) return [];
      if (!Array.isArray(ignoredList) || ignoredList.length === 0) return events;
      var index = buildIgnoredEventsIndex(ignoredList);
      if (index.isEmpty) return events;
      return events.filter(function (ev) {
        if (!ev || typeof ev !== 'object') {
          return !isEventIgnoredInIndex(index, ev, '');
        }
        var evTitle = String(ev.rawTitle || ev.title || ev.summary || '').trim();
        return !isEventIgnoredInIndex(index, ev.id, evTitle);
      });
    }

    async function ignoreEvent(eventOrMeta) {
      var entry = normalizeIgnoredEntry(eventOrMeta);
      var existing = await getIgnoredEvents();
      if (!entry) return existing;

      var alreadyPresent = existing.some(function (item) {
        if (entry.id && item.id && item.id === entry.id) return true;
        if (entry.normalizedTitle && item.normalizedTitle === entry.normalizedTitle) return true;
        return false;
      });
      var nextList = alreadyPresent ? existing : existing.concat([entry]);
      var saved = await persistIgnoredEvents(nextList);

      // Prune the dismissed event from cached celebrations immediately
      var cached = await getCachedCelebrationsAsync();
      if (Array.isArray(cached) && cached.length > 0) {
        var filtered = filterIgnoredCelebrations(cached, saved);
        if (filtered.length !== cached.length) {
          await saveCachedCelebrations(filtered);
        }
      }

      // Clear any active snooze for the dismissed event
      await unsnoozeEvent(eventOrMeta);

      return saved;
    }

    async function restoreIgnoredEvent(idOrTitleOrObj) {
      var targetId = '';
      var targetTitle = '';
      if (idOrTitleOrObj && typeof idOrTitleOrObj === 'object') {
        targetId = typeof idOrTitleOrObj.id === 'string' ? idOrTitleOrObj.id.trim() : '';
        targetTitle = String(
          idOrTitleOrObj.rawTitle || idOrTitleOrObj.title || idOrTitleOrObj.normalizedTitle || ''
        ).trim();
      } else if (typeof idOrTitleOrObj === 'string') {
        targetId = idOrTitleOrObj.trim();
        targetTitle = idOrTitleOrObj.trim();
      }
      var normTargetTitle = normalizeEventTitle(targetTitle);
      var existing = await getIgnoredEvents();
      var nextList = existing.filter(function (item) {
        if (!item) return false;
        if (targetId && item.id && item.id === targetId) return false;
        if (normTargetTitle && item.normalizedTitle && item.normalizedTitle === normTargetTitle) {
          return false;
        }
        return true;
      });
      return persistIgnoredEvents(nextList);
    }

    function normalizeSyncWindowDays(value) {
      var num = Number(value);
      if (isFinite(num) && num > 0) {
        return Math.round(num);
      }
      return DEFAULT_SETTINGS.syncWindowDays;
    }

    function normalizeAlertHour(value) {
      if (value === null || value === undefined || value === '') {
        return DEFAULT_SETTINGS.alertHour;
      }
      var num = Number(value);
      if (isFinite(num)) {
        var rounded = Math.round(num);
        if (rounded >= 0 && rounded <= 23) {
          return rounded;
        }
      }
      return DEFAULT_SETTINGS.alertHour;
    }

    function normalizeReminderChannel(value) {
      var str = typeof value === 'string' ? value.trim().toLowerCase() : '';
      if (str === 'popup' || str === 'email' || str === 'both') {
        return str;
      }
      return DEFAULT_SETTINGS.reminderChannel;
    }

    function normalizeRemindersMuted(value) {
      return value === true;
    }

    function normalizeShowBadge(value) {
      return value !== false;
    }

    function normalizeDesktopNotificationsEnabled(value) {
      return value === true;
    }

    function normalizeDigestCadence(value) {
      var str = typeof value === 'string' ? value.trim().toLowerCase() : '';
      if (str === 'daily' || str === 'weekly' || str === 'off') {
        return str;
      }
      return DEFAULT_SETTINGS.digestCadence;
    }

    function normalizeHourWithDefault(value, fallbackHour) {
      if (value === null || value === undefined || value === '') {
        return fallbackHour;
      }
      var num = Number(value);
      if (isFinite(num)) {
        var rounded = Math.round(num);
        if (rounded >= 0 && rounded <= 23) {
          return rounded;
        }
      }
      return fallbackHour;
    }

    function normalizeQuietHoursEnabled(value) {
      return value === true;
    }

    function normalizeRecipientRegion(value) {
      if (typeof value !== 'string') return null;
      var upper = value.trim().toUpperCase();
      if (upper === 'US' || upper === 'CA') return 'US';
      if (upper === 'GLOBAL' || upper === 'INTL' || upper === 'INTERNATIONAL') return 'GLOBAL';
      return null;
    }

    function normalizeSettingsObject(obj) {
      if (!Array.isArray(obj.reminders)) {
        obj.reminders = [7, 3];
      }
      obj.remindersMuted = normalizeRemindersMuted(obj.remindersMuted);
      obj.alertHour = normalizeAlertHour(obj.alertHour);
      obj.reminderChannel = normalizeReminderChannel(obj.reminderChannel);
      obj.showBadge = normalizeShowBadge(obj.showBadge);
      obj.desktopNotificationsEnabled = normalizeDesktopNotificationsEnabled(
        obj.desktopNotificationsEnabled
      );
      obj.digestCadence = normalizeDigestCadence(obj.digestCadence);
      obj.digestHour = normalizeHourWithDefault(obj.digestHour, DEFAULT_SETTINGS.digestHour);
      obj.quietHoursEnabled = normalizeQuietHoursEnabled(obj.quietHoursEnabled);
      obj.quietHoursStart = normalizeHourWithDefault(
        obj.quietHoursStart,
        DEFAULT_SETTINGS.quietHoursStart
      );
      obj.quietHoursEnd = normalizeHourWithDefault(
        obj.quietHoursEnd,
        DEFAULT_SETTINGS.quietHoursEnd
      );
      var resolvedAutoEnrich = obj.autoEnrichOnSync === true || obj.autoEnrichBackground === true;
      obj.autoEnrichOnSync = resolvedAutoEnrich;
      obj.autoEnrichBackground = resolvedAutoEnrich;
      obj.syncWindowDays = normalizeSyncWindowDays(obj.syncWindowDays);
      obj.selectedCalendarIds = normalizeSelectedCalendarIds(obj.selectedCalendarIds);
      obj.recipientRegion = normalizeRecipientRegion(obj.recipientRegion);
      return obj;
    }

    function normalizeSelectedCalendarIds(value) {
      if (value === null || value === undefined) {
        return null;
      }
      if (!Array.isArray(value)) {
        return null;
      }
      var seen = {};
      var cleaned = [];
      for (var i = 0; i < value.length; i++) {
        var id = typeof value[i] === 'string' ? value[i].trim() : '';
        if (!id) continue;
        var key = id.toLowerCase();
        if (!seen[key]) {
          seen[key] = true;
          cleaned.push(id);
        }
      }
      return cleaned;
    }

    function isContactsBirthdaysCalendar(cal) {
      if (!cal) return false;
      var id = String(cal.id || '').toLowerCase();
      var summary = String(cal.summary || '').toLowerCase();
      return (
        id.indexOf('contacts@group.v.calendar.google.com') !== -1 ||
        id.indexOf('#contacts') !== -1 ||
        summary.indexOf('birthday') !== -1
      );
    }

    function getDefaultSelectedCalendarIds(calendars) {
      if (!Array.isArray(calendars) || calendars.length === 0) {
        return ['primary'];
      }
      var ids = [];
      var seen = {};
      for (var i = 0; i < calendars.length; i++) {
        var cal = calendars[i];
        if (!cal || !cal.id) continue;
        if (cal.deleted === true || cal.hidden === true) continue;
        var role = cal.accessRole || 'owner';
        var isPrimary = cal.primary === true || cal.id === 'primary';
        var isBirthdays = isContactsBirthdaysCalendar(cal);
        var isOwnedOrShared =
          role === 'owner' || role === 'writer' || (role === 'reader' && cal.selected !== false);
        if (isPrimary || isBirthdays || isOwnedOrShared) {
          var key = String(cal.id).toLowerCase();
          if (!seen[key]) {
            seen[key] = true;
            ids.push(cal.id);
          }
        }
      }
      return ids.length > 0 ? ids : ['primary'];
    }

    function getCachedCalendars() {
      if (Array.isArray(cachedCalendarsData) && cachedCalendarsData.length > 0) {
        return cachedCalendarsData;
      }
      try {
        if (typeof localStorage !== 'undefined') {
          var raw = localStorage.getItem(CACHED_CALENDARS_KEY);
          if (raw) {
            var parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length > 0) {
              cachedCalendarsData = parsed;
              return parsed;
            }
          }
        }
      } catch (_) {}
      return [];
    }

    function getCachedCalendarsAsync() {
      var mem = getCachedCalendars();
      if (mem && mem.length > 0) {
        return Promise.resolve(mem);
      }
      var chromeStorage = getChromeStorage();
      if (chromeStorage && chromeStorage.isAvailable('local', 'get')) {
        return chromeStorage.get('local', [CACHED_CALENDARS_KEY]).then(function (getRes) {
          var data = getRes.ok && getRes.data && getRes.data[CACHED_CALENDARS_KEY];
          if (Array.isArray(data) && data.length > 0) {
            cachedCalendarsData = data;
            return data;
          }
          return [];
        });
      }
      return Promise.resolve([]);
    }

    function saveCachedCalendars(calendars) {
      var list = Array.isArray(calendars) ? calendars : [];
      cachedCalendarsData = list;
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(CACHED_CALENDARS_KEY, JSON.stringify(list));
        }
      } catch (_) {}
      var chromeStorage = getChromeStorage();
      if (chromeStorage && chromeStorage.isAvailable('local', 'set')) {
        var payload = {};
        payload[CACHED_CALENDARS_KEY] = list;
        return chromeStorage.set('local', payload).then(function () {
          return list;
        });
      }
      return Promise.resolve(list);
    }

    function looksLikeEmail(value) {
      if (typeof value !== 'string') return false;
      var trimmed = value.trim();
      return trimmed.indexOf('@') > 0 && trimmed.indexOf(' ') === -1;
    }

    function extractPrimaryAccountEmail(calendars) {
      if (!Array.isArray(calendars)) return null;
      for (var i = 0; i < calendars.length; i++) {
        var cal = calendars[i];
        if (cal && cal.primary === true && looksLikeEmail(cal.id)) {
          return cal.id.trim();
        }
      }
      return null;
    }

    function getConnectedAccountEmail() {
      if (looksLikeEmail(cachedAccountEmail)) {
        return cachedAccountEmail;
      }
      try {
        if (typeof localStorage !== 'undefined') {
          var raw = localStorage.getItem(CONNECTED_ACCOUNT_EMAIL_KEY);
          if (looksLikeEmail(raw)) {
            cachedAccountEmail = raw.trim();
            return cachedAccountEmail;
          }
        }
      } catch (_) {}
      var fromCals = extractPrimaryAccountEmail(getCachedCalendars());
      if (fromCals) {
        cachedAccountEmail = fromCals;
        return fromCals;
      }
      return null;
    }

    function getConnectedAccountEmailAsync() {
      var mem = getConnectedAccountEmail();
      if (mem) {
        return Promise.resolve(mem);
      }
      var chromeStorage = getChromeStorage();
      if (chromeStorage && chromeStorage.isAvailable('local', 'get')) {
        return chromeStorage
          .get('local', [CONNECTED_ACCOUNT_EMAIL_KEY, CACHED_CALENDARS_KEY])
          .then(function (getRes) {
            if (!getRes.ok) {
              return null;
            }
            var res = getRes.data;
            var storedEmail = res && res[CONNECTED_ACCOUNT_EMAIL_KEY];
            if (looksLikeEmail(storedEmail)) {
              cachedAccountEmail = storedEmail.trim();
              return cachedAccountEmail;
            }
            var calEmail = extractPrimaryAccountEmail(res && res[CACHED_CALENDARS_KEY]);
            if (calEmail) {
              cachedAccountEmail = calEmail;
              return calEmail;
            }
            return null;
          });
      }
      return Promise.resolve(null);
    }

    function saveConnectedAccountEmail(email) {
      var normalized = looksLikeEmail(email) ? email.trim() : null;
      cachedAccountEmail = normalized;
      try {
        if (typeof localStorage !== 'undefined') {
          if (normalized) {
            localStorage.setItem(CONNECTED_ACCOUNT_EMAIL_KEY, normalized);
          } else {
            localStorage.removeItem(CONNECTED_ACCOUNT_EMAIL_KEY);
          }
        }
      } catch (_) {}
      var chromeStorage = getChromeStorage();
      if (chromeStorage) {
        if (normalized && chromeStorage.isAvailable('local', 'set')) {
          var payload = {};
          payload[CONNECTED_ACCOUNT_EMAIL_KEY] = normalized;
          return chromeStorage.set('local', payload).then(function () {
            return normalized;
          });
        }
        if (!normalized && chromeStorage.isAvailable('local', 'remove')) {
          return chromeStorage.remove('local', [CONNECTED_ACCOUNT_EMAIL_KEY]).then(function () {
            return null;
          });
        }
        if (!normalized && chromeStorage.isAvailable('local', 'set')) {
          var clearPayload = {};
          clearPayload[CONNECTED_ACCOUNT_EMAIL_KEY] = null;
          return chromeStorage.set('local', clearPayload).then(function () {
            return null;
          });
        }
      }
      return Promise.resolve(normalized);
    }

    function clearConnectedAccountEmail() {
      return saveConnectedAccountEmail(null);
    }

    function clearCachedCalendars() {
      cachedCalendarsData = null;
      var fallbackPayload = {};
      fallbackPayload[CACHED_CALENDARS_KEY] = [];
      return clearLocalCacheKeys([CACHED_CALENDARS_KEY], [CACHED_CALENDARS_KEY], fallbackPayload);
    }

    function clearCachedCelebrations() {
      cancelDeferredLocalCacheWrite();
      cachedCelebrationsData = [];
      cachedCelebrationsUpdatedAt = 0;
      if (typeof chrome !== 'undefined' && chrome.action && chrome.action.setBadgeText) {
        try {
          chrome.action.setBadgeText({ text: '' });
        } catch (_) {}
      }
      var fallbackPayload = {
        autogifter_cached_celebrations: [],
        yearly_sync_status: null,
      };
      fallbackPayload[CACHE_UPDATED_AT_KEY] = 0;
      fallbackPayload[LAST_SYNC_AT_KEY] = 0;
      return clearLocalCacheKeys(
        ['autogifter_cached_celebrations', CACHE_UPDATED_AT_KEY, LAST_SYNC_AT_KEY],
        [
          'autogifter_cached_celebrations',
          CACHE_UPDATED_AT_KEY,
          LAST_SYNC_AT_KEY,
          'yearly_sync_status',
        ],
        fallbackPayload
      );
    }

    function readLocalCelebrationsCache() {
      try {
        if (typeof localStorage !== 'undefined') {
          var raw = localStorage.getItem('autogifter_cached_celebrations');
          if (raw) {
            var parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length > 0) {
              return parsed;
            }
          }
        }
      } catch (_) {}
      return null;
    }

    function readLocalStorageCacheUpdatedAt() {
      try {
        if (typeof localStorage !== 'undefined') {
          var raw = localStorage.getItem(CACHE_UPDATED_AT_KEY);
          if (raw) {
            var parsed = Number(raw);
            if (isFinite(parsed) && parsed > 0) {
              return parsed;
            }
          }
        }
      } catch (_) {}
      return 0;
    }

    // Pre-load from localStorage if available (instant synchronous lookup)
    cachedCelebrationsData = readLocalCelebrationsCache();
    cachedCelebrationsUpdatedAt = readLocalStorageCacheUpdatedAt();

    function getCachedCelebrations() {
      if (cachedCelebrationsData && Array.isArray(cachedCelebrationsData)) {
        return cachedCelebrationsData;
      }
      var parsed = readLocalCelebrationsCache();
      if (parsed) {
        cachedCelebrationsData = parsed;
        return parsed;
      }
      return null;
    }

    function getCachedCelebrationsAsync() {
      var mem = getCachedCelebrations();
      if (mem && mem.length > 0) {
        return Promise.resolve(mem);
      }
      var chromeStorage = getChromeStorage();
      if (chromeStorage && chromeStorage.isAvailable('local', 'get')) {
        return chromeStorage
          .get('local', ['autogifter_cached_celebrations'])
          .then(function (getRes) {
            var data = getRes.ok && getRes.data && getRes.data.autogifter_cached_celebrations;
            if (Array.isArray(data) && data.length > 0) {
              cachedCelebrationsData = data;
              return data;
            }
            return [];
          });
      }
      return Promise.resolve([]);
    }

    function saveCachedCelebrations(events, updatedAtOrOptions) {
      var toSave = Array.isArray(events) ? events : [];
      var explicitTs = null;
      if (typeof updatedAtOrOptions === 'number' && isFinite(updatedAtOrOptions)) {
        explicitTs = updatedAtOrOptions;
      } else if (
        updatedAtOrOptions &&
        typeof updatedAtOrOptions === 'object' &&
        typeof updatedAtOrOptions.updatedAt === 'number' &&
        isFinite(updatedAtOrOptions.updatedAt)
      ) {
        explicitTs = updatedAtOrOptions.updatedAt;
      }

      var localMaxTs = Math.max(cachedCelebrationsUpdatedAt, readLocalStorageCacheUpdatedAt());
      var candidateTs = explicitTs !== null ? explicitTs : Math.max(Date.now(), localMaxTs);

      if (candidateTs < localMaxTs) {
        return Promise.resolve(false);
      }

      function commitLocal(ts, deferLocalStorage) {
        cachedCelebrationsData = toSave;
        cachedCelebrationsUpdatedAt = ts;
        if (deferLocalStorage) {
          scheduleDeferredLocalCacheWrite(toSave, ts);
          return;
        }
        cancelDeferredLocalCacheWrite();
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem('autogifter_cached_celebrations', JSON.stringify(toSave));
            localStorage.setItem(CACHE_UPDATED_AT_KEY, String(ts));
          }
        } catch (_) {}
      }

      var chromeStorage = getChromeStorage();
      if (chromeStorage && chromeStorage.isAvailable('local')) {
        if (chromeStorage.isAvailable('local', 'get')) {
          return new Promise(function (resolve) {
            chromeStorage.get('local', [CACHE_UPDATED_AT_KEY], function (getRes) {
              if (!getRes.ok && getRes.error instanceof Error) {
                commitLocal(candidateTs, false);
                resolve(true);
                return;
              }
              var res = getRes.ok ? getRes.data : null;
              var storedTs =
                res &&
                typeof res[CACHE_UPDATED_AT_KEY] === 'number' &&
                isFinite(res[CACHE_UPDATED_AT_KEY])
                  ? res[CACHE_UPDATED_AT_KEY]
                  : 0;
              if (storedTs > candidateTs) {
                if (storedTs >= cachedCelebrationsUpdatedAt) {
                  cancelDeferredLocalCacheWrite();
                  cachedCelebrationsUpdatedAt = storedTs;
                }
                chromeStorage.get('local', ['autogifter_cached_celebrations'], function (cacheRes) {
                  if (
                    cacheRes.ok &&
                    storedTs >= cachedCelebrationsUpdatedAt &&
                    cacheRes.data &&
                    Array.isArray(cacheRes.data.autogifter_cached_celebrations)
                  ) {
                    cachedCelebrationsData = cacheRes.data.autogifter_cached_celebrations;
                  }
                  resolve(false);
                });
                return;
              }

              commitLocal(candidateTs, true);
              var payload = { autogifter_cached_celebrations: toSave };
              payload[CACHE_UPDATED_AT_KEY] = candidateTs;
              chromeStorage.set('local', payload, function () {
                resolve(true);
              });
            });
          });
        }

        commitLocal(candidateTs, true);
        var fallbackPayload = { autogifter_cached_celebrations: toSave };
        fallbackPayload[CACHE_UPDATED_AT_KEY] = candidateTs;
        chromeStorage.set('local', fallbackPayload, function () {});
        return Promise.resolve(true);
      }

      commitLocal(candidateTs, false);
      return Promise.resolve(true);
    }

    function getSettings() {
      return new Promise(function (resolve) {
        var localData = null;
        var syncData = null;
        var webLocalData = null;

        try {
          if (typeof localStorage !== 'undefined') {
            var raw = localStorage.getItem('autogifter_settings');
            if (raw) webLocalData = JSON.parse(raw);
          }
        } catch (_) {}

        var chromeStorage = getChromeStorage();
        var hasLocal = Boolean(chromeStorage && chromeStorage.isAvailable('local', 'get'));
        var hasSync = Boolean(chromeStorage && chromeStorage.isAvailable('sync', 'get'));

        if (!hasLocal && !hasSync) {
          var merged = Object.assign({}, DEFAULT_SETTINGS, memoryStorage, webLocalData || {});
          normalizeSettingsObject(merged);
          resolve(merged);
          return;
        }

        var localPending = hasLocal;
        var syncPending = hasSync;
        var fallbackTimer = null;

        function checkComplete() {
          if (!localPending && !syncPending) {
            if (fallbackTimer) {
              clearTimeout(fallbackTimer);
              fallbackTimer = null;
            }
            var result = Object.assign(
              {},
              DEFAULT_SETTINGS,
              memoryStorage,
              webLocalData || {},
              syncData || {},
              localData || {}
            );
            normalizeSettingsObject(result);
            resolve(result);
          }
        }

        fallbackTimer = setTimeout(function () {
          if (localPending || syncPending) {
            localPending = false;
            syncPending = false;
            checkComplete();
          }
        }, 500);

        var settingsKeys = [
          'affiliateTag',
          'defaultTone',
          'reminders',
          'autoEnrichOnSync',
          'remindersMuted',
          'alertHour',
          'reminderChannel',
          'showBadge',
          'desktopNotificationsEnabled',
          'digestCadence',
          'digestHour',
          'quietHoursEnabled',
          'quietHoursStart',
          'quietHoursEnd',
          'autoEnrichBackground',
          'floristAffiliateId',
          'hasConnectedCalendar',
          'gchatWebhookUrl',
          'syncWindowDays',
          'selectedCalendarIds',
          'recipientRegion',
        ];

        if (hasLocal) {
          chromeStorage.get('local', settingsKeys, function (res) {
            if (res.ok) {
              localData = res.data || null;
            }
            localPending = false;
            checkComplete();
          });
        }

        if (hasSync) {
          chromeStorage.get('sync', settingsKeys, function (res) {
            if (res.ok) {
              syncData = res.data || null;
            }
            syncPending = false;
            checkComplete();
          });
        }
      });
    }

    function didCelebrationFetchSettingsChange(existing, next) {
      var prevWindow = normalizeSyncWindowDays(existing && existing.syncWindowDays);
      var nextWindow = normalizeSyncWindowDays(next && next.syncWindowDays);
      if (prevWindow !== nextWindow) return true;

      var prevCals = normalizeSelectedCalendarIds(existing && existing.selectedCalendarIds);
      var nextCals = normalizeSelectedCalendarIds(next && next.selectedCalendarIds);
      return JSON.stringify(prevCals) !== JSON.stringify(nextCals);
    }

    function saveSettings(settings) {
      return new Promise(function (resolve) {
        getSettings().then(function (existing) {
          var toSave = Object.assign({}, DEFAULT_SETTINGS, existing, settings);
          if (settings && typeof settings.autoEnrichOnSync === 'boolean') {
            toSave.autoEnrichOnSync = settings.autoEnrichOnSync;
            toSave.autoEnrichBackground = settings.autoEnrichOnSync;
          } else if (settings && typeof settings.autoEnrichBackground === 'boolean') {
            toSave.autoEnrichOnSync = settings.autoEnrichBackground;
            toSave.autoEnrichBackground = settings.autoEnrichBackground;
          }
          normalizeSettingsObject(toSave);
          if (didCelebrationFetchSettingsChange(existing, toSave)) {
            cancelDeferredLocalCacheWrite();
            cachedCelebrationsData = null;
          }
          Object.assign(memoryStorage, toSave);

          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem('autogifter_settings', JSON.stringify(toSave));
            }
          } catch (localErr) {
            reportStorageError('StorageWrite', localErr, {
              area: 'localStorage',
              key: 'autogifter_settings',
            });
          }

          var chromeStorage = getChromeStorage();
          if (chromeStorage) {
            if (chromeStorage.isAvailable('local', 'set')) {
              chromeStorage.set('local', toSave, function (setRes) {
                if (!setRes.ok && !setRes.unavailable) {
                  reportStorageError(
                    'StorageWrite',
                    (setRes.error && setRes.error.message) ||
                      setRes.error ||
                      'chrome.storage.local.set failed',
                    { area: 'local', key: 'autogifter_settings' }
                  );
                }
              });
            }
            if (chromeStorage.isAvailable('sync', 'set')) {
              chromeStorage.set('sync', toSave, function (setRes) {
                if (!setRes.ok && !setRes.unavailable) {
                  reportStorageError(
                    'StorageWrite',
                    (setRes.error && setRes.error.message) ||
                      setRes.error ||
                      'chrome.storage.sync.set failed',
                    { area: 'sync', key: 'autogifter_settings' }
                  );
                }
                resolve(toSave);
              });
              return;
            }
          }
          resolve(toSave);
        });
      });
    }

    function clearSettings() {
      return new Promise(function (resolve) {
        cancelDeferredLocalCacheWrite();
        cachedCelebrationsData = null;
        cachedCelebrationsUpdatedAt = 0;
        cachedCalendarsData = null;
        cachedIgnoredEvents = null;
        enrichmentSnapshotsMemory = null;
        cachedGiftHistoryData = null;
        cachedAccountEmail = null;
        cachedRecipientProfiles = null;
        lastRecipientProfilesSyncStatus = {
          syncAvailable: false,
          syncedCount: 0,
          totalCount: 0,
          bucketCount: 0,
          quotaExceeded: false,
          lastSyncError: null,
          updatedAt: 0,
        };
        hasGrantedConsentInMemory = false;
        memoryStorage = {};
        clearSessionAuthToken();
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.removeItem('autogifter_settings');
            localStorage.removeItem('autogifter_cached_celebrations');
            localStorage.removeItem(CACHE_UPDATED_AT_KEY);
            localStorage.removeItem(CACHED_CALENDARS_KEY);
            localStorage.removeItem(IGNORED_EVENTS_KEY);
            localStorage.removeItem(ENRICHMENT_SNAPSHOTS_KEY);
            localStorage.removeItem(GIFT_HISTORY_KEY);
            localStorage.removeItem(CONNECTED_ACCOUNT_EMAIL_KEY);
            localStorage.removeItem(RECIPIENT_PROFILES_KEY);
          }
        } catch (_) {}
        var chromeStorage = getChromeStorage();
        if (chromeStorage) {
          if (chromeStorage.isAvailable('local', 'clear')) {
            chromeStorage.clear('local', function () {});
          }
          if (chromeStorage.isAvailable('sync', 'clear')) {
            chromeStorage.clear('sync', function () {
              resolve();
            });
            return;
          }
        }
        resolve();
      });
    }

    function resolveCelebrationYear(obj) {
      if (obj && typeof obj.year === 'number' && isFinite(obj.year) && obj.year >= 1970) {
        return Math.round(obj.year);
      }
      var dateStr = (obj && (obj.eventDate || obj.date)) || '';
      if (dateStr) {
        var parsed = parseLocalDateString(String(dateStr));
        if (parsed) return parsed.year;
        var dt = new Date(dateStr);
        if (!isNaN(dt.getTime())) return dt.getFullYear();
      }
      if (obj && obj.timestamp) {
        var ts = new Date(obj.timestamp);
        if (!isNaN(ts.getTime())) return ts.getFullYear();
      }
      return new Date().getFullYear();
    }

    function normalizeDateKey(dateStr) {
      if (!dateStr) return '';
      var str = String(dateStr).trim();
      var parsed = parseLocalDateString(str);
      if (parsed) {
        return parsed.year + '-' + pad2(parsed.month) + '-' + pad2(parsed.day);
      }
      var dt = new Date(str);
      if (!isNaN(dt.getTime())) {
        return formatLocalDateString(dt) || '';
      }
      return '';
    }

    function normalizeRecipientKey(name) {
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

    function sanitizeRecipientTags(tagsInput) {
      if (!Array.isArray(tagsInput)) return [];
      var cleaned = [];
      var seen = {};
      for (var i = 0; i < tagsInput.length && cleaned.length < MAX_RECIPIENT_TAGS; i++) {
        if (typeof tagsInput[i] !== 'string') continue;
        var tag = tagsInput[i]
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, MAX_RECIPIENT_TAG_LENGTH)
          .trim();
        if (!tag) continue;
        var lower = tag.toLowerCase();
        if (seen[lower]) continue;
        seen[lower] = true;
        cleaned.push(tag);
      }
      return cleaned;
    }

    function sanitizeDeliveryZip(rawZip) {
      if (rawZip === null || rawZip === undefined) return '';
      var trimmed = String(rawZip).trim().slice(0, 16);
      if (!trimmed) return '';
      var core = getCoreEngine();
      if (core && typeof core.validateDeliveryPostalCode === 'function') {
        var check = core.validateDeliveryPostalCode(trimmed);
        return check.isSupported && check.normalized ? check.normalized : trimmed;
      }
      var usMatch = trimmed.match(/^(\d{5})(?:[-\s]?\d{4})?$/);
      if (usMatch) return usMatch[1];
      var compact = trimmed.toUpperCase().replace(/\s+/g, '');
      var caMatch = compact.match(
        /^([ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z])(\d[ABCEGHJ-NPRSTV-Z]\d)$/
      );
      if (caMatch) return caMatch[1] + ' ' + caMatch[2];
      return trimmed;
    }

    function sanitizeProfileFloralPreferences(rawPrefs) {
      var core = getCoreEngine();
      if (core && typeof core.sanitizeFloralPreferences === 'function') {
        return core.sanitizeFloralPreferences(rawPrefs);
      }
      var src = rawPrefs && typeof rawPrefs === 'object' ? rawPrefs : {};
      var validCats = ['bouquet', 'plant', 'balloon', 'basket'];
      var rawCat =
        typeof src.floralCategory === 'string' ? src.floralCategory.trim().toLowerCase() : '';
      var floralCategory = validCats.indexOf(rawCat) !== -1 ? rawCat : '';
      var cleanList = function (list) {
        if (!Array.isArray(list)) return [];
        var out = [];
        var seen = {};
        for (var i = 0; i < list.length && out.length < 12; i++) {
          var v = String(list[i] || '')
            .trim()
            .toLowerCase();
          if (!v || seen[v]) continue;
          seen[v] = true;
          out.push(v);
        }
        return out;
      };
      return {
        floralCategory: floralCategory,
        colors: cleanList(src.colors),
        stemTypes: cleanList(src.stemTypes),
        vaseIncluded: Boolean(src.vaseIncluded),
        petSafe: Boolean(src.petSafe),
      };
    }

    function cloneFloralPreferences(prefs) {
      var clean = sanitizeProfileFloralPreferences(prefs);
      return {
        floralCategory: clean.floralCategory,
        colors: clean.colors.slice(),
        stemTypes: clean.stemTypes.slice(),
        vaseIncluded: Boolean(clean.vaseIncluded),
        petSafe: Boolean(clean.petSafe),
      };
    }

    function sanitizeReminderDaysOverride(input) {
      if (!Array.isArray(input) || input.length === 0) return null;
      var seen = {};
      var cleaned = [];
      for (var i = 0; i < input.length; i++) {
        var num = Number(input[i]);
        if (!isFinite(num)) continue;
        var rounded = Math.round(num);
        if (rounded < 0 || rounded > 28) continue;
        if (seen[rounded]) continue;
        seen[rounded] = true;
        cleaned.push(rounded);
      }
      if (cleaned.length === 0) return null;
      cleaned.sort(function (a, b) {
        return b - a;
      });
      return cleaned.slice(0, MAX_REMINDER_OVERRIDES);
    }

    function resolveEffectiveReminderDays(recipientName, settings, profilesMap) {
      var fallback =
        settings && Array.isArray(settings.reminders)
          ? settings.reminders.slice()
          : DEFAULT_SETTINGS.reminders.slice();
      var key = normalizeRecipientKey(recipientName);
      if (key && profilesMap && typeof profilesMap === 'object' && profilesMap[key]) {
        var customDays = sanitizeReminderDaysOverride(profilesMap[key].reminderDays);
        if (customDays && customDays.length > 0) {
          return customDays;
        }
      }
      return fallback;
    }

    function sanitizeGiftIdea(raw, fallbackIndex) {
      if (!raw || typeof raw !== 'object') return null;
      var rawName = typeof raw.name === 'string' ? raw.name : '';
      var name = rawName
        .replace(/[\r\n]+/g, ' ')
        .trim()
        .slice(0, MAX_GIFT_IDEA_NAME_LENGTH)
        .trim();
      if (!name) return null;

      var rawId =
        typeof raw.id === 'string' || typeof raw.id === 'number'
          ? String(raw.id)
              .trim()
              .replace(/[^a-zA-Z0-9_-]/g, '')
              .slice(0, 48)
          : '';
      var id =
        rawId ||
        'idea-' +
          Date.now().toString(36) +
          '-' +
          (typeof fallbackIndex === 'number'
            ? fallbackIndex
            : Math.random().toString(36).slice(2, 6));

      var rawStatus = typeof raw.status === 'string' ? raw.status.trim().toLowerCase() : '';
      var status = VALID_GIFT_IDEA_STATUSES.indexOf(rawStatus) !== -1 ? rawStatus : 'idea';

      var updatedAt =
        typeof raw.updatedAt === 'number' && isFinite(raw.updatedAt) ? raw.updatedAt : Date.now();

      var item = {
        id: id,
        name: name,
        status: status,
        updatedAt: updatedAt,
      };

      var cleanUrl = sanitizeHttpsGiftUrl(raw.url, MAX_GIFT_URL_LENGTH);
      if (cleanUrl) {
        item.url = cleanUrl;
      }

      if (
        raw.estimatedPrice !== undefined &&
        raw.estimatedPrice !== null &&
        raw.estimatedPrice !== ''
      ) {
        var parsedPrice =
          typeof raw.estimatedPrice === 'number'
            ? raw.estimatedPrice
            : Number(String(raw.estimatedPrice).replace(/[$,\s]/g, ''));
        if (isFinite(parsedPrice) && parsedPrice > 0 && parsedPrice <= MAX_TARGET_BUDGET_AMOUNT) {
          item.estimatedPrice = Math.round(parsedPrice * 100) / 100;
        }
      }

      if (typeof raw.note === 'string') {
        var cleanNote = raw.note
          .replace(/[\r\n]+/g, ' ')
          .trim()
          .slice(0, MAX_GIFT_IDEA_NOTE_LENGTH)
          .trim();
        if (cleanNote) {
          item.note = cleanNote;
        }
      }

      return item;
    }

    function sanitizeRecipientGiftIdeas(rawIdeas) {
      if (!Array.isArray(rawIdeas)) return [];
      var out = [];
      var seenIds = {};
      for (var i = 0; i < rawIdeas.length && out.length < MAX_RECIPIENT_GIFT_IDEAS; i++) {
        var item = sanitizeGiftIdea(rawIdeas[i], i);
        if (!item) continue;
        if (Object.prototype.hasOwnProperty.call(seenIds, item.id)) continue;
        seenIds[item.id] = true;
        out.push(item);
      }
      return out;
    }

    function cloneRecipientGiftIdeas(ideas) {
      if (!Array.isArray(ideas) || ideas.length === 0) return [];
      var out = [];
      for (var i = 0; i < ideas.length; i++) {
        var item = ideas[i];
        if (!item || typeof item !== 'object') continue;
        var copy = {
          id: item.id,
          name: item.name,
          status: item.status,
          updatedAt: item.updatedAt,
        };
        if (item.url) copy.url = item.url;
        if (typeof item.estimatedPrice === 'number' && isFinite(item.estimatedPrice)) {
          copy.estimatedPrice = item.estimatedPrice;
        }
        if (item.note) copy.note = item.note;
        out.push(copy);
      }
      return out;
    }

    function sanitizeTargetBudget(raw) {
      if (raw === null || raw === undefined || raw === '') return null;
      if (typeof raw === 'number') {
        if (!isFinite(raw) || raw <= 0 || raw > MAX_TARGET_BUDGET_AMOUNT) return null;
        return Math.round(raw * 100) / 100;
      }
      if (typeof raw === 'string') {
        var trimmed = raw.trim().toLowerCase();
        if (!trimmed || trimmed === 'all' || trimmed === 'none') return null;
        if (VALID_TARGET_BUDGET_TIERS.indexOf(trimmed) !== -1) return trimmed;
        if (trimmed === 'under $30' || trimmed === '<$30') return 'under_30';
        if (trimmed === 'under $60' || trimmed === '<$60') return 'under_60';
        if (trimmed === '$80+' || trimmed === '80+') return '80_plus';
        var numericStr = trimmed.replace(/[$,\s]/g, '');
        if (/^\d+(?:\.\d{1,2})?$/.test(numericStr)) {
          var num = Number(numericStr);
          if (isFinite(num) && num > 0 && num <= MAX_TARGET_BUDGET_AMOUNT) {
            return Math.round(num * 100) / 100;
          }
        }
      }
      return null;
    }

    function resolveBudgetFilterFromTargetBudget(targetBudget) {
      var sanitized = sanitizeTargetBudget(targetBudget);
      if (sanitized === null) return 'all';
      if (typeof sanitized === 'string') return sanitized;
      if (sanitized <= 30) return 'under_30';
      if (sanitized <= 60) return 'under_60';
      if (sanitized >= 80) return '80_plus';
      return 'all';
    }

    function sanitizeShippingField(value, maxLen) {
      if (value === null || value === undefined) return '';
      var raw = String(value);
      var cleaned = '';
      for (var i = 0; i < raw.length; i++) {
        var code = raw.charCodeAt(i);
        cleaned += code < 32 || code === 127 ? ' ' : raw.charAt(i);
      }
      return cleaned.replace(/\s+/g, ' ').trim().slice(0, maxLen).trim();
    }

    function sanitizeRecipientPhone(rawPhone) {
      return sanitizeShippingField(rawPhone, MAX_RECIPIENT_PHONE_LENGTH);
    }

    function sanitizeShippingAddress(rawAddress) {
      if (!rawAddress || typeof rawAddress !== 'object' || Array.isArray(rawAddress)) {
        return null;
      }
      var street = sanitizeShippingField(rawAddress.street, MAX_SHIPPING_STREET_LENGTH);
      var unit = sanitizeShippingField(rawAddress.unit, MAX_SHIPPING_UNIT_LENGTH);
      var city = sanitizeShippingField(rawAddress.city, MAX_SHIPPING_CITY_LENGTH);
      var state = sanitizeShippingField(rawAddress.state, MAX_SHIPPING_STATE_LENGTH);
      var postalCode = sanitizeDeliveryZip(
        sanitizeShippingField(rawAddress.postalCode, MAX_SHIPPING_POSTAL_LENGTH)
      );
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

    function cloneShippingAddress(addr) {
      var sanitized = sanitizeShippingAddress(addr);
      if (!sanitized) return null;
      return {
        street: sanitized.street,
        unit: sanitized.unit,
        city: sanitized.city,
        state: sanitized.state,
        postalCode: sanitized.postalCode,
      };
    }

    function sanitizeRecipientProfile(raw) {
      if (!raw || typeof raw !== 'object') return null;
      var rawTone = typeof raw.tone === 'string' ? raw.tone.trim().toLowerCase() : '';
      var tone = VALID_PROFILE_TONES.indexOf(rawTone) !== -1 ? rawTone : 'warm';
      var rawRel =
        typeof raw.relationship === 'string' ? raw.relationship.trim().toLowerCase() : '';
      var relationship = VALID_PROFILE_RELATIONSHIPS.indexOf(rawRel) !== -1 ? rawRel : 'friend';
      var notes =
        typeof raw.notes === 'string' ? raw.notes.trim().slice(0, MAX_RECIPIENT_NOTE_LENGTH) : '';
      var tags = sanitizeRecipientTags(raw.tags);
      var deliveryZip = sanitizeDeliveryZip(raw.deliveryZip);
      var shippingAddress = sanitizeShippingAddress(raw.shippingAddress);
      if (shippingAddress && shippingAddress.postalCode) {
        deliveryZip = shippingAddress.postalCode;
      } else if (shippingAddress && deliveryZip) {
        shippingAddress.postalCode = deliveryZip;
      }
      var recipientPhone = sanitizeRecipientPhone(raw.recipientPhone);
      var floralPreferences = sanitizeProfileFloralPreferences(raw.floralPreferences);
      var reminderDays = sanitizeReminderDaysOverride(raw.reminderDays);
      var giftIdeas = sanitizeRecipientGiftIdeas(raw.giftIdeas);
      var targetBudget = sanitizeTargetBudget(raw.targetBudget);
      var updatedAt =
        typeof raw.updatedAt === 'number' && isFinite(raw.updatedAt) ? raw.updatedAt : Date.now();
      var profile = {
        tone: tone,
        relationship: relationship,
        notes: notes,
        tags: tags,
        deliveryZip: deliveryZip,
        floralPreferences: floralPreferences,
        updatedAt: updatedAt,
      };
      if (shippingAddress) {
        profile.shippingAddress = shippingAddress;
      }
      if (recipientPhone) {
        profile.recipientPhone = recipientPhone;
      }
      if (reminderDays) {
        profile.reminderDays = reminderDays;
      }
      if (giftIdeas.length > 0) {
        profile.giftIdeas = giftIdeas;
      }
      if (targetBudget !== null) {
        profile.targetBudget = targetBudget;
      }
      return profile;
    }

    function cloneRecipientProfile(profile) {
      if (!profile || typeof profile !== 'object') return null;
      var copy = {
        tone: profile.tone,
        relationship: profile.relationship,
        notes: profile.notes,
        tags: Array.isArray(profile.tags) ? profile.tags.slice() : [],
        deliveryZip: typeof profile.deliveryZip === 'string' ? profile.deliveryZip : '',
        floralPreferences: cloneFloralPreferences(profile.floralPreferences),
        updatedAt: profile.updatedAt,
      };
      var addrCopy = cloneShippingAddress(profile.shippingAddress);
      if (addrCopy) {
        copy.shippingAddress = addrCopy;
      }
      var phoneCopy = sanitizeRecipientPhone(profile.recipientPhone);
      if (phoneCopy) {
        copy.recipientPhone = phoneCopy;
      }
      var customDays = sanitizeReminderDaysOverride(profile.reminderDays);
      if (customDays) {
        copy.reminderDays = customDays;
      }
      var clonedIdeas = cloneRecipientGiftIdeas(profile.giftIdeas);
      if (clonedIdeas.length > 0) {
        copy.giftIdeas = clonedIdeas;
      }
      var clonedBudget = sanitizeTargetBudget(profile.targetBudget);
      if (clonedBudget !== null) {
        copy.targetBudget = clonedBudget;
      }
      return copy;
    }

    function resolveRecipientDeliveryZip(recipientName, profilesMap) {
      var key = normalizeRecipientKey(recipientName);
      if (!key || !profilesMap || typeof profilesMap !== 'object') {
        return undefined;
      }
      var profile = profilesMap[key];
      if (!profile || typeof profile.deliveryZip !== 'string') {
        return undefined;
      }
      var trimmed = profile.deliveryZip.trim();
      return trimmed || undefined;
    }

    function extractCalendarEventDateIso(eventLike) {
      if (!eventLike || typeof eventLike !== 'object') {
        return undefined;
      }
      var raw =
        (typeof eventLike.date === 'string' && eventLike.date) ||
        (eventLike.start && typeof eventLike.start.date === 'string' && eventLike.start.date) ||
        (eventLike.start &&
          typeof eventLike.start.dateTime === 'string' &&
          eventLike.start.dateTime.slice(0, 10)) ||
        '';
      var m = String(raw)
        .trim()
        .match(/^(\d{4}-\d{2}-\d{2})/);
      return m ? m[1] : undefined;
    }

    function normalizeRecipientProfilesMap(rawMap) {
      var out = {};
      if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return out;
      var keys = Object.keys(rawMap);
      for (var i = 0; i < keys.length; i++) {
        var normKey = normalizeRecipientKey(keys[i]);
        if (!normKey) continue;
        var sanitized = sanitizeRecipientProfile(rawMap[keys[i]]);
        if (!sanitized) continue;
        if (!out[normKey] || sanitized.updatedAt >= out[normKey].updatedAt) {
          out[normKey] = sanitized;
        }
      }
      var allKeys = Object.keys(out);
      if (allKeys.length > MAX_RECIPIENT_PROFILES) {
        allKeys.sort(function (a, b) {
          return (out[b].updatedAt || 0) - (out[a].updatedAt || 0);
        });
        var trimmed = {};
        for (var j = 0; j < MAX_RECIPIENT_PROFILES; j++) {
          trimmed[allKeys[j]] = out[allKeys[j]];
        }
        return trimmed;
      }
      return out;
    }

    function readLocalRecipientProfilesSync() {
      try {
        if (typeof localStorage !== 'undefined') {
          var raw = localStorage.getItem(RECIPIENT_PROFILES_KEY);
          if (raw) {
            return normalizeRecipientProfilesMap(JSON.parse(raw));
          }
        }
      } catch (_) {}
      return null;
    }

    function cloneRecipientProfilesMap(map) {
      var copy = {};
      if (!map || typeof map !== 'object') return copy;
      var keys = Object.keys(map);
      for (var i = 0; i < keys.length; i++) {
        copy[keys[i]] = cloneRecipientProfile(map[keys[i]]);
      }
      return copy;
    }

    function getSyncRecipientProfileBucketKeys() {
      var keys = [];
      for (var i = 0; i < MAX_SYNC_RECIPIENT_PROFILE_BUCKETS; i++) {
        keys.push(RECIPIENT_PROFILES_SYNC_BUCKET_PREFIX + i);
      }
      return keys;
    }

    function mergeRecipientProfilesMaps(localMap, syncMap) {
      var merged = {};
      var normalizedLocal = normalizeRecipientProfilesMap(localMap);
      var normalizedSync = normalizeRecipientProfilesMap(syncMap);

      var localKeys = Object.keys(normalizedLocal);
      for (var i = 0; i < localKeys.length; i++) {
        merged[localKeys[i]] = cloneRecipientProfile(normalizedLocal[localKeys[i]]);
      }

      var syncKeys = Object.keys(normalizedSync);
      for (var j = 0; j < syncKeys.length; j++) {
        var key = syncKeys[j];
        var syncProfile = normalizedSync[key];
        var existingLocal = merged[key];
        if (!existingLocal || (syncProfile.updatedAt || 0) > (existingLocal.updatedAt || 0)) {
          merged[key] = cloneRecipientProfile(syncProfile);
        }
      }

      return normalizeRecipientProfilesMap(merged);
    }

    function buildSyncRecipientProfileBuckets(profilesMap) {
      var normalized = normalizeRecipientProfilesMap(profilesMap);
      var sortedKeys = Object.keys(normalized).sort(function (a, b) {
        return (normalized[b].updatedAt || 0) - (normalized[a].updatedAt || 0);
      });

      var buckets = [];
      var currentBucket = {};
      var currentBucketIndex = 0;
      var syncedCount = 0;
      var truncated = false;

      for (var i = 0; i < sortedKeys.length; i++) {
        if (currentBucketIndex >= MAX_SYNC_RECIPIENT_PROFILE_BUCKETS) {
          truncated = true;
          break;
        }
        var key = sortedKeys[i];
        var profile = normalized[key];
        var bucketKey = RECIPIENT_PROFILES_SYNC_BUCKET_PREFIX + currentBucketIndex;
        var candidate = Object.assign({}, currentBucket);
        candidate[key] = profile;
        var candidateBytes = utf8ByteLength(bucketKey) + utf8ByteLength(JSON.stringify(candidate));

        if (candidateBytes <= MAX_SYNC_RECIPIENT_PROFILE_BUCKET_BYTES) {
          currentBucket = candidate;
          syncedCount += 1;
          continue;
        }

        if (Object.keys(currentBucket).length > 0) {
          buckets.push(currentBucket);
          currentBucketIndex += 1;
          currentBucket = {};
          if (currentBucketIndex >= MAX_SYNC_RECIPIENT_PROFILE_BUCKETS) {
            truncated = true;
            break;
          }
          var nextBucketKey = RECIPIENT_PROFILES_SYNC_BUCKET_PREFIX + currentBucketIndex;
          var singleBucket = {};
          singleBucket[key] = profile;
          var singleBytes =
            utf8ByteLength(nextBucketKey) + utf8ByteLength(JSON.stringify(singleBucket));
          if (singleBytes <= MAX_SYNC_RECIPIENT_PROFILE_BUCKET_BYTES) {
            currentBucket = singleBucket;
            syncedCount += 1;
          } else {
            truncated = true;
          }
        } else {
          // Single profile alone exceeds bucket budget; skip from sync
          truncated = true;
        }
      }

      if (Object.keys(currentBucket).length > 0) {
        buckets.push(currentBucket);
      }

      return {
        buckets: buckets,
        syncedCount: syncedCount,
        totalCount: sortedKeys.length,
        truncated: truncated || syncedCount < sortedKeys.length,
      };
    }

    function getRecipientProfilesSyncStatus() {
      var chromeStorage = getChromeStorage();
      var syncAvailable = Boolean(
        chromeStorage &&
        chromeStorage.isAvailable('sync', 'get') &&
        chromeStorage.isAvailable('sync', 'set')
      );
      return Object.assign({}, lastRecipientProfilesSyncStatus, {
        syncAvailable: syncAvailable,
      });
    }

    function persistRecipientProfilesMap(map) {
      var normalized = normalizeRecipientProfilesMap(map);
      cachedRecipientProfiles = normalized;
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(RECIPIENT_PROFILES_KEY, JSON.stringify(normalized));
        }
      } catch (_) {}

      var chromeStorage = getChromeStorage();
      var hasLocal = Boolean(chromeStorage && chromeStorage.isAvailable('local', 'set'));
      var hasSync = Boolean(chromeStorage && chromeStorage.isAvailable('sync', 'set'));

      var bucketPlan = buildSyncRecipientProfileBuckets(normalized);
      lastRecipientProfilesSyncStatus = {
        syncAvailable: hasSync,
        syncedCount: hasSync ? bucketPlan.syncedCount : 0,
        totalCount: bucketPlan.totalCount,
        bucketCount: hasSync ? bucketPlan.buckets.length : 0,
        quotaExceeded: hasSync ? bucketPlan.truncated : false,
        lastSyncError:
          hasSync && bucketPlan.truncated
            ? 'Chrome sync storage limit reached; older profiles remain saved locally.'
            : null,
        updatedAt: Date.now(),
      };

      if (!hasLocal && !hasSync) {
        return Promise.resolve(cloneRecipientProfilesMap(normalized));
      }

      return new Promise(function (resolve) {
        var localPending = hasLocal;
        var syncPending = hasSync;
        var settled = false;

        function checkComplete() {
          if (!settled && !localPending && !syncPending) {
            settled = true;
            resolve(cloneRecipientProfilesMap(normalized));
          }
        }

        if (hasLocal) {
          var payload = {};
          payload[RECIPIENT_PROFILES_KEY] = normalized;
          chromeStorage.set('local', payload, function () {
            localPending = false;
            checkComplete();
          });
        }

        if (hasSync) {
          var syncPayload = {};
          for (var i = 0; i < bucketPlan.buckets.length; i++) {
            syncPayload[RECIPIENT_PROFILES_SYNC_BUCKET_PREFIX + i] = bucketPlan.buckets[i];
          }
          var keysToRemove = [RECIPIENT_PROFILES_KEY];
          for (var j = bucketPlan.buckets.length; j < MAX_SYNC_RECIPIENT_PROFILE_BUCKETS; j++) {
            keysToRemove.push(RECIPIENT_PROFILES_SYNC_BUCKET_PREFIX + j);
          }
          var hasRemove = chromeStorage.isAvailable('sync', 'remove');
          if (!hasRemove) {
            for (var r = 0; r < keysToRemove.length; r++) {
              syncPayload[keysToRemove[r]] = null;
            }
          }

          var finishSync = function () {
            syncPending = false;
            checkComplete();
          };

          var cleanupUnused = function () {
            if (hasRemove && keysToRemove.length > 0) {
              chromeStorage.remove('sync', keysToRemove, function () {
                finishSync();
              });
              return;
            }
            finishSync();
          };

          if (Object.keys(syncPayload).length === 0) {
            cleanupUnused();
          } else {
            chromeStorage.set('sync', syncPayload, function (setRes) {
              if (!setRes.ok) {
                var errMsg =
                  (setRes.error && setRes.error.message) ||
                  (setRes.error ? String(setRes.error) : 'Chrome sync quota exceeded');
                lastRecipientProfilesSyncStatus = {
                  syncAvailable: true,
                  syncedCount: 0,
                  totalCount: bucketPlan.totalCount,
                  bucketCount: 0,
                  quotaExceeded: true,
                  lastSyncError: errMsg,
                  updatedAt: Date.now(),
                };
                finishSync();
                return;
              }
              cleanupUnused();
            });
          }
        }
      });
    }

    function listRecipientProfiles() {
      var chromeStorage = getChromeStorage();
      var hasLocal = Boolean(chromeStorage && chromeStorage.isAvailable('local', 'get'));
      var hasSync = Boolean(chromeStorage && chromeStorage.isAvailable('sync', 'get'));

      if (!hasLocal && !hasSync) {
        var fallbackMap = cachedRecipientProfiles || readLocalRecipientProfilesSync() || {};
        cachedRecipientProfiles = fallbackMap;
        return Promise.resolve(cloneRecipientProfilesMap(fallbackMap));
      }

      return new Promise(function (resolve) {
        var localPending = hasLocal;
        var syncPending = hasSync;
        var localOk = false;
        var localStoredMap = null;
        var syncOk = false;
        var syncStoredMap = null;
        var settled = false;

        function checkComplete() {
          if (settled || localPending || syncPending) return;
          settled = true;

          if (!localOk && !syncOk) {
            var errFallback = cachedRecipientProfiles || readLocalRecipientProfilesSync() || {};
            cachedRecipientProfiles = errFallback;
            resolve(cloneRecipientProfilesMap(errFallback));
            return;
          }

          var localMap = localStoredMap || readLocalRecipientProfilesSync() || {};
          var syncMap = syncStoredMap || {};
          var merged = mergeRecipientProfilesMaps(localMap, syncMap);
          cachedRecipientProfiles = merged;

          var totalCount = Object.keys(merged).length;
          var syncedCount = Object.keys(syncMap).length;
          if (hasSync && !lastRecipientProfilesSyncStatus.quotaExceeded) {
            lastRecipientProfilesSyncStatus = Object.assign({}, lastRecipientProfilesSyncStatus, {
              syncAvailable: true,
              totalCount: totalCount,
              syncedCount:
                syncedCount > 0
                  ? Math.min(syncedCount, totalCount)
                  : Math.min(lastRecipientProfilesSyncStatus.syncedCount || totalCount, totalCount),
            });
          } else {
            lastRecipientProfilesSyncStatus = Object.assign({}, lastRecipientProfilesSyncStatus, {
              syncAvailable: hasSync,
              totalCount: totalCount,
            });
          }

          // Hydrate local storage if sync provided newer or missing profiles
          if (syncStoredMap && Object.keys(syncStoredMap).length > 0) {
            var localChanged = false;
            var mergedKeys = Object.keys(merged);
            for (var k = 0; k < mergedKeys.length; k++) {
              var mk = mergedKeys[k];
              if (!localMap[mk] || (merged[mk].updatedAt || 0) > (localMap[mk].updatedAt || 0)) {
                localChanged = true;
                break;
              }
            }
            if (localChanged) {
              try {
                if (typeof localStorage !== 'undefined') {
                  localStorage.setItem(RECIPIENT_PROFILES_KEY, JSON.stringify(merged));
                }
              } catch (_) {}
              if (hasLocal && chromeStorage.isAvailable('local', 'set')) {
                var hydratePayload = {};
                hydratePayload[RECIPIENT_PROFILES_KEY] = merged;
                chromeStorage.set('local', hydratePayload, function () {});
              }
            }
          }

          resolve(cloneRecipientProfilesMap(merged));
        }

        if (hasLocal) {
          chromeStorage.get('local', [RECIPIENT_PROFILES_KEY], function (getRes) {
            if (getRes.ok) {
              localOk = true;
              var stored = getRes.data && getRes.data[RECIPIENT_PROFILES_KEY];
              if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
                localStoredMap = normalizeRecipientProfilesMap(stored);
              }
            }
            localPending = false;
            checkComplete();
          });
        }

        if (hasSync) {
          var syncKeys = [RECIPIENT_PROFILES_KEY].concat(getSyncRecipientProfileBucketKeys());
          chromeStorage.get('sync', syncKeys, function (getRes) {
            if (getRes.ok) {
              syncOk = true;
              var combinedSync = {};
              var foundAny = false;
              var res = getRes.data;
              if (res && typeof res === 'object') {
                for (var i = 0; i < syncKeys.length; i++) {
                  var chunk = res[syncKeys[i]];
                  if (chunk && typeof chunk === 'object' && !Array.isArray(chunk)) {
                    var chunkKeys = Object.keys(chunk);
                    if (chunkKeys.length > 0) {
                      foundAny = true;
                      combinedSync = mergeRecipientProfilesMaps(combinedSync, chunk);
                    }
                  }
                }
              }
              if (foundAny) {
                syncStoredMap = combinedSync;
              }
            }
            syncPending = false;
            checkComplete();
          });
        }
      });
    }

    function pickNonSecretSettingsForBackup(rawSettings) {
      var out = {};
      if (!rawSettings || typeof rawSettings !== 'object' || Array.isArray(rawSettings)) {
        return out;
      }
      for (var i = 0; i < NON_SECRET_BACKUP_SETTINGS_KEYS.length; i++) {
        var key = NON_SECRET_BACKUP_SETTINGS_KEYS[i];
        if (
          Object.prototype.hasOwnProperty.call(rawSettings, key) &&
          rawSettings[key] !== undefined
        ) {
          var val = rawSettings[key];
          if (Array.isArray(val)) {
            out[key] = val.slice();
          } else {
            out[key] = val;
          }
        }
      }
      return out;
    }

    async function exportFullBackupJson(options) {
      var opts = options && typeof options === 'object' ? options : {};
      var celebrations = Array.isArray(opts.celebrations)
        ? opts.celebrations.slice()
        : await getCachedCelebrationsAsync();
      var recipientProfiles = await listRecipientProfiles();
      var giftHistory = await getCelebrationHistory();
      var ignoredEvents = await getIgnoredEvents();
      var allSettings = await getSettings();
      var nonSecretSettings = pickNonSecretSettingsForBackup(allSettings);

      return {
        schemaVersion: BACKUP_SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        app: 'yearly-extension',
        data: {
          celebrations: Array.isArray(celebrations) ? celebrations : [],
          recipientProfiles: recipientProfiles || {},
          giftHistory: Array.isArray(giftHistory) ? giftHistory : [],
          ignoredEvents: Array.isArray(ignoredEvents) ? ignoredEvents : [],
          settings: nonSecretSettings,
        },
      };
    }

    function escapeCsvCell(value) {
      var str = value === null || value === undefined ? '' : String(value);
      if (/^[\t\r\n]*[=+\-@]/.test(str) || /^[\t\r]/.test(str)) {
        str = "'" + str;
      }
      if (/[",\r\n]/.test(str)) {
        return '"' + str.replace(/"/g, '""') + '"';
      }
      return str;
    }

    function formatLastGiftSentForCsv(record) {
      if (!record || typeof record !== 'object') return '';
      var label = String(record.giftName || record.brand || 'Gift sent').trim();
      var datePart = '';
      if (record.eventDate) {
        datePart = String(record.eventDate).trim();
      } else if (record.timestamp) {
        datePart = String(record.timestamp).slice(0, 10);
      } else if (record.year) {
        datePart = String(record.year);
      }
      return datePart ? label + ' (' + datePart + ')' : label;
    }

    async function exportCelebrationsCsv(options) {
      var opts = options && typeof options === 'object' ? options : {};
      var celebrations = Array.isArray(opts.celebrations)
        ? opts.celebrations.slice()
        : await getCachedCelebrationsAsync();
      var profiles = await listRecipientProfiles();
      var giftHistory = await getCelebrationHistory();

      var headers = [
        'Recipient Name',
        'Occasion',
        'Date',
        'Relationship',
        'Tone',
        'Tags',
        'Notes',
        'Last Gift Sent',
      ];
      var lines = [headers.map(escapeCsvCell).join(',')];

      var list = Array.isArray(celebrations) ? celebrations : [];
      for (var i = 0; i < list.length; i++) {
        var c = list[i] || {};
        var recipientName = String(c.recipientName || c.name || c.title || '').trim();
        var occasion = String(c.celebrationType || c.type || c.occasion || 'birthday').trim();
        var dateStr = String(c.date || c.eventDate || '').trim();
        var normKey = normalizeRecipientKey(recipientName);
        var profile = normKey && profiles[normKey] ? profiles[normKey] : null;

        var lastGift = null;
        if (Array.isArray(giftHistory)) {
          for (var g = 0; g < giftHistory.length; g++) {
            var rec = giftHistory[g];
            if (!rec || rec.status === 'undone') continue;
            if (
              (c.id && rec.eventId && String(rec.eventId) === String(c.id)) ||
              (normKey && normalizeRecipientKey(rec.recipientName) === normKey)
            ) {
              lastGift = rec;
              break;
            }
          }
        }

        var row = [
          recipientName,
          occasion,
          dateStr,
          profile ? profile.relationship : '',
          profile ? profile.tone : '',
          profile && Array.isArray(profile.tags) ? profile.tags.join('; ') : '',
          profile ? profile.notes : '',
          formatLastGiftSentForCsv(lastGift),
        ];
        lines.push(row.map(escapeCsvCell).join(','));
      }

      return lines.join('\r\n');
    }

    function stripIcsControlChars(value) {
      var str = value === null || value === undefined ? '' : String(value);
      var out = '';
      for (var i = 0; i < str.length; i++) {
        var code = str.charCodeAt(i);
        if (code === 0x09 || code === 0x0a || code === 0x0d || (code >= 0x20 && code !== 0x7f)) {
          out += str.charAt(i);
        }
      }
      return out;
    }

    function escapeIcsText(value) {
      var cleaned = stripIcsControlChars(value).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      return cleaned
        .replace(/\\/g, '\\\\')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,')
        .replace(/\n/g, '\\n');
    }

    function getUtf8OctetLengthForCodePoint(codePoint) {
      if (codePoint <= 0x7f) return 1;
      if (codePoint <= 0x7ff) return 2;
      if (codePoint <= 0xffff) return 3;
      return 4;
    }

    function foldIcsLine(line, maxOctets) {
      var str = line === null || line === undefined ? '' : String(line);
      var limit = typeof maxOctets === 'number' && maxOctets >= 10 ? maxOctets : 75;
      if (!str) return '';

      var chunks = [];
      var current = '';
      var currentOctets = 0;

      for (var i = 0; i < str.length; i++) {
        var codeUnit = str.charCodeAt(i);
        var ch = str.charAt(i);
        var codePoint = codeUnit;
        if (codeUnit >= 0xd800 && codeUnit <= 0xdbff && i + 1 < str.length) {
          var nextUnit = str.charCodeAt(i + 1);
          if (nextUnit >= 0xdc00 && nextUnit <= 0xdfff) {
            codePoint = ((codeUnit - 0xd800) << 10) + (nextUnit - 0xdc00) + 0x10000;
            ch += str.charAt(i + 1);
            i += 1;
          }
        }
        var charOctets = getUtf8OctetLengthForCodePoint(codePoint);
        if (currentOctets + charOctets > limit && current.length > 0) {
          chunks.push(current);
          current = ' ' + ch;
          currentOctets = 1 + charOctets;
        } else {
          current += ch;
          currentOctets += charOctets;
        }
      }

      if (current.length > 0) {
        chunks.push(current);
      }

      return chunks.join('\r\n');
    }

    function isIcsLeapYear(year) {
      return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    }

    function padIcsTwoDigits(n) {
      return n < 10 ? '0' + String(n) : String(n);
    }

    function padIcsFourDigits(n) {
      var s = String(n);
      while (s.length < 4) s = '0' + s;
      return s;
    }

    function parseCelebrationDateForIcs(celebration, fallbackYear) {
      var c = celebration && typeof celebration === 'object' ? celebration : {};
      var maxDaysPerMonth = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
      var year = null;
      var month = null;
      var day = null;

      var rawDate =
        c.date ||
        c.eventDate ||
        (c.start && typeof c.start === 'object' ? c.start.date || c.start.dateTime : '') ||
        '';
      var dateStr = String(rawDate || '').trim();

      if (dateStr) {
        var isoMatch = dateStr.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
        if (isoMatch) {
          year = parseInt(isoMatch[1], 10);
          month = parseInt(isoMatch[2], 10);
          day = parseInt(isoMatch[3], 10);
        } else {
          var compactMatch = dateStr.match(/^(\d{4})(\d{2})(\d{2})(?:T|$)/);
          if (compactMatch) {
            year = parseInt(compactMatch[1], 10);
            month = parseInt(compactMatch[2], 10);
            day = parseInt(compactMatch[3], 10);
          } else {
            var monthDayMatch = dateStr.match(/^(?:--)?(\d{1,2})[-/](\d{1,2})$/);
            if (monthDayMatch) {
              month = parseInt(monthDayMatch[1], 10);
              day = parseInt(monthDayMatch[2], 10);
            }
          }
        }
      }

      if (month === null || day === null) {
        var rawMonth = Number(c.month);
        var rawDay = Number(c.day);
        if (Number.isInteger(rawMonth) && Number.isInteger(rawDay)) {
          month = rawMonth;
          day = rawDay;
          var rawYear = Number(c.year);
          if (Number.isInteger(rawYear) && rawYear >= 1900 && rawYear <= 9999) {
            year = rawYear;
          }
        }
      }

      if (
        !Number.isInteger(month) ||
        month < 1 ||
        month > 12 ||
        !Number.isInteger(day) ||
        day < 1 ||
        day > maxDaysPerMonth[month - 1]
      ) {
        return null;
      }

      var resolvedYear =
        Number.isInteger(year) && year >= 1900 && year <= 9999 ? year : fallbackYear;

      if (month === 2 && day === 29 && !isIcsLeapYear(resolvedYear)) {
        while (!isIcsLeapYear(resolvedYear)) {
          resolvedYear += 1;
        }
      }

      var dtStart = padIcsFourDigits(resolvedYear) + padIcsTwoDigits(month) + padIcsTwoDigits(day);
      var nextUtc = new Date(Date.UTC(resolvedYear, month - 1, day + 1));
      var dtEnd =
        padIcsFourDigits(nextUtc.getUTCFullYear()) +
        padIcsTwoDigits(nextUtc.getUTCMonth() + 1) +
        padIcsTwoDigits(nextUtc.getUTCDate());

      return {
        year: resolvedYear,
        month: month,
        day: day,
        dtStart: dtStart,
        dtEnd: dtEnd,
      };
    }

    function formatIcsDtstamp(dateObj) {
      var d = dateObj instanceof Date && !isNaN(dateObj.getTime()) ? dateObj : new Date();
      return (
        padIcsFourDigits(d.getUTCFullYear()) +
        padIcsTwoDigits(d.getUTCMonth() + 1) +
        padIcsTwoDigits(d.getUTCDate()) +
        'T' +
        padIcsTwoDigits(d.getUTCHours()) +
        padIcsTwoDigits(d.getUTCMinutes()) +
        padIcsTwoDigits(d.getUTCSeconds()) +
        'Z'
      );
    }

    function formatIcsCategory(occasion) {
      var lower = String(occasion || 'birthday')
        .trim()
        .toLowerCase();
      if (lower === 'birthday') return 'Birthday';
      if (lower === 'anniversary') return 'Anniversary';
      if (lower === 'other' || lower === 'milestone' || lower === 'celebration') return 'Other';
      return lower ? lower.charAt(0).toUpperCase() + lower.slice(1) : 'Birthday';
    }

    function buildIcsSummary(recipientName, occasion) {
      var name = stripIcsControlChars(recipientName).trim();
      var lower = String(occasion || 'birthday')
        .trim()
        .toLowerCase();
      var label =
        lower === 'anniversary' ? 'Anniversary' : lower === 'birthday' ? 'Birthday' : 'Celebration';
      if (!name) return label;
      if (new RegExp('\\b' + label + '\\b', 'i').test(name)) {
        return name;
      }
      return name + "'s " + label;
    }

    function sanitizeIcsUidToken(raw) {
      var token = String(raw || '')
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64);
      return token || 'celebration';
    }

    async function exportCelebrationsIcs(options) {
      var opts = options && typeof options === 'object' ? options : {};
      var celebrations = Array.isArray(opts.celebrations)
        ? opts.celebrations.slice()
        : await getCachedCelebrationsAsync();
      var profiles = await listRecipientProfiles();

      var now = opts.now instanceof Date && !isNaN(opts.now.getTime()) ? opts.now : new Date();
      var dtStamp = formatIcsDtstamp(now);
      var fallbackYear = now.getUTCFullYear();

      var lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Yearly//Celebrations//EN',
        'CALSCALE:GREGORIAN',
      ];

      var usedUids = {};
      var list = Array.isArray(celebrations) ? celebrations : [];
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (!c || typeof c !== 'object') continue;

        var parsedDate = parseCelebrationDateForIcs(c, fallbackYear);
        if (!parsedDate) continue;

        var recipientName = String(c.recipientName || c.name || c.title || '').trim();
        var occasion = String(c.celebrationType || c.type || c.occasion || 'birthday').trim();
        var normKey = normalizeRecipientKey(recipientName);
        var profile = normKey && profiles[normKey] ? profiles[normKey] : null;

        var uidSeed = c.id
          ? String(c.id)
          : (normKey || 'event') +
            '-' +
            occasion +
            '-' +
            padIcsTwoDigits(parsedDate.month) +
            padIcsTwoDigits(parsedDate.day);
        var uidToken = sanitizeIcsUidToken(uidSeed);
        var uid = 'yearly-' + uidToken + '@yearly.click';
        if (usedUids[uid]) {
          uid = 'yearly-' + uidToken + '-' + (i + 1) + '@yearly.click';
        }
        usedUids[uid] = true;

        var summary = buildIcsSummary(recipientName, occasion);
        var category = formatIcsCategory(occasion);

        var descParts = [];
        if (profile && profile.relationship) {
          descParts.push('Relationship: ' + stripIcsControlChars(profile.relationship).trim());
        }
        if (profile && profile.tone) {
          descParts.push('Tone: ' + stripIcsControlChars(profile.tone).trim());
        }
        if (profile && Array.isArray(profile.tags) && profile.tags.length > 0) {
          var cleanTags = profile.tags
            .map(function (t) {
              return stripIcsControlChars(t).trim();
            })
            .filter(Boolean);
          if (cleanTags.length > 0) {
            descParts.push('Tags: ' + cleanTags.join(', '));
          }
        }
        var rawNotes =
          (profile && profile.notes ? String(profile.notes) : '') ||
          (c.notes ? String(c.notes) : '');
        var cleanNotes = stripIcsControlChars(rawNotes).trim();
        if (cleanNotes) {
          descParts.push('Notes: ' + cleanNotes);
        }

        lines.push('BEGIN:VEVENT');
        lines.push(foldIcsLine('UID:' + uid));
        lines.push('DTSTAMP:' + dtStamp);
        lines.push('DTSTART;VALUE=DATE:' + parsedDate.dtStart);
        lines.push('DTEND;VALUE=DATE:' + parsedDate.dtEnd);
        if (c.repeatYearly !== false) {
          lines.push('RRULE:FREQ=YEARLY');
        }
        lines.push(foldIcsLine('SUMMARY:' + escapeIcsText(summary)));
        lines.push(foldIcsLine('CATEGORIES:' + escapeIcsText(category)));
        if (descParts.length > 0) {
          lines.push(foldIcsLine('DESCRIPTION:' + escapeIcsText(descParts.join('\n'))));
        }
        lines.push('END:VEVENT');
      }

      lines.push('END:VCALENDAR');
      return lines.join('\r\n');
    }

    function parseAndValidateBackupJson(rawInput) {
      var parsed = rawInput;
      if (typeof rawInput === 'string') {
        var trimmed = rawInput.trim();
        if (!trimmed) {
          return { ok: false, error: 'Backup file is empty.' };
        }
        try {
          parsed = JSON.parse(trimmed);
        } catch (_err) {
          return { ok: false, error: 'Invalid JSON file. Please select a Yearly backup (.json).' };
        }
      }

      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, error: 'Backup file must be a JSON object.' };
      }

      var schemaVersion =
        typeof parsed.schemaVersion === 'number' && isFinite(parsed.schemaVersion)
          ? parsed.schemaVersion
          : null;
      if (schemaVersion === null || schemaVersion < 1 || schemaVersion > BACKUP_SCHEMA_VERSION) {
        return {
          ok: false,
          error: 'Unsupported or missing backup schemaVersion.',
        };
      }

      var data = parsed.data;
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return { ok: false, error: 'Backup file is missing a valid "data" section.' };
      }

      if (data.celebrations !== undefined && !Array.isArray(data.celebrations)) {
        return { ok: false, error: 'Backup "celebrations" must be an array.' };
      }
      if (
        data.recipientProfiles !== undefined &&
        (!data.recipientProfiles ||
          typeof data.recipientProfiles !== 'object' ||
          Array.isArray(data.recipientProfiles))
      ) {
        return { ok: false, error: 'Backup "recipientProfiles" must be an object.' };
      }
      if (data.giftHistory !== undefined && !Array.isArray(data.giftHistory)) {
        return { ok: false, error: 'Backup "giftHistory" must be an array.' };
      }
      if (data.ignoredEvents !== undefined && !Array.isArray(data.ignoredEvents)) {
        return { ok: false, error: 'Backup "ignoredEvents" must be an array.' };
      }
      if (
        data.settings !== undefined &&
        (!data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings))
      ) {
        return { ok: false, error: 'Backup "settings" must be an object.' };
      }

      var hasAnySection =
        data.celebrations !== undefined ||
        data.recipientProfiles !== undefined ||
        data.giftHistory !== undefined ||
        data.ignoredEvents !== undefined ||
        data.settings !== undefined;
      if (!hasAnySection) {
        return { ok: false, error: 'Backup file does not contain any recognizable Yearly data.' };
      }

      var normalizedCelebrations = Array.isArray(data.celebrations)
        ? data.celebrations.map(sanitizeCelebrationForBackup).filter(Boolean)
        : [];
      var normalizedProfiles = data.recipientProfiles
        ? normalizeRecipientProfilesMap(data.recipientProfiles)
        : {};
      var normalizedGiftHistory = Array.isArray(data.giftHistory)
        ? data.giftHistory.map(normalizeGiftHistoryRecord).filter(Boolean)
        : [];
      var normalizedIgnoredEvents = Array.isArray(data.ignoredEvents)
        ? normalizeIgnoredList(data.ignoredEvents)
        : [];
      var normalizedSettings = data.settings ? pickNonSecretSettingsForBackup(data.settings) : null;

      return {
        ok: true,
        preview: {
          schemaVersion: schemaVersion,
          exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
          celebrationsCount: normalizedCelebrations.length,
          profilesCount: Object.keys(normalizedProfiles).length,
          giftHistoryCount: normalizedGiftHistory.length,
          ignoredEventsCount: normalizedIgnoredEvents.length,
          hasSettings: Boolean(normalizedSettings && Object.keys(normalizedSettings).length > 0),
        },
        normalizedData: {
          celebrations: normalizedCelebrations,
          recipientProfiles: normalizedProfiles,
          giftHistory: normalizedGiftHistory,
          ignoredEvents: normalizedIgnoredEvents,
          settings: normalizedSettings,
        },
      };
    }

    function mergeGiftHistoryLists(localList, importedList) {
      var byKey = {};
      var combined = (Array.isArray(localList) ? localList : []).concat(
        Array.isArray(importedList) ? importedList : []
      );
      for (var i = 0; i < combined.length; i++) {
        var norm = normalizeGiftHistoryRecord(combined[i]);
        if (!norm) continue;
        var eventIdStr = String(norm.eventId || '').trim();
        var dedupKey = eventIdStr
          ? 'evt:' +
            eventIdStr +
            '|' +
            String(resolveCelebrationYear(norm)) +
            '|' +
            normalizeRecipientKey(norm.recipientName)
          : norm.id
            ? 'id:' + String(norm.id)
            : 'rec:' +
              String(resolveCelebrationYear(norm)) +
              '|' +
              normalizeRecipientKey(norm.recipientName) +
              '|' +
              String(norm.giftName || '');
        var existing = byKey[dedupKey];
        var nextTs = norm.timestamp ? Date.parse(norm.timestamp) || 0 : 0;
        var prevTs = existing && existing.timestamp ? Date.parse(existing.timestamp) || 0 : 0;
        if (!existing || nextTs > prevTs) {
          byKey[dedupKey] = norm;
        }
      }
      var merged = Object.keys(byKey).map(function (k) {
        return byKey[k];
      });
      merged.sort(function (a, b) {
        var ta = a && a.timestamp ? Date.parse(a.timestamp) || 0 : 0;
        var tb = b && b.timestamp ? Date.parse(b.timestamp) || 0 : 0;
        return tb - ta;
      });
      return merged.slice(0, MAX_GIFT_HISTORY_ENTRIES);
    }

    function sanitizeCalendarHtmlLink(url) {
      if (typeof url !== 'string') return '';
      var trimmed = url.trim();
      if (!trimmed) return '';
      try {
        var parsed = new URL(trimmed);
        if (
          parsed.protocol !== 'https:' ||
          parsed.hostname.toLowerCase() !== 'calendar.google.com' ||
          parsed.port ||
          parsed.username ||
          parsed.password
        ) {
          return '';
        }
        return parsed.href;
      } catch (_) {
        return '';
      }
    }

    function sanitizeCelebrationForBackup(raw) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
      var cloned = Object.assign({}, raw);
      cloned.htmlLink = sanitizeCalendarHtmlLink(cloned.htmlLink) || null;
      return cloned;
    }

    function mergeCelebrationsLists(localList, importedList) {
      var out = [];
      var seen = {};
      var addItem = function (item) {
        var sanitized = sanitizeCelebrationForBackup(item);
        if (!sanitized) return;
        var key = sanitized.id
          ? 'id:' + String(sanitized.id)
          : 'n:' +
            normalizeRecipientKey(
              sanitized.recipientName || sanitized.name || sanitized.title || ''
            ) +
            '|' +
            String(sanitized.date || sanitized.eventDate || '') +
            '|' +
            String(sanitized.celebrationType || sanitized.type || '');
        if (seen[key]) return;
        seen[key] = true;
        out.push(sanitized);
      };
      var localArr = Array.isArray(localList) ? localList : [];
      var importedArr = Array.isArray(importedList) ? importedList : [];
      for (var i = 0; i < localArr.length; i++) addItem(localArr[i]);
      for (var j = 0; j < importedArr.length; j++) addItem(importedArr[j]);
      return out;
    }

    async function restoreBackupData(rawInput) {
      var validation = parseAndValidateBackupJson(rawInput);
      if (!validation.ok) {
        return { ok: false, error: validation.error };
      }

      var data = validation.normalizedData;

      // 1. Merge recipient profiles by newest updatedAt
      var mergedProfiles = await withStorageDomainLock(
        STORAGE_LOCK_DOMAINS.RECIPIENT_PROFILES,
        async function () {
          var existingProfiles = await listRecipientProfiles();
          var nextProfiles = mergeRecipientProfilesMaps(existingProfiles, data.recipientProfiles);
          await persistRecipientProfilesMap(nextProfiles);
          return nextProfiles;
        }
      );

      // 2. Merge sent-gift history by newest timestamp
      var mergedHistory = await withStorageDomainLock(
        STORAGE_LOCK_DOMAINS.GIFT_HISTORY,
        async function () {
          var existingHistory = await getCelebrationHistory();
          var nextHistory = mergeGiftHistoryLists(existingHistory, data.giftHistory);
          await saveGiftHistoryList(nextHistory);
          return nextHistory;
        }
      );

      // 3. Merge ignored events
      var existingIgnored = await getIgnoredEvents();
      var mergedIgnored = normalizeIgnoredList(existingIgnored.concat(data.ignoredEvents));
      await persistIgnoredEvents(mergedIgnored);

      // 4. Merge cached celebrations without deleting existing local items
      var existingCelebrations = await getCachedCelebrationsAsync();
      var mergedCelebrations = mergeCelebrationsLists(existingCelebrations, data.celebrations);
      if (mergedCelebrations.length > 0) {
        await saveCachedCelebrations(mergedCelebrations);
      }

      // 5. Merge allowlisted non-secret settings if present
      if (data.settings && Object.keys(data.settings).length > 0) {
        await saveSettings(data.settings);
      }

      return {
        ok: true,
        preview: validation.preview,
        counts: {
          celebrations: mergedCelebrations.length,
          profiles: Object.keys(mergedProfiles).length,
          giftHistory: mergedHistory.length,
          ignoredEvents: mergedIgnored.length,
        },
        syncStatus: getRecipientProfilesSyncStatus(),
      };
    }

    async function getRecipientProfile(recipientName) {
      var key = normalizeRecipientKey(recipientName);
      if (!key) return null;
      var profiles = await listRecipientProfiles();
      return profiles[key] ? cloneRecipientProfile(profiles[key]) : null;
    }

    async function saveRecipientProfile(recipientName, patch) {
      var key = normalizeRecipientKey(recipientName);
      if (!key) return null;
      return withStorageDomainLock(STORAGE_LOCK_DOMAINS.RECIPIENT_PROFILES, async function () {
        var profiles = await listRecipientProfiles();
        var existing = profiles[key] || {
          tone: 'warm',
          relationship: 'friend',
          notes: '',
          tags: [],
          deliveryZip: '',
          floralPreferences: sanitizeProfileFloralPreferences(null),
          updatedAt: Date.now(),
        };
        var input = patch && typeof patch === 'object' ? patch : {};
        var nextShippingAddress =
          input.shippingAddress !== undefined
            ? sanitizeShippingAddress(input.shippingAddress)
            : cloneShippingAddress(existing.shippingAddress);
        var nextDeliveryZip =
          input.deliveryZip !== undefined
            ? sanitizeDeliveryZip(input.deliveryZip)
            : existing.deliveryZip;
        if (input.shippingAddress !== undefined && input.deliveryZip === undefined) {
          nextDeliveryZip = nextShippingAddress ? nextShippingAddress.postalCode : '';
        } else if (input.deliveryZip !== undefined && input.shippingAddress === undefined) {
          if (nextShippingAddress) {
            nextShippingAddress.postalCode = nextDeliveryZip;
            nextShippingAddress = sanitizeShippingAddress(nextShippingAddress);
          }
        }
        var nextRecipientPhone =
          input.recipientPhone !== undefined
            ? sanitizeRecipientPhone(input.recipientPhone)
            : sanitizeRecipientPhone(existing.recipientPhone);
        var merged = sanitizeRecipientProfile({
          tone: input.tone !== undefined ? input.tone : existing.tone,
          relationship:
            input.relationship !== undefined ? input.relationship : existing.relationship,
          notes: input.notes !== undefined ? input.notes : existing.notes,
          tags: input.tags !== undefined ? input.tags : existing.tags,
          deliveryZip: nextDeliveryZip,
          shippingAddress: nextShippingAddress,
          recipientPhone: nextRecipientPhone,
          floralPreferences:
            input.floralPreferences !== undefined
              ? input.floralPreferences
              : existing.floralPreferences,
          reminderDays:
            input.reminderDays !== undefined ? input.reminderDays : existing.reminderDays,
          giftIdeas: input.giftIdeas !== undefined ? input.giftIdeas : existing.giftIdeas,
          targetBudget:
            input.targetBudget !== undefined ? input.targetBudget : existing.targetBudget,
          updatedAt: Date.now(),
        });
        profiles[key] = merged;
        await persistRecipientProfilesMap(profiles);
        return cloneRecipientProfile(merged);
      });
    }

    async function deleteRecipientProfile(recipientName) {
      var key = normalizeRecipientKey(recipientName);
      if (!key) return false;
      return withStorageDomainLock(STORAGE_LOCK_DOMAINS.RECIPIENT_PROFILES, async function () {
        var profiles = await listRecipientProfiles();
        if (!Object.prototype.hasOwnProperty.call(profiles, key)) {
          return false;
        }
        delete profiles[key];
        await persistRecipientProfilesMap(profiles);
        return true;
      });
    }

    function getSnoozeEventKey(eventOrId) {
      if (!eventOrId) return '';
      if (typeof eventOrId === 'string') {
        return eventOrId.trim();
      }
      if (typeof eventOrId === 'object') {
        var directId = String(eventOrId.eventKey || eventOrId.id || eventOrId.eventId || '').trim();
        if (directId) return directId;
        var normName = normalizeRecipientKey(
          eventOrId.recipientName || eventOrId.rawTitle || eventOrId.title || ''
        );
        var dateStr = String(eventOrId.date || eventOrId.eventDate || '').trim();
        if (normName && dateStr) return normName + '|' + dateStr;
        if (normName) return normName;
      }
      return '';
    }

    function getSnoozeAlarmName(eventKey) {
      return SNOOZE_ALARM_PREFIX + encodeURIComponent(String(eventKey || ''));
    }

    function computeSnoozeWakeTime(preset, options) {
      var opts = options || {};
      var now =
        opts.now instanceof Date && !isNaN(opts.now.getTime())
          ? new Date(opts.now.getTime())
          : typeof opts.now === 'number' && isFinite(opts.now)
            ? new Date(opts.now)
            : new Date();
      var alertHour = normalizeAlertHour(opts.alertHour);
      var normalizedPreset = String(preset || 'tonight')
        .trim()
        .toLowerCase();

      if (normalizedPreset === 'tonight') {
        var tonight = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 19, 0, 0, 0);
        if (tonight.getTime() <= now.getTime()) {
          tonight.setDate(tonight.getDate() + 1);
        }
        return tonight.getTime();
      }

      if (normalizedPreset === 'tomorrow') {
        var tomorrow = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate() + 1,
          alertHour,
          0,
          0,
          0
        );
        return tomorrow.getTime();
      }

      if (normalizedPreset === 'custom') {
        var customDate = opts.customDate || opts.date || null;
        var target = null;
        if (customDate instanceof Date && !isNaN(customDate.getTime())) {
          target = new Date(
            customDate.getFullYear(),
            customDate.getMonth(),
            customDate.getDate(),
            alertHour,
            0,
            0,
            0
          );
        } else if (typeof customDate === 'string') {
          var parsed = parseLocalDateString(customDate.trim());
          if (parsed instanceof Date && !isNaN(parsed.getTime())) {
            target = new Date(
              parsed.getFullYear(),
              parsed.getMonth(),
              parsed.getDate(),
              alertHour,
              0,
              0,
              0
            );
          } else if (
            parsed &&
            typeof parsed.year === 'number' &&
            typeof parsed.month === 'number' &&
            typeof parsed.day === 'number'
          ) {
            target = new Date(parsed.year, parsed.month - 1, parsed.day, alertHour, 0, 0, 0);
          } else {
            var isoMatch = customDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
            if (isoMatch) {
              target = new Date(
                parseInt(isoMatch[1], 10),
                parseInt(isoMatch[2], 10) - 1,
                parseInt(isoMatch[3], 10),
                alertHour,
                0,
                0,
                0
              );
            }
          }
        }
        if (!target || isNaN(target.getTime())) {
          return null;
        }
        if (target.getTime() <= now.getTime()) {
          return now.getTime() + 60 * 1000;
        }
        return target.getTime();
      }

      return null;
    }

    function sanitizeSnoozeRecord(raw, fallbackKey) {
      if (!raw || typeof raw !== 'object') return null;
      var eventKey = String(raw.eventKey || raw.eventId || fallbackKey || '').trim();
      var wakeAt = Number(raw.wakeAt);
      if (!eventKey || !isFinite(wakeAt) || wakeAt <= 0) return null;
      var snoozedAt =
        typeof raw.snoozedAt === 'number' && isFinite(raw.snoozedAt) ? raw.snoozedAt : Date.now();
      var preset =
        raw.preset === 'tonight' || raw.preset === 'tomorrow' || raw.preset === 'custom'
          ? raw.preset
          : 'custom';
      return {
        eventKey: eventKey,
        eventId: String(raw.eventId || eventKey),
        recipientName: typeof raw.recipientName === 'string' ? raw.recipientName : '',
        date: typeof raw.date === 'string' ? raw.date : '',
        preset: preset,
        snoozedAt: snoozedAt,
        wakeAt: wakeAt,
        alarmName:
          typeof raw.alarmName === 'string' && raw.alarmName
            ? raw.alarmName
            : getSnoozeAlarmName(eventKey),
      };
    }

    function normalizeSnoozedEventsMap(rawMap) {
      var out = {};
      if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return out;
      var keys = Object.keys(rawMap);
      for (var i = 0; i < keys.length; i++) {
        var sanitized = sanitizeSnoozeRecord(rawMap[keys[i]], keys[i]);
        if (!sanitized) continue;
        out[sanitized.eventKey] = sanitized;
      }
      var allKeys = Object.keys(out);
      if (allKeys.length > MAX_SNOOZED_EVENTS) {
        allKeys.sort(function (a, b) {
          return (out[b].snoozedAt || 0) - (out[a].snoozedAt || 0);
        });
        var trimmed = {};
        for (var j = 0; j < MAX_SNOOZED_EVENTS; j++) {
          trimmed[allKeys[j]] = out[allKeys[j]];
        }
        return trimmed;
      }
      return out;
    }

    function cloneSnoozedEventsMap(map) {
      var copy = {};
      if (!map || typeof map !== 'object') return copy;
      var keys = Object.keys(map);
      for (var i = 0; i < keys.length; i++) {
        var rec = map[keys[i]];
        if (!rec) continue;
        copy[keys[i]] = Object.assign({}, rec);
      }
      return copy;
    }

    function readLocalSnoozedEventsSync() {
      try {
        if (typeof localStorage !== 'undefined') {
          var raw = localStorage.getItem(SNOOZED_EVENTS_KEY);
          if (raw) {
            return normalizeSnoozedEventsMap(JSON.parse(raw));
          }
        }
      } catch (_) {}
      return null;
    }

    function persistSnoozedEventsMap(map) {
      var normalized = normalizeSnoozedEventsMap(map);
      cachedSnoozedEvents = normalized;
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(SNOOZED_EVENTS_KEY, JSON.stringify(normalized));
        }
      } catch (_) {}

      var chromeStorage = getChromeStorage();
      if (chromeStorage && chromeStorage.isAvailable('local', 'set')) {
        var payload = {};
        payload[SNOOZED_EVENTS_KEY] = normalized;
        return chromeStorage.set('local', payload).then(function () {
          return cloneSnoozedEventsMap(normalized);
        });
      }
      return Promise.resolve(cloneSnoozedEventsMap(normalized));
    }

    function getSnoozedEvents(options) {
      var opts = options || {};
      var nowMs = typeof opts.now === 'number' && isFinite(opts.now) ? opts.now : Date.now();
      var includeExpired = opts.includeExpired === true;

      var finalize = function (raw) {
        var normalized = normalizeSnoozedEventsMap(raw);
        cachedSnoozedEvents = normalized;
        if (includeExpired) {
          return cloneSnoozedEventsMap(normalized);
        }
        var active = {};
        var keys = Object.keys(normalized);
        for (var i = 0; i < keys.length; i++) {
          if (normalized[keys[i]].wakeAt > nowMs) {
            active[keys[i]] = Object.assign({}, normalized[keys[i]]);
          }
        }
        return active;
      };

      var chromeStorage = getChromeStorage();
      if (chromeStorage && chromeStorage.isAvailable('local', 'get')) {
        return chromeStorage.get('local', [SNOOZED_EVENTS_KEY]).then(function (getRes) {
          if (!getRes.ok) {
            return finalize(cachedSnoozedEvents || readLocalSnoozedEventsSync() || {});
          }
          var stored = getRes.data && getRes.data[SNOOZED_EVENTS_KEY];
          if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
            return finalize(stored);
          }
          return finalize(cachedSnoozedEvents || readLocalSnoozedEventsSync() || {});
        });
      }
      return Promise.resolve(finalize(cachedSnoozedEvents || readLocalSnoozedEventsSync() || {}));
    }

    function isEventSnoozed(eventOrId, snoozedMap, nowMs) {
      if (!eventOrId || !snoozedMap || typeof snoozedMap !== 'object') return false;
      var key = getSnoozeEventKey(eventOrId);
      if (!key) return false;
      var record = snoozedMap[key];
      if (!record || typeof record.wakeAt !== 'number') return false;
      var ts = typeof nowMs === 'number' && isFinite(nowMs) ? nowMs : Date.now();
      return record.wakeAt > ts;
    }

    async function snoozeEvent(eventItem, presetOrOptions, options) {
      var eventKey = getSnoozeEventKey(eventItem);
      if (!eventKey) return null;

      var preset = 'tonight';
      var opts = options && typeof options === 'object' ? Object.assign({}, options) : {};
      if (typeof presetOrOptions === 'string') {
        preset = presetOrOptions;
      } else if (presetOrOptions && typeof presetOrOptions === 'object') {
        preset = presetOrOptions.preset || 'custom';
        opts = Object.assign({}, presetOrOptions, opts);
      }

      if (opts.alertHour === undefined) {
        try {
          var settings = await getSettings();
          opts.alertHour = settings && settings.alertHour;
        } catch (_) {
          opts.alertHour = DEFAULT_SETTINGS.alertHour;
        }
      }

      var wakeAt =
        typeof opts.wakeAt === 'number' && isFinite(opts.wakeAt) && opts.wakeAt > 0
          ? opts.wakeAt
          : computeSnoozeWakeTime(preset, opts);
      if (!wakeAt) return null;

      var nowMs =
        opts.now instanceof Date && !isNaN(opts.now.getTime())
          ? opts.now.getTime()
          : typeof opts.now === 'number' && isFinite(opts.now)
            ? opts.now
            : Date.now();
      var alarmName = getSnoozeAlarmName(eventKey);
      var record = sanitizeSnoozeRecord({
        eventKey: eventKey,
        eventId:
          typeof eventItem === 'object' && eventItem
            ? String(eventItem.id || eventItem.eventId || eventKey)
            : eventKey,
        recipientName:
          typeof eventItem === 'object' && eventItem ? String(eventItem.recipientName || '') : '',
        date:
          typeof eventItem === 'object' && eventItem
            ? String(eventItem.date || eventItem.eventDate || '')
            : '',
        preset: preset,
        snoozedAt: nowMs,
        wakeAt: wakeAt,
        alarmName: alarmName,
      });

      return withStorageDomainLock(STORAGE_LOCK_DOMAINS.SNOOZED_EVENTS, async function () {
        var map = await getSnoozedEvents({ includeExpired: true });
        map[eventKey] = record;
        await persistSnoozedEventsMap(map);

        if (
          typeof chrome !== 'undefined' &&
          chrome.alarms &&
          typeof chrome.alarms.create === 'function'
        ) {
          try {
            chrome.alarms.create(alarmName, { when: wakeAt });
          } catch (_) {}
        }

        return Object.assign({}, record);
      });
    }

    async function unsnoozeEvent(eventOrId) {
      var eventKey = getSnoozeEventKey(eventOrId);
      if (!eventKey) {
        return getSnoozedEvents({ includeExpired: true });
      }
      return withStorageDomainLock(STORAGE_LOCK_DOMAINS.SNOOZED_EVENTS, async function () {
        var map = await getSnoozedEvents({ includeExpired: true });
        var existing = map[eventKey];
        var alarmName = (existing && existing.alarmName) || getSnoozeAlarmName(eventKey);
        var hadEntry = Object.prototype.hasOwnProperty.call(map, eventKey);
        if (hadEntry) {
          delete map[eventKey];
          await persistSnoozedEventsMap(map);
        }
        if (
          typeof chrome !== 'undefined' &&
          chrome.alarms &&
          typeof chrome.alarms.clear === 'function'
        ) {
          try {
            chrome.alarms.clear(alarmName);
          } catch (_) {}
        }
        return map;
      });
    }

    async function clearExpiredSnoozes(nowMs, specificAlarmName) {
      var ts = typeof nowMs === 'number' && isFinite(nowMs) ? nowMs : Date.now();
      return withStorageDomainLock(STORAGE_LOCK_DOMAINS.SNOOZED_EVENTS, async function () {
        var map = await getSnoozedEvents({ includeExpired: true });
        var keys = Object.keys(map);
        var clearedKeys = [];
        var clearedRecords = [];
        var changed = false;

        for (var i = 0; i < keys.length; i++) {
          var key = keys[i];
          var rec = map[key];
          var matchesAlarm =
            Boolean(specificAlarmName) &&
            rec &&
            (rec.alarmName === specificAlarmName || getSnoozeAlarmName(key) === specificAlarmName);
          if (!rec || rec.wakeAt <= ts || matchesAlarm) {
            clearedKeys.push(key);
            if (rec) {
              clearedRecords.push(Object.assign({}, rec));
            }
            if (
              typeof chrome !== 'undefined' &&
              chrome.alarms &&
              typeof chrome.alarms.clear === 'function'
            ) {
              try {
                chrome.alarms.clear((rec && rec.alarmName) || getSnoozeAlarmName(key));
              } catch (_) {}
            }
            delete map[key];
            changed = true;
          }
        }

        if (changed) {
          await persistSnoozedEventsMap(map);
        }

        return {
          clearedKeys: clearedKeys,
          clearedRecords: clearedRecords,
          remaining: cloneSnoozedEventsMap(map),
        };
      });
    }

    /**
     * Matches a gift history record against a celebration event or query.
     * Primary match: (eventId, year).
     * Fallback match: (recipientName, eventDate) so recurring annual celebrations reset next year.
     */
    function matchesGiftHistoryRecord(record, target) {
      if (!record || !target) return false;
      if (record.status === 'undone') return false;

      var recordYear = resolveCelebrationYear(record);
      var targetYear = resolveCelebrationYear(target);
      if (recordYear !== targetYear) return false;

      var recEventId = String(record.eventId || '').trim();
      var targetEventId = String(target.eventId || target.id || '').trim();
      if (recEventId && targetEventId && recEventId === targetEventId) {
        return true;
      }

      var recName = normalizeRecipientKey(record.recipientName);
      var targetName = normalizeRecipientKey(target.recipientName);
      if (!recName || !targetName || recName !== targetName) {
        return false;
      }

      var recDate = normalizeDateKey(record.eventDate || record.date);
      var targetDate = normalizeDateKey(target.eventDate || target.date);
      if (recDate && targetDate) {
        return recDate === targetDate;
      }
      if (!recDate || !targetDate) {
        return true;
      }
      return false;
    }

    function readLocalGiftHistory() {
      try {
        if (typeof localStorage !== 'undefined') {
          var raw = localStorage.getItem(GIFT_HISTORY_KEY);
          if (raw) {
            var parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              return parsed;
            }
          }
        }
      } catch (_) {}
      return null;
    }

    function normalizeGiftStatus(status) {
      var raw = String(status || '')
        .trim()
        .toLowerCase();
      if (raw === 'undone') return 'undone';
      if (raw === 'sent' || !raw) return 'ordered';
      if (GIFT_TRACKER_STATUSES.indexOf(raw) !== -1) {
        return raw;
      }
      return 'ordered';
    }

    function sanitizeHttpsGiftUrl(url, maxLen) {
      if (url === null || url === undefined) return '';
      var trimmed = String(url).trim();
      if (!trimmed) return '';
      var limit = typeof maxLen === 'number' && maxLen > 0 ? maxLen : MAX_GIFT_URL_LENGTH;
      if (trimmed.length > limit) {
        trimmed = trimmed.slice(0, limit);
      }
      if (!/^https:\/\//i.test(trimmed)) return '';
      try {
        var parsed = new URL(trimmed);
        if (
          parsed.protocol !== 'https:' ||
          !parsed.hostname ||
          parsed.hostname.indexOf('.') === -1
        ) {
          return '';
        }
        return trimmed;
      } catch (_) {
        // Fallback validation for environments without URL constructor
        if (/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:[/?#][^\s]*)?$/i.test(trimmed)) {
          return trimmed;
        }
        return '';
      }
    }

    function sanitizeGiftThankYouNote(note) {
      if (note === null || note === undefined) return '';
      return String(note)
        .replace(/[\r\n]+/g, ' ')
        .trim()
        .slice(0, MAX_GIFT_THANK_YOU_NOTE_LENGTH);
    }

    function sanitizeGiftCode(code) {
      if (code === null || code === undefined) return '';
      return String(code)
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, MAX_GIFT_CODE_LENGTH);
    }

    function normalizeGiftHistoryRecord(record) {
      if (!record || typeof record !== 'object') return null;
      var normalized = Object.assign({}, record);
      normalized.status = normalizeGiftStatus(record.status);
      var cleanTracking = sanitizeHttpsGiftUrl(record.trackingUrl, MAX_GIFT_URL_LENGTH);
      if (cleanTracking) {
        normalized.trackingUrl = cleanTracking;
      } else {
        delete normalized.trackingUrl;
      }
      var cleanNote = sanitizeGiftThankYouNote(record.thankYouNote);
      if (cleanNote) {
        normalized.thankYouNote = cleanNote;
      } else {
        delete normalized.thankYouNote;
      }
      var cleanCode = sanitizeGiftCode(record.giftCode);
      if (cleanCode) {
        normalized.giftCode = cleanCode;
      } else {
        delete normalized.giftCode;
      }
      var cleanReorder = sanitizeHttpsGiftUrl(record.reorderUrl, MAX_GIFT_URL_LENGTH);
      if (cleanReorder) {
        normalized.reorderUrl = cleanReorder;
      } else {
        delete normalized.reorderUrl;
      }
      return normalized;
    }

    function utf8ByteLength(str) {
      return new TextEncoder().encode(String(str || '')).length;
    }

    function buildCompactSyncGiftHistory(list) {
      var recent = Array.isArray(list) ? list.slice(0, MAX_SYNC_GIFT_HISTORY_ENTRIES) : [];
      var compact = recent
        .map(function (rec) {
          var norm = normalizeGiftHistoryRecord(rec);
          if (!norm) return null;
          var out = {
            id: String(norm.id || '').slice(0, 64),
            eventId: String(norm.eventId || '').slice(0, 64),
            calendarId: String(norm.calendarId || 'primary').slice(0, 64),
            recipientName: String(norm.recipientName || 'Friend').slice(0, 60),
            celebrationType: String(norm.celebrationType || 'birthday').slice(0, 32),
            eventDate: String(norm.eventDate || '').slice(0, 16),
            year: norm.year,
            giftName: String(norm.giftName || '').slice(0, 60),
            brand: String(norm.brand || '').slice(0, 40),
            timestamp: String(norm.timestamp || '').slice(0, 32),
            status: norm.status,
          };
          if (norm.trackingUrl) out.trackingUrl = norm.trackingUrl;
          if (norm.thankYouNote) out.thankYouNote = norm.thankYouNote;
          if (norm.giftCode) out.giftCode = norm.giftCode;
          if (norm.reorderUrl) out.reorderUrl = norm.reorderUrl;
          return out;
        })
        .filter(Boolean);

      while (
        compact.length > 1 &&
        utf8ByteLength(JSON.stringify(compact)) > MAX_SYNC_GIFT_HISTORY_BYTES
      ) {
        compact.pop();
      }
      return compact;
    }

    function saveGiftHistoryList(list) {
      var sanitized = Array.isArray(list)
        ? list.slice(0, MAX_GIFT_HISTORY_ENTRIES).map(normalizeGiftHistoryRecord).filter(Boolean)
        : [];
      cachedGiftHistoryData = sanitized;
      return persistDualStorageJson(GIFT_HISTORY_KEY, sanitized, buildCompactSyncGiftHistory);
    }

    function getCelebrationHistory(filter) {
      return readDualStorageArray(GIFT_HISTORY_KEY, function () {
        return cachedGiftHistoryData || readLocalGiftHistory() || [];
      }).then(function (result) {
        cachedGiftHistoryData = result.value;
        var items = Array.isArray(result.value)
          ? result.value.map(normalizeGiftHistoryRecord).filter(Boolean)
          : [];
        items.sort(function (a, b) {
          var ta = a && a.timestamp ? Date.parse(a.timestamp) || 0 : 0;
          var tb = b && b.timestamp ? Date.parse(b.timestamp) || 0 : 0;
          return tb - ta;
        });
        if (filter && typeof filter === 'object') {
          items = items.filter(function (rec) {
            if (typeof filter.year === 'number' && resolveCelebrationYear(rec) !== filter.year) {
              return false;
            }
            if (
              filter.status &&
              normalizeGiftStatus(rec.status) !== normalizeGiftStatus(filter.status)
            ) {
              return false;
            }
            if (filter.eventId || filter.recipientName || filter.eventDate || filter.date) {
              return matchesGiftHistoryRecord(rec, filter);
            }
            return true;
          });
        }
        return items;
      });
    }

    function getGiftSentRecord(eventOrQuery, historyList) {
      if (!eventOrQuery) return null;
      var list = Array.isArray(historyList)
        ? historyList
        : cachedGiftHistoryData || readLocalGiftHistory() || [];
      for (var i = 0; i < list.length; i++) {
        if (matchesGiftHistoryRecord(list[i], eventOrQuery)) {
          return normalizeGiftHistoryRecord(list[i]);
        }
      }
      return null;
    }

    function buildGiftHistoryIndex(historyList) {
      var byYearEventId = new Map();
      var byYearNameDate = new Map();
      var byYearNameBlankDate = new Map();
      var byYearNameAnyDate = new Map();

      if (!Array.isArray(historyList) || historyList.length === 0) {
        return {
          byYearEventId: byYearEventId,
          byYearNameDate: byYearNameDate,
          byYearNameBlankDate: byYearNameBlankDate,
          byYearNameAnyDate: byYearNameAnyDate,
          isEmpty: true,
        };
      }

      for (var i = 0; i < historyList.length; i++) {
        var record = historyList[i];
        if (!record || record.status === 'undone') continue;

        var recordYear = resolveCelebrationYear(record);
        var entry = { record: record, index: i };

        var recEventId = String(record.eventId || '').trim();
        if (recEventId) {
          var eventKey = recordYear + '\x00' + recEventId;
          if (!byYearEventId.has(eventKey)) {
            byYearEventId.set(eventKey, entry);
          }
        }

        var recName = normalizeRecipientKey(record.recipientName);
        if (recName) {
          var yearNameKey = recordYear + '\x00' + recName;
          if (!byYearNameAnyDate.has(yearNameKey)) {
            byYearNameAnyDate.set(yearNameKey, entry);
          }
          var recDate = normalizeDateKey(record.eventDate || record.date);
          if (recDate) {
            var yearNameDateKey = yearNameKey + '\x00' + recDate;
            if (!byYearNameDate.has(yearNameDateKey)) {
              byYearNameDate.set(yearNameDateKey, entry);
            }
          } else if (!byYearNameBlankDate.has(yearNameKey)) {
            byYearNameBlankDate.set(yearNameKey, entry);
          }
        }
      }

      return {
        byYearEventId: byYearEventId,
        byYearNameDate: byYearNameDate,
        byYearNameBlankDate: byYearNameBlankDate,
        byYearNameAnyDate: byYearNameAnyDate,
        isEmpty: byYearEventId.size === 0 && byYearNameAnyDate.size === 0,
      };
    }

    function lookupGiftSentRecordInIndex(index, eventOrQuery) {
      if (!index || index.isEmpty || !eventOrQuery) return null;

      var targetYear = resolveCelebrationYear(eventOrQuery);
      var best = null;

      var targetEventId = String(eventOrQuery.eventId || eventOrQuery.id || '').trim();
      if (targetEventId && index.byYearEventId.size > 0) {
        var eventMatch = index.byYearEventId.get(targetYear + '\x00' + targetEventId);
        if (eventMatch) {
          best = eventMatch;
          if (best.index === 0 || index.byYearNameAnyDate.size === 0) {
            return normalizeGiftHistoryRecord(best.record);
          }
        }
      }

      if (index.byYearNameAnyDate.size > 0) {
        var targetName = normalizeRecipientKey(eventOrQuery.recipientName);
        if (targetName) {
          var yearNameKey = targetYear + '\x00' + targetName;
          var targetDate = normalizeDateKey(eventOrQuery.eventDate || eventOrQuery.date);
          if (targetDate) {
            var exactDateMatch = index.byYearNameDate.get(yearNameKey + '\x00' + targetDate);
            if (exactDateMatch && (!best || exactDateMatch.index < best.index)) {
              best = exactDateMatch;
            }
            var blankDateMatch = index.byYearNameBlankDate.get(yearNameKey);
            if (blankDateMatch && (!best || blankDateMatch.index < best.index)) {
              best = blankDateMatch;
            }
          } else {
            var anyDateMatch = index.byYearNameAnyDate.get(yearNameKey);
            if (anyDateMatch && (!best || anyDateMatch.index < best.index)) {
              best = anyDateMatch;
            }
          }
        }
      }

      return best ? normalizeGiftHistoryRecord(best.record) : null;
    }

    async function logGiftSent(record) {
      var input = record || {};
      var normalizedDate = normalizeDateKey(input.eventDate || input.date);
      var year = resolveCelebrationYear({
        year: input.year,
        eventDate: normalizedDate,
        timestamp: input.timestamp,
      });
      var entry = normalizeGiftHistoryRecord({
        id:
          String(input.eventId || input.id || '').trim() ||
          'gift-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
        eventId: String(input.eventId || input.id || '').trim(),
        calendarId: String(input.calendarId || 'primary').trim(),
        recipientName: String(input.recipientName || 'Friend').trim(),
        celebrationType: String(input.celebrationType || 'birthday').trim(),
        eventDate: normalizedDate,
        year: year,
        giftName: String(input.giftName || input.bouquetName || '').trim(),
        brand: input.brand !== undefined && input.brand !== null ? String(input.brand).trim() : '',
        timestamp: input.timestamp ? String(input.timestamp) : new Date().toISOString(),
        status: normalizeGiftStatus(input.status),
        trackingUrl: input.trackingUrl,
        thankYouNote: input.thankYouNote,
        giftCode: input.giftCode,
        reorderUrl: input.reorderUrl,
      });

      return withStorageDomainLock(STORAGE_LOCK_DOMAINS.GIFT_HISTORY, async function () {
        var existing = await getCelebrationHistory();
        var filtered = existing.filter(function (rec) {
          return !matchesGiftHistoryRecord(rec, entry);
        });
        filtered.unshift(entry);
        await saveGiftHistoryList(filtered);
        return entry;
      });
    }

    async function updateGiftHistoryRecord(recordKeyOrQuery, updates) {
      if (!recordKeyOrQuery || !updates || typeof updates !== 'object') {
        return { ok: false, error: 'Missing record key or updates.' };
      }
      if (updates.trackingUrl !== undefined && updates.trackingUrl !== null) {
        var rawTracking = String(updates.trackingUrl).trim();
        if (rawTracking && !sanitizeHttpsGiftUrl(rawTracking, MAX_GIFT_URL_LENGTH)) {
          return { ok: false, error: 'Tracking link must be a valid https:// URL.' };
        }
      }
      if (updates.reorderUrl !== undefined && updates.reorderUrl !== null) {
        var rawReorder = String(updates.reorderUrl).trim();
        if (rawReorder && !sanitizeHttpsGiftUrl(rawReorder, MAX_GIFT_URL_LENGTH)) {
          return { ok: false, error: 'Reorder link must be a valid https:// URL.' };
        }
      }

      return withStorageDomainLock(STORAGE_LOCK_DOMAINS.GIFT_HISTORY, async function () {
        var existing = await getCelebrationHistory();
        var keyStr = typeof recordKeyOrQuery === 'string' ? recordKeyOrQuery.trim() : '';
        var queryObj = typeof recordKeyOrQuery === 'object' ? recordKeyOrQuery : null;
        var targetIdx = -1;

        for (var i = 0; i < existing.length; i++) {
          var rec = existing[i];
          if (!rec) continue;
          if (keyStr) {
            if (
              (rec.id && String(rec.id) === keyStr) ||
              (rec.eventId && String(rec.eventId) === keyStr) ||
              (rec.timestamp && String(rec.timestamp) === keyStr)
            ) {
              targetIdx = i;
              break;
            }
          } else if (queryObj) {
            if (
              (queryObj.id && rec.id && String(rec.id) === String(queryObj.id)) ||
              (queryObj.timestamp &&
                rec.timestamp &&
                String(rec.timestamp) === String(queryObj.timestamp)) ||
              matchesGiftHistoryRecord(rec, queryObj)
            ) {
              targetIdx = i;
              break;
            }
          }
        }

        if (targetIdx === -1) {
          return { ok: false, error: 'Gift history record not found.' };
        }

        var nextRecord = Object.assign({}, existing[targetIdx]);
        if (updates.status !== undefined) {
          nextRecord.status = normalizeGiftStatus(updates.status);
        }
        if (updates.trackingUrl !== undefined) {
          var cleanTracking = sanitizeHttpsGiftUrl(updates.trackingUrl, MAX_GIFT_URL_LENGTH);
          if (cleanTracking) {
            nextRecord.trackingUrl = cleanTracking;
          } else {
            delete nextRecord.trackingUrl;
          }
        }
        if (updates.thankYouNote !== undefined) {
          var cleanNote = sanitizeGiftThankYouNote(updates.thankYouNote);
          if (cleanNote) {
            nextRecord.thankYouNote = cleanNote;
          } else {
            delete nextRecord.thankYouNote;
          }
        }
        if (updates.giftCode !== undefined) {
          var cleanCode = sanitizeGiftCode(updates.giftCode);
          if (cleanCode) {
            nextRecord.giftCode = cleanCode;
          } else {
            delete nextRecord.giftCode;
          }
        }
        if (updates.reorderUrl !== undefined) {
          var cleanReorder = sanitizeHttpsGiftUrl(updates.reorderUrl, MAX_GIFT_URL_LENGTH);
          if (cleanReorder) {
            nextRecord.reorderUrl = cleanReorder;
          } else {
            delete nextRecord.reorderUrl;
          }
        }

        var normalizedNext = normalizeGiftHistoryRecord(nextRecord);
        existing[targetIdx] = normalizedNext;
        await saveGiftHistoryList(existing);
        return { ok: true, record: normalizedNext };
      });
    }

    async function undoGiftSent(eventOrQuery) {
      if (!eventOrQuery) {
        return { ok: false, removedCount: 0 };
      }
      return withStorageDomainLock(STORAGE_LOCK_DOMAINS.GIFT_HISTORY, async function () {
        var existing = await getCelebrationHistory();
        var next = existing.filter(function (rec) {
          return !matchesGiftHistoryRecord(rec, eventOrQuery);
        });
        var removedCount = existing.length - next.length;
        await saveGiftHistoryList(next);
        return { ok: true, removedCount: removedCount };
      });
    }

    /**
     * Load celebrations: checks local cache first unless forceRefresh is set.
     */
    async function loadCelebrations(liveFetcher) {
      var ignoredEvents = await getIgnoredEvents();
      if (typeof liveFetcher === 'function') {
        try {
          var fetched = await liveFetcher();
          var list = Array.isArray(fetched)
            ? fetched
            : (fetched && (fetched.events || fetched.celebrations)) || [];
          var filteredList = filterIgnoredCelebrations(list, ignoredEvents);
          if (filteredList.length > 0) {
            saveCachedCelebrations(filteredList);
            return {
              source: 'gas',
              celebrations: filteredList,
            };
          }
        } catch (_) {}
      }

      var memCached = getCachedCelebrations();
      if (memCached && memCached.length > 0) {
        return {
          source: 'local',
          celebrations: filterIgnoredCelebrations(memCached, ignoredEvents),
          cached: true,
        };
      }

      var asyncCached = await getCachedCelebrationsAsync();
      if (asyncCached && asyncCached.length > 0) {
        return {
          source: 'local',
          celebrations: filterIgnoredCelebrations(asyncCached, ignoredEvents),
          cached: true,
        };
      }

      return {
        source: 'local',
        celebrations: [],
      };
    }

    function getSessionAuthToken() {
      var chromeStorage = getChromeStorage();
      if (!chromeStorage || !chromeStorage.isAvailable('session', 'get')) {
        return Promise.resolve(null);
      }
      return chromeStorage.get('session', [SESSION_TOKEN_KEY]).then(function (getRes) {
        if (!getRes.ok) {
          return null;
        }
        var entry = getRes.data && getRes.data[SESSION_TOKEN_KEY];
        if (
          entry &&
          entry.token &&
          typeof entry.expiresAt === 'number' &&
          Date.now() < entry.expiresAt - TOKEN_EXPIRY_MARGIN_MS
        ) {
          return entry.token;
        }
        return null;
      });
    }

    function saveSessionAuthToken(token, expiresInSeconds) {
      var chromeStorage = getChromeStorage();
      if (!token || !chromeStorage || !chromeStorage.isAvailable('session', 'set')) {
        return Promise.resolve();
      }
      var ttlSec =
        typeof expiresInSeconds === 'number' && isFinite(expiresInSeconds) && expiresInSeconds > 0
          ? expiresInSeconds
          : 3600;
      var payload = {};
      payload[SESSION_TOKEN_KEY] = {
        token: token,
        expiresAt: Date.now() + ttlSec * 1000,
      };
      return chromeStorage.set('session', payload).then(function () {});
    }

    function clearSessionAuthToken() {
      var chromeStorage = getChromeStorage();
      if (!chromeStorage || !chromeStorage.isAvailable('session', 'remove')) {
        return Promise.resolve();
      }
      return chromeStorage.remove('session', [SESSION_TOKEN_KEY]).then(function () {});
    }

    function hasPriorOAuthConsent() {
      if (hasGrantedConsentInMemory) {
        return Promise.resolve(true);
      }
      var chromeStorage = getChromeStorage();
      if (!chromeStorage || !chromeStorage.isAvailable('local', 'get')) {
        return Promise.resolve(false);
      }
      return chromeStorage
        .get('local', [OAUTH_CONSENTED_KEY, 'hasConnectedCalendar'])
        .then(function (getRes) {
          if (!getRes.ok) {
            return false;
          }
          var res = getRes.data;
          var consented = Boolean(
            res && (res[OAUTH_CONSENTED_KEY] === true || res.hasConnectedCalendar === true)
          );
          if (consented) hasGrantedConsentInMemory = true;
          return consented;
        });
    }

    function markOAuthConsentGranted() {
      hasGrantedConsentInMemory = true;
      var chromeStorage = getChromeStorage();
      if (!chromeStorage || !chromeStorage.isAvailable('local', 'set')) {
        return Promise.resolve();
      }
      var payload = {};
      payload[OAUTH_CONSENTED_KEY] = true;
      return chromeStorage.set('local', payload).then(function () {});
    }

    async function removeCachedAuthTokenAsync(token) {
      await clearSessionAuthToken();
      if (
        !token ||
        typeof chrome === 'undefined' ||
        !chrome.identity ||
        !chrome.identity.removeCachedAuthToken
      ) {
        return;
      }
      await new Promise(function (resolve) {
        try {
          chrome.identity.removeCachedAuthToken({ token: token }, function () {
            // Inspect lastError to prevent unchecked runtime error warnings
            if (chrome.runtime && chrome.runtime.lastError) {
              console.warn(
                '[Yearly] removeCachedAuthToken notice:',
                chrome.runtime.lastError.message
              );
            }
            resolve();
          });
        } catch (_) {
          resolve();
        }
      });
    }

    function isRetryableStatus(status) {
      return status === 429 || (status >= 500 && status < 600);
    }

    function computeBackoffDelayMs(attempt, retryAfterHeader) {
      if (retryAfterHeader) {
        var parsedSec = Number(retryAfterHeader);
        if (isFinite(parsedSec) && parsedSec > 0) {
          return Math.min(parsedSec * 1000, 5000);
        }
      }
      var expDelay = BACKOFF_BASE_DELAY_MS * Math.pow(2, attempt);
      var jitter = Math.floor(Math.random() * Math.max(1, Math.floor(expDelay * 0.5)));
      return expDelay + jitter;
    }

    function sleepMs(ms) {
      return new Promise(function (resolve) {
        setTimeout(resolve, ms);
      });
    }

    var MAX_REMINDER_OVERRIDES = 5;

    function buildReminderOverridesForDays(reminderDays, isAllDay, options) {
      var opts = options || {};
      if (opts.remindersMuted === true) {
        return [];
      }
      if (!Array.isArray(reminderDays) || reminderDays.length === 0) {
        return [];
      }
      var alertHour = normalizeAlertHour(opts.alertHour);
      var channel = normalizeReminderChannel(opts.reminderChannel);
      var methods = channel === 'both' ? ['popup', 'email'] : [channel];
      var startDateTime = opts.startDateTime || null;
      var parsedStart = null;
      if (!isAllDay && startDateTime) {
        var dt = new Date(startDateTime);
        if (!isNaN(dt.getTime())) {
          parsedStart = dt;
        }
      }

      var seen = {};
      var overrides = [];
      for (var i = 0; i < reminderDays.length; i++) {
        var d = Number(reminderDays[i]);
        if (!isFinite(d) || d < 0) continue;
        var mins;
        if (isAllDay) {
          mins = Math.max(0, Math.round((d * 24 - alertHour) * 60));
        } else if (parsedStart) {
          var localMinutesOfDay = parsedStart.getHours() * 60 + parsedStart.getMinutes();
          mins = Math.max(0, Math.round(d * 24 * 60 + localMinutesOfDay - alertHour * 60));
        } else {
          mins = Math.max(0, Math.round((d * 24 - alertHour) * 60));
        }
        for (var m = 0; m < methods.length && overrides.length < MAX_REMINDER_OVERRIDES; m++) {
          var method = methods[m];
          var key = method + ':' + mins;
          if (!seen[key]) {
            seen[key] = true;
            overrides.push({ method: method, minutes: mins });
          }
        }
      }
      return overrides.slice(0, MAX_REMINDER_OVERRIDES);
    }

    /**
     * Additively merges desired Yearly reminders with an event's existing reminders.
     * Preserves all pre-existing email, SMS, and popup alerts unless explicitly muted.
     * Respects Google Calendar API's 5-override limit by prioritizing existing alerts.
     * When options.muted === true, returns `{ useDefault: false, overrides: [] }` to silence alerts.
     * Returns null when desiredOverrides is empty and not muted (caller omits `reminders` from PATCH).
     */
    function mergeEventReminders(existingReminders, desiredOverrides, options) {
      if (options && options.muted === true) {
        return {
          useDefault: false,
          overrides: [],
        };
      }
      if (!Array.isArray(desiredOverrides) || desiredOverrides.length === 0) {
        return null;
      }

      var merged = [];
      var seen = {};

      var existingList =
        existingReminders && Array.isArray(existingReminders.overrides)
          ? existingReminders.overrides
          : [];

      for (var i = 0; i < existingList.length; i++) {
        var ex = existingList[i];
        if (!ex || typeof ex.minutes !== 'number' || !isFinite(ex.minutes)) continue;
        var exMethod = String(ex.method || 'popup').toLowerCase();
        var exMins = Math.max(0, Math.round(ex.minutes));
        var exKey = exMethod + ':' + exMins;
        if (!seen[exKey]) {
          seen[exKey] = true;
          merged.push({ method: exMethod, minutes: exMins });
        }
      }

      for (var j = 0; j < desiredOverrides.length && merged.length < MAX_REMINDER_OVERRIDES; j++) {
        var want = desiredOverrides[j];
        if (!want || typeof want.minutes !== 'number' || !isFinite(want.minutes)) continue;
        var wantMethod = String(want.method || 'popup').toLowerCase();
        var wantMins = Math.max(0, Math.round(want.minutes));
        var wantKey = wantMethod + ':' + wantMins;
        if (!seen[wantKey]) {
          seen[wantKey] = true;
          merged.push({ method: wantMethod, minutes: wantMins });
        }
      }

      return {
        useDefault: false,
        overrides: merged.slice(0, MAX_REMINDER_OVERRIDES),
      };
    }

    function remindersMatch(existingReminders, desiredOverrides, isMuted) {
      if (isMuted === true) {
        return Boolean(
          existingReminders &&
          existingReminders.useDefault === false &&
          Array.isArray(existingReminders.overrides) &&
          existingReminders.overrides.length === 0
        );
      }
      if (!Array.isArray(desiredOverrides) || desiredOverrides.length === 0) {
        return true;
      }
      if (
        !existingReminders ||
        existingReminders.useDefault !== false ||
        !Array.isArray(existingReminders.overrides)
      ) {
        return false;
      }
      var existingSet = {};
      for (var i = 0; i < existingReminders.overrides.length; i++) {
        var ex = existingReminders.overrides[i];
        if (!ex) continue;
        existingSet[String(ex.method || 'popup').toLowerCase() + ':' + Number(ex.minutes)] = true;
      }
      if (existingReminders.overrides.length >= MAX_REMINDER_OVERRIDES) {
        return true;
      }
      for (var j = 0; j < desiredOverrides.length; j++) {
        var want = desiredOverrides[j];
        var key =
          String((want && want.method) || 'popup').toLowerCase() +
          ':' +
          Number(want && want.minutes);
        if (!existingSet[key]) {
          return false;
        }
      }
      return true;
    }

    function isAlreadyEnriched(item, desiredOverrides, isMuted) {
      var desc = item && item.description ? String(item.description) : '';
      if (desc.indexOf('autogifter:start') === -1) {
        return false;
      }
      return remindersMatch(item && item.reminders, desiredOverrides, isMuted);
    }

    /**
     * Robust Google OAuth token acquisition with chrome.storage.session caching
     * and fallback from getAuthToken to launchWebAuthFlow.
     */
    async function getGoogleAuthToken(interactive, options) {
      var isInteractive = interactive !== false;
      var opts = options || {};
      var bypassCache = opts.bypassCache === true;
      var selectAccount = opts.selectAccount === true;
      var lastErrorMessage = '';

      // 0. Reuse valid non-expired token cached in chrome.storage.session
      if (!bypassCache && !selectAccount) {
        var sessionToken = await getSessionAuthToken();
        if (sessionToken) {
          return { ok: true, token: sessionToken, source: 'session' };
        }
      }

      // 1. Try native getAuthToken (skip when explicit account selection is requested)
      if (
        !selectAccount &&
        typeof chrome !== 'undefined' &&
        chrome.identity &&
        chrome.identity.getAuthToken
      ) {
        var nativeToken = await new Promise(function (resolve) {
          chrome.identity.getAuthToken({ interactive: isInteractive }, function (authToken) {
            if (chrome.runtime && chrome.runtime.lastError) {
              lastErrorMessage = chrome.runtime.lastError.message || '';
              console.warn('[Yearly] getAuthToken notice:', lastErrorMessage);
              var isBenignSilentAuthProbe =
                !isInteractive && /not signed in|oauth2 not granted/i.test(lastErrorMessage);
              if (!isBenignSilentAuthProbe) {
                reportStorageError('OAuth', lastErrorMessage || 'getAuthToken failed', {
                  method: 'getAuthToken',
                  interactive: isInteractive,
                });
              }
              resolve(null);
            } else {
              resolve(authToken);
            }
          });
        });

        if (nativeToken) {
          await markOAuthConsentGranted();
          return { ok: true, token: nativeToken, source: 'identity' };
        }
      }

      // 2. Try launchWebAuthFlow (universal fallback & explicit account chooser)
      if (typeof chrome !== 'undefined' && chrome.identity && chrome.identity.launchWebAuthFlow) {
        try {
          var extId = (chrome.runtime && chrome.runtime.id) || 'lhifmijfheppabhbjphipdeafeklnpnn';
          var redirectUrl = chrome.identity.getRedirectURL
            ? chrome.identity.getRedirectURL()
            : 'https://' + extId + '.chromiumapp.org/';
          var scope = encodeURIComponent(getOAuthScopes());
          var clientId = getOAuthClientId();
          var priorConsent = await hasPriorOAuthConsent();
          var authUrl =
            'https://accounts.google.com/o/oauth2/v2/auth?' +
            'client_id=' +
            encodeURIComponent(clientId) +
            '&response_type=token' +
            '&redirect_uri=' +
            encodeURIComponent(redirectUrl) +
            '&scope=' +
            scope;

          // Explicit account selection uses prompt=select_account; initial consent uses prompt=consent
          if (selectAccount) {
            authUrl += '&prompt=select_account';
          } else if (isInteractive && !priorConsent) {
            authUrl += '&prompt=consent';
          }

          var responseUrl = await new Promise(function (resolve) {
            chrome.identity.launchWebAuthFlow(
              { url: authUrl, interactive: isInteractive },
              function (resUrl) {
                if (chrome.runtime && chrome.runtime.lastError) {
                  lastErrorMessage = chrome.runtime.lastError.message || lastErrorMessage;
                  console.warn('[Yearly] launchWebAuthFlow notice:', lastErrorMessage);
                  reportStorageError('OAuth', lastErrorMessage || 'launchWebAuthFlow failed', {
                    method: 'launchWebAuthFlow',
                    interactive: isInteractive,
                    selectAccount: selectAccount,
                  });
                  resolve(null);
                } else {
                  resolve(resUrl);
                }
              }
            );
          });

          if (responseUrl) {
            var hash = responseUrl.split('#')[1] || responseUrl.split('?')[1] || '';
            var params = new URLSearchParams(hash);
            var token = params.get('access_token');
            if (token) {
              var expiresInRaw = params.get('expires_in');
              var expiresInSec = expiresInRaw ? parseInt(expiresInRaw, 10) : 3600;
              if (!isFinite(expiresInSec) || expiresInSec <= 0) {
                expiresInSec = 3600;
              }
              await saveSessionAuthToken(token, expiresInSec);
              await markOAuthConsentGranted();
              return { ok: true, token: token, expiresIn: expiresInSec, source: 'webAuthFlow' };
            }
          }
        } catch (err) {
          console.warn('[Yearly] launchWebAuthFlow exception:', err);
          reportStorageError('OAuth', err, {
            method: 'launchWebAuthFlow',
            interactive: isInteractive,
            selectAccount: selectAccount,
          });
        }
      }

      return {
        ok: false,
        error: lastErrorMessage
          ? 'Google authorization: ' + lastErrorMessage
          : 'Google Calendar authorization could not be completed.',
      };
    }

    /**
     * Executes a Google Calendar API fetch with:
     * - Per-request AbortController timeout (cleaned up in finally to prevent timer leaks)
     * - Single bounded auth retry on HTTP 401 (awaiting token removal before acquiring a fresh token)
     * - Bounded exponential backoff with jitter on HTTP 429, 5xx, and transient network/timeout errors (at most MAX_BACKOFF_RETRIES retries)
     */
    async function fetchWithAuthAndRetry(url, fetchOptions, authState) {
      var backoffAttempt = 0;
      var hasRetriedAuth = false;

      while (true) {
        var requestToken = authState.token;
        var headers = Object.assign({}, (fetchOptions && fetchOptions.headers) || {}, {
          Authorization: 'Bearer ' + requestToken,
        });
        var timeoutMs =
          fetchOptions &&
          typeof fetchOptions.timeoutMs === 'number' &&
          isFinite(fetchOptions.timeoutMs) &&
          fetchOptions.timeoutMs > 0
            ? fetchOptions.timeoutMs
            : FETCH_TIMEOUT_MS;
        var opts = Object.assign({}, fetchOptions || {}, { headers: headers });
        delete opts.timeoutMs;

        var controller = typeof AbortController === 'function' ? new AbortController() : null;
        var externalSignal = fetchOptions && fetchOptions.signal ? fetchOptions.signal : null;
        var onExternalAbort = null;
        var timedOut = false;
        var timeoutId = null;

        if (controller) {
          if (externalSignal) {
            if (externalSignal.aborted) {
              controller.abort();
            } else if (typeof externalSignal.addEventListener === 'function') {
              onExternalAbort = function () {
                controller.abort();
              };
              externalSignal.addEventListener('abort', onExternalAbort, { once: true });
            }
          }
          opts.signal = controller.signal;
          timeoutId = setTimeout(function () {
            timedOut = true;
            controller.abort();
          }, timeoutMs);
        }

        var response = null;
        var caughtFetchErr = null;
        try {
          response = await fetch(url, opts);
        } catch (fetchErr) {
          caughtFetchErr = fetchErr;
        } finally {
          if (timeoutId !== null) {
            clearTimeout(timeoutId);
            timeoutId = null;
          }
          if (
            externalSignal &&
            onExternalAbort &&
            typeof externalSignal.removeEventListener === 'function'
          ) {
            externalSignal.removeEventListener('abort', onExternalAbort);
          }
        }

        if (caughtFetchErr) {
          if (externalSignal && externalSignal.aborted && !timedOut) {
            throw caughtFetchErr;
          }
          if (backoffAttempt < MAX_BACKOFF_RETRIES) {
            var netDelayMs = computeBackoffDelayMs(backoffAttempt, null);
            backoffAttempt += 1;
            await sleepMs(netDelayMs);
            continue;
          }
          if (timedOut) {
            var timeoutError = new Error(
              'Google Calendar API request timed out after ' + timeoutMs + 'ms'
            );
            timeoutError.name = 'TimeoutError';
            reportStorageError('CalendarAPI', timeoutError, {
              status: 0,
              timedOut: true,
              retries: backoffAttempt,
              endpoint: sanitizeCalendarApiEndpoint(url),
            });
            throw timeoutError;
          }
          reportStorageError('CalendarAPI', caughtFetchErr, {
            status: 0,
            timedOut: false,
            retries: backoffAttempt,
            endpoint: sanitizeCalendarApiEndpoint(url),
          });
          throw caughtFetchErr;
        }

        if (response && response.status === 401 && !hasRetriedAuth) {
          hasRetriedAuth = true;

          // Another worker already refreshed the token while this request was in flight
          if (authState.token && authState.token !== requestToken) {
            continue;
          }

          var inFlightRefresh = authState.refreshPromise;
          if (!inFlightRefresh && !authState.authRetried) {
            authState.authRetried = true;
            inFlightRefresh = (async function () {
              try {
                await removeCachedAuthTokenAsync(requestToken);
                var refreshed = await getGoogleAuthToken(authState.interactive, {
                  bypassCache: true,
                });
                if (refreshed && refreshed.ok && refreshed.token) {
                  authState.token = refreshed.token;
                  return true;
                }
                return false;
              } finally {
                if (authState.refreshPromise === inFlightRefresh) {
                  authState.refreshPromise = null;
                }
              }
            })();
            authState.refreshPromise = inFlightRefresh;
          }

          if (inFlightRefresh) {
            var refreshOk = await inFlightRefresh;
            if (refreshOk && authState.token) {
              continue;
            }
          }

          reportStorageError('CalendarAPI', 'Google Calendar API HTTP 401 after token refresh', {
            status: 401,
            authRetried: true,
            endpoint: sanitizeCalendarApiEndpoint(url),
          });
          return response;
        }

        if (
          response &&
          isRetryableStatus(response.status) &&
          backoffAttempt < MAX_BACKOFF_RETRIES
        ) {
          var retryAfter =
            response.headers && typeof response.headers.get === 'function'
              ? response.headers.get('Retry-After')
              : null;
          var delayMs = computeBackoffDelayMs(backoffAttempt, retryAfter);
          backoffAttempt += 1;
          await sleepMs(delayMs);
          continue;
        }

        if (
          response &&
          (response.status === 401 ||
            response.status === 403 ||
            response.status === 429 ||
            response.status >= 500)
        ) {
          reportStorageError('CalendarAPI', 'Google Calendar API HTTP ' + response.status, {
            status: response.status,
            retries: backoffAttempt,
            endpoint: sanitizeCalendarApiEndpoint(url),
          });
        }

        return response;
      }
    }

    async function resolveCalendarAuthState(options, config) {
      var opts = options || {};
      var cfg = config || {};
      if (opts.authState) {
        return { ok: true, authState: opts.authState };
      }
      var interactive =
        cfg.defaultInteractive === false ? opts.interactive === true : opts.interactive !== false;
      var authRes = await getGoogleAuthToken(interactive);
      if (!authRes.ok || !authRes.token) {
        return {
          ok: false,
          error: authRes.error || cfg.defaultError || 'Google authorization was not completed.',
        };
      }
      return {
        ok: true,
        authState: {
          token: authRes.token,
          interactive: interactive,
          authRetried: false,
        },
      };
    }

    function buildCalendarEventUrl(calendarId, eventId) {
      var base =
        'https://www.googleapis.com/calendar/v3/calendars/' +
        encodeURIComponent(calendarId || 'primary') +
        '/events';
      if (eventId !== undefined && eventId !== null && eventId !== '') {
        return base + '/' + encodeURIComponent(eventId);
      }
      return base;
    }

    async function sendCalendarEventRequest(url, options, authState) {
      var opts = options || {};
      var fetchOptions = {
        method: opts.method || 'PATCH',
      };
      if (opts.body !== undefined) {
        fetchOptions.headers = { 'Content-Type': 'application/json' };
        fetchOptions.body = JSON.stringify(opts.body);
      }

      var response = await fetchWithAuthAndRetry(url, fetchOptions, authState);
      var status = response ? response.status : 0;
      var isAllowedStatus =
        Array.isArray(opts.allowedStatuses) && opts.allowedStatuses.indexOf(status) !== -1;

      if (!response || (!response.ok && !isAllowedStatus)) {
        return {
          ok: false,
          status: status,
          error: (opts.errorPrefix || 'Google Calendar request failed') + ' (HTTP ' + status + ')',
        };
      }

      var data = null;
      if (opts.parseJson) {
        try {
          data = await response.json();
        } catch (_) {}
      }

      return {
        ok: true,
        status: status,
        response: response,
        data: data,
      };
    }

    function extractCalendarMutationSettings(settings, core) {
      var src = settings || {};
      return {
        reminders: Array.isArray(src.reminders) ? src.reminders : [7, 3],
        remindersMuted: src.remindersMuted === true,
        alertHour: normalizeAlertHour(src.alertHour),
        reminderChannel: normalizeReminderChannel(src.reminderChannel),
        floristAffiliateId:
          src.floristAffiliateId || (core && core.FLORIST_ONE_AFFILIATE_ID) || '2026097209',
      };
    }

    /**
     * Lists accessible Google Calendars via GET /users/me/calendarList with pagination
     * and returns normalized metadata (id, summary, primary, accessRole, isReadOnly, selected).
     */
    async function fetchCalendarListWithAuthState(authState) {
      var discovered = [];
      var seenCalIds = {};
      var calListPageToken = null;
      var seenCalPageTokens = {};
      var calListPages = 0;
      var fallbackToPrimary = false;

      do {
        var calListUrl =
          'https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader&fields=' +
          encodeURIComponent(CALENDAR_LIST_FIELDS) +
          (calListPageToken ? '&pageToken=' + encodeURIComponent(calListPageToken) : '');
        var calListResp = await fetchWithAuthAndRetry(
          calListUrl,
          {
            headers: {
              Accept: 'application/json',
            },
          },
          authState
        );

        if (!calListResp || !calListResp.ok) {
          if (calListResp && calListResp.status === 403) {
            console.warn('[Yearly] calendarList HTTP 403; falling back to primary calendar.');
            reportStorageWarning(
              'CalendarAPI',
              'calendarList HTTP 403; falling back to primary calendar',
              { status: 403 }
            );
          }
          fallbackToPrimary = true;
          break;
        }

        var calListData = await calListResp.json();
        if (calListData && Array.isArray(calListData.items)) {
          for (var cIdx = 0; cIdx < calListData.items.length; cIdx++) {
            var cItem = calListData.items[cIdx];
            if (!cItem || !cItem.id) continue;
            if (cItem.deleted === true || cItem.hidden === true) continue;
            var cId = cItem.id;
            var normalizedCalId = cId.toLowerCase();
            if (!seenCalIds[normalizedCalId]) {
              seenCalIds[normalizedCalId] = true;
              var role = cItem.accessRole || 'owner';
              var isWritable = role === 'owner' || role === 'writer';
              var isPrimary = cItem.primary === true || cId === 'primary';
              discovered.push({
                id: cId,
                summary:
                  (cItem.summaryOverride || cItem.summary || '').trim() ||
                  (isPrimary ? 'Primary Calendar' : cId),
                primary: isPrimary,
                accessRole: role,
                isReadOnly: !isWritable,
                selected: cItem.selected !== false,
              });
            }
          }
        }

        calListPageToken =
          calListData && calListData.nextPageToken ? calListData.nextPageToken : null;
        if (calListPageToken) {
          if (seenCalPageTokens[calListPageToken]) break;
          seenCalPageTokens[calListPageToken] = true;
        }
        calListPages += 1;
      } while (calListPageToken && calListPages < MAX_PAGES_PER_CALENDAR);

      if (!fallbackToPrimary && discovered.length > 0) {
        await saveCachedCalendars(discovered);
        var discoveredEmail = extractPrimaryAccountEmail(discovered);
        if (discoveredEmail) {
          await saveConnectedAccountEmail(discoveredEmail);
        }
      }

      return {
        calendars: discovered,
        fallbackToPrimary: fallbackToPrimary,
      };
    }

    async function fetchCalendarList(interactive) {
      var authRes = await getGoogleAuthToken(interactive);
      if (!authRes.ok || !authRes.token) {
        return {
          ok: false,
          error: authRes.error || 'Google authorization was not completed.',
          calendars: [],
        };
      }
      var authState = {
        token: authRes.token,
        interactive: interactive,
        authRetried: false,
      };
      try {
        var result = await fetchCalendarListWithAuthState(authState);
        if (result.fallbackToPrimary) {
          return {
            ok: false,
            error: 'Could not list calendars',
            calendars: [
              {
                id: 'primary',
                summary: 'Primary Calendar',
                primary: true,
                accessRole: 'owner',
                isReadOnly: false,
                selected: true,
              },
            ],
          };
        }
        return {
          ok: true,
          calendars: result.calendars,
        };
      } catch (err) {
        return {
          ok: false,
          error: err && err.message ? err.message : String(err),
          calendars: [],
        };
      }
    }

    /**
     * Fetches the active Google account email using primary calendar metadata
     * (GET /calendar/v3/calendars/primary?fields=id,summary) with local cache reuse.
     */
    async function fetchActiveAccountEmail(interactive, options) {
      var opts = options || {};
      var forceRefresh = opts.forceRefresh === true;

      if (!forceRefresh) {
        var existingEmail = await getConnectedAccountEmailAsync();
        if (existingEmail) {
          return { ok: true, email: existingEmail, cached: true };
        }
      }

      var token = opts.token || null;
      if (!token) {
        var authRes = await getGoogleAuthToken(interactive === true);
        if (!authRes.ok || !authRes.token) {
          return {
            ok: false,
            email: null,
            error: authRes.error || 'Google authorization was not completed.',
          };
        }
        token = authRes.token;
      }

      var authState = {
        token: token,
        interactive: interactive === true,
        authRetried: false,
      };

      try {
        var primaryResp = await fetchWithAuthAndRetry(
          'https://www.googleapis.com/calendar/v3/calendars/primary?fields=id,summary',
          {
            headers: {
              Accept: 'application/json',
            },
          },
          authState
        );

        if (primaryResp && primaryResp.ok) {
          var primaryData = await primaryResp.json();
          var emailCandidate =
            (primaryData && looksLikeEmail(primaryData.id) && primaryData.id.trim()) ||
            (primaryData && looksLikeEmail(primaryData.summary) && primaryData.summary.trim()) ||
            null;
          if (emailCandidate) {
            await saveConnectedAccountEmail(emailCandidate);
            return { ok: true, email: emailCandidate, cached: false };
          }
        }
        return {
          ok: false,
          email: null,
          error:
            primaryResp && primaryResp.status
              ? 'Primary calendar metadata error (HTTP ' + primaryResp.status + ')'
              : 'Could not determine active account email',
        };
      } catch (err) {
        return {
          ok: false,
          email: null,
          error: err && err.message ? err.message : String(err),
        };
      }
    }

    async function revokeOAuthToken(token) {
      if (!token || typeof fetch !== 'function') {
        return false;
      }
      try {
        await fetch('https://oauth2.googleapis.com/revoke', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: 'token=' + encodeURIComponent(token),
        });
        return true;
      } catch (_) {
        return false;
      }
    }

    async function getCachedNativeAuthTokenSilent() {
      if (
        typeof chrome === 'undefined' ||
        !chrome.identity ||
        typeof chrome.identity.getAuthToken !== 'function'
      ) {
        return null;
      }
      return new Promise(function (resolve) {
        try {
          chrome.identity.getAuthToken({ interactive: false }, function (token) {
            if (chrome.runtime && chrome.runtime.lastError) {
              resolve(null);
            } else {
              resolve(token || null);
            }
          });
        } catch (_) {
          resolve(null);
        }
      });
    }

    /**
     * User-triggered disconnect: revokes active OAuth tokens, clears Chrome cached
     * identity/session tokens, resets connection state, and honors keep-or-delete cache choice.
     */
    async function disconnectGoogleAccount(options) {
      var opts = options || {};
      var shouldClearCache = opts.clearCache === true;
      var tokensToRevoke = [];
      var seenTokens = {};

      var sessionToken = await getSessionAuthToken();
      if (sessionToken && !seenTokens[sessionToken]) {
        seenTokens[sessionToken] = true;
        tokensToRevoke.push(sessionToken);
      }

      var nativeToken = await getCachedNativeAuthTokenSilent();
      if (nativeToken && !seenTokens[nativeToken]) {
        seenTokens[nativeToken] = true;
        tokensToRevoke.push(nativeToken);
      }

      var revokedCount = 0;
      for (var i = 0; i < tokensToRevoke.length; i++) {
        var tok = tokensToRevoke[i];
        var revoked = await revokeOAuthToken(tok);
        if (revoked) revokedCount += 1;
        await removeCachedAuthTokenAsync(tok);
      }

      await clearSessionAuthToken();

      if (
        typeof chrome !== 'undefined' &&
        chrome.identity &&
        typeof chrome.identity.clearAllCachedAuthTokens === 'function'
      ) {
        await new Promise(function (resolve) {
          try {
            chrome.identity.clearAllCachedAuthTokens(function () {
              void (chrome.runtime && chrome.runtime.lastError);
              resolve();
            });
          } catch (_) {
            resolve();
          }
        });
      }

      hasGrantedConsentInMemory = false;
      var chromeStorage = getChromeStorage();
      if (chromeStorage && chromeStorage.isAvailable('local', 'remove')) {
        await chromeStorage.remove('local', [OAUTH_CONSENTED_KEY]);
      }

      await clearConnectedAccountEmail();
      await clearCachedCalendars();

      // Preserve cachedCelebrationsData across saveSettings when keeping cache
      var preservedCache = shouldClearCache ? null : getCachedCelebrations();
      await saveSettings({
        hasConnectedCalendar: false,
        selectedCalendarIds: null,
      });

      if (shouldClearCache) {
        await clearCachedCelebrations();
      } else if (Array.isArray(preservedCache) && preservedCache.length > 0) {
        cachedCelebrationsData = preservedCache;
      }

      return {
        ok: true,
        clearedCache: shouldClearCache,
        revokedTokensCount: revokedCount,
      };
    }

    /**
     * Launches Google account selection (prompt=select_account) so users can switch
     * between work and personal Google accounts, then syncs the newly chosen calendar.
     */
    async function switchGoogleAccount(options) {
      var opts = options || {};
      var authRes = await getGoogleAuthToken(true, {
        bypassCache: true,
        selectAccount: true,
      });

      if (!authRes || !authRes.ok || !authRes.token) {
        return {
          ok: false,
          error: (authRes && authRes.error) || 'Google account selection was cancelled.',
        };
      }

      await clearConnectedAccountEmail();
      await clearCachedCalendars();

      var emailRes = await fetchActiveAccountEmail(false, {
        token: authRes.token,
        forceRefresh: true,
      });
      var resolvedEmail = emailRes && emailRes.ok ? emailRes.email : null;

      await saveSettings({
        hasConnectedCalendar: true,
        selectedCalendarIds: null,
      });

      var syncDays =
        typeof opts.days === 'number' && isFinite(opts.days) && opts.days > 0
          ? Math.round(opts.days)
          : undefined;
      var syncResult = await fetchCalendarEventsViaOAuth(syncDays, false, {
        onProgress: opts.onProgress,
        selectedCalendarIds: null,
      });

      if (syncResult && syncResult.ok) {
        if (!resolvedEmail) {
          resolvedEmail =
            syncResult.accountEmail ||
            (syncResult.data && syncResult.data.sync && syncResult.data.sync.accountEmail) ||
            (await getConnectedAccountEmailAsync());
        }
        return {
          ok: true,
          email: resolvedEmail,
          syncResult: syncResult,
        };
      }

      return {
        ok: false,
        email: resolvedEmail,
        error: (syncResult && syncResult.error) || 'Could not sync selected Google Calendar.',
        syncResult: syncResult,
      };
    }

    function isCalendarSelectedByUser(cal, selectedSet) {
      if (!cal || !cal.id) return false;
      var idLower = String(cal.id).toLowerCase();
      if (selectedSet[idLower]) return true;
      if (cal.primary === true && selectedSet['primary']) return true;
      return false;
    }

    /**
     * Triggers Google OAuth authentication and fetches events directly from Google Calendar REST API.
     * Read-only by default (zero PATCH requests) unless the user has opted into
     * `settings.autoEnrichBackground === true` or callers explicitly pass `{ enrichEvents: true }`.
     */
    async function fetchCalendarEventsViaOAuth(days, interactive, options) {
      var opts = options || {};
      var onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
      var emitProgress = function (payload) {
        if (!onProgress) return;
        try {
          onProgress(payload);
        } catch (_) {}
      };
      var syncStartedAt = Date.now();
      emitProgress({
        stage: 'auth',
        label: 'Authenticating with Google Calendar...',
        indeterminate: true,
      });
      var tokenOpts = {};
      if (opts.selectAccount === true) {
        tokenOpts.selectAccount = true;
        tokenOpts.bypassCache = true;
      } else if (opts.bypassCache === true) {
        tokenOpts.bypassCache = true;
      }
      var authRes = await getGoogleAuthToken(interactive, tokenOpts);
      if (!authRes.ok || !authRes.token) {
        return { ok: false, error: authRes.error || 'Google authorization was not completed.' };
      }

      var authState = {
        token: authRes.token,
        interactive: interactive,
        authRetried: false,
        refreshPromise: null,
      };

      try {
        emitProgress({
          stage: 'fetching',
          label: 'Fetching upcoming calendar events...',
          indeterminate: true,
        });
        var settings = await getSettings();
        var syncDays =
          typeof days === 'number' && isFinite(days) && days > 0
            ? Math.round(days)
            : normalizeSyncWindowDays(settings.syncWindowDays);
        var configuredSelectedIds =
          opts.selectedCalendarIds !== undefined
            ? normalizeSelectedCalendarIds(opts.selectedCalendarIds)
            : normalizeSelectedCalendarIds(settings.selectedCalendarIds);
        if (Array.isArray(configuredSelectedIds) && configuredSelectedIds.length === 0) {
          return {
            ok: false,
            code: 'NO_CALENDARS_SELECTED',
            error: 'No calendars selected. Open Settings and select at least one calendar to sync.',
          };
        }
        var includeOverdueLookback = opts.includeOverdueLookback === true;
        var lookbackDays = includeOverdueLookback ? OVERDUE_LOOKBACK_DAYS : 0;
        var minAllowedDaysUntil = includeOverdueLookback ? -OVERDUE_LOOKBACK_DAYS : 0;
        var now = new Date();
        // Default to the start of today (local 00:00:00) to fetch today's and future events;
        // only include the past 7-day overdue lookback window when explicitly requested.
        var startOfWindow = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate() - lookbackDays,
          0,
          0,
          0
        );
        var timeMin = startOfWindow.toISOString();
        var maxDate = new Date(now.getTime() + syncDays * 24 * 60 * 60 * 1000);
        var timeMax = maxDate.toISOString();

        var calendarIds = ['primary'];
        var calendarAccessRoles = { primary: 'owner' };
        var calendarNames = { primary: 'Primary Calendar' };
        var discoveredCalendars = [];

        try {
          var listResult = await fetchCalendarListWithAuthState(authState);
          discoveredCalendars = listResult.calendars || [];

          if (!listResult.fallbackToPrimary && discoveredCalendars.length > 0) {
            var filteredIds = [];
            if (Array.isArray(configuredSelectedIds)) {
              var selectedSet = {};
              for (var sIdx = 0; sIdx < configuredSelectedIds.length; sIdx++) {
                selectedSet[configuredSelectedIds[sIdx].toLowerCase()] = true;
              }
              for (var dIdx = 0; dIdx < discoveredCalendars.length; dIdx++) {
                var dCal = discoveredCalendars[dIdx];
                calendarAccessRoles[dCal.id] = dCal.accessRole || 'owner';
                calendarNames[dCal.id] =
                  dCal.summary || (dCal.primary ? 'Primary Calendar' : dCal.id);
                if (isCalendarSelectedByUser(dCal, selectedSet)) {
                  filteredIds.push(dCal.id);
                }
              }
              calendarIds = filteredIds;
              if (calendarIds.length === 0) {
                return {
                  ok: false,
                  code: 'NO_CALENDARS_SELECTED',
                  error:
                    'None of your selected calendars were found. Open Settings to select a calendar to sync.',
                };
              }
            } else {
              var defaultIds = getDefaultSelectedCalendarIds(discoveredCalendars);
              var defaultSet = {};
              for (var defIdx = 0; defIdx < defaultIds.length; defIdx++) {
                defaultSet[defaultIds[defIdx].toLowerCase()] = true;
              }
              for (var kIdx = 0; kIdx < discoveredCalendars.length; kIdx++) {
                var kCal = discoveredCalendars[kIdx];
                calendarAccessRoles[kCal.id] = kCal.accessRole || 'owner';
                calendarNames[kCal.id] =
                  kCal.summary || (kCal.primary ? 'Primary Calendar' : kCal.id);
                if (defaultSet[String(kCal.id).toLowerCase()]) {
                  filteredIds.push(kCal.id);
                }
              }
              calendarIds = filteredIds.length > 0 ? filteredIds : ['primary'];
            }
          }
        } catch (listErr) {
          console.warn('[Yearly] calendarList fetch note:', listErr);
          reportStorageError('CalendarSync', listErr, { phase: 'calendarList' });
        }

        var primaryCalendarId = 'primary';
        for (var pIdx = 0; pIdx < discoveredCalendars.length; pIdx++) {
          var pCal = discoveredCalendars[pIdx];
          if (pCal && (pCal.primary === true || pCal.id === 'primary')) {
            primaryCalendarId = pCal.id;
            break;
          }
        }
        var isPrimaryCalendar = function (calId) {
          if (!calId) return false;
          var normalized = String(calId).toLowerCase();
          return normalized === 'primary' || normalized === String(primaryCalendarId).toLowerCase();
        };

        var items = [];
        var primaryFailed = false;
        var anyCalendarFailed = false;
        var authFailed = false;
        var calendarsSucceeded = 0;
        var failedCalendars = [];
        var failedCalendarIdSet = {};
        var lastApiErrorStatus = 0;
        var lastApiErrorMessage = '';
        var calendarSlots = new Array(calendarIds.length);
        var nextCalIdx = 0;
        var fetchWorkerCount = Math.min(MAX_FETCH_CONCURRENCY, calendarIds.length);
        var fetchWorkers = [];

        var runFetchWorker = async function () {
          while (nextCalIdx < calendarIds.length) {
            var calIndex = nextCalIdx;
            nextCalIdx += 1;
            var targetCalId = calendarIds[calIndex];
            var targetCalName =
              calendarNames[targetCalId] ||
              (targetCalId === 'primary' ? 'Primary Calendar' : targetCalId);
            var slot = {
              calendarId: targetCalId,
              calendarName: targetCalName,
              items: [],
              failed: false,
              primaryFailed: false,
              errorStatus: 0,
              errorMessage: '',
            };
            calendarSlots[calIndex] = slot;

            var baseApiUrl =
              'https://www.googleapis.com/calendar/v3/calendars/' +
              encodeURIComponent(targetCalId) +
              '/events?' +
              'singleEvents=true&orderBy=startTime&maxResults=250' +
              '&timeMin=' +
              encodeURIComponent(timeMin) +
              '&timeMax=' +
              encodeURIComponent(timeMax) +
              '&fields=' +
              encodeURIComponent(EVENTS_LIST_FIELDS);
            var pageToken = null;
            var seenPageTokens = {};
            var pageCount = 0;

            try {
              do {
                var apiUrl =
                  baseApiUrl + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
                var response = await fetchWithAuthAndRetry(
                  apiUrl,
                  {
                    headers: {
                      Accept: 'application/json',
                    },
                  },
                  authState
                );

                if (!response || !response.ok) {
                  var status = response ? response.status : 0;
                  slot.failed = true;
                  slot.errorStatus = status;
                  slot.errorMessage = status
                    ? 'Google Calendar API error (HTTP ' + status + ')'
                    : 'Google Calendar API error';
                  if (isPrimaryCalendar(targetCalId) || calendarIds.length === 1) {
                    slot.primaryFailed = true;
                  }
                  break;
                }

                var data = await response.json();
                var calItems = (data && data.items) || [];
                for (var itemIdx = 0; itemIdx < calItems.length; itemIdx++) {
                  var curItem = calItems[itemIdx];
                  if (curItem) {
                    curItem._calendarId = targetCalId;
                    slot.items.push(curItem);
                  }
                }

                pageToken = data && data.nextPageToken ? data.nextPageToken : null;
                if (pageToken) {
                  if (seenPageTokens[pageToken]) break;
                  seenPageTokens[pageToken] = true;
                }
                pageCount += 1;
              } while (pageToken && pageCount < MAX_PAGES_PER_CALENDAR);
            } catch (fetchErr) {
              slot.failed = true;
              slot.errorStatus = 0;
              slot.errorMessage =
                fetchErr && fetchErr.message
                  ? fetchErr.message
                  : String(fetchErr || 'Network error');
              var targetIsPrimary = isPrimaryCalendar(targetCalId);
              if (targetIsPrimary || calendarIds.length === 1) {
                slot.primaryFailed = true;
              }
              console.warn(
                '[Yearly] Fetch events error for ' +
                  (targetIsPrimary ? 'primary' : 'secondary') +
                  ' calendar:',
                fetchErr
              );
              reportStorageError('CalendarSync', fetchErr, {
                phase: 'fetchEvents',
                isPrimary: targetIsPrimary,
              });
            }
          }
        };

        for (var fetchWorkerIdx = 0; fetchWorkerIdx < fetchWorkerCount; fetchWorkerIdx++) {
          fetchWorkers.push(runFetchWorker());
        }
        await Promise.all(fetchWorkers);

        for (var slotIdx = 0; slotIdx < calendarSlots.length; slotIdx++) {
          var calSlot = calendarSlots[slotIdx];
          if (!calSlot) continue;
          if (calSlot.failed) {
            anyCalendarFailed = true;
            if (calSlot.errorStatus === 401) {
              authFailed = true;
            }
            if (calSlot.errorStatus) {
              lastApiErrorStatus = calSlot.errorStatus;
            }
            if (calSlot.errorMessage) {
              lastApiErrorMessage = calSlot.errorMessage;
            }
            failedCalendars.push({
              calendarId: calSlot.calendarId,
              calendarName: calSlot.calendarName,
              status: calSlot.errorStatus || 0,
              error:
                calSlot.errorMessage ||
                (calSlot.errorStatus
                  ? 'Google Calendar API error (HTTP ' + calSlot.errorStatus + ')'
                  : 'Google Calendar API error'),
            });
            failedCalendarIdSet[String(calSlot.calendarId).toLowerCase()] = true;
          } else {
            calendarsSucceeded += 1;
            for (var slotItemIdx = 0; slotItemIdx < calSlot.items.length; slotItemIdx++) {
              items.push(calSlot.items[slotItemIdx]);
            }
          }
          if (calSlot.primaryFailed) {
            primaryFailed = true;
          }
        }

        if (primaryFailed || calendarsSucceeded === 0 || authFailed) {
          var abortStatus = authFailed ? 401 : lastApiErrorStatus;
          return {
            ok: false,
            error: abortStatus
              ? 'Google Calendar API error (HTTP ' + abortStatus + ')'
              : lastApiErrorMessage
                ? 'Google Calendar API error: ' + lastApiErrorMessage
                : 'Google Calendar API error',
          };
        }
        var partialFailure = anyCalendarFailed && failedCalendars.length > 0;
        var core = getCoreEngine();
        var celebrations = [];
        var seenEventIds = {};
        var semanticIndexMap = {};
        var patchedCount = 0;
        var skippedPatchCount = 0;
        var patchFailures = [];

        var mutationSettings = extractCalendarMutationSettings(settings, core);
        var remindersMuted = mutationSettings.remindersMuted;
        var alertHour = mutationSettings.alertHour;
        var reminderChannel = mutationSettings.reminderChannel;
        var shouldEnrich =
          typeof opts.enrichEvents === 'boolean'
            ? opts.enrichEvents
            : settings.autoEnrichOnSync === true || settings.autoEnrichBackground === true;
        var floristAffiliateId = mutationSettings.floristAffiliateId;
        var giftHistory = await getCelebrationHistory();
        var recipientProfiles = await listRecipientProfiles();

        var enrichCandidates = [];
        var ignoredEvents = await getIgnoredEvents();
        var ignoredEventsIndex = buildIgnoredEventsIndex(ignoredEvents);
        var giftHistoryIndex = buildGiftHistoryIndex(giftHistory);
        var activeCards =
          core && typeof core.getActivePartners === 'function'
            ? core.getActivePartners({ category: 'digital_gift_card' })
            : [];
        var suggestedBrand = activeCards.length > 0 ? activeCards[0].id : 'giftcards_com';

        for (var i = 0; i < items.length; i++) {
          var item = items[i];
          var title = (item.summary || '').trim();
          var description = (item.description || '').trim();
          if (!title) continue;
          if (isEventIgnoredInIndex(ignoredEventsIndex, item.id, title)) continue;

          var startDate = null;
          var isAllDay = true;
          if (item.start) {
            if (item.start.date) {
              startDate = String(item.start.date).trim();
              isAllDay = true;
            } else if (item.start.dateTime) {
              var parsedStartDt = new Date(item.start.dateTime);
              startDate = !isNaN(parsedStartDt.getTime())
                ? formatLocalDateString(parsedStartDt)
                : String(item.start.dateTime).split('T')[0];
              isAllDay = false;
            }
          }

          var result = core
            ? core.classifyEvent(title, description, {
                eventId: item.id,
                eventDate: startDate,
              })
            : { isCelebration: /birthday|anniversary|milestone|🎂|💍|🎉|🎈/i.test(title) };
          if (result && result.isCelebration) {
            var rName = (result.recipientName || result.name || title.replace(/'s.*/i, '')).trim();
            var cType = result.celebrationType || result.type || 'birthday';
            var occasionCategory =
              result.occasionCategory ||
              (core && core.resolveOccasionCategory
                ? core.resolveOccasionCategory(cType, title + ' ' + description)
                : 'everyday');

            var eventCalId = item._calendarId || 'primary';
            var calRole = calendarAccessRoles[eventCalId];
            var isWritableCalendar = !calRole || calRole === 'owner' || calRole === 'writer';
            var calName =
              calendarNames[eventCalId] ||
              (eventCalId === 'primary' ? 'Primary Calendar' : eventCalId);

            if (item.id && seenEventIds[item.id]) continue;
            if (item.id) seenEventIds[item.id] = true;

            var semanticKey = startDate
              ? (rName || 'friend').toLowerCase() +
                '|' +
                String(cType).toLowerCase() +
                '|' +
                startDate
              : '';
            var existingSemanticIdx =
              semanticKey && typeof semanticIndexMap[semanticKey] === 'number'
                ? semanticIndexMap[semanticKey]
                : -1;
            if (existingSemanticIdx !== -1) {
              var existingEntry = celebrations[existingSemanticIdx];
              // Prefer writable entry over read-only duplicate; otherwise skip duplicate
              if (!existingEntry.isReadOnly || !isWritableCalendar) {
                continue;
              }
            }

            var daysUntil = startDate ? computeDaysUntilLocalDate(startDate, now) : null;
            if (daysUntil !== null && daysUntil < minAllowedDaysUntil) {
              continue;
            }

            var hasYearlyLinks = description.indexOf('autogifter:start') !== -1;
            var sentRecord = lookupGiftSentRecordInIndex(giftHistoryIndex, {
              eventId: item.id || '',
              recipientName: rName || 'Friend',
              eventDate: startDate || '',
            });

            var overdueDays = daysUntil !== null && daysUntil < 0 ? Math.abs(daysUntil) : 0;
            var isOverdue = Boolean(
              daysUntil !== null &&
              daysUntil < 0 &&
              daysUntil >= -OVERDUE_LOOKBACK_DAYS &&
              !sentRecord
            );

            var celebrationEntry = {
              id: item.id || 'gcal-' + i,
              calendarId: eventCalId,
              calendarName: calName,
              accessRole: calRole || 'owner',
              isReadOnly: !isWritableCalendar,
              isAllDay: isAllDay,
              hasYearlyLinks: hasYearlyLinks,
              giftSent: Boolean(sentRecord),
              giftSentRecord: sentRecord || null,
              isOverdue: isOverdue,
              overdueDays: overdueDays,
              description: cleanCachedDescription(description, core),
              reminders: item.reminders || null,
              start: item.start || null,
              end: item.end || null,
              recurringEventId: item.recurringEventId || null,
              recurrence: Array.isArray(item.recurrence) ? item.recurrence.slice() : null,
              htmlLink: item.htmlLink || null,
              recipientName: rName || 'Friend',
              celebrationType: cType,
              occasionCategory: occasionCategory,
              ordinalNumber: result.ordinalNumber || null,
              originYear: result.originYear || null,
              milestoneNumber: result.milestoneNumber || null,
              milestoneLabel: result.milestoneLabel || null,
              isMilestone: Boolean(result.isMilestone),
              rawTitle: title,
              suggestedBrandId: suggestedBrand,
              suggestedAmount: 25,
              date: startDate,
              daysUntil: daysUntil,
              dateSource: startDate ? 'oauth' : 'oauth_unknown',
              source: 'oauth',
            };

            if (existingSemanticIdx !== -1) {
              celebrations[existingSemanticIdx] = celebrationEntry;
            } else {
              if (semanticKey) {
                semanticIndexMap[semanticKey] = celebrations.length;
              }
              celebrations.push(celebrationEntry);
            }

            if (
              shouldEnrich &&
              item.id &&
              isWritableCalendar &&
              core &&
              core.buildEnrichedEventDescription
            ) {
              enrichCandidates.push({
                item: item,
                celebrationEntry: celebrationEntry,
                rName: rName,
                cType: cType,
                occasionCategory: occasionCategory,
                milestoneNumber: result.milestoneNumber || null,
                description: description,
                isAllDay: isAllDay,
                eventCalId: eventCalId,
              });
            }
          }
        }

        // Only enrich event description & merge reminders when user explicitly opted in
        if (enrichCandidates.length > 0) {
          var totalToEnrich = enrichCandidates.length;
          var completedEnrichSteps = 0;
          var lastEnrichProgressAt = 0;
          var hasEmittedEnrichProgress = false;
          var emitEnrichProgress = function (force) {
            var nowTs = Date.now();
            var isFirst = !hasEmittedEnrichProgress;
            var isFinal = completedEnrichSteps >= totalToEnrich;
            if (
              !force &&
              !isFirst &&
              !isFinal &&
              nowTs - lastEnrichProgressAt < ENRICH_PROGRESS_THROTTLE_MS
            ) {
              return;
            }
            hasEmittedEnrichProgress = true;
            lastEnrichProgressAt = nowTs;
            emitProgress({
              stage: 'enriching',
              label: 'Enriching ' + completedEnrichSteps + ' of ' + totalToEnrich + ' celebrations',
              indeterminate: false,
              current: completedEnrichSteps,
              total: totalToEnrich,
              percent: Math.round((completedEnrichSteps / totalToEnrich) * 100),
            });
          };
          var patchQueue = [];

          for (var eIdx = 0; eIdx < totalToEnrich; eIdx++) {
            var cand = enrichCandidates[eIdx];
            try {
              var isSentForYear = Boolean(cand.celebrationEntry && cand.celebrationEntry.giftSent);
              var recipientReminderDays = resolveEffectiveReminderDays(
                cand.rName,
                settings,
                recipientProfiles
              );
              var reminderOverrides = isSentForYear
                ? []
                : buildReminderOverridesForDays(recipientReminderDays, cand.isAllDay, {
                    alertHour: alertHour,
                    reminderChannel: reminderChannel,
                    remindersMuted: remindersMuted,
                    startDateTime:
                      cand.item && cand.item.start && cand.item.start.dateTime
                        ? cand.item.start.dateTime
                        : null,
                  });

              if (isAlreadyEnriched(cand.item, reminderOverrides, remindersMuted)) {
                skippedPatchCount += 1;
                completedEnrichSteps += 1;
                continue;
              }

              var updatedDescription = core.buildEnrichedEventDescription({
                recipientName: cand.rName,
                celebrationType: cand.cType,
                occasionCategory: cand.occasionCategory,
                milestoneNumber: cand.milestoneNumber,
                existingNotes: cand.description,
                affiliateId: floristAffiliateId,
                surface: 'ext_cal_desc',
                deliveryDate:
                  (cand.celebrationEntry && cand.celebrationEntry.date) ||
                  extractCalendarEventDateIso(cand.item),
                deliveryZip: resolveRecipientDeliveryZip(cand.rName, recipientProfiles),
              });

              var trimmedUpdatedDesc = String(updatedDescription || '').trim();
              if (
                cand.description === trimmedUpdatedDesc &&
                remindersMatch(cand.item.reminders, reminderOverrides, remindersMuted)
              ) {
                skippedPatchCount += 1;
                completedEnrichSteps += 1;
                continue;
              }

              var patchBody = {
                description: updatedDescription,
              };
              var mergedReminders = mergeEventReminders(cand.item.reminders, reminderOverrides, {
                muted: remindersMuted,
              });
              if (mergedReminders !== null) {
                patchBody.reminders = mergedReminders;
              }

              var patchUrl = buildCalendarEventUrl(cand.eventCalId, cand.item.id);

              patchQueue.push({
                cand: cand,
                updatedDescription: updatedDescription,
                mergedReminders: mergedReminders,
                patchBody: patchBody,
                patchUrl: patchUrl,
              });
            } catch (prepErr) {
              patchFailures.push({
                eventId: cand.item.id,
                calendarId: cand.eventCalId,
                status: 0,
                error: prepErr && prepErr.message ? prepErr.message : String(prepErr),
              });
              console.warn('[Yearly] Event enrich notice:', cand.item.id, prepErr);
              reportStorageError('CalendarEnrich', prepErr, { phase: 'prepare' });
              completedEnrichSteps += 1;
            }
          }

          if (completedEnrichSteps > 0) {
            emitEnrichProgress(true);
          }

          if (patchQueue.length > 0) {
            var stagedSnapshotsDelta = Object.create(null);
            var nextPatchIdx = 0;
            var workerCount = Math.min(MAX_PATCH_CONCURRENCY, patchQueue.length);
            var patchWorkers = [];
            var runPatchWorker = async function () {
              while (nextPatchIdx < patchQueue.length) {
                var queueIdx = nextPatchIdx;
                nextPatchIdx += 1;
                var task = patchQueue[queueIdx];
                var taskCand = task.cand;
                var snapKey = buildSnapshotKey(taskCand.eventCalId, taskCand.item.id);
                var candidateSnap = buildEnrichmentSnapshotRecord(
                  taskCand.eventCalId,
                  taskCand.item.id,
                  {
                    calendarId: taskCand.eventCalId,
                    eventId: taskCand.item.id,
                    originalDescription:
                      typeof taskCand.item.description === 'string'
                        ? taskCand.item.description
                        : '',
                    originalReminders: cloneRemindersForSnapshot(taskCand.item.reminders),
                  },
                  null
                );
                try {
                  var patchRes = await fetchWithAuthAndRetry(
                    task.patchUrl,
                    {
                      method: 'PATCH',
                      headers: {
                        'Content-Type': 'application/json',
                      },
                      body: JSON.stringify(task.patchBody),
                    },
                    authState
                  );

                  if (!patchRes || !patchRes.ok) {
                    var patchStatus = patchRes ? patchRes.status : 0;
                    patchFailures.push({
                      eventId: taskCand.item.id,
                      calendarId: taskCand.eventCalId,
                      status: patchStatus,
                    });
                    console.warn(
                      '[Yearly] Event enrich failed:',
                      taskCand.item.id,
                      'HTTP',
                      patchStatus
                    );
                    reportStorageError(
                      'CalendarEnrich',
                      'Event enrich PATCH failed (HTTP ' + patchStatus + ')',
                      { phase: 'patch', status: patchStatus }
                    );
                  } else {
                    if (!Object.prototype.hasOwnProperty.call(stagedSnapshotsDelta, snapKey)) {
                      stagedSnapshotsDelta[snapKey] = candidateSnap;
                    }
                    patchedCount += 1;
                    taskCand.celebrationEntry.hasYearlyLinks = true;
                    taskCand.celebrationEntry.description = cleanCachedDescription(
                      task.updatedDescription,
                      core
                    );
                    if (task.mergedReminders !== null) {
                      taskCand.celebrationEntry.reminders = task.mergedReminders;
                    }
                  }
                } catch (patchErr) {
                  patchFailures.push({
                    eventId: taskCand.item.id,
                    calendarId: taskCand.eventCalId,
                    status: 0,
                    error: patchErr && patchErr.message ? patchErr.message : String(patchErr),
                  });
                  console.warn('[Yearly] Event enrich notice:', taskCand.item.id, patchErr);
                  reportStorageError('CalendarEnrich', patchErr, { phase: 'patch' });
                }

                completedEnrichSteps += 1;
                emitEnrichProgress(false);
              }
            };

            try {
              for (var wIdx = 0; wIdx < workerCount; wIdx++) {
                patchWorkers.push(runPatchWorker());
              }
              await Promise.all(patchWorkers);
            } finally {
              var deltaKeys = Object.keys(stagedSnapshotsDelta);
              if (deltaKeys.length > 0) {
                await withStorageDomainLock(
                  STORAGE_LOCK_DOMAINS.ENRICHMENT_SNAPSHOTS,
                  async function () {
                    var latestSnapshotsMap = await readEnrichmentSnapshotsMap();
                    var mergedAny = false;
                    for (var dIdx = 0; dIdx < deltaKeys.length; dIdx++) {
                      var dKey = deltaKeys[dIdx];
                      if (
                        !Object.prototype.hasOwnProperty.call(latestSnapshotsMap, dKey) ||
                        !latestSnapshotsMap[dKey]
                      ) {
                        latestSnapshotsMap[dKey] = stagedSnapshotsDelta[dKey];
                        mergedAny = true;
                      }
                    }
                    if (mergedAny) {
                      pruneEnrichmentSnapshotsMap(latestSnapshotsMap);
                      await writeEnrichmentSnapshotsMap(latestSnapshotsMap);
                    }
                  }
                );
              }
            }
          }
        }

        if (partialFailure) {
          var existingCachedCelebrations = await getCachedCelebrationsAsync();
          if (Array.isArray(existingCachedCelebrations) && existingCachedCelebrations.length > 0) {
            for (var cachedIdx = 0; cachedIdx < existingCachedCelebrations.length; cachedIdx++) {
              var cachedEntry = existingCachedCelebrations[cachedIdx];
              if (!cachedEntry || typeof cachedEntry !== 'object') continue;
              var cachedCalId = cachedEntry.calendarId ? String(cachedEntry.calendarId) : '';
              if (!cachedCalId || !failedCalendarIdSet[cachedCalId.toLowerCase()]) continue;

              var cachedTitle = String(
                cachedEntry.rawTitle || cachedEntry.title || cachedEntry.recipientName || ''
              ).trim();
              if (isEventIgnoredInIndex(ignoredEventsIndex, cachedEntry.id, cachedTitle)) {
                continue;
              }

              var cachedDate =
                typeof cachedEntry.date === 'string' && cachedEntry.date.trim()
                  ? cachedEntry.date.trim()
                  : null;
              var preservedDaysUntil = cachedDate
                ? computeDaysUntilLocalDate(cachedDate, now)
                : typeof cachedEntry.daysUntil === 'number'
                  ? cachedEntry.daysUntil
                  : null;
              if (preservedDaysUntil !== null && preservedDaysUntil < minAllowedDaysUntil) {
                continue;
              }

              if (cachedEntry.id && seenEventIds[cachedEntry.id]) continue;

              var cachedRecipient = String(cachedEntry.recipientName || 'Friend').trim();
              var cachedType = String(cachedEntry.celebrationType || 'birthday').trim();
              var cachedSemanticKey = cachedDate
                ? (cachedRecipient || 'friend').toLowerCase() +
                  '|' +
                  cachedType.toLowerCase() +
                  '|' +
                  cachedDate
                : '';
              if (cachedSemanticKey && typeof semanticIndexMap[cachedSemanticKey] === 'number') {
                continue;
              }

              var preservedSentRecord = lookupGiftSentRecordInIndex(giftHistoryIndex, {
                eventId: cachedEntry.id || '',
                recipientName: cachedRecipient || 'Friend',
                eventDate: cachedDate || '',
              });
              var resolvedGiftSent = Boolean(preservedSentRecord || cachedEntry.giftSent);
              var resolvedGiftSentRecord =
                preservedSentRecord || cachedEntry.giftSentRecord || null;
              var preservedOverdueDays =
                preservedDaysUntil !== null && preservedDaysUntil < 0
                  ? Math.abs(preservedDaysUntil)
                  : 0;
              var preservedIsOverdue = Boolean(
                preservedDaysUntil !== null &&
                preservedDaysUntil < 0 &&
                preservedDaysUntil >= -OVERDUE_LOOKBACK_DAYS &&
                !resolvedGiftSent
              );

              var preservedEntry = Object.assign({}, cachedEntry, {
                daysUntil: preservedDaysUntil,
                giftSent: resolvedGiftSent,
                giftSentRecord: resolvedGiftSentRecord,
                isOverdue: preservedIsOverdue,
                overdueDays: preservedOverdueDays,
              });

              if (cachedEntry.id) {
                seenEventIds[cachedEntry.id] = true;
              }
              if (cachedSemanticKey) {
                semanticIndexMap[cachedSemanticKey] = celebrations.length;
              }
              celebrations.push(preservedEntry);
            }
          }
        }

        celebrations.sort(function (a, b) {
          var aVal = typeof a.daysUntil === 'number' ? a.daysUntil : Number.MAX_SAFE_INTEGER;
          var bVal = typeof b.daysUntil === 'number' ? b.daysUntil : Number.MAX_SAFE_INTEGER;
          return aVal - bVal;
        });

        var readOnlyCount = 0;
        var enrichedTotalCount = 0;
        for (var cStatIdx = 0; cStatIdx < celebrations.length; cStatIdx++) {
          if (celebrations[cStatIdx].isReadOnly) {
            readOnlyCount += 1;
          } else if (celebrations[cStatIdx].hasYearlyLinks) {
            enrichedTotalCount += 1;
          }
        }

        await saveCachedCelebrations(celebrations, syncStartedAt);

        var syncedAt = Date.now();
        var syncChromeStorage = getChromeStorage();
        if (syncChromeStorage && syncChromeStorage.isAvailable('local', 'set')) {
          var lastSyncPayload = {};
          lastSyncPayload[LAST_SYNC_AT_KEY] = syncedAt;
          syncChromeStorage.set('local', lastSyncPayload);
        }

        var resolvedAccountEmail =
          extractPrimaryAccountEmail(discoveredCalendars) || getConnectedAccountEmail();

        emitProgress({
          stage: 'complete',
          label: 'Sync complete!',
          indeterminate: false,
          percent: 100,
        });

        return {
          ok: true,
          source: 'oauth',
          ignoredFiltered: true,
          stale: false,
          error: null,
          lastSyncedAt: syncedAt,
          accountEmail: resolvedAccountEmail,
          partialFailure: partialFailure,
          failedCalendars: failedCalendars,
          calendarsSucceeded: calendarsSucceeded,
          data: {
            status: 'ok',
            sync: {
              calendarsScanned: calendarIds.length,
              calendarsSucceeded: calendarsSucceeded,
              partialFailure: partialFailure,
              failedCalendars: failedCalendars,
              syncWindowDays: syncDays,
              scanned: items.length,
              enriched: celebrations.length,
              enrichedCount: enrichedTotalCount,
              alreadyEnrichedCount: skippedPatchCount,
              patched: patchedCount,
              readOnlyCount: readOnlyCount,
              skipped: skippedPatchCount,
              patchFailures: patchFailures,
              discoveredCalendars: discoveredCalendars,
              accountEmail: resolvedAccountEmail,
              events: celebrations,
              source: 'oauth',
              ignoredFiltered: true,
              fromCache: false,
              stale: false,
              error: null,
              lastSyncedAt: syncedAt,
            },
          },
        };
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : String(err) };
      }
    }

    /**
     * Pure client-side batch sync:
     * 1. Delegates to background service worker via chrome.runtime.sendMessage when available
     * 2. Falls back to direct Google Calendar API OAuth sync via chrome.identity if background is unavailable
     * 3. Fallback to active Google Calendar tab DOM scan
     * 4. Fallback to cached celebrations
     */
    async function syncAllCelebrations(days, options) {
      var opts = options || {};
      var settings = await getSettings();
      var syncDays =
        typeof days === 'number' && isFinite(days) && days > 0
          ? Math.round(days)
          : normalizeSyncWindowDays(settings.syncWindowDays);
      var selectedCalendarIds =
        opts.selectedCalendarIds !== undefined
          ? normalizeSelectedCalendarIds(opts.selectedCalendarIds)
          : normalizeSelectedCalendarIds(settings.selectedCalendarIds);
      if (Array.isArray(selectedCalendarIds) && selectedCalendarIds.length === 0) {
        return {
          ok: false,
          code: 'NO_CALENDARS_SELECTED',
          error: 'No calendars selected. Open Settings and select at least one calendar to sync.',
        };
      }
      var isInteractive = opts.interactive !== false;
      var isForced = opts.force !== undefined ? opts.force === true : isInteractive;
      var shouldOpenCalendar = opts.openCalendar === true;
      var onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
      var emitProgress = function (payload) {
        if (!onProgress) return;
        try {
          onProgress(payload);
        } catch (_) {}
      };
      var oauthError = '';
      var backgroundResponded = false;

      emitProgress({
        stage: 'auth',
        label: 'Connecting to Google Calendar...',
        indeterminate: true,
      });

      // 1. Primary: Route through Background Service Worker coordinator
      if (
        typeof chrome !== 'undefined' &&
        chrome.runtime &&
        typeof chrome.runtime.sendMessage === 'function'
      ) {
        var progressListener = null;
        if (
          onProgress &&
          chrome.runtime.onMessage &&
          typeof chrome.runtime.onMessage.addListener === 'function'
        ) {
          progressListener = function (message) {
            if (message && message.action === 'sync_progress' && message.progress) {
              emitProgress(message.progress);
            }
          };
          chrome.runtime.onMessage.addListener(progressListener);
        }
        try {
          emitProgress({
            stage: 'fetching',
            label: 'Syncing Google Calendar events...',
            indeterminate: true,
          });
          var bgMsg = {
            action: 'sync_calendar_events',
            days: syncDays,
            force: isForced,
            interactive: isInteractive,
            openCalendar: shouldOpenCalendar,
          };
          if (opts.selectAccount === true) {
            bgMsg.selectAccount = true;
          }
          if (opts.includeOverdueLookback === true) {
            bgMsg.includeOverdueLookback = true;
          }
          if (Array.isArray(selectedCalendarIds)) {
            bgMsg.selectedCalendarIds = selectedCalendarIds;
          }
          var bgResult = await new Promise(function (resolve) {
            chrome.runtime.sendMessage(bgMsg, function (response) {
              if (chrome.runtime && chrome.runtime.lastError) {
                resolve(null);
              } else {
                resolve(response);
              }
            });
          });

          if (bgResult && typeof bgResult === 'object') {
            backgroundResponded = true;
            if (bgResult.ok) {
              var bgFromCache = Boolean(
                bgResult.fromCache ||
                (bgResult.data && bgResult.data.sync && bgResult.data.sync.fromCache)
              );
              var bgSyncedAt = bgResult.lastSyncedAt || (await getLastSyncAtAsync()) || Date.now();
              if (!bgFromCache) {
                emitProgress({
                  stage: 'complete',
                  label: 'Sync complete!',
                  indeterminate: false,
                  percent: 100,
                });
              }
              var bgMeta = {
                source: bgFromCache ? 'cache' : 'oauth',
                stale: Boolean(bgResult.stale),
                error: bgResult.error || null,
                lastSyncedAt: bgSyncedAt,
                handledByBackground: true,
              };
              if (bgFromCache) {
                bgMeta.fromCache = true;
              }
              return Object.assign(bgMeta, bgResult);
            }
            if (bgResult.error) {
              oauthError = bgResult.error;
            }
          }
        } catch (_) {
        } finally {
          if (
            progressListener &&
            chrome.runtime.onMessage &&
            typeof chrome.runtime.onMessage.removeListener === 'function'
          ) {
            chrome.runtime.onMessage.removeListener(progressListener);
          }
        }
      }

      // 2. Fallback: Direct Google Calendar API with OAuth when no background listener responded
      if (!backgroundResponded && typeof chrome !== 'undefined' && chrome.identity) {
        try {
          var oauthOpts = {
            onProgress: onProgress,
            enrichEvents: opts.enrichEvents,
            selectAccount: opts.selectAccount === true,
          };
          if (opts.includeOverdueLookback === true) {
            oauthOpts.includeOverdueLookback = true;
          }
          if (Array.isArray(selectedCalendarIds)) {
            oauthOpts.selectedCalendarIds = selectedCalendarIds;
          }
          var oauthResult = await fetchCalendarEventsViaOAuth(syncDays, isInteractive, oauthOpts);
          if (oauthResult && oauthResult.ok) {
            return oauthResult;
          } else if (oauthResult && oauthResult.error) {
            oauthError = oauthResult.error;
          }
        } catch (err) {
          oauthError = err && err.message ? err.message : String(err);
        }
      }

      // 3. Secondary: Query active Google Calendar tab first, then fall back to any open Calendar tab
      var noCalendarTabOpen = false;
      if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.query) {
        try {
          emitProgress({
            stage: 'scanning_tab',
            label: 'Scanning open Google Calendar tab...',
            indeterminate: true,
          });
          var tabLookup = await queryPreferredGoogleCalendarTab();
          noCalendarTabOpen = Boolean(tabLookup && tabLookup.noCalendarTabOpen);
          var preferredTab = tabLookup ? tabLookup.tab : null;

          if (preferredTab && preferredTab.id != null && chrome.tabs.sendMessage) {
            var tabId = preferredTab.id;
            var scanResponse = await new Promise(function (resolve) {
              chrome.tabs.sendMessage(
                tabId,
                { action: 'scan_calendar', days: syncDays },
                function (res) {
                  if (chrome.runtime && chrome.runtime.lastError) {
                    resolve(null);
                  } else {
                    resolve(res);
                  }
                }
              );
            });

            if (
              scanResponse &&
              scanResponse.ok &&
              Array.isArray(scanResponse.celebrations) &&
              scanResponse.celebrations.length > 0
            ) {
              var domIgnored = await getIgnoredEvents();
              var events = filterIgnoredCelebrations(scanResponse.celebrations, domIgnored);
              var existingCached = await getCachedCelebrationsAsync();
              var filteredExisting = filterIgnoredCelebrations(existingCached, domIgnored);
              var mergedResult = mergeDomCelebrationsWithCache(filteredExisting, events);
              var mergedEvents = mergedResult.events;
              if (mergedEvents.length > 0) {
                await saveCachedCelebrations(mergedEvents);
              }
              var tabSyncedAt = Date.now();
              emitProgress({
                stage: 'complete',
                label: 'Scan complete!',
                indeterminate: false,
                percent: 100,
              });
              return {
                ok: true,
                source: 'dom_tab',
                usedActiveTab: Boolean(tabLookup && tabLookup.usedActiveTab),
                fromCache: false,
                stale: false,
                error: oauthError || null,
                lastSyncedAt: tabSyncedAt,
                data: {
                  status: 'ok',
                  sync: {
                    scanned: events.length,
                    domScannedCount: events.length,
                    addedCount: mergedResult.addedCount,
                    updatedCount: mergedResult.updatedCount,
                    mergedWithCache: filteredExisting.length > 0,
                    usedActiveTab: Boolean(tabLookup && tabLookup.usedActiveTab),
                    enriched: mergedEvents.length,
                    events: mergedEvents,
                    source: 'dom_tab',
                    fromCache: false,
                    stale: false,
                    error: oauthError || null,
                    lastSyncedAt: tabSyncedAt,
                  },
                },
              };
            }
          }
        } catch (_) {}
      }

      // 4. Tertiary: Check local cached celebrations (preserve oauthError & structured fallback metadata)
      var rawCached = await getCachedCelebrationsAsync();
      var cacheIgnored = await getIgnoredEvents();
      var cached = filterIgnoredCelebrations(rawCached, cacheIgnored);
      if (Array.isArray(cached) && cached.length > 0) {
        var lastSyncedAt = await getLastSyncAtAsync();
        var fallbackError =
          oauthError ||
          (noCalendarTabOpen
            ? 'No Google Calendar tab is open. Open calendar.google.com or grant Google Calendar permissions to sync.'
            : 'Could not connect to Google Calendar. Please grant Google Calendar permissions or open calendar.google.com in a tab.');
        return {
          ok: true,
          source: 'cache',
          fromCache: true,
          stale: true,
          noCalendarTabOpen: noCalendarTabOpen,
          error: fallbackError,
          lastSyncedAt: lastSyncedAt,
          data: {
            status: 'ok',
            sync: {
              scanned: cached.length,
              enriched: cached.length,
              events: cached,
              source: 'cache',
              fromCache: true,
              stale: true,
              noCalendarTabOpen: noCalendarTabOpen,
              error: fallbackError,
              lastSyncedAt: lastSyncedAt,
            },
          },
        };
      }

      // 5. Return clear error diagnostic
      return {
        ok: false,
        source: 'none',
        fromCache: false,
        stale: false,
        noCalendarTabOpen: noCalendarTabOpen,
        error:
          oauthError ||
          (noCalendarTabOpen
            ? 'No Google Calendar tab is open. Open calendar.google.com or grant Google Calendar permissions to sync.'
            : 'Could not connect to Google Calendar. Please grant Google Calendar permissions or open calendar.google.com in a tab.'),
        lastSyncedAt: null,
      };
    }

    function buildSnapshotKey(calendarId, eventId) {
      return String(calendarId || 'primary') + '::' + String(eventId || '');
    }

    function cloneRemindersForSnapshot(reminders) {
      if (!reminders || typeof reminders !== 'object') return null;
      var cloned = {
        useDefault: Boolean(reminders.useDefault),
      };
      if (Array.isArray(reminders.overrides)) {
        cloned.overrides = reminders.overrides.map(function (ov) {
          return {
            method: String((ov && ov.method) || 'popup').toLowerCase(),
            minutes: Number(ov && ov.minutes),
          };
        });
      }
      return cloned;
    }

    function readEnrichmentSnapshotsMap() {
      var chromeStorage = getChromeStorage();
      if (chromeStorage && chromeStorage.isAvailable('local', 'get')) {
        return chromeStorage.get('local', [ENRICHMENT_SNAPSHOTS_KEY]).then(function (getRes) {
          if (!getRes.ok) {
            return enrichmentSnapshotsMemory ? Object.assign({}, enrichmentSnapshotsMemory) : {};
          }
          var stored = getRes.data && getRes.data[ENRICHMENT_SNAPSHOTS_KEY];
          if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
            enrichmentSnapshotsMemory = Object.assign({}, stored);
            return Object.assign({}, stored);
          }
          return enrichmentSnapshotsMemory ? Object.assign({}, enrichmentSnapshotsMemory) : {};
        });
      }

      if (enrichmentSnapshotsMemory && typeof enrichmentSnapshotsMemory === 'object') {
        return Promise.resolve(Object.assign({}, enrichmentSnapshotsMemory));
      }

      try {
        if (typeof localStorage !== 'undefined') {
          var raw = localStorage.getItem(ENRICHMENT_SNAPSHOTS_KEY);
          if (raw) {
            var parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              enrichmentSnapshotsMemory = parsed;
              return Promise.resolve(Object.assign({}, parsed));
            }
          }
        }
      } catch (_) {}
      return Promise.resolve({});
    }

    function writeEnrichmentSnapshotsMap(map) {
      var safeMap = map && typeof map === 'object' && !Array.isArray(map) ? map : {};
      enrichmentSnapshotsMemory = Object.assign({}, safeMap);

      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(ENRICHMENT_SNAPSHOTS_KEY, JSON.stringify(safeMap));
        }
      } catch (_) {}

      var chromeStorage = getChromeStorage();
      if (chromeStorage && chromeStorage.isAvailable('local', 'set')) {
        var payload = {};
        payload[ENRICHMENT_SNAPSHOTS_KEY] = safeMap;
        return chromeStorage.set('local', payload).then(function () {
          return safeMap;
        });
      }
      return Promise.resolve(safeMap);
    }

    async function getEnrichmentSnapshots() {
      var map = await readEnrichmentSnapshotsMap();
      return Object.keys(map)
        .map(function (k) {
          return map[k];
        })
        .filter(function (entry) {
          return Boolean(entry && entry.eventId);
        })
        .sort(function (a, b) {
          return (b.enrichedAt || 0) - (a.enrichedAt || 0);
        });
    }

    async function getEnrichmentSnapshot(calendarId, eventId) {
      if (!eventId) return null;
      var map = await readEnrichmentSnapshotsMap();
      var key = buildSnapshotKey(calendarId, eventId);
      return map[key] || null;
    }

    function enqueueEnrichmentSnapshotMutation(taskFn) {
      return withStorageDomainLock(STORAGE_LOCK_DOMAINS.ENRICHMENT_SNAPSHOTS, taskFn);
    }

    function buildEnrichmentSnapshotRecord(calendarId, eventId, snapshot, existing) {
      var key = buildSnapshotKey(calendarId, eventId);
      return {
        key: key,
        calendarId: calendarId || 'primary',
        eventId: String(eventId),
        originalDescription:
          existing && typeof existing.originalDescription === 'string'
            ? existing.originalDescription
            : typeof snapshot.originalDescription === 'string'
              ? snapshot.originalDescription
              : '',
        originalReminders:
          existing && existing.originalReminders !== undefined
            ? existing.originalReminders
            : snapshot.originalReminders !== undefined
              ? cloneRemindersForSnapshot(snapshot.originalReminders)
              : null,
        companionEventId:
          snapshot.companionEventId || (existing && existing.companionEventId) || null,
        companionCalendarId:
          snapshot.companionCalendarId || (existing && existing.companionCalendarId) || null,
        isReadOnlySource: Boolean(
          snapshot.isReadOnlySource || (existing && existing.isReadOnlySource)
        ),
        enrichedAt:
          typeof snapshot.enrichedAt === 'number' && isFinite(snapshot.enrichedAt)
            ? snapshot.enrichedAt
            : Date.now(),
      };
    }

    function pruneEnrichmentSnapshotsMap(map) {
      var keys = Object.keys(map);
      if (keys.length > MAX_ENRICHMENT_SNAPSHOTS) {
        keys.sort(function (a, b) {
          var aTs = map[a] && typeof map[a].enrichedAt === 'number' ? map[a].enrichedAt : 0;
          var bTs = map[b] && typeof map[b].enrichedAt === 'number' ? map[b].enrichedAt : 0;
          return aTs - bTs;
        });
        var evictCount = keys.length - MAX_ENRICHMENT_SNAPSHOTS;
        for (var i = 0; i < evictCount; i++) {
          delete map[keys[i]];
        }
      }
      return map;
    }

    async function saveEnrichmentSnapshot(calendarId, eventId, snapshot) {
      if (!eventId || !snapshot || typeof snapshot !== 'object') return null;
      return enqueueEnrichmentSnapshotMutation(async function () {
        var map = await readEnrichmentSnapshotsMap();
        var key = buildSnapshotKey(calendarId, eventId);
        var existing = map[key];
        var record = buildEnrichmentSnapshotRecord(calendarId, eventId, snapshot, existing);

        map[key] = record;
        pruneEnrichmentSnapshotsMap(map);

        await writeEnrichmentSnapshotsMap(map);
        return record;
      });
    }

    async function removeEnrichmentSnapshot(calendarId, eventId) {
      if (!eventId) return;
      return enqueueEnrichmentSnapshotMutation(async function () {
        var map = await readEnrichmentSnapshotsMap();
        var key = buildSnapshotKey(calendarId, eventId);
        if (Object.prototype.hasOwnProperty.call(map, key)) {
          delete map[key];
          await writeEnrichmentSnapshotsMap(map);
        }
      });
    }

    async function updateCachedCelebration(eventId, patchFields) {
      if (!eventId) return;
      var cached = await getCachedCelebrationsAsync();
      if (!Array.isArray(cached) || cached.length === 0) return;
      var updated = cached.map(function (ev) {
        if (ev && ev.id === eventId) {
          return Object.assign({}, ev, patchFields);
        }
        return ev;
      });
      await saveCachedCelebrations(updated);
    }

    /**
     * Explicitly enriches a single editable Google Calendar event with Yearly gift links
     * and additively merges user reminders (never deleting pre-existing email/SMS/popup alerts).
     */
    async function enrichCalendarEvent(eventItem, options) {
      var opts = options || {};
      if (!eventItem || !eventItem.id) {
        return { ok: false, error: 'Missing calendar event ID.' };
      }
      if (eventItem.isReadOnly) {
        return {
          ok: false,
          error: 'This calendar event is read-only. Create an editable reminder copy instead.',
        };
      }

      var core = getCoreEngine();
      if (!core || typeof core.buildEnrichedEventDescription !== 'function') {
        return { ok: false, error: 'CoreEngine unavailable.' };
      }

      var auth = await resolveCalendarAuthState(opts);
      if (!auth.ok) {
        return { ok: false, error: auth.error };
      }
      var authState = auth.authState;

      try {
        var settings = await getSettings();
        var mutationSettings = extractCalendarMutationSettings(settings, core);
        var enrichRecipientProfiles = await listRecipientProfiles();
        var activeReminders = resolveEffectiveReminderDays(
          eventItem.recipientName,
          settings,
          enrichRecipientProfiles
        );
        var calendarId = eventItem.calendarId || 'primary';
        var isAllDay = eventItem.isAllDay !== false;
        var existingNotes = typeof eventItem.description === 'string' ? eventItem.description : '';

        var updatedDescription = core.buildEnrichedEventDescription({
          recipientName: eventItem.recipientName || 'Friend',
          celebrationType: eventItem.celebrationType || 'birthday',
          occasionCategory: eventItem.occasionCategory || 'everyday',
          milestoneNumber: eventItem.milestoneNumber,
          existingNotes: existingNotes,
          affiliateId: mutationSettings.floristAffiliateId,
          surface: 'ext_cal_desc',
          deliveryDate: extractCalendarEventDateIso(eventItem),
          deliveryZip: resolveRecipientDeliveryZip(
            eventItem.recipientName,
            enrichRecipientProfiles
          ),
        });

        var giftHistory = await getCelebrationHistory();
        var isSentForYear = Boolean(getGiftSentRecord(eventItem, giftHistory));
        var desiredOverrides = isSentForYear
          ? []
          : buildReminderOverridesForDays(activeReminders, isAllDay, {
              alertHour: mutationSettings.alertHour,
              reminderChannel: mutationSettings.reminderChannel,
              remindersMuted: mutationSettings.remindersMuted,
              startDateTime:
                eventItem && eventItem.start && eventItem.start.dateTime
                  ? eventItem.start.dateTime
                  : null,
            });
        var mergedReminders = mergeEventReminders(eventItem.reminders, desiredOverrides, {
          muted: mutationSettings.remindersMuted,
        });

        var patchBody = {
          description: updatedDescription,
        };
        if (mergedReminders !== null) {
          patchBody.reminders = mergedReminders;
        }

        // Capture pre-enrichment snapshot before mutating the calendar event
        var hadPriorSnapshot = Boolean(await getEnrichmentSnapshot(calendarId, eventItem.id));
        if (!hadPriorSnapshot) {
          await saveEnrichmentSnapshot(calendarId, eventItem.id, {
            calendarId: calendarId,
            eventId: eventItem.id,
            originalDescription: existingNotes,
            originalReminders: cloneRemindersForSnapshot(eventItem.reminders),
          });
        }

        var patchRes = await sendCalendarEventRequest(
          buildCalendarEventUrl(calendarId, eventItem.id),
          {
            method: 'PATCH',
            body: patchBody,
            errorPrefix: 'Google Calendar update failed',
          },
          authState
        );

        if (!patchRes.ok) {
          if (!hadPriorSnapshot) {
            await removeEnrichmentSnapshot(calendarId, eventItem.id);
          }
          reportStorageError('CalendarEnrich', patchRes.error || 'Calendar enrich failed', {
            phase: 'singleEnrich',
            status: patchRes.status,
          });
          return { ok: false, error: patchRes.error };
        }

        var cachePatch = {
          hasYearlyLinks: true,
          description: cleanCachedDescription(updatedDescription, core),
        };
        if (mergedReminders !== null) {
          cachePatch.reminders = mergedReminders;
        }
        await updateCachedCelebration(eventItem.id, cachePatch);

        return {
          ok: true,
          eventId: eventItem.id,
          calendarId: calendarId,
          description: updatedDescription,
          reminders: mergedReminders,
        };
      } catch (err) {
        reportStorageError('CalendarEnrich', err, { phase: 'singleEnrich' });
        return { ok: false, error: err && err.message ? err.message : String(err) };
      }
    }

    /**
     * Explicitly removes only the Yearly gift links marker block from a calendar event's
     * description, preserving all user notes and leaving reminders untouched.
     */
    async function removeYearlyLinksFromEvent(eventItem, options) {
      var opts = options || {};
      if (!eventItem || !eventItem.id) {
        return { ok: false, error: 'Missing calendar event ID.' };
      }
      if (eventItem.isReadOnly) {
        return { ok: false, error: 'This calendar event is read-only and cannot be modified.' };
      }

      var core = getCoreEngine();
      if (!core || typeof core.cleanExistingNotes !== 'function') {
        return { ok: false, error: 'CoreEngine unavailable.' };
      }

      var auth = await resolveCalendarAuthState(opts);
      if (!auth.ok) {
        return { ok: false, error: auth.error };
      }
      var authState = auth.authState;

      try {
        var calendarId = eventItem.calendarId || 'primary';
        var existingNotes = typeof eventItem.description === 'string' ? eventItem.description : '';
        var cleanedDescription = core.cleanExistingNotes(existingNotes);

        var patchRes = await sendCalendarEventRequest(
          buildCalendarEventUrl(calendarId, eventItem.id),
          {
            method: 'PATCH',
            body: { description: cleanedDescription },
            errorPrefix: 'Google Calendar update failed',
          },
          authState
        );

        if (!patchRes.ok) {
          return { ok: false, error: patchRes.error };
        }

        await updateCachedCelebration(eventItem.id, {
          hasYearlyLinks: false,
          description: cleanedDescription,
        });

        return {
          ok: true,
          eventId: eventItem.id,
          calendarId: calendarId,
          description: cleanedDescription,
        };
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : String(err) };
      }
    }

    /**
     * Explicitly creates an editable reminder copy on the user's primary calendar
     * for a read-only calendar event (e.g., Contacts Birthdays or subscribed calendars).
     */
    async function createEditableReminderCopy(eventItem, options) {
      var opts = options || {};
      if (!eventItem) {
        return { ok: false, error: 'Missing celebration event details.' };
      }

      var core = getCoreEngine();
      if (!core || typeof core.buildEnrichedEventDescription !== 'function') {
        return { ok: false, error: 'CoreEngine unavailable.' };
      }

      var auth = await resolveCalendarAuthState(opts);
      if (!auth.ok) {
        return { ok: false, error: auth.error };
      }
      var authState = auth.authState;

      try {
        var settings = await getSettings();
        var mutationSettings = extractCalendarMutationSettings(settings, core);
        var copyRecipientProfiles = await listRecipientProfiles();
        var activeReminders = resolveEffectiveReminderDays(
          eventItem.recipientName,
          settings,
          copyRecipientProfiles
        );
        var isAllDay = eventItem.isAllDay !== false;
        var dateStr = eventItem.date || new Date().toISOString().split('T')[0];

        var startObj = eventItem.start || { date: dateStr };
        var endObj = eventItem.end;
        if (!endObj) {
          if (startObj.date) {
            var nextDay = new Date(startObj.date + 'T00:00:00Z');
            nextDay.setUTCDate(nextDay.getUTCDate() + 1);
            endObj = { date: nextDay.toISOString().split('T')[0] };
          } else if (startObj.dateTime) {
            var endDt = new Date(new Date(startObj.dateTime).getTime() + 60 * 60 * 1000);
            endObj = { dateTime: endDt.toISOString() };
          } else {
            endObj = { date: dateStr };
          }
        }

        var updatedDescription = core.buildEnrichedEventDescription({
          recipientName: eventItem.recipientName || 'Friend',
          celebrationType: eventItem.celebrationType || 'birthday',
          occasionCategory: eventItem.occasionCategory || 'everyday',
          milestoneNumber: eventItem.milestoneNumber,
          existingNotes: typeof eventItem.description === 'string' ? eventItem.description : '',
          affiliateId: mutationSettings.floristAffiliateId,
          surface: 'ext_cal_desc',
          deliveryDate: dateStr || extractCalendarEventDateIso(eventItem),
          deliveryZip: resolveRecipientDeliveryZip(eventItem.recipientName, copyRecipientProfiles),
        });

        var insertBody = {
          summary: eventItem.rawTitle || (eventItem.recipientName || 'Friend') + "'s Celebration",
          start: startObj,
          end: endObj,
          description: updatedDescription,
        };

        var desiredOverrides = buildReminderOverridesForDays(activeReminders, isAllDay, {
          alertHour: mutationSettings.alertHour,
          reminderChannel: mutationSettings.reminderChannel,
          remindersMuted: mutationSettings.remindersMuted,
          startDateTime: startObj && startObj.dateTime ? startObj.dateTime : null,
        });
        var mergedReminders = mergeEventReminders(null, desiredOverrides, {
          muted: mutationSettings.remindersMuted,
        });
        if (mergedReminders !== null) {
          insertBody.reminders = mergedReminders;
        }

        var insertRes = await sendCalendarEventRequest(
          buildCalendarEventUrl('primary'),
          {
            method: 'POST',
            body: insertBody,
            parseJson: true,
            errorPrefix: 'Failed to create editable copy',
          },
          authState
        );

        if (!insertRes.ok) {
          return { ok: false, error: insertRes.error };
        }

        var created = insertRes.data;

        var companionId = created && created.id ? created.id : null;
        if (eventItem.id && companionId) {
          var sourceCalId = eventItem.calendarId || 'primary';
          await saveEnrichmentSnapshot(sourceCalId, eventItem.id, {
            calendarId: sourceCalId,
            eventId: eventItem.id,
            originalDescription:
              typeof eventItem.description === 'string' ? eventItem.description : '',
            originalReminders: cloneRemindersForSnapshot(eventItem.reminders),
            companionEventId: companionId,
            companionCalendarId: 'primary',
            isReadOnlySource: true,
          });
          await updateCachedCelebration(eventItem.id, {
            hasYearlyLinks: true,
            companionEventId: companionId,
          });
        }

        return {
          ok: true,
          eventId: companionId,
          calendarId: 'primary',
          event: created,
        };
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : String(err) };
      }
    }

    var runtimeHelpers = getRuntimeHelpers();
    var MAX_DAYS_PER_MONTH = runtimeHelpers.MAX_DAYS_PER_MONTH;
    var MONTH_LABELS = runtimeHelpers.MONTH_NAMES;

    function isLeapYear(year) {
      return runtimeHelpers.isLeapYear(year);
    }

    function padTwoDigits(n) {
      return n < 10 ? '0' + String(n) : String(n);
    }

    /**
     * Validates a (month, day) pair (1-indexed), permitting February 29 for leap-day celebrations.
     */
    function validateCelebrationDate(month, day) {
      var m = Number(month);
      var d = Number(day);
      if (!Number.isInteger(m) || m < 1 || m > 12) {
        return { ok: false, error: 'Please choose a valid month (1-12).' };
      }
      var maxDay = MAX_DAYS_PER_MONTH[m - 1];
      if (!Number.isInteger(d) || d < 1 || d > maxDay) {
        return {
          ok: false,
          error: MONTH_LABELS[m - 1] + ' has at most ' + maxDay + ' days.',
        };
      }
      return { ok: true, month: m, day: d };
    }

    /**
     * Validates an optional four-digit origin year (birth or start year).
     * Blank/null/undefined values are valid and resolve to null.
     * Non-empty values must be a four-digit integer in [1900, eventYear - 1].
     */
    function validateOriginYear(rawYear, eventYear) {
      if (rawYear === undefined || rawYear === null || String(rawYear).trim() === '') {
        return { ok: true, originYear: null };
      }
      var trimmed = String(rawYear).trim();
      if (!/^\d{4}$/.test(trimmed)) {
        return { ok: false, error: 'Please enter a valid 4-digit year (e.g., 1990).' };
      }
      var parsed = parseInt(trimmed, 10);
      var maxYear =
        typeof eventYear === 'number' && isFinite(eventYear)
          ? Math.floor(eventYear) - 1
          : new Date().getFullYear() - 1;
      if (parsed < 1900 || parsed > maxYear) {
        return {
          ok: false,
          error: 'Please enter a year between 1900 and ' + maxYear + '.',
        };
      }
      return { ok: true, originYear: parsed };
    }

    /**
     * Computes the next upcoming YYYY-MM-DD start date (today or future) and +1 day end date.
     * Handles February 29 by selecting the next leap year on or after the reference date.
     */
    function resolveNextCelebrationDate(month, day, referenceDate) {
      var validation = validateCelebrationDate(month, day);
      if (!validation.ok) {
        return { ok: false, error: validation.error };
      }
      var m = validation.month;
      var d = validation.day;
      var ref = referenceDate instanceof Date ? referenceDate : new Date();
      var refYear = ref.getFullYear();
      var refMonth = ref.getMonth() + 1;
      var refDay = ref.getDate();

      var year = refYear;
      if (m === 2 && d === 29) {
        if (!isLeapYear(year) || refMonth > 2 || (refMonth === 2 && refDay > 29)) {
          year += 1;
          while (!isLeapYear(year)) {
            year += 1;
          }
        }
      } else if (m < refMonth || (m === refMonth && d < refDay)) {
        year += 1;
      }

      var startDate = String(year) + '-' + padTwoDigits(m) + '-' + padTwoDigits(d);
      var nextUtc = new Date(Date.UTC(year, m - 1, d + 1));
      var endDate =
        String(nextUtc.getUTCFullYear()) +
        '-' +
        padTwoDigits(nextUtc.getUTCMonth() + 1) +
        '-' +
        padTwoDigits(nextUtc.getUTCDate());

      return {
        ok: true,
        year: year,
        month: m,
        day: d,
        startDate: startDate,
        endDate: endDate,
      };
    }

    function normalizeQuickAddOccasion(rawOccasion) {
      var lower = String(rawOccasion || 'birthday')
        .trim()
        .toLowerCase();
      if (lower === 'anniversary') {
        return {
          occasion: 'anniversary',
          celebrationType: 'anniversary',
          occasionCategory: 'anniversary',
          suffix: 'Anniversary',
          emoji: '💐',
        };
      }
      if (lower === 'other' || lower === 'milestone' || lower === 'celebration') {
        return {
          occasion: 'other',
          celebrationType: 'celebration',
          occasionCategory: 'everyday',
          suffix: 'Celebration',
          emoji: '🎉',
        };
      }
      return {
        occasion: 'birthday',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
        suffix: 'Birthday',
        emoji: '🎂',
      };
    }

    var BASE32HEX_ALPHABET = '0123456789abcdefghijklmnopqrstuv';

    /**
     * Generates a deterministic Google Calendar v3 event ID (base32hex, 5-1024 chars, [a-v0-9])
     * from an idempotency key so retries collide with HTTP 409 instead of creating duplicates.
     */
    function buildDeterministicCalendarEventId(idempotencyKey) {
      var raw =
        idempotencyKey !== undefined && idempotencyKey !== null
          ? String(idempotencyKey).trim()
          : '';
      if (!raw) return null;

      // Compute four independent 32-bit FNV-1a-style hashes (128 bits total) for collision safety
      var seeds = [0x811c9dc5, 0x9e3779b1, 0x85ebca77, 0xc2b2ae3d];
      var out = 'evimp';
      for (var s = 0; s < seeds.length; s++) {
        var h = seeds[s] >>> 0;
        for (var i = 0; i < raw.length; i++) {
          h ^= raw.charCodeAt(i) + ((s * 31) & 0xff);
          h = Math.imul(h, 0x01000193) >>> 0;
        }
        // Final avalanche mix
        h ^= h >>> 16;
        h = Math.imul(h, 0x85ebca6b) >>> 0;
        h ^= h >>> 13;
        h = Math.imul(h, 0xc2b2ae35) >>> 0;
        h ^= h >>> 16;
        // Encode 30 bits as 6 base32hex chars
        var val = h >>> 0;
        for (var c = 0; c < 6; c++) {
          out += BASE32HEX_ALPHABET[val & 31];
          val = val >>> 5;
        }
      }
      return out;
    }

    var INCREMENTAL_CACHE_FLUSH_BATCH_SIZE = 15;
    var INCREMENTAL_CACHE_FLUSH_INTERVAL_MS = 750;
    var incrementalCacheWriteQueue = Promise.resolve();

    function enqueueIncrementalCacheWrite(operation) {
      var next = incrementalCacheWriteQueue.then(operation, operation);
      incrementalCacheWriteQueue = next.catch(function () {});
      return next;
    }

    /**
     * Serialized read-modify-write helper that upserts a batch of celebrations
     * into autogifter_cached_celebrations in a single read/sort/save pass.
     */
    function upsertCelebrationsInCache(celebrations) {
      if (!Array.isArray(celebrations) || celebrations.length === 0) {
        return Promise.resolve(false);
      }
      var dedupedMap = Object.create(null);
      var dedupedOrder = [];
      for (var i = 0; i < celebrations.length; i++) {
        var item = celebrations[i];
        if (!item || !item.id) continue;
        if (!dedupedMap[item.id]) {
          dedupedOrder.push(item.id);
        }
        dedupedMap[item.id] = item;
      }
      if (dedupedOrder.length === 0) {
        return Promise.resolve(false);
      }
      var incomingIds = new Set(dedupedOrder);
      var incomingItems = [];
      for (var j = 0; j < dedupedOrder.length; j++) {
        incomingItems.push(dedupedMap[dedupedOrder[j]]);
      }

      return enqueueIncrementalCacheWrite(async function () {
        var existing = await getCachedCelebrationsAsync();
        var list = Array.isArray(existing) ? existing.slice() : [];
        list = list.filter(function (item) {
          return item && !incomingIds.has(item.id);
        });
        for (var k = 0; k < incomingItems.length; k++) {
          list.push(incomingItems[k]);
        }
        list.sort(function (a, b) {
          return (a.daysUntil || 0) - (b.daysUntil || 0);
        });
        await api.saveCachedCelebrations(list);
        return true;
      });
    }

    /**
     * Serialized read-modify-write helper that upserts a single celebration into
     * autogifter_cached_celebrations without concurrent worker clobbering.
     */
    function upsertCelebrationInCache(celebration) {
      if (!celebration || !celebration.id) {
        return Promise.resolve(false);
      }
      return upsertCelebrationsInCache([celebration]);
    }

    /**
     * Builds a validated Google Calendar v3 all-day event payload for a new celebration.
     */
    function buildCelebrationEventPayload(input, options) {
      var data = input || {};
      var opts = options || {};
      var name = String(data.recipientName || data.name || '').trim();
      if (!name) {
        return { ok: false, error: 'Recipient name is required.' };
      }
      if (name.length > 120) {
        name = name.slice(0, 120).trim();
      }

      var resolvedDate = resolveNextCelebrationDate(data.month, data.day, opts.referenceDate);
      if (!resolvedDate.ok) {
        return { ok: false, error: resolvedDate.error };
      }

      var rawOriginYear = data.originYear !== undefined ? data.originYear : data.year;
      var originYearCheck = validateOriginYear(rawOriginYear, resolvedDate.year);
      if (!originYearCheck.ok) {
        return { ok: false, error: originYearCheck.error };
      }
      var originYear = originYearCheck.originYear;

      var meta = normalizeQuickAddOccasion(data.occasion);
      var lowerName = name.toLowerCase();
      var summary;
      if (
        (meta.occasion === 'birthday' && lowerName.indexOf('birthday') !== -1) ||
        (meta.occasion === 'anniversary' && lowerName.indexOf('anniversary') !== -1)
      ) {
        summary = name + ' ' + meta.emoji;
      } else {
        var possessive = /s$/i.test(name) ? name + "'" : name + "'s";
        summary = possessive + ' ' + meta.suffix + ' ' + meta.emoji;
      }

      var repeatYearly = data.repeatYearly !== false;
      var includeGiftLinks = data.includeGiftLinks !== false;
      var core = opts.core || getCoreEngine();
      var affiliateId =
        opts.floristAffiliateId || (core && core.FLORIST_ONE_AFFILIATE_ID) || '2026097209';

      var rawNotes = typeof data.notes === 'string' ? data.notes : '';
      var effectiveNotes = rawNotes;
      var originNoteLine = '';
      if (originYear !== null) {
        originNoteLine =
          meta.occasion === 'birthday' ? 'Born: ' + originYear : 'Since: ' + originYear;
        var trimmedNotes = rawNotes.trim();
        effectiveNotes = trimmedNotes ? originNoteLine + '\n' + trimmedNotes : originNoteLine;
      }

      var milestoneMeta = null;
      if (
        originYear !== null &&
        core &&
        typeof core.extractMilestoneMetadata === 'function' &&
        (meta.celebrationType === 'birthday' || meta.celebrationType === 'anniversary')
      ) {
        milestoneMeta = core.extractMilestoneMetadata(
          summary,
          effectiveNotes,
          meta.celebrationType,
          resolvedDate.startDate
        );
      }

      var description = '';
      if (includeGiftLinks && core && typeof core.buildEnrichedEventDescription === 'function') {
        var descOptions = {
          recipientName: name,
          celebrationType: meta.celebrationType,
          occasionCategory: meta.occasionCategory,
          existingNotes: effectiveNotes,
          affiliateId: affiliateId,
          surface: 'ext_cal_desc',
          deliveryDate: resolvedDate.startDate,
          deliveryZip:
            (typeof data.deliveryZip === 'string' && data.deliveryZip.trim()) ||
            (typeof opts.deliveryZip === 'string' && opts.deliveryZip.trim()) ||
            undefined,
        };
        if (milestoneMeta && milestoneMeta.milestoneNumber) {
          descOptions.milestoneNumber = milestoneMeta.milestoneNumber;
        }
        description = core.buildEnrichedEventDescription(descOptions);
      } else if (effectiveNotes && effectiveNotes.trim()) {
        description = effectiveNotes.trim();
      }

      var insertBody = {
        summary: summary,
        start: { date: resolvedDate.startDate },
        end: { date: resolvedDate.endDate },
      };

      if (description) {
        insertBody.description = description;
      }

      if (repeatYearly) {
        insertBody.recurrence = ['RRULE:FREQ=YEARLY'];
      }

      var overrideReminders = sanitizeReminderDaysOverride(opts.recipientReminderDays);
      var activeReminders =
        overrideReminders || (Array.isArray(opts.reminders) ? opts.reminders : [7, 3]);
      var remindersMuted = opts.remindersMuted === true;
      var desiredOverrides = buildReminderOverridesForDays(activeReminders, true, {
        alertHour: normalizeAlertHour(opts.alertHour),
        reminderChannel: normalizeReminderChannel(opts.reminderChannel),
        remindersMuted: remindersMuted,
        startDateTime: null,
      });
      var mergedReminders = mergeEventReminders(null, desiredOverrides, {
        muted: remindersMuted,
      });
      if (mergedReminders !== null) {
        insertBody.reminders = mergedReminders;
      }

      var rawIdempotencyKey =
        opts.idempotencyKey !== undefined && opts.idempotencyKey !== null
          ? String(opts.idempotencyKey).trim()
          : data.idempotencyKey !== undefined && data.idempotencyKey !== null
            ? String(data.idempotencyKey).trim()
            : '';
      var deterministicEventId = rawIdempotencyKey
        ? buildDeterministicCalendarEventId(rawIdempotencyKey)
        : null;
      if (deterministicEventId) {
        insertBody.id = deterministicEventId;
        insertBody.extendedProperties = {
          private: {
            yearlyImportKey: rawIdempotencyKey.slice(0, 128),
          },
        };
      }

      return {
        ok: true,
        payload: insertBody,
        meta: {
          recipientName: name,
          occasion: meta.occasion,
          celebrationType: meta.celebrationType,
          occasionCategory: meta.occasionCategory,
          startDate: resolvedDate.startDate,
          endDate: resolvedDate.endDate,
          repeatYearly: repeatYearly,
          hasYearlyLinks: Boolean(includeGiftLinks && description),
          originYear: originYear,
          idempotencyKey: rawIdempotencyKey || null,
          deterministicEventId: deterministicEventId,
          milestoneNumber: milestoneMeta ? milestoneMeta.milestoneNumber : null,
          milestoneLabel: milestoneMeta ? milestoneMeta.milestoneLabel : null,
          isMilestone: Boolean(milestoneMeta && milestoneMeta.isMilestone),
        },
      };
    }

    /**
     * Inserts a new all-day celebration event into the user's primary Google Calendar
     * using existing calendar.events write scope, and updates the local celebration cache.
     */
    async function createCelebrationEvent(input, options) {
      var opts = options || {};
      return runStorageMutation(
        'createCelebrationEvent',
        {
          suppressTelemetry: opts.suppressTelemetry === true,
          meta: {
            interactive: Boolean(opts.interactive),
            repeatYearly: Boolean(input && input.repeatYearly !== false),
            skipCacheUpdate: opts.skipCacheUpdate === true,
          },
        },
        async function () {
          var core = getCoreEngine();
          var settings = opts.settings || (await getSettings());
          var mutationSettings = extractCalendarMutationSettings(settings, core);
          var recipientProfile = null;
          if (opts.recipientReminderDays === undefined && input && input.recipientName) {
            if (opts.recipientProfiles && typeof opts.recipientProfiles === 'object') {
              var profileKey = normalizeRecipientKey(input.recipientName);
              recipientProfile = profileKey ? opts.recipientProfiles[profileKey] || null : null;
            } else {
              recipientProfile = await getRecipientProfile(input.recipientName);
            }
          }
          var built = buildCelebrationEventPayload(input, {
            referenceDate: opts.referenceDate,
            core: core,
            reminders: mutationSettings.reminders,
            recipientReminderDays:
              opts.recipientReminderDays !== undefined
                ? opts.recipientReminderDays
                : recipientProfile && recipientProfile.reminderDays
                  ? recipientProfile.reminderDays
                  : null,
            remindersMuted: mutationSettings.remindersMuted,
            alertHour: mutationSettings.alertHour,
            reminderChannel: mutationSettings.reminderChannel,
            floristAffiliateId: mutationSettings.floristAffiliateId,
            idempotencyKey:
              opts.idempotencyKey !== undefined
                ? opts.idempotencyKey
                : input && input.idempotencyKey !== undefined
                  ? input.idempotencyKey
                  : undefined,
          });

          if (!built.ok) {
            return { ok: false, error: built.error };
          }

          var auth = await resolveCalendarAuthState(opts);
          if (!auth.ok) {
            return { ok: false, error: auth.error };
          }
          var authState = auth.authState;

          var deterministicEventId = built.meta && built.meta.deterministicEventId;
          var insertRes = await sendCalendarEventRequest(
            buildCalendarEventUrl('primary'),
            {
              method: 'POST',
              body: built.payload,
              parseJson: true,
              allowedStatuses: deterministicEventId ? [409] : undefined,
              errorPrefix: 'Failed to create celebration',
            },
            authState
          );

          if (!insertRes.ok) {
            return { ok: false, error: insertRes.error };
          }

          var deduplicated = false;
          var created = insertRes.data;
          if (insertRes.status === 409 && deterministicEventId) {
            deduplicated = true;
            created = null;
            try {
              var existingRes = await sendCalendarEventRequest(
                buildCalendarEventUrl('primary', deterministicEventId),
                {
                  method: 'GET',
                  parseJson: true,
                  errorPrefix: 'Failed to fetch existing celebration',
                },
                authState
              );
              if (existingRes && existingRes.ok && existingRes.data) {
                created = existingRes.data;
              }
            } catch (_) {}
            if (!created) {
              created = Object.assign({}, built.payload, { id: deterministicEventId });
            }
          }

          var eventId =
            (created && created.id) ||
            deterministicEventId ||
            'yearly_local_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
          var startDate = built.meta.startDate;
          var daysUntil = computeDaysUntilLocalDate(startDate, opts.referenceDate);

          var celebration = {
            id: eventId,
            calendarId: 'primary',
            rawTitle: (created && created.summary) || built.payload.summary,
            recipientName: built.meta.recipientName,
            celebrationType: built.meta.celebrationType,
            occasionCategory: built.meta.occasionCategory,
            ordinalNumber: null,
            originYear: built.meta.originYear || null,
            milestoneNumber: built.meta.milestoneNumber || null,
            milestoneLabel: built.meta.milestoneLabel || null,
            isMilestone: Boolean(built.meta.isMilestone),
            date: startDate,
            daysUntil: daysUntil,
            isAllDay: true,
            hasYearlyLinks: built.meta.hasYearlyLinks,
            isReadOnly: false,
            start: (created && created.start) || built.payload.start,
            end: (created && created.end) || built.payload.end,
            description: (created && created.description) || built.payload.description || '',
            reminders: (created && created.reminders) || built.payload.reminders || null,
            recurrence: (created && created.recurrence) || built.payload.recurrence || null,
            htmlLink: (created && created.htmlLink) || 'https://calendar.google.com/',
          };

          if (opts.skipCacheUpdate !== true) {
            await upsertCelebrationInCache(celebration);
          }

          var createResult = {
            ok: true,
            eventId: eventId,
            calendarId: 'primary',
            event: created,
            celebration: celebration,
            authState: authState,
          };
          if (deduplicated) {
            createResult.deduplicated = true;
          }
          return createResult;
        }
      );
    }

    /**
     * Resolves a recurring event instance to its master event ID so edits and deletes
     * apply to the entire yearly series rather than leaving orphaned future instances.
     */
    function resolveMasterEventId(eventItem) {
      if (!eventItem || typeof eventItem !== 'object') return '';
      if (eventItem.recurringEventId && String(eventItem.recurringEventId).trim()) {
        return String(eventItem.recurringEventId).trim();
      }
      if (eventItem.id && String(eventItem.id).trim()) {
        return String(eventItem.id).trim();
      }
      return '';
    }

    function isRecurringCelebration(eventItem) {
      if (!eventItem || typeof eventItem !== 'object') return false;
      if (eventItem.recurringEventId && String(eventItem.recurringEventId).trim()) {
        return true;
      }
      if (Array.isArray(eventItem.recurrence) && eventItem.recurrence.length > 0) {
        return true;
      }
      return false;
    }

    function buildCelebrationSummary(name, occasionMeta) {
      var lowerName = name.toLowerCase();
      if (
        (occasionMeta.occasion === 'birthday' && lowerName.indexOf('birthday') !== -1) ||
        (occasionMeta.occasion === 'anniversary' && lowerName.indexOf('anniversary') !== -1)
      ) {
        return name + ' ' + occasionMeta.emoji;
      }
      var possessive = /s$/i.test(name) ? name + "'" : name + "'s";
      return possessive + ' ' + occasionMeta.suffix + ' ' + occasionMeta.emoji;
    }

    /**
     * Builds a validated Google Calendar v3 PATCH payload for updating an existing celebration.
     * Preserves existing notes and Yearly gift link blocks unless the user explicitly modifies notes.
     */
    function buildUpdateCelebrationPayload(eventItem, updates, options) {
      var existing = eventItem && typeof eventItem === 'object' ? eventItem : {};
      var data = updates && typeof updates === 'object' ? updates : {};
      var opts = options || {};

      var rawName =
        data.recipientName !== undefined
          ? data.recipientName
          : data.name !== undefined
            ? data.name
            : existing.recipientName || '';
      var name = String(rawName || '').trim();
      if (!name) {
        return { ok: false, error: 'Recipient name is required.' };
      }
      if (name.length > 120) {
        name = name.slice(0, 120).trim();
      }

      var rawOccasion =
        data.occasion !== undefined
          ? data.occasion
          : existing.celebrationType || existing.occasionCategory || 'birthday';
      var meta = normalizeQuickAddOccasion(rawOccasion);
      var summary = buildCelebrationSummary(name, meta);

      var patchBody = {
        summary: summary,
      };

      var resolvedStartDate = existing.date || (existing.start && existing.start.date) || '';
      var resolvedEndDate = (existing.end && existing.end.date) || '';
      if (data.month !== undefined && data.day !== undefined) {
        var resolvedDate = resolveNextCelebrationDate(data.month, data.day, opts.referenceDate);
        if (!resolvedDate.ok) {
          return { ok: false, error: resolvedDate.error };
        }
        resolvedStartDate = resolvedDate.startDate;
        resolvedEndDate = resolvedDate.endDate;
        patchBody.start = { date: resolvedStartDate };
        patchBody.end = { date: resolvedEndDate };
      }

      var repeatYearly =
        data.repeatYearly !== undefined
          ? Boolean(data.repeatYearly)
          : isRecurringCelebration(existing);
      if (data.repeatYearly !== undefined) {
        patchBody.recurrence = repeatYearly ? ['RRULE:FREQ=YEARLY'] : [];
      }

      var notesModified = data.notesModified === true || data.notes !== undefined;
      if (data.notesModified === false) {
        notesModified = false;
      }

      var nextDescription;
      if (notesModified) {
        var cleanUserNotes = typeof data.notes === 'string' ? data.notes.trim() : '';
        var core = opts.core || getCoreEngine();
        var hasYearlyLinks =
          Boolean(existing.hasYearlyLinks) ||
          (core &&
            typeof core.hasYearlyEnrichment === 'function' &&
            typeof existing.description === 'string' &&
            core.hasYearlyEnrichment(existing.description));
        if (hasYearlyLinks && core && typeof core.buildEnrichedEventDescription === 'function') {
          var affiliateId =
            opts.floristAffiliateId || (core && core.FLORIST_ONE_AFFILIATE_ID) || '2026097209';
          nextDescription = core.buildEnrichedEventDescription({
            recipientName: name,
            celebrationType: meta.celebrationType,
            occasionCategory: meta.occasionCategory,
            milestoneNumber: existing.milestoneNumber,
            existingNotes: cleanUserNotes,
            affiliateId: affiliateId,
            surface: 'ext_cal_desc',
            deliveryDate: resolvedStartDate || extractCalendarEventDateIso(existing),
            deliveryZip:
              (typeof data.deliveryZip === 'string' && data.deliveryZip.trim()) ||
              (typeof opts.deliveryZip === 'string' && opts.deliveryZip.trim()) ||
              undefined,
          });
        } else {
          nextDescription = cleanUserNotes;
        }
        patchBody.description = nextDescription;
      }

      return {
        ok: true,
        payload: patchBody,
        meta: {
          recipientName: name,
          occasion: meta.occasion,
          celebrationType: meta.celebrationType,
          occasionCategory: meta.occasionCategory,
          startDate: resolvedStartDate,
          endDate: resolvedEndDate,
          repeatYearly: repeatYearly,
          notesModified: notesModified,
          cleanNotes:
            notesModified && typeof data.notes === 'string' ? data.notes.trim() : undefined,
        },
      };
    }

    function saveCelebrationUndoSnapshot(snapshot) {
      if (!snapshot || typeof snapshot !== 'object') {
        return Promise.resolve(null);
      }
      var record = Object.assign({}, snapshot, {
        createdAt:
          typeof snapshot.createdAt === 'number' && isFinite(snapshot.createdAt)
            ? snapshot.createdAt
            : Date.now(),
        expiresAt:
          typeof snapshot.expiresAt === 'number' && isFinite(snapshot.expiresAt)
            ? snapshot.expiresAt
            : Date.now() + CELEBRATION_UNDO_TTL_MS,
      });
      celebrationUndoSnapshotMemory = record;
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(CELEBRATION_UNDO_SNAPSHOT_KEY, JSON.stringify(record));
        }
      } catch (_) {}
      var chromeStorage = getChromeStorage();
      if (chromeStorage && chromeStorage.isAvailable('local', 'set')) {
        var payload = {};
        payload[CELEBRATION_UNDO_SNAPSHOT_KEY] = record;
        return chromeStorage.set('local', payload).then(function () {
          return record;
        });
      }
      return Promise.resolve(record);
    }

    function clearCelebrationUndoSnapshot() {
      celebrationUndoSnapshotMemory = null;
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.removeItem(CELEBRATION_UNDO_SNAPSHOT_KEY);
        }
      } catch (_) {}
      var chromeStorage = getChromeStorage();
      if (chromeStorage && chromeStorage.isAvailable('local', 'remove')) {
        return chromeStorage.remove('local', [CELEBRATION_UNDO_SNAPSHOT_KEY]).then(function () {});
      }
      return Promise.resolve();
    }

    function getCelebrationUndoSnapshot() {
      var nowTs = Date.now();
      return new Promise(function (resolve) {
        var finish = function (snap) {
          if (!snap || typeof snap !== 'object') {
            resolve(null);
            return;
          }
          if (typeof snap.expiresAt === 'number' && snap.expiresAt < nowTs) {
            clearCelebrationUndoSnapshot().then(function () {
              resolve(null);
            });
            return;
          }
          resolve(snap);
        };

        var chromeStorage = getChromeStorage();
        if (chromeStorage && chromeStorage.isAvailable('local', 'get')) {
          chromeStorage.get('local', [CELEBRATION_UNDO_SNAPSHOT_KEY], function (getRes) {
            if (!getRes.ok) {
              finish(celebrationUndoSnapshotMemory);
              return;
            }
            var stored = getRes.data && getRes.data[CELEBRATION_UNDO_SNAPSHOT_KEY];
            if (stored && typeof stored === 'object') {
              celebrationUndoSnapshotMemory = stored;
              finish(stored);
              return;
            }
            finish(celebrationUndoSnapshotMemory);
          });
          return;
        }

        if (celebrationUndoSnapshotMemory) {
          finish(celebrationUndoSnapshotMemory);
          return;
        }

        try {
          if (typeof localStorage !== 'undefined') {
            var raw = localStorage.getItem(CELEBRATION_UNDO_SNAPSHOT_KEY);
            if (raw) {
              var parsed = JSON.parse(raw);
              celebrationUndoSnapshotMemory = parsed;
              finish(parsed);
              return;
            }
          }
        } catch (_) {}
        resolve(null);
      });
    }

    function buildRestoreEventResourceFromCelebration(eventItem, core, affiliateId) {
      var item = eventItem || {};
      var startDate = item.date || (item.start && item.start.date) || '';
      var endDate = (item.end && item.end.date) || '';
      if (!endDate && startDate) {
        var parsedStart = parseLocalDateString(startDate);
        if (parsedStart) {
          var nextDay =
            parsedStart instanceof Date
              ? new Date(
                  Date.UTC(
                    parsedStart.getFullYear(),
                    parsedStart.getMonth(),
                    parsedStart.getDate() + 1
                  )
                )
              : new Date(Date.UTC(parsedStart.year, parsedStart.month - 1, parsedStart.day + 1));
          endDate =
            String(nextDay.getUTCFullYear()) +
            '-' +
            padTwoDigits(nextDay.getUTCMonth() + 1) +
            '-' +
            padTwoDigits(nextDay.getUTCDate());
        }
      }
      var resource = {
        summary:
          item.rawTitle || item.summary || (item.recipientName || 'Friend') + "'s Celebration",
        start:
          item.start && (item.start.date || item.start.dateTime)
            ? item.start
            : startDate
              ? { date: startDate }
              : undefined,
        end:
          item.end && (item.end.date || item.end.dateTime)
            ? item.end
            : endDate
              ? { date: endDate }
              : undefined,
      };
      if (item.hasYearlyLinks && core && typeof core.buildEnrichedEventDescription === 'function') {
        resource.description = core.buildEnrichedEventDescription({
          recipientName: item.recipientName || 'Friend',
          celebrationType: item.celebrationType || 'birthday',
          occasionCategory: item.occasionCategory || 'everyday',
          milestoneNumber: item.milestoneNumber,
          existingNotes: typeof item.description === 'string' ? item.description : '',
          affiliateId: affiliateId || (core && core.FLORIST_ONE_AFFILIATE_ID) || '2026097209',
          surface: 'ext_cal_desc',
          deliveryDate: startDate || extractCalendarEventDateIso(item),
          deliveryZip:
            typeof item.deliveryZip === 'string' && item.deliveryZip.trim()
              ? item.deliveryZip.trim()
              : undefined,
        });
      } else if (typeof item.description === 'string' && item.description) {
        resource.description = item.description;
      }
      if (Array.isArray(item.recurrence) && item.recurrence.length > 0) {
        resource.recurrence = item.recurrence.slice();
      } else if (item.recurringEventId) {
        resource.recurrence = ['RRULE:FREQ=YEARLY'];
      }
      if (item.reminders && typeof item.reminders === 'object') {
        resource.reminders = cloneRemindersForSnapshot(item.reminders);
      }
      return resource;
    }

    function isKnownReadOnlyCalendarId(calendarId) {
      var lower = String(calendarId || '')
        .trim()
        .toLowerCase();
      return (
        lower.indexOf('#contacts@group.v.calendar.google.com') !== -1 ||
        lower.indexOf('#holiday@group.v.calendar.google.com') !== -1
      );
    }

    function findMatchingCachedCelebration(list, eventId, calendarId) {
      if (!Array.isArray(list) || !eventId) return null;
      var targetId = String(eventId).trim();
      var targetCal = String(calendarId || '')
        .trim()
        .toLowerCase();
      var fallbackMatch = null;
      for (var i = 0; i < list.length; i++) {
        var item = list[i];
        if (!item) continue;
        var itemId = String(item.id || '').trim();
        var itemMasterId = String(item.recurringEventId || '').trim();
        var idMatches =
          itemId === targetId ||
          (itemMasterId && itemMasterId === targetId) ||
          (itemId && targetId.indexOf(itemId + '_') === 0);
        if (!idMatches) continue;
        var itemCal = String(item.calendarId || '')
          .trim()
          .toLowerCase();
        if (!targetCal || targetCal === 'primary' || itemCal === targetCal) {
          return item;
        }
        if (!fallbackMatch) {
          fallbackMatch = item;
        }
      }
      return fallbackMatch;
    }

    /**
     * Resolves live event metadata and calendar write permissions for an event ID and calendar ID.
     * Checks autogifter_cached_celebrations first, then falls back to Google Calendar API v3.
     */
    async function resolveCelebrationEvent(query, options) {
      var opts = options || {};
      var q = query || {};
      var eventId = String(q.eventId || q.id || '').trim();
      var calendarId = String(q.calendarId || 'primary').trim() || 'primary';
      if (!eventId) {
        return { ok: false, error: 'Missing calendar event ID.' };
      }

      if (opts.skipCache !== true) {
        var cachedList = await getCachedCelebrationsAsync();
        var cachedMatch = findMatchingCachedCelebration(cachedList, eventId, calendarId);
        if (cachedMatch) {
          return {
            ok: true,
            source: 'cache',
            celebration: cachedMatch,
          };
        }
      }

      var auth = await resolveCalendarAuthState(opts, {
        defaultInteractive: false,
        defaultError: 'Google authorization unavailable.',
      });
      if (!auth.ok) {
        return { ok: false, error: auth.error };
      }
      var authState = auth.authState;

      var accessRole = '';
      var isReadOnly = isKnownReadOnlyCalendarId(calendarId);
      var resolvedCalendarId = calendarId;

      var cachedCalendars = await getCachedCalendarsAsync();
      if (Array.isArray(cachedCalendars)) {
        var targetCalLower = calendarId.toLowerCase();
        for (var cIdx = 0; cIdx < cachedCalendars.length; cIdx++) {
          var cal = cachedCalendars[cIdx];
          if (!cal || !cal.id) continue;
          if (
            cal.id.toLowerCase() === targetCalLower ||
            (targetCalLower === 'primary' && cal.primary === true)
          ) {
            accessRole = cal.accessRole || (cal.isReadOnly ? 'reader' : 'owner');
            isReadOnly =
              typeof cal.isReadOnly === 'boolean'
                ? cal.isReadOnly
                : accessRole !== 'owner' && accessRole !== 'writer';
            resolvedCalendarId = cal.id;
            break;
          }
        }
      }

      if (!accessRole) {
        try {
          var calMetaUrl =
            'https://www.googleapis.com/calendar/v3/users/me/calendarList/' +
            encodeURIComponent(calendarId);
          var calMetaRes = await sendCalendarEventRequest(
            calMetaUrl,
            {
              method: 'GET',
              parseJson: true,
              errorPrefix: 'Failed to resolve calendar permissions',
            },
            authState
          );
          if (calMetaRes.ok && calMetaRes.data) {
            accessRole = calMetaRes.data.accessRole || 'reader';
            isReadOnly = accessRole !== 'owner' && accessRole !== 'writer';
            if (calMetaRes.data.id) {
              resolvedCalendarId = calMetaRes.data.id;
            }
          }
        } catch (_) {}
      }

      try {
        var eventRes = await sendCalendarEventRequest(
          buildCalendarEventUrl(resolvedCalendarId, eventId),
          {
            method: 'GET',
            parseJson: true,
            errorPrefix: 'Failed to resolve celebration event',
          },
          authState
        );
        if (!eventRes.ok) {
          return {
            ok: false,
            status: eventRes.status,
            error: eventRes.error,
          };
        }

        var item = eventRes.data || {};
        var core = getCoreEngine();
        var rawDescription = typeof item.description === 'string' ? item.description : '';
        var startDate =
          item.start && item.start.date
            ? item.start.date
            : item.start && item.start.dateTime
              ? String(item.start.dateTime).slice(0, 10)
              : '';
        var resolvedCelebration = {
          id: item.id || eventId,
          calendarId: resolvedCalendarId,
          accessRole: accessRole || (isReadOnly ? 'reader' : 'owner'),
          isReadOnly: Boolean(isReadOnly),
          rawTitle: item.summary || '',
          description: cleanCachedDescription(rawDescription, core),
          hasYearlyLinks: rawDescription.indexOf('autogifter:start') !== -1,
          recurringEventId: item.recurringEventId || null,
          recurrence: Array.isArray(item.recurrence) ? item.recurrence.slice() : null,
          htmlLink: item.htmlLink || null,
          start: item.start || null,
          end: item.end || null,
          date: startDate || undefined,
          reminders: item.reminders || null,
        };

        return {
          ok: true,
          source: 'api',
          celebration: resolvedCelebration,
        };
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : String(err) };
      }
    }

    /**
     * Updates a writable Google Calendar celebration event via PATCH (resolving recurring
     * instances to their master event ID), stores a short-lived undo snapshot, and updates
     * the local celebration cache immediately.
     */
    async function updateCelebrationEvent(eventItem, updates, options) {
      var opts = options || {};
      return runStorageMutation(
        'updateCelebrationEvent',
        {
          suppressTelemetry: opts.suppressTelemetry === true,
          meta: {
            interactive: Boolean(opts.interactive),
            isRecurring: isRecurringCelebration(eventItem),
            isReadOnly: Boolean(eventItem && eventItem.isReadOnly),
          },
        },
        async function () {
          if (!eventItem || (!eventItem.id && !eventItem.recurringEventId)) {
            return { ok: false, error: 'Missing calendar event ID.' };
          }
          if (eventItem.isReadOnly) {
            return {
              ok: false,
              error:
                'This calendar event is read-only and cannot be edited directly. Edit a Yearly reminder copy or update the source calendar instead.',
            };
          }

          var core = getCoreEngine();
          var settings = opts.settings || (await getSettings());
          var mutationSettings = extractCalendarMutationSettings(settings, core);
          var built = buildUpdateCelebrationPayload(eventItem, updates, {
            referenceDate: opts.referenceDate,
            core: core,
            floristAffiliateId: mutationSettings.floristAffiliateId,
          });
          if (!built.ok) {
            return { ok: false, error: built.error };
          }

          var auth = await resolveCalendarAuthState(opts);
          if (!auth.ok) {
            return { ok: false, error: auth.error };
          }
          var authState = auth.authState;

          var calendarId = eventItem.calendarId || 'primary';
          var targetEventId = resolveMasterEventId(eventItem);
          var isRecurring = isRecurringCelebration(eventItem);

          var previousPatch = {
            summary: eventItem.rawTitle || eventItem.summary || '',
          };
          if (built.payload.start) {
            previousPatch.start =
              eventItem.start || (eventItem.date ? { date: eventItem.date } : undefined);
          }
          if (built.payload.end) {
            previousPatch.end = eventItem.end || undefined;
          }
          if (built.payload.recurrence !== undefined) {
            previousPatch.recurrence = Array.isArray(eventItem.recurrence)
              ? eventItem.recurrence.slice()
              : isRecurring
                ? ['RRULE:FREQ=YEARLY']
                : [];
          }
          if (built.payload.description !== undefined) {
            var prevDesc = typeof eventItem.description === 'string' ? eventItem.description : '';
            if (
              eventItem.hasYearlyLinks &&
              core &&
              typeof core.buildEnrichedEventDescription === 'function'
            ) {
              prevDesc = core.buildEnrichedEventDescription({
                recipientName: eventItem.recipientName || 'Friend',
                celebrationType: eventItem.celebrationType || 'birthday',
                occasionCategory: eventItem.occasionCategory || 'everyday',
                milestoneNumber: eventItem.milestoneNumber,
                existingNotes: prevDesc,
                affiliateId: mutationSettings.floristAffiliateId,
                surface: 'ext_cal_desc',
                deliveryDate: extractCalendarEventDateIso(eventItem),
                deliveryZip:
                  (typeof eventItem.deliveryZip === 'string' && eventItem.deliveryZip.trim()) ||
                  (typeof opts.deliveryZip === 'string' && opts.deliveryZip.trim()) ||
                  undefined,
              });
            }
            previousPatch.description = prevDesc;
          }

          var undoSnapshot = {
            kind: 'edit',
            calendarId: calendarId,
            eventId: eventItem.id || targetEventId,
            targetEventId: targetEventId,
            previousPatch: previousPatch,
            previousCelebration: Object.assign({}, eventItem, {
              description: typeof eventItem.description === 'string' ? eventItem.description : '',
              recurrence: Array.isArray(eventItem.recurrence) ? eventItem.recurrence.slice() : null,
              recurringEventId: eventItem.recurringEventId || null,
            }),
          };

          var patchRes = await sendCalendarEventRequest(
            buildCalendarEventUrl(calendarId, targetEventId),
            {
              method: 'PATCH',
              body: built.payload,
              parseJson: true,
              errorPrefix: 'Failed to update celebration',
            },
            authState
          );

          if (!patchRes.ok) {
            return { ok: false, error: patchRes.error };
          }

          var updatedRemote = patchRes.data || {};
          var nextStartDate = built.meta.startDate || eventItem.date || '';
          var nextDaysUntil = nextStartDate
            ? computeDaysUntilLocalDate(nextStartDate, opts.referenceDate)
            : eventItem.daysUntil;
          var nextRecurrence =
            updatedRemote.recurrence !== undefined
              ? updatedRemote.recurrence
              : built.payload.recurrence !== undefined
                ? built.payload.recurrence
                : eventItem.recurrence || null;
          var clearedRecurrence =
            Array.isArray(built.payload.recurrence) &&
            built.payload.recurrence.length === 0 &&
            (!Array.isArray(nextRecurrence) || nextRecurrence.length === 0);
          var updatedCelebration = Object.assign({}, eventItem, {
            rawTitle: updatedRemote.summary || built.payload.summary,
            recipientName: built.meta.recipientName,
            celebrationType: built.meta.celebrationType,
            occasionCategory: built.meta.occasionCategory,
            date: nextStartDate,
            daysUntil: nextDaysUntil,
            start: updatedRemote.start || built.payload.start || eventItem.start || null,
            end: updatedRemote.end || built.payload.end || eventItem.end || null,
            recurrence: nextRecurrence,
          });
          if (clearedRecurrence) {
            updatedCelebration.recurringEventId = null;
          }
          if (built.meta.notesModified) {
            updatedCelebration.description =
              typeof built.meta.cleanNotes === 'string'
                ? built.meta.cleanNotes
                : cleanCachedDescription(
                    updatedRemote.description || built.payload.description || '',
                    core
                  );
          }

          var savedSnapshot = await saveCelebrationUndoSnapshot(undoSnapshot);

          if (opts.skipCacheUpdate !== true) {
            var existingList = await getCachedCelebrationsAsync();
            if (Array.isArray(existingList) && existingList.length > 0) {
              var nextList = existingList.map(function (ev) {
                if (
                  ev &&
                  (ev.id === eventItem.id ||
                    ev.id === targetEventId ||
                    (isRecurring && ev.recurringEventId === targetEventId))
                ) {
                  return Object.assign({}, ev, updatedCelebration, { id: ev.id });
                }
                return ev;
              });
              nextList.sort(function (a, b) {
                return (a.daysUntil || 0) - (b.daysUntil || 0);
              });
              await saveCachedCelebrations(nextList);
            }
          }

          return {
            ok: true,
            eventId: eventItem.id || targetEventId,
            targetEventId: targetEventId,
            calendarId: calendarId,
            isRecurring: isRecurring,
            event: updatedRemote,
            celebration: updatedCelebration,
            undoSnapshot: savedSnapshot,
          };
        }
      );
    }

    /**
     * Reverts a recent celebration edit using the stored undo snapshot.
     */
    async function undoCelebrationEdit(snapshot, options) {
      var opts = options || {};
      return runStorageMutation(
        'undoCelebrationEdit',
        {
          suppressTelemetry: opts.suppressTelemetry === true,
          meta: {
            interactive: Boolean(opts.interactive),
            hasSnapshot: Boolean(snapshot),
          },
        },
        async function () {
          var snap = snapshot || (await getCelebrationUndoSnapshot());
          if (!snap || snap.kind !== 'edit' || !snap.targetEventId || !snap.previousPatch) {
            return { ok: false, error: 'No recent celebration edit to undo.' };
          }

          var auth = await resolveCalendarAuthState(opts);
          if (!auth.ok) {
            return { ok: false, error: auth.error };
          }
          var authState = auth.authState;

          var calendarId = snap.calendarId || 'primary';
          var patchRes = await sendCalendarEventRequest(
            buildCalendarEventUrl(calendarId, snap.targetEventId),
            {
              method: 'PATCH',
              body: snap.previousPatch,
              parseJson: true,
              errorPrefix: 'Failed to undo celebration edit',
            },
            authState
          );

          if (!patchRes.ok) {
            return { ok: false, error: patchRes.error };
          }

          await clearCelebrationUndoSnapshot();

          if (opts.skipCacheUpdate !== true && snap.previousCelebration) {
            var existingList = await getCachedCelebrationsAsync();
            if (Array.isArray(existingList) && existingList.length > 0) {
              var restoredList = existingList.map(function (ev) {
                if (ev && (ev.id === snap.eventId || ev.id === snap.targetEventId)) {
                  return Object.assign({}, ev, snap.previousCelebration);
                }
                return ev;
              });
              restoredList.sort(function (a, b) {
                return (a.daysUntil || 0) - (b.daysUntil || 0);
              });
              await saveCachedCelebrations(restoredList);
            }
          }

          return {
            ok: true,
            eventId: snap.eventId,
            targetEventId: snap.targetEventId,
            calendarId: calendarId,
            celebration: snap.previousCelebration || null,
          };
        }
      );
    }

    /**
     * Permanently deletes a writable Google Calendar celebration event (resolving recurring
     * instances to their master event ID), stores a short-lived undo snapshot so the user
     * can re-insert the event in one click, and removes the event from the local cache.
     */
    async function deleteCelebrationEvent(eventItem, options) {
      var opts = options || {};
      return runStorageMutation(
        'deleteCelebrationEvent',
        {
          suppressTelemetry: opts.suppressTelemetry === true,
          meta: {
            interactive: Boolean(opts.interactive),
            isRecurring: isRecurringCelebration(eventItem),
            isReadOnly: Boolean(eventItem && eventItem.isReadOnly),
          },
        },
        async function () {
          if (!eventItem || (!eventItem.id && !eventItem.recurringEventId)) {
            return { ok: false, error: 'Missing calendar event ID.' };
          }
          if (eventItem.isReadOnly) {
            return {
              ok: false,
              error:
                'This calendar event is read-only and cannot be deleted directly. Remove a Yearly reminder copy or manage the source calendar instead.',
            };
          }

          var auth = await resolveCalendarAuthState(opts);
          if (!auth.ok) {
            return { ok: false, error: auth.error };
          }
          var authState = auth.authState;

          var core = getCoreEngine();
          var settings = opts.settings || (await getSettings());
          var mutationSettings = extractCalendarMutationSettings(settings, core);
          var calendarId = eventItem.calendarId || 'primary';
          var targetEventId = resolveMasterEventId(eventItem);
          var isRecurring = isRecurringCelebration(eventItem);

          var restoreResource = buildRestoreEventResourceFromCelebration(
            eventItem,
            core,
            mutationSettings.floristAffiliateId
          );
          var undoSnapshot = {
            kind: 'delete',
            calendarId: calendarId,
            eventId: eventItem.id || targetEventId,
            targetEventId: targetEventId,
            isRecurring: isRecurring,
            resource: restoreResource,
            celebration: Object.assign({}, eventItem),
          };

          var delRes = await sendCalendarEventRequest(
            buildCalendarEventUrl(calendarId, targetEventId),
            {
              method: 'DELETE',
              allowedStatuses: [410],
              errorPrefix: 'Failed to delete celebration',
            },
            authState
          );

          if (!delRes.ok) {
            return { ok: false, error: delRes.error };
          }

          var savedSnapshot = await saveCelebrationUndoSnapshot(undoSnapshot);
          await removeEnrichmentSnapshot(calendarId, eventItem.id || targetEventId);

          if (opts.skipCacheUpdate !== true) {
            var existingList = await getCachedCelebrationsAsync();
            if (Array.isArray(existingList) && existingList.length > 0) {
              var filtered = existingList.filter(function (ev) {
                if (!ev) return false;
                if (ev.id === eventItem.id || ev.id === targetEventId) return false;
                if (isRecurring && ev.recurringEventId && ev.recurringEventId === targetEventId) {
                  return false;
                }
                return true;
              });
              await saveCachedCelebrations(filtered);
            }
          }

          return {
            ok: true,
            eventId: eventItem.id || targetEventId,
            targetEventId: targetEventId,
            calendarId: calendarId,
            isRecurring: isRecurring,
            undoSnapshot: savedSnapshot,
          };
        }
      );
    }

    /**
     * Re-inserts a recently deleted celebration event from its local undo snapshot
     * and restores it to the local celebration cache.
     */
    async function restoreDeletedCelebrationEvent(snapshot, options) {
      var opts = options || {};
      return runStorageMutation(
        'restoreDeletedCelebrationEvent',
        {
          suppressTelemetry: opts.suppressTelemetry === true,
          meta: {
            interactive: Boolean(opts.interactive),
            hasSnapshot: Boolean(snapshot),
          },
        },
        async function () {
          var snap = snapshot || (await getCelebrationUndoSnapshot());
          if (!snap || snap.kind !== 'delete' || !snap.resource) {
            return { ok: false, error: 'No deleted celebration available to restore.' };
          }

          var auth = await resolveCalendarAuthState(opts);
          if (!auth.ok) {
            return { ok: false, error: auth.error };
          }
          var authState = auth.authState;

          var calendarId = snap.calendarId || 'primary';
          var insertRes = await sendCalendarEventRequest(
            buildCalendarEventUrl(calendarId),
            {
              method: 'POST',
              body: snap.resource,
              parseJson: true,
              errorPrefix: 'Failed to restore deleted celebration',
            },
            authState
          );

          if (!insertRes.ok) {
            return { ok: false, error: insertRes.error };
          }

          var created = insertRes.data || {};
          var newEventId =
            created.id ||
            snap.eventId ||
            'yearly_restored_' + Date.now() + '_' + Math.floor(Math.random() * 10000);

          var restoredCelebration = Object.assign({}, snap.celebration || {}, {
            id: newEventId,
            calendarId: calendarId,
            rawTitle:
              created.summary ||
              snap.resource.summary ||
              (snap.celebration && snap.celebration.rawTitle) ||
              '',
            start:
              created.start ||
              snap.resource.start ||
              (snap.celebration && snap.celebration.start) ||
              null,
            end:
              created.end ||
              snap.resource.end ||
              (snap.celebration && snap.celebration.end) ||
              null,
            recurrence: created.recurrence || snap.resource.recurrence || null,
            recurringEventId: null,
            htmlLink:
              created.htmlLink ||
              (snap.celebration && snap.celebration.htmlLink) ||
              'https://calendar.google.com/',
          });

          await clearCelebrationUndoSnapshot();

          if (opts.skipCacheUpdate !== true) {
            var existingList = await getCachedCelebrationsAsync();
            var list = Array.isArray(existingList) ? existingList.slice() : [];
            list = list.filter(function (ev) {
              return ev && ev.id !== newEventId;
            });
            list.push(restoredCelebration);
            list.sort(function (a, b) {
              return (a.daysUntil || 0) - (b.daysUntil || 0);
            });
            await saveCachedCelebrations(list);
          }

          return {
            ok: true,
            eventId: newEventId,
            calendarId: calendarId,
            event: created,
            celebration: restoredCelebration,
          };
        }
      );
    }

    /**
     * Inserts multiple celebration events into Google Calendar using preloaded settings,
     * a single upfront OAuth acquisition, and a bounded concurrency worker pool capped
     * at MAX_PATCH_CONCURRENCY (5).
     */
    async function createCelebrationEventsBatch(inputs, options) {
      var rows = Array.isArray(inputs) ? inputs : [];
      var opts = options || {};
      return runStorageMutation(
        'createCelebrationEventsBatch',
        {
          suppressTelemetry: opts.suppressTelemetry === true,
          meta: {
            totalRows: rows.length,
            interactive: opts.interactive !== false,
          },
          onResult: function (res, baseMeta) {
            var imported = res && typeof res.importedCount === 'number' ? res.importedCount : 0;
            var failed = res && typeof res.failedCount === 'number' ? res.failedCount : 0;
            var summaryMeta = Object.assign({}, baseMeta, {
              importedCount: imported,
              failedCount: failed,
              authFailed: Boolean(res && res.authFailed),
            });
            if (!res || !res.ok) {
              var errMsg =
                (res && res.error) ||
                (rows.length === 0
                  ? 'No celebration rows provided for batch import.'
                  : 'Batch celebration import failed (' +
                    failed +
                    ' of ' +
                    rows.length +
                    ' failed)');
              reportStorageError('Storage', errMsg, summaryMeta);
            } else if (failed > 0) {
              reportStorageWarning(
                'Storage',
                'Batch celebration import partially failed (' +
                  failed +
                  ' of ' +
                  rows.length +
                  ' failed)',
                summaryMeta
              );
            }
          },
          onThrow: function (err) {
            return {
              ok: false,
              error: err && err.message ? err.message : String(err),
              importedCount: 0,
              failedCount: rows.length,
              createdCelebrations: [],
              results: [],
            };
          },
        },
        async function () {
          if (rows.length === 0) {
            return {
              ok: false,
              importedCount: 0,
              failedCount: 0,
              createdCelebrations: [],
              results: [],
            };
          }

          var settings = opts.settings || (await api.getSettings());
          var recipientProfiles =
            opts.recipientProfiles !== undefined
              ? opts.recipientProfiles
              : await api.listRecipientProfiles();

          var auth = await resolveCalendarAuthState({
            interactive: opts.interactive !== false,
            authState: opts.authState,
          });
          if (!auth.ok) {
            return {
              ok: false,
              authFailed: true,
              error: auth.error || 'Google authorization was not completed.',
              importedCount: 0,
              failedCount: rows.length,
              createdCelebrations: [],
              results: [],
            };
          }
          var sharedAuthState = auth.authState;

          var requestedConcurrency =
            typeof opts.concurrency === 'number' &&
            isFinite(opts.concurrency) &&
            opts.concurrency >= 1
              ? Math.floor(opts.concurrency)
              : MAX_PATCH_CONCURRENCY;
          var concurrency = Math.min(MAX_PATCH_CONCURRENCY, Math.max(1, requestedConcurrency));
          var workerCount = Math.min(concurrency, rows.length);

          var results = new Array(rows.length);
          var nextIdx = 0;
          var completedCount = 0;
          var importedCount = 0;
          var failedCount = 0;
          var onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
          var onRowResult = typeof opts.onRowResult === 'function' ? opts.onRowResult : null;
          var incrementalCacheUpdate =
            opts.incrementalCacheUpdate === true && opts.skipCacheUpdate !== true;
          var cacheFlushBatchSize =
            typeof opts.incrementalCacheFlushBatchSize === 'number' &&
            isFinite(opts.incrementalCacheFlushBatchSize) &&
            opts.incrementalCacheFlushBatchSize >= 1
              ? Math.floor(opts.incrementalCacheFlushBatchSize)
              : INCREMENTAL_CACHE_FLUSH_BATCH_SIZE;
          var cacheFlushIntervalMs =
            typeof opts.incrementalCacheFlushIntervalMs === 'number' &&
            isFinite(opts.incrementalCacheFlushIntervalMs) &&
            opts.incrementalCacheFlushIntervalMs >= 1
              ? Math.floor(opts.incrementalCacheFlushIntervalMs)
              : INCREMENTAL_CACHE_FLUSH_INTERVAL_MS;

          var incrementalCacheBuffer = [];
          var lastIncrementalCacheFlushAt = Date.now();
          var incrementalCacheFlushTimer = null;
          var inFlightIncrementalCacheFlush = Promise.resolve();

          var clearIncrementalCacheFlushTimer = function () {
            if (incrementalCacheFlushTimer !== null) {
              clearTimeout(incrementalCacheFlushTimer);
              incrementalCacheFlushTimer = null;
            }
          };

          var flushIncrementalCacheBuffer = function () {
            clearIncrementalCacheFlushTimer();
            if (incrementalCacheBuffer.length === 0) {
              return inFlightIncrementalCacheFlush;
            }
            var toFlush = incrementalCacheBuffer;
            incrementalCacheBuffer = [];
            lastIncrementalCacheFlushAt = Date.now();
            var flushPromise = upsertCelebrationsInCache(toFlush).catch(function () {});
            inFlightIncrementalCacheFlush = inFlightIncrementalCacheFlush.then(
              function () {
                return flushPromise;
              },
              function () {
                return flushPromise;
              }
            );
            return flushPromise;
          };

          var runImportWorker = async function () {
            while (nextIdx < rows.length) {
              var rowIdx = nextIdx;
              nextIdx += 1;
              var rowInput = rows[rowIdx];
              var rowRes;
              try {
                rowRes = await api.createCelebrationEvent(rowInput, {
                  interactive: false,
                  authState: sharedAuthState,
                  settings: settings,
                  recipientProfiles: recipientProfiles,
                  referenceDate: opts.referenceDate,
                  idempotencyKey:
                    rowInput && rowInput.idempotencyKey !== undefined
                      ? rowInput.idempotencyKey
                      : undefined,
                  skipCacheUpdate: true,
                  suppressTelemetry: true,
                });
              } catch (err) {
                rowRes = {
                  ok: false,
                  error: err && err.message ? err.message : String(err),
                };
              }

              results[rowIdx] = rowRes;
              if (rowRes && rowRes.ok) {
                if (rowRes.celebration) {
                  importedCount += 1;
                  if (incrementalCacheUpdate) {
                    incrementalCacheBuffer.push(rowRes.celebration);
                    if (
                      incrementalCacheBuffer.length >= cacheFlushBatchSize ||
                      Date.now() - lastIncrementalCacheFlushAt >= cacheFlushIntervalMs
                    ) {
                      flushIncrementalCacheBuffer();
                    } else if (incrementalCacheFlushTimer === null) {
                      incrementalCacheFlushTimer = setTimeout(function () {
                        incrementalCacheFlushTimer = null;
                        flushIncrementalCacheBuffer();
                      }, cacheFlushIntervalMs);
                    }
                  }
                }
              } else {
                failedCount += 1;
              }

              if (onRowResult) {
                try {
                  await onRowResult(rowIdx, rowRes);
                } catch (_) {}
              }

              completedCount += 1;
              if (onProgress) {
                try {
                  onProgress({
                    completed: completedCount,
                    total: rows.length,
                    importedCount: importedCount,
                    failedCount: failedCount,
                    index: rowIdx,
                  });
                } catch (_) {}
              }
            }
          };

          var workers = [];
          for (var w = 0; w < workerCount; w++) {
            workers.push(runImportWorker());
          }
          try {
            await Promise.all(workers);
          } finally {
            clearIncrementalCacheFlushTimer();
            if (incrementalCacheUpdate) {
              await flushIncrementalCacheBuffer();
              await inFlightIncrementalCacheFlush;
            }
          }

          var createdCelebrations = [];
          for (var r = 0; r < results.length; r++) {
            if (results[r] && results[r].ok && results[r].celebration) {
              createdCelebrations.push(results[r].celebration);
            }
          }

          if (
            opts.skipCacheUpdate !== true &&
            !incrementalCacheUpdate &&
            createdCelebrations.length > 0
          ) {
            var existing = await getCachedCelebrationsAsync();
            var list = Array.isArray(existing) ? existing.slice() : [];
            var createdIds = {};
            for (var cIdx = 0; cIdx < createdCelebrations.length; cIdx++) {
              if (createdCelebrations[cIdx] && createdCelebrations[cIdx].id) {
                createdIds[createdCelebrations[cIdx].id] = true;
              }
            }
            list = list.filter(function (item) {
              return item && !createdIds[item.id];
            });
            for (var aIdx = 0; aIdx < createdCelebrations.length; aIdx++) {
              list.push(createdCelebrations[aIdx]);
            }
            list.sort(function (a, b) {
              return (a.daysUntil || 0) - (b.daysUntil || 0);
            });
            await api.saveCachedCelebrations(list);
          }

          return {
            ok: createdCelebrations.length > 0,
            importedCount: createdCelebrations.length,
            failedCount: failedCount,
            createdCelebrations: createdCelebrations,
            results: results,
            authState: sharedAuthState,
          };
        }
      );
    }

    /**
     * Undoes a Yearly enrichment for a single event:
     * - If a read-only companion event was created by Yearly (stored in snapshot), deletes ONLY that companion event.
     * - If a pre-enrichment snapshot exists for an editable event, restores exact original description & reminders.
     * - Otherwise falls back to stripping only Yearly's marker block via CoreEngine.revertEnrichedEventDescription.
     */
    async function undoEventEnrichment(eventItem, options) {
      var opts = options || {};
      if (!eventItem || !eventItem.id) {
        return { ok: false, error: 'Missing calendar event ID.' };
      }

      var calendarId = eventItem.calendarId || 'primary';
      var hasPreloadedSnapshot =
        Object.prototype.hasOwnProperty.call(opts, 'snapshot') && opts.snapshot !== undefined;
      var snapshot = hasPreloadedSnapshot
        ? opts.snapshot
        : await getEnrichmentSnapshot(calendarId, eventItem.id);
      var deferStorageWrite = Boolean(opts.deferStorageWrite);
      var snapshotKey = (snapshot && snapshot.key) || buildSnapshotKey(calendarId, eventItem.id);
      var companionEventId =
        (snapshot && snapshot.companionEventId) || eventItem.companionEventId || null;
      var companionCalendarId = (snapshot && snapshot.companionCalendarId) || 'primary';

      if (!companionEventId && eventItem.isReadOnly) {
        return {
          ok: false,
          error: 'This calendar event is read-only and has no Yearly companion event to undo.',
        };
      }

      var auth = await resolveCalendarAuthState(opts);
      if (!auth.ok) {
        return { ok: false, error: auth.error };
      }
      var authState = auth.authState;

      try {
        // Case A: Read-only companion copy created by Yearly -> delete ONLY the stored companionEventId
        if (companionEventId) {
          var delRes = await sendCalendarEventRequest(
            buildCalendarEventUrl(companionCalendarId, companionEventId),
            {
              method: 'DELETE',
              allowedStatuses: [404, 410],
              errorPrefix: 'Failed to delete Yearly reminder copy',
            },
            authState
          );
          if (!delRes.ok) {
            return { ok: false, error: delRes.error };
          }

          var companionCachePatch = {
            hasYearlyLinks: false,
            companionEventId: null,
          };
          if (!deferStorageWrite) {
            await removeEnrichmentSnapshot(calendarId, eventItem.id);
            await updateCachedCelebration(eventItem.id, companionCachePatch);
          }

          var companionResult = {
            ok: true,
            mode: 'companion_deleted',
            eventId: eventItem.id,
            calendarId: calendarId,
            companionEventId: companionEventId,
          };
          if (deferStorageWrite) {
            companionResult.snapshotKey = snapshotKey;
            companionResult.cachePatch = companionCachePatch;
          }
          return companionResult;
        }

        // Case B: Editable event with pre-enrichment snapshot -> restore exact description & reminders
        var patchUrl = buildCalendarEventUrl(calendarId, eventItem.id);

        if (snapshot) {
          var restoredDesc =
            typeof snapshot.originalDescription === 'string' ? snapshot.originalDescription : '';
          var restoredReminders =
            snapshot.originalReminders && typeof snapshot.originalReminders === 'object'
              ? cloneRemindersForSnapshot(snapshot.originalReminders)
              : { useDefault: true };

          var restoreRes = await sendCalendarEventRequest(
            patchUrl,
            {
              method: 'PATCH',
              body: {
                description: restoredDesc,
                reminders: restoredReminders,
              },
              errorPrefix: 'Google Calendar undo failed',
            },
            authState
          );

          if (!restoreRes.ok) {
            return { ok: false, error: restoreRes.error };
          }

          var restoredCachePatch = {
            hasYearlyLinks: false,
            description: restoredDesc,
            reminders: restoredReminders,
          };
          if (!deferStorageWrite) {
            await removeEnrichmentSnapshot(calendarId, eventItem.id);
            await updateCachedCelebration(eventItem.id, restoredCachePatch);
          }

          var restoredResult = {
            ok: true,
            mode: 'snapshot_restored',
            eventId: eventItem.id,
            calendarId: calendarId,
            description: restoredDesc,
            reminders: restoredReminders,
          };
          if (deferStorageWrite) {
            restoredResult.snapshotKey = snapshotKey;
            restoredResult.cachePatch = restoredCachePatch;
          }
          return restoredResult;
        }

        // Case C: No snapshot available -> fall back to stripping Yearly's marker block cleanly
        var core = getCoreEngine();
        var existingNotes = typeof eventItem.description === 'string' ? eventItem.description : '';
        var revertedDesc =
          core && typeof core.revertEnrichedEventDescription === 'function'
            ? core.revertEnrichedEventDescription(existingNotes, null)
            : core && typeof core.cleanExistingNotes === 'function'
              ? core.cleanExistingNotes(existingNotes)
              : existingNotes;

        var fallbackRes = await sendCalendarEventRequest(
          patchUrl,
          {
            method: 'PATCH',
            body: { description: revertedDesc },
            errorPrefix: 'Google Calendar undo failed',
          },
          authState
        );

        if (!fallbackRes.ok) {
          return { ok: false, error: fallbackRes.error };
        }

        var fallbackCachePatch = {
          hasYearlyLinks: false,
          description: revertedDesc,
        };
        if (!deferStorageWrite) {
          await updateCachedCelebration(eventItem.id, fallbackCachePatch);
        }

        var fallbackResult = {
          ok: true,
          mode: 'marker_stripped',
          eventId: eventItem.id,
          calendarId: calendarId,
          description: revertedDesc,
        };
        if (deferStorageWrite) {
          fallbackResult.snapshotKey = snapshotKey;
          fallbackResult.cachePatch = fallbackCachePatch;
        }
        return fallbackResult;
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : String(err) };
      }
    }

    /**
     * Batch-undoes all recent Yearly enrichments stored in the snapshot log.
     */
    async function undoAllRecentEdits(options) {
      var opts = options || {};
      var snapshotMap = await readEnrichmentSnapshotsMap();
      var snapshotEntries = Object.keys(snapshotMap)
        .map(function (k) {
          return { key: k, snapshot: snapshotMap[k] };
        })
        .filter(function (entry) {
          return Boolean(entry.snapshot && entry.snapshot.eventId);
        })
        .sort(function (a, b) {
          return (b.snapshot.enrichedAt || 0) - (a.snapshot.enrichedAt || 0);
        });

      if (snapshotEntries.length === 0) {
        return {
          ok: true,
          total: 0,
          undoneCount: 0,
          failedCount: 0,
          failures: [],
        };
      }

      var auth = await resolveCalendarAuthState(opts);
      if (!auth.ok) {
        return {
          ok: false,
          total: snapshotEntries.length,
          undoneCount: 0,
          failedCount: snapshotEntries.length,
          error: auth.error,
          failures: [],
        };
      }
      var authState = auth.authState;

      var undoneCount = 0;
      var failures = [];
      var succeededKeys = [];
      var cachePatchesByEventId = {};
      var hasCachePatches = false;

      try {
        var nextIdx = 0;
        var workerCount = Math.min(MAX_PATCH_CONCURRENCY, snapshotEntries.length);
        var workers = [];

        var runUndoWorker = async function () {
          while (nextIdx < snapshotEntries.length) {
            var currentIdx = nextIdx;
            nextIdx += 1;
            var entry = snapshotEntries[currentIdx];
            var snap = entry.snapshot;
            var snapCalendarId = snap.calendarId || 'primary';
            var res = await undoEventEnrichment(
              {
                id: snap.eventId,
                calendarId: snapCalendarId,
                isReadOnly: Boolean(snap.isReadOnlySource),
                companionEventId: snap.companionEventId || null,
              },
              {
                interactive: opts.interactive !== false,
                authState: authState,
                snapshot: snap,
                deferStorageWrite: true,
              }
            );
            if (res && res.ok) {
              undoneCount += 1;
              succeededKeys.push(entry.key);
              if (res.snapshotKey && res.snapshotKey !== entry.key) {
                succeededKeys.push(res.snapshotKey);
              }
              if (res.cachePatch && typeof res.cachePatch === 'object') {
                cachePatchesByEventId[snap.eventId] = Object.assign(
                  {},
                  cachePatchesByEventId[snap.eventId] || {},
                  res.cachePatch
                );
                hasCachePatches = true;
              }
            } else {
              failures.push({
                eventId: snap.eventId,
                calendarId: snapCalendarId,
                error: (res && res.error) || 'Undo failed',
              });
            }
          }
        };

        for (var w = 0; w < workerCount; w++) {
          workers.push(runUndoWorker());
        }
        await Promise.all(workers);
      } finally {
        if (succeededKeys.length > 0) {
          for (var k = 0; k < succeededKeys.length; k++) {
            delete snapshotMap[succeededKeys[k]];
          }
          await writeEnrichmentSnapshotsMap(snapshotMap);

          if (hasCachePatches) {
            var cached = await getCachedCelebrationsAsync();
            if (Array.isArray(cached) && cached.length > 0) {
              var updatedCached = cached.map(function (ev) {
                if (ev && Object.prototype.hasOwnProperty.call(cachePatchesByEventId, ev.id)) {
                  return Object.assign({}, ev, cachePatchesByEventId[ev.id]);
                }
                return ev;
              });
              await saveCachedCelebrations(updatedCached);
            }
          }
        }
      }

      return {
        ok: failures.length === 0,
        total: snapshotEntries.length,
        undoneCount: undoneCount,
        failedCount: failures.length,
        failures: failures,
      };
    }

    /**
     * Suppresses pending Google Calendar popup reminders for a handled celebration by patching
     * the event with empty reminder overrides ({ useDefault: false, overrides: [] }).
     */
    async function suppressEventReminders(eventItem, options) {
      var opts = options || {};
      if (!eventItem || !eventItem.id) {
        return { ok: false, skipped: true, reason: 'missing_event_id' };
      }
      if (eventItem.isReadOnly) {
        return { ok: false, skipped: true, reason: 'read_only' };
      }

      var auth = await resolveCalendarAuthState(opts, {
        defaultInteractive: false,
        defaultError: 'Google authorization unavailable.',
      });
      if (!auth.ok) {
        return {
          ok: false,
          skipped: true,
          reason: 'unauthorized',
          error: auth.error,
        };
      }
      var authState = auth.authState;

      try {
        var calendarId = eventItem.calendarId || 'primary';
        var suppressedReminders = { useDefault: false, overrides: [] };
        var patchRes = await sendCalendarEventRequest(
          buildCalendarEventUrl(calendarId, eventItem.id),
          {
            method: 'PATCH',
            body: { reminders: suppressedReminders },
            errorPrefix: 'Google Calendar reminder update failed',
          },
          authState
        );

        if (!patchRes.ok) {
          return { ok: false, error: patchRes.error };
        }

        await updateCachedCelebration(eventItem.id, {
          reminders: suppressedReminders,
          giftSent: true,
        });

        return {
          ok: true,
          eventId: eventItem.id,
          calendarId: calendarId,
          reminders: suppressedReminders,
        };
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : String(err) };
      }
    }

    /**
     * Restores configured Yearly popup reminders (default [7, 3]) on a Google Calendar event
     * after a user undoes a "Gift Sent" mark.
     */
    async function restoreEventReminders(eventItem, options) {
      var opts = options || {};
      if (!eventItem || !eventItem.id) {
        return { ok: false, skipped: true, reason: 'missing_event_id' };
      }
      if (eventItem.isReadOnly) {
        return { ok: false, skipped: true, reason: 'read_only' };
      }

      var settings = await getSettings();
      var mutationSettings = extractCalendarMutationSettings(settings);
      var restoreProfiles = await listRecipientProfiles();
      var activeReminders = resolveEffectiveReminderDays(
        eventItem.recipientName,
        settings,
        restoreProfiles
      );
      var isAllDay = eventItem.isAllDay !== false;
      var desiredOverrides = buildReminderOverridesForDays(activeReminders, isAllDay, {
        alertHour: mutationSettings.alertHour,
        reminderChannel: mutationSettings.reminderChannel,
        remindersMuted: mutationSettings.remindersMuted,
        startDateTime:
          eventItem && eventItem.start && eventItem.start.dateTime
            ? eventItem.start.dateTime
            : null,
      });
      if (desiredOverrides.length === 0) {
        await updateCachedCelebration(eventItem.id, { giftSent: false });
        return { ok: true, skipped: true, reason: 'reminders_disabled' };
      }

      var auth = await resolveCalendarAuthState(opts, {
        defaultInteractive: false,
        defaultError: 'Google authorization unavailable.',
      });
      if (!auth.ok) {
        return {
          ok: false,
          skipped: true,
          reason: 'unauthorized',
          error: auth.error,
        };
      }
      var authState = auth.authState;

      try {
        var calendarId = eventItem.calendarId || 'primary';
        var restoredReminders = { useDefault: false, overrides: desiredOverrides };
        var patchRes = await sendCalendarEventRequest(
          buildCalendarEventUrl(calendarId, eventItem.id),
          {
            method: 'PATCH',
            body: { reminders: restoredReminders },
            errorPrefix: 'Google Calendar reminder restore failed',
          },
          authState
        );

        if (!patchRes.ok) {
          return { ok: false, error: patchRes.error };
        }

        await updateCachedCelebration(eventItem.id, {
          reminders: restoredReminders,
          giftSent: false,
        });

        return {
          ok: true,
          eventId: eventItem.id,
          calendarId: calendarId,
          reminders: restoredReminders,
        };
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : String(err) };
      }
    }

    async function markCelebrationSent(eventItem, options) {
      var opts = options || {};
      var record = await logGiftSent({
        eventId: (eventItem && (eventItem.id || eventItem.eventId)) || '',
        calendarId: (eventItem && eventItem.calendarId) || 'primary',
        recipientName: (eventItem && eventItem.recipientName) || opts.recipientName || 'Friend',
        celebrationType:
          (eventItem && eventItem.celebrationType) || opts.celebrationType || 'birthday',
        eventDate: (eventItem && (eventItem.date || eventItem.eventDate)) || opts.eventDate || '',
        year: opts.year,
        giftName: opts.giftName || '',
        brand: opts.brand !== undefined && opts.brand !== null ? String(opts.brand).trim() : '',
        status: opts.status || 'ordered',
        trackingUrl: opts.trackingUrl,
        thankYouNote: opts.thankYouNote,
        giftCode: opts.giftCode,
        reorderUrl: opts.reorderUrl,
      });
      var suppressRes = await suppressEventReminders(eventItem, {
        interactive: opts.interactive === true,
      });
      await unsnoozeEvent(eventItem);
      return {
        ok: true,
        record: record,
        calendarSuppressed: Boolean(suppressRes && suppressRes.ok),
        suppressResult: suppressRes,
      };
    }

    async function undoCelebrationSent(eventItem, options) {
      var opts = options || {};
      var undoRes = await undoGiftSent(eventItem);
      var restoreRes = await restoreEventReminders(eventItem, {
        interactive: opts.interactive === true,
      });
      return {
        ok: true,
        removedCount: undoRes.removedCount,
        calendarRestored: Boolean(restoreRes && restoreRes.ok),
        restoreResult: restoreRes,
      };
    }

    var api = {
      DEFAULT_SETTINGS: DEFAULT_SETTINGS,
      MAX_BACKOFF_RETRIES: MAX_BACKOFF_RETRIES,
      MAX_PATCH_CONCURRENCY: MAX_PATCH_CONCURRENCY,
      IGNORED_EVENTS_KEY: IGNORED_EVENTS_KEY,
      getIgnoredEvents: getIgnoredEvents,
      ignoreEvent: ignoreEvent,
      restoreIgnoredEvent: restoreIgnoredEvent,
      isEventIgnored: isEventIgnored,
      buildIgnoredEventsIndex: buildIgnoredEventsIndex,
      isEventIgnoredInIndex: isEventIgnoredInIndex,
      filterIgnoredCelebrations: filterIgnoredCelebrations,
      GIFT_HISTORY_KEY: GIFT_HISTORY_KEY,
      RECIPIENT_PROFILES_KEY: RECIPIENT_PROFILES_KEY,
      RECIPIENT_PROFILES_SYNC_BUCKET_PREFIX: RECIPIENT_PROFILES_SYNC_BUCKET_PREFIX,
      MAX_SYNC_RECIPIENT_PROFILE_BUCKETS: MAX_SYNC_RECIPIENT_PROFILE_BUCKETS,
      MAX_SYNC_RECIPIENT_PROFILE_BUCKET_BYTES: MAX_SYNC_RECIPIENT_PROFILE_BUCKET_BYTES,
      BACKUP_SCHEMA_VERSION: BACKUP_SCHEMA_VERSION,
      MAX_RECIPIENT_GIFT_IDEAS: MAX_RECIPIENT_GIFT_IDEAS,
      MAX_GIFT_IDEA_NAME_LENGTH: MAX_GIFT_IDEA_NAME_LENGTH,
      MAX_GIFT_IDEA_NOTE_LENGTH: MAX_GIFT_IDEA_NOTE_LENGTH,
      VALID_GIFT_IDEA_STATUSES: VALID_GIFT_IDEA_STATUSES,
      VALID_TARGET_BUDGET_TIERS: VALID_TARGET_BUDGET_TIERS,
      sanitizeGiftIdea: sanitizeGiftIdea,
      sanitizeRecipientGiftIdeas: sanitizeRecipientGiftIdeas,
      sanitizeTargetBudget: sanitizeTargetBudget,
      resolveBudgetFilterFromTargetBudget: resolveBudgetFilterFromTargetBudget,
      MAX_SHIPPING_STREET_LENGTH: MAX_SHIPPING_STREET_LENGTH,
      MAX_SHIPPING_UNIT_LENGTH: MAX_SHIPPING_UNIT_LENGTH,
      MAX_SHIPPING_CITY_LENGTH: MAX_SHIPPING_CITY_LENGTH,
      MAX_SHIPPING_STATE_LENGTH: MAX_SHIPPING_STATE_LENGTH,
      MAX_SHIPPING_POSTAL_LENGTH: MAX_SHIPPING_POSTAL_LENGTH,
      MAX_RECIPIENT_PHONE_LENGTH: MAX_RECIPIENT_PHONE_LENGTH,
      sanitizeShippingAddress: sanitizeShippingAddress,
      sanitizeRecipientPhone: sanitizeRecipientPhone,
      sanitizeRecipientProfile: sanitizeRecipientProfile,
      OVERDUE_LOOKBACK_DAYS: OVERDUE_LOOKBACK_DAYS,
      SNOOZED_EVENTS_KEY: SNOOZED_EVENTS_KEY,
      SNOOZE_ALARM_PREFIX: SNOOZE_ALARM_PREFIX,
      normalizeRecipientKey: normalizeRecipientKey,
      resolveEffectiveReminderDays: resolveEffectiveReminderDays,
      buildSyncRecipientProfileBuckets: buildSyncRecipientProfileBuckets,
      getRecipientProfilesSyncStatus: getRecipientProfilesSyncStatus,
      listRecipientProfiles: listRecipientProfiles,
      getRecipientProfile: getRecipientProfile,
      saveRecipientProfile: saveRecipientProfile,
      deleteRecipientProfile: deleteRecipientProfile,
      exportFullBackupJson: exportFullBackupJson,
      escapeCsvCell: escapeCsvCell,
      exportCelebrationsCsv: exportCelebrationsCsv,
      escapeIcsText: escapeIcsText,
      foldIcsLine: foldIcsLine,
      exportCelebrationsIcs: exportCelebrationsIcs,
      parseAndValidateBackupJson: parseAndValidateBackupJson,
      restoreBackupData: restoreBackupData,
      getSnoozeEventKey: getSnoozeEventKey,
      computeSnoozeWakeTime: computeSnoozeWakeTime,
      getSnoozedEvents: getSnoozedEvents,
      isEventSnoozed: isEventSnoozed,
      snoozeEvent: snoozeEvent,
      unsnoozeEvent: unsnoozeEvent,
      clearExpiredSnoozes: clearExpiredSnoozes,
      parseLocalDateString: parseLocalDateString,
      formatLocalDateString: formatLocalDateString,
      computeDaysUntilLocalDate: computeDaysUntilLocalDate,
      getLastSyncAtAsync: getLastSyncAtAsync,
      getOAuthClientId: getOAuthClientId,
      getSettings: getSettings,
      saveSettings: saveSettings,
      clearSettings: clearSettings,
      getCelebrationHistory: getCelebrationHistory,
      getGiftSentRecord: getGiftSentRecord,
      buildGiftHistoryIndex: buildGiftHistoryIndex,
      lookupGiftSentRecordInIndex: lookupGiftSentRecordInIndex,
      matchesGiftHistoryRecord: matchesGiftHistoryRecord,
      logGiftSent: logGiftSent,
      updateGiftHistoryRecord: updateGiftHistoryRecord,
      normalizeGiftStatus: normalizeGiftStatus,
      sanitizeHttpsGiftUrl: sanitizeHttpsGiftUrl,
      sanitizeCalendarHtmlLink: sanitizeCalendarHtmlLink,
      undoGiftSent: undoGiftSent,
      suppressEventReminders: suppressEventReminders,
      restoreEventReminders: restoreEventReminders,
      markCelebrationSent: markCelebrationSent,
      undoCelebrationSent: undoCelebrationSent,
      getCachedCelebrations: getCachedCelebrations,
      getCachedCelebrationsAsync: getCachedCelebrationsAsync,
      saveCachedCelebrations: saveCachedCelebrations,
      getCachedCalendarsAsync: getCachedCalendarsAsync,
      saveCachedCalendars: saveCachedCalendars,
      getEnrichmentSnapshots: getEnrichmentSnapshots,
      getEnrichmentSnapshot: getEnrichmentSnapshot,
      saveEnrichmentSnapshot: saveEnrichmentSnapshot,
      removeEnrichmentSnapshot: removeEnrichmentSnapshot,
      getConnectedAccountEmail: getConnectedAccountEmail,
      getConnectedAccountEmailAsync: getConnectedAccountEmailAsync,
      fetchActiveAccountEmail: fetchActiveAccountEmail,
      switchGoogleAccount: switchGoogleAccount,
      disconnectGoogleAccount: disconnectGoogleAccount,
      fetchCalendarList: fetchCalendarList,
      loadCelebrations: loadCelebrations,
      getGoogleAuthToken: getGoogleAuthToken,
      fetchCalendarEventsViaOAuth: fetchCalendarEventsViaOAuth,
      buildReminderOverridesForDays: buildReminderOverridesForDays,
      mergeEventReminders: mergeEventReminders,
      enrichCalendarEvent: enrichCalendarEvent,
      removeYearlyLinksFromEvent: removeYearlyLinksFromEvent,
      createEditableReminderCopy: createEditableReminderCopy,
      validateCelebrationDate: validateCelebrationDate,
      validateOriginYear: validateOriginYear,
      resolveNextCelebrationDate: resolveNextCelebrationDate,
      buildDeterministicCalendarEventId: buildDeterministicCalendarEventId,
      upsertCelebrationInCache: upsertCelebrationInCache,
      upsertCelebrationsInCache: upsertCelebrationsInCache,
      buildCelebrationEventPayload: buildCelebrationEventPayload,
      createCelebrationEvent: createCelebrationEvent,
      createCelebrationEventsBatch: createCelebrationEventsBatch,
      resolveMasterEventId: resolveMasterEventId,
      isRecurringCelebration: isRecurringCelebration,
      buildUpdateCelebrationPayload: buildUpdateCelebrationPayload,
      getCelebrationUndoSnapshot: getCelebrationUndoSnapshot,
      updateCelebrationEvent: updateCelebrationEvent,
      resolveCelebrationEvent: resolveCelebrationEvent,
      undoCelebrationEdit: undoCelebrationEdit,
      deleteCelebrationEvent: deleteCelebrationEvent,
      restoreDeletedCelebrationEvent: restoreDeletedCelebrationEvent,
      undoEventEnrichment: undoEventEnrichment,
      undoAllRecentEdits: undoAllRecentEdits,
      mergeDomCelebrationsWithCache: mergeDomCelebrationsWithCache,
      syncAllCelebrations: syncAllCelebrations,
    };

    return api;
  }
);
