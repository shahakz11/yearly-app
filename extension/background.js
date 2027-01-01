/**
 * Yearly Extension Background Service Worker (Manifest V3)
 *
 * Runs scheduled daily background calendar syncs via chrome.alarms.
 * Silently refreshes Google OAuth tokens, scans upcoming celebrations (configurable 365-day default),
 * and updates the popup cache & toolbar badge. Read-only by default; calendar descriptions
 * and reminders are only modified when the user opts in via Settings or per-event buttons.
 * Automatically opens or focuses Google Calendar upon installation or sync.
 */
try {
  importScripts(
    'core/piiRedactor.js',
    'core/telemetry.js',
    'core/CoreEngine.js',
    'core/partnerConfig.js',
    'shared/chromeStorage.js',
    'shared/runtimeHelpers.js',
    'storage.js'
  );
} catch (_e) {
  // Module environment fallback
}

function getChromeStorage() {
  if (typeof AutoGifterChromeStorage !== 'undefined') return AutoGifterChromeStorage;
  if (typeof globalThis !== 'undefined' && globalThis.AutoGifterChromeStorage) {
    return globalThis.AutoGifterChromeStorage;
  }
  if (typeof require !== 'undefined') {
    try {
      return require('./shared/chromeStorage.js');
    } catch (_) {}
  }
  return null;
}

function formatStorageError(err, fallbackMessage) {
  if (err && typeof err.message === 'string' && err.message) {
    return err.message;
  }
  return err ? String(err) : fallbackMessage;
}

function reportBackgroundIssue(severity, message, meta, error) {
  var telemetry =
    typeof AutoGifterTelemetry !== 'undefined'
      ? AutoGifterTelemetry
      : typeof globalThis !== 'undefined' && globalThis.AutoGifterTelemetry
        ? globalThis.AutoGifterTelemetry
        : null;
  if (!telemetry) return;
  try {
    if (error && typeof telemetry.captureError === 'function') {
      telemetry.captureError('BackgroundWorker', error, meta || {}, 'extension_background');
    } else if (typeof telemetry.log === 'function') {
      telemetry.log(
        severity || 'WARN',
        'BackgroundWorker',
        message,
        meta || {},
        null,
        'extension_background'
      );
    }
  } catch (_) {}
}

var ALARM_NAME = 'yearly_periodic_sync';
var TELEMETRY_LOGS_STORAGE_KEY = 'autogifter_telemetry_logs';
var TELEMETRY_MAX_STORED_LOGS = 200;
var telemetryWriteQueue = Promise.resolve();

function waitForPartnerConfigReady() {
  var partnerConfig =
    typeof AutoGifterPartnerConfig !== 'undefined'
      ? AutoGifterPartnerConfig
      : typeof globalThis !== 'undefined' && globalThis.AutoGifterPartnerConfig
        ? globalThis.AutoGifterPartnerConfig
        : null;
  if (partnerConfig && partnerConfig.ready && typeof partnerConfig.ready.then === 'function') {
    return Promise.resolve(partnerConfig.ready).catch(function () {});
  }
  return null;
}

function redactTelemetryEntry(entry) {
  var redactor =
    typeof AutoGifterPiiRedactor !== 'undefined'
      ? AutoGifterPiiRedactor
      : typeof globalThis !== 'undefined' && globalThis.AutoGifterPiiRedactor
        ? globalThis.AutoGifterPiiRedactor
        : null;
  if (!redactor && typeof require !== 'undefined') {
    try {
      redactor = require('./core/piiRedactor.js');
    } catch (_) {}
  }
  if (redactor && typeof redactor.redactEntry === 'function') {
    return redactor.redactEntry(entry);
  }
  return entry;
}

function enqueueTelemetryWrite(operation) {
  var next = telemetryWriteQueue.then(operation, operation);
  telemetryWriteQueue = next.catch(function () {});
  return next;
}

function appendTelemetryLogs(entries) {
  var batch = Array.isArray(entries) ? entries.filter(Boolean) : [];
  if (batch.length === 0) {
    return Promise.resolve({ ok: true, count: 0 });
  }
  return enqueueTelemetryWrite(function () {
    var chromeStorage = getChromeStorage();
    if (
      !chromeStorage ||
      !chromeStorage.isAvailable('local', 'get') ||
      !chromeStorage.isAvailable('local', 'set')
    ) {
      return Promise.resolve({ ok: false, error: 'Storage unavailable' });
    }
    return chromeStorage.get('local', [TELEMETRY_LOGS_STORAGE_KEY]).then(function (getRes) {
      if (!getRes.ok) {
        return { ok: false, error: formatStorageError(getRes.error, 'Storage read error') };
      }
      var res = getRes.data;
      var existing =
        res && Array.isArray(res[TELEMETRY_LOGS_STORAGE_KEY])
          ? res[TELEMETRY_LOGS_STORAGE_KEY]
          : [];
      var redactedBatch = batch.map(redactTelemetryEntry);
      var combined = existing.concat(redactedBatch).slice(-TELEMETRY_MAX_STORED_LOGS);
      var update = {};
      update[TELEMETRY_LOGS_STORAGE_KEY] = combined;
      return chromeStorage.set('local', update).then(function (setRes) {
        if (!setRes.ok) {
          return { ok: false, error: formatStorageError(setRes.error, 'Storage write error') };
        }
        return { ok: true, count: combined.length };
      });
    });
  });
}

function clearTelemetryLogs() {
  return enqueueTelemetryWrite(function () {
    var chromeStorage = getChromeStorage();
    if (!chromeStorage || !chromeStorage.isAvailable('local', 'set')) {
      return Promise.resolve({ ok: false, error: 'Storage unavailable' });
    }
    var update = {};
    update[TELEMETRY_LOGS_STORAGE_KEY] = [];
    return chromeStorage.set('local', update).then(function (setRes) {
      if (!setRes.ok) {
        return { ok: false, error: formatStorageError(setRes.error, 'Storage clear error') };
      }
      return { ok: true };
    });
  });
}

(function registerBackgroundTelemetryWriter() {
  var telemetry =
    typeof AutoGifterTelemetry !== 'undefined'
      ? AutoGifterTelemetry
      : typeof globalThis !== 'undefined' && globalThis.AutoGifterTelemetry
        ? globalThis.AutoGifterTelemetry
        : null;
  if (telemetry && typeof telemetry.setStorageWriter === 'function') {
    telemetry.setStorageWriter({
      appendLogs: appendTelemetryLogs,
      clearLogs: clearTelemetryLogs,
    });
  }
})();
var SYNC_LOCK_KEY = 'yearly_sync_lock';
var SYNC_STATUS_KEY = 'yearly_sync_status';
var BULK_IMPORT_JOB_KEY = 'yearly_bulk_import_job';
var BULK_IMPORT_LOCK_KEY = 'yearly_bulk_import_lock';
var OAUTH_CONSENTED_KEY = 'yearly_oauth_consented';
var SYNC_LOCK_STALE_MS = 30 * 1000;
var SYNC_LOCK_HEARTBEAT_INTERVAL_MS = 5 * 1000;
var BULK_IMPORT_LOCK_STALE_MS = 30 * 1000;
var BULK_IMPORT_LOCK_HEARTBEAT_INTERVAL_MS = 5 * 1000;
var BULK_IMPORT_CHECKPOINT_BATCH_SIZE = 15;
var BULK_IMPORT_CHECKPOINT_INTERVAL_MS = 750;
var LAST_SYNC_AT_KEY = 'autogifter_last_sync_at';
var CACHED_CELEBRATIONS_KEY = 'autogifter_cached_celebrations';
var GIFT_HISTORY_KEY = 'autogifter_gift_history';
var IGNORED_EVENTS_KEY = 'autogifter_ignored_events';
var SNOOZED_EVENTS_KEY = 'autogifter_snoozed_events';
var SNOOZE_ALARM_PREFIX = 'yearly_snooze_wake_';
var DIGEST_ALARM_NAME = 'yearly_celebration_digest';
var QUIET_HOURS_WAKE_ALARM_NAME = 'yearly_quiet_hours_wake';
var NOTIFICATION_DEDUP_KEY = 'yearly_sent_notifications';
var DEFERRED_ALERTS_KEY = 'yearly_deferred_desktop_alerts';
var NOTIFICATION_META_KEY = 'yearly_active_notification_meta';
var NOTIFICATION_ID_PREFIX = 'yearly_alert_';
var NOTIFICATION_DEDUP_TTL_MS = 7 * 24 * 60 * 60 * 1000;
var MAX_NOTIFICATION_META_ENTRIES = 50;
var OVERDUE_LOOKBACK_DAYS = 7;
var SETTINGS_KEY = 'autogifter_settings';
var SYNC_COOLDOWN_MS = 15 * 60 * 1000;
var SYNC_PROGRESS_BROADCAST_INTERVAL_MS = 100;
var localSyncLockHeld = false;
var activeSyncLockId = null;
var lastSyncLockHeartbeatAt = 0;
var inFlightSyncPromise = null;
var inFlightSyncInteractive = false;
var lastBroadcastStage = null;
var lastBroadcastSentAt = 0;
var pendingProgressBroadcast = null;
var pendingProgressTimer = null;
var startupRecoveryPromise = null;
var localBulkImportLockHeld = false;
var activeBulkImportLockId = null;
var lastBulkImportLockHeartbeatAt = 0;
var inFlightBulkImportPromise = null;
var bulkImportJobWriteQueue = Promise.resolve();
var bulkImportStartupRecoveryPromise = null;

function getLastSyncAt() {
  var chromeStorage = getChromeStorage();
  if (!chromeStorage || !chromeStorage.isAvailable('local', 'get')) {
    return Promise.resolve(null);
  }

  return chromeStorage.get('local', [LAST_SYNC_AT_KEY]).then(function (getRes) {
    if (!getRes.ok) {
      return null;
    }
    var ts = getRes.data && getRes.data[LAST_SYNC_AT_KEY];
    return typeof ts === 'number' && isFinite(ts) ? ts : null;
  });
}

function getCachedCelebrationsFromLocal(storage) {
  var chromeStorage = getChromeStorage();
  if (chromeStorage && chromeStorage.isAvailable('local', 'get')) {
    return chromeStorage.get('local', [CACHED_CELEBRATIONS_KEY]).then(function (getRes) {
      if (!getRes.ok) {
        return [];
      }
      var cached = getRes.data && getRes.data[CACHED_CELEBRATIONS_KEY];
      if (Array.isArray(cached)) {
        return cached;
      }
      if (storage && typeof storage.getCachedCelebrationsAsync === 'function') {
        return storage.getCachedCelebrationsAsync().then(
          function (list) {
            return Array.isArray(list) ? list : [];
          },
          function () {
            return [];
          }
        );
      }
      return [];
    });
  }
  if (storage && typeof storage.getCachedCelebrationsAsync === 'function') {
    return storage.getCachedCelebrationsAsync().then(
      function (list) {
        return Array.isArray(list) ? list : [];
      },
      function () {
        return [];
      }
    );
  }
  return Promise.resolve([]);
}

function resolveBackgroundStorage(override) {
  if (override) return override;
  if (typeof AutoGifterStorage !== 'undefined' && AutoGifterStorage) return AutoGifterStorage;
  if (typeof require !== 'undefined') {
    try {
      return require('./storage.js');
    } catch (_) {}
  }
  return null;
}

function isEventSentForBadge(ev, giftHistory, storage, giftHistoryIndex) {
  if (!ev) return false;
  if (ev.giftSent === true) return true;
  if (giftHistoryIndex && storage && typeof storage.lookupGiftSentRecordInIndex === 'function') {
    return Boolean(storage.lookupGiftSentRecordInIndex(giftHistoryIndex, ev));
  }
  if (!Array.isArray(giftHistory) || giftHistory.length === 0) return false;
  if (storage && typeof storage.getGiftSentRecord === 'function') {
    return Boolean(storage.getGiftSentRecord(ev, giftHistory));
  }
  var evId = String(ev.id || ev.eventId || '').trim();
  var evYear = ev.date ? parseInt(String(ev.date).slice(0, 4), 10) : new Date().getFullYear();
  return giftHistory.some(function (rec) {
    if (!rec || rec.status === 'undone') return false;
    var recYear =
      typeof rec.year === 'number'
        ? rec.year
        : rec.eventDate
          ? parseInt(String(rec.eventDate).slice(0, 4), 10)
          : evYear;
    if (recYear !== evYear) return false;
    return Boolean(evId && rec.eventId && String(rec.eventId).trim() === evId);
  });
}

function isEventDismissedForBadge(ev, ignoredEvents, storage, ignoredEventsIndex) {
  if (!ev) return false;
  if (ev.dismissed === true || ev.ignored === true) return true;
  if (ignoredEventsIndex && storage && typeof storage.isEventIgnoredInIndex === 'function') {
    return Boolean(
      storage.isEventIgnoredInIndex(
        ignoredEventsIndex,
        ev.id,
        ev.rawTitle || ev.title || ev.summary || ''
      )
    );
  }
  if (!Array.isArray(ignoredEvents) || ignoredEvents.length === 0) return false;
  if (storage && typeof storage.isEventIgnored === 'function') {
    return Boolean(storage.isEventIgnored(ev, ignoredEvents));
  }
  var evId = String(ev.id || '').trim();
  var normTitle = String(ev.rawTitle || ev.title || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  return ignoredEvents.some(function (entry) {
    if (!entry) return false;
    if (evId && entry.id && String(entry.id).trim() === evId) return true;
    var entryTitle = String(entry.normalizedTitle || entry.title || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
    return Boolean(normTitle && entryTitle && entryTitle === normTitle);
  });
}

function isEventSnoozedForBadge(ev, snoozedEvents, storage, nowMs) {
  if (!ev || !snoozedEvents || typeof snoozedEvents !== 'object') return false;
  var ts = typeof nowMs === 'number' && isFinite(nowMs) ? nowMs : Date.now();
  if (storage && typeof storage.isEventSnoozed === 'function') {
    return Boolean(storage.isEventSnoozed(ev, snoozedEvents, ts));
  }
  var evId = String(ev.id || ev.eventId || '').trim();
  var calId = String(ev.calendarId || '').trim();
  var compositeKey = calId && evId ? calId + '::' + evId : '';
  var record =
    (compositeKey && snoozedEvents[compositeKey]) || (evId && snoozedEvents[evId]) || null;
  if (record && typeof record.wakeAt === 'number') {
    return record.wakeAt > ts;
  }
  return false;
}

function getSnoozedEventsFromLocal(storage) {
  if (storage && typeof storage.getSnoozedEvents === 'function') {
    try {
      return Promise.resolve(storage.getSnoozedEvents()).catch(function () {
        return {};
      });
    } catch (_) {}
  }
  var chromeStorage = getChromeStorage();
  if (chromeStorage && chromeStorage.isAvailable('local', 'get')) {
    return chromeStorage.get('local', [SNOOZED_EVENTS_KEY]).then(function (getRes) {
      if (!getRes.ok) {
        return {};
      }
      var raw = getRes.data && getRes.data[SNOOZED_EVENTS_KEY];
      return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    });
  }
  return Promise.resolve({});
}

var badgeUpdateSequence = 0;
var inFlightBadgeRecalcPromise = null;
var badgeRecalcDirty = false;
var pendingBadgeRecalcStorageOverride = undefined;
var pendingBadgeRecalcOptions = undefined;
var badgeRecalcTrailingPromise = null;
var badgeRecalcTrailingResolve = null;
var badgeRecalcMicrotaskScheduled = false;
var badgeRecalcCoalescePromise = null;
var badgeRecalcCoalesceResolve = null;

function updateToolbarBadge(events, settings, options) {
  var opts = options || {};
  var hasSequenceToken = typeof opts.sequenceToken === 'number' && isFinite(opts.sequenceToken);
  if (hasSequenceToken) {
    if (opts.sequenceToken < badgeUpdateSequence) {
      return;
    }
    if (opts.sequenceToken > badgeUpdateSequence) {
      badgeUpdateSequence = opts.sequenceToken;
    }
  } else {
    badgeUpdateSequence += 1;
  }
  if (typeof chrome === 'undefined' || !chrome.action || !chrome.action.setBadgeText) {
    return;
  }
  if (settings && (settings.showBadge === false || settings.remindersMuted === true)) {
    chrome.action.setBadgeText({ text: '' });
    return;
  }
  var giftHistory = Array.isArray(opts.giftHistory) ? opts.giftHistory : null;
  var ignoredEvents = Array.isArray(opts.ignoredEvents) ? opts.ignoredEvents : null;
  var snoozedEvents =
    opts.snoozedEvents && typeof opts.snoozedEvents === 'object' ? opts.snoozedEvents : null;
  var nowMs = typeof opts.now === 'number' && isFinite(opts.now) ? opts.now : Date.now();
  var storage = opts.storage || resolveBackgroundStorage();
  var list = Array.isArray(events) ? events : [];
  var giftHistoryIndex =
    giftHistory &&
    giftHistory.length > 0 &&
    storage &&
    typeof storage.buildGiftHistoryIndex === 'function' &&
    typeof storage.lookupGiftSentRecordInIndex === 'function'
      ? storage.buildGiftHistoryIndex(giftHistory)
      : null;
  var ignoredEventsIndex =
    ignoredEvents &&
    ignoredEvents.length > 0 &&
    storage &&
    typeof storage.buildIgnoredEventsIndex === 'function' &&
    typeof storage.isEventIgnoredInIndex === 'function'
      ? storage.buildIgnoredEventsIndex(ignoredEvents)
      : null;
  var upcomingCount = list.filter(function (e) {
    return (
      e &&
      typeof e.daysUntil === 'number' &&
      e.daysUntil >= -OVERDUE_LOOKBACK_DAYS &&
      e.daysUntil <= 7 &&
      !isEventSentForBadge(e, giftHistory, storage, giftHistoryIndex) &&
      !isEventDismissedForBadge(e, ignoredEvents, storage, ignoredEventsIndex) &&
      !isEventSnoozedForBadge(e, snoozedEvents, storage, nowMs)
    );
  }).length;

  chrome.action.setBadgeText({ text: upcomingCount > 0 ? String(upcomingCount) : '' });
  if (chrome.action.setBadgeBackgroundColor) {
    chrome.action.setBadgeBackgroundColor({ color: '#e11d48' });
  }
}

async function runBackgroundStorageTask(phase, operation, fallbackValue, fn) {
  try {
    return await fn();
  } catch (err) {
    reportBackgroundIssue(
      'ERROR',
      operation + ' failed in ' + phase,
      { phase: phase, operation: operation },
      err instanceof Error ? err : new Error(formatStorageError(err, operation + ' failed'))
    );
    if (typeof fallbackValue === 'function') {
      try {
        return await fallbackValue(err);
      } catch (fallbackErr) {
        reportBackgroundIssue(
          'ERROR',
          operation + ' fallback failed in ' + phase,
          { phase: phase, operation: operation + '_fallback' },
          fallbackErr instanceof Error
            ? fallbackErr
            : new Error(formatStorageError(fallbackErr, operation + ' fallback failed'))
        );
        return {};
      }
    }
    return fallbackValue;
  }
}

function isValidSnoozedEventsMap(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

async function executeToolbarBadgeRecalculation(storageOverride, options) {
  var runToken = ++badgeUpdateSequence;
  var storage = resolveBackgroundStorage(storageOverride);
  var opts = options && typeof options === 'object' ? options : {};
  var settings = null;
  if (storage && typeof storage.getSettings === 'function') {
    settings = await runBackgroundStorageTask(
      'recalculateToolbarBadge',
      'getSettings',
      null,
      function () {
        return storage.getSettings();
      }
    );
  }

  if (runToken < badgeUpdateSequence) {
    return;
  }

  if (settings && (settings.showBadge === false || settings.remindersMuted === true)) {
    updateToolbarBadge([], settings, {
      storage: storage,
      sequenceToken: runToken,
    });
    return;
  }

  var eventsPromise = Promise.resolve(getCachedCelebrationsFromLocal(storage)).catch(function () {
    return [];
  });
  var giftHistoryPromise =
    storage && typeof storage.getCelebrationHistory === 'function'
      ? runBackgroundStorageTask(
          'recalculateToolbarBadge',
          'getCelebrationHistory',
          [],
          function () {
            return storage.getCelebrationHistory();
          }
        )
      : Promise.resolve([]);
  var ignoredEventsPromise =
    storage && typeof storage.getIgnoredEvents === 'function'
      ? runBackgroundStorageTask('recalculateToolbarBadge', 'getIgnoredEvents', [], function () {
          return storage.getIgnoredEvents();
        })
      : Promise.resolve([]);
  var snoozedEventsPromise;
  if (isValidSnoozedEventsMap(opts.snoozedEvents)) {
    snoozedEventsPromise = Promise.resolve(opts.snoozedEvents);
  } else if (storage && typeof storage.clearExpiredSnoozes === 'function') {
    snoozedEventsPromise = runBackgroundStorageTask(
      'recalculateToolbarBadge',
      'clearExpiredSnoozes',
      function () {
        return getSnoozedEventsFromLocal(storage);
      },
      async function () {
        var pruned = await storage.clearExpiredSnoozes(Date.now());
        if (pruned && isValidSnoozedEventsMap(pruned.remaining)) {
          return pruned.remaining;
        }
        return getSnoozedEventsFromLocal(storage);
      }
    );
  } else {
    snoozedEventsPromise = getSnoozedEventsFromLocal(storage);
  }

  var results = await Promise.all([
    eventsPromise,
    giftHistoryPromise,
    ignoredEventsPromise,
    snoozedEventsPromise,
  ]);

  if (runToken < badgeUpdateSequence) {
    return;
  }

  updateToolbarBadge(results[0], settings, {
    giftHistory: results[1],
    ignoredEvents: results[2],
    snoozedEvents: results[3],
    storage: storage,
    sequenceToken: runToken,
  });
}

function resolvePendingBadgeCoalesce(targetPromise) {
  badgeRecalcMicrotaskScheduled = false;
  var resolveFn = badgeRecalcCoalesceResolve;
  badgeRecalcCoalescePromise = null;
  badgeRecalcCoalesceResolve = null;
  if (resolveFn) {
    Promise.resolve(targetPromise).then(
      function () {
        resolveFn();
      },
      function () {
        resolveFn();
      }
    );
  }
}

function startSingleFlightBadgeRecalc(storageOverride, options) {
  if (inFlightBadgeRecalcPromise) {
    badgeRecalcDirty = true;
    if (storageOverride !== undefined) {
      pendingBadgeRecalcStorageOverride = storageOverride;
    }
    pendingBadgeRecalcOptions = options !== undefined ? options : undefined;
    if (!badgeRecalcTrailingPromise) {
      badgeRecalcTrailingPromise = new Promise(function (resolve) {
        badgeRecalcTrailingResolve = resolve;
      });
    }
    return badgeRecalcTrailingPromise;
  }

  var runPromise = (async function () {
    var currentOverride = storageOverride;
    var currentOptions = options;
    var activeTrailingResolve = null;
    try {
      while (true) {
        try {
          await executeToolbarBadgeRecalculation(currentOverride, currentOptions);
        } catch (err) {
          reportBackgroundIssue(
            'ERROR',
            'recalculateToolbarBadge failed unexpectedly',
            { phase: 'recalculateToolbarBadge', operation: 'execute' },
            err instanceof Error
              ? err
              : new Error(formatStorageError(err, 'Badge recalculation failed'))
          );
        }
        if (activeTrailingResolve) {
          activeTrailingResolve();
          activeTrailingResolve = null;
        }
        if (!badgeRecalcDirty) {
          break;
        }
        badgeRecalcDirty = false;
        currentOverride = pendingBadgeRecalcStorageOverride;
        pendingBadgeRecalcStorageOverride = undefined;
        currentOptions = pendingBadgeRecalcOptions;
        pendingBadgeRecalcOptions = undefined;
        activeTrailingResolve = badgeRecalcTrailingResolve;
        badgeRecalcTrailingPromise = null;
        badgeRecalcTrailingResolve = null;
      }
    } finally {
      if (inFlightBadgeRecalcPromise === runPromise) {
        inFlightBadgeRecalcPromise = null;
      }
      if (activeTrailingResolve) {
        activeTrailingResolve();
      }
    }
  })();

  inFlightBadgeRecalcPromise = runPromise;
  return runPromise;
}

function scheduleToolbarBadgeRecalculation(storageOverride) {
  if (storageOverride !== undefined) {
    pendingBadgeRecalcStorageOverride = storageOverride;
  }
  pendingBadgeRecalcOptions = undefined;
  if (inFlightBadgeRecalcPromise) {
    return startSingleFlightBadgeRecalc(storageOverride);
  }
  if (!badgeRecalcCoalescePromise) {
    badgeRecalcCoalescePromise = new Promise(function (resolve) {
      badgeRecalcCoalesceResolve = resolve;
    });
  }
  if (!badgeRecalcMicrotaskScheduled) {
    badgeRecalcMicrotaskScheduled = true;
    Promise.resolve().then(function () {
      if (!badgeRecalcMicrotaskScheduled) {
        return;
      }
      badgeRecalcMicrotaskScheduled = false;
      var overrideToUse = pendingBadgeRecalcStorageOverride;
      pendingBadgeRecalcStorageOverride = undefined;
      var optionsToUse = pendingBadgeRecalcOptions;
      pendingBadgeRecalcOptions = undefined;
      var runPromise = startSingleFlightBadgeRecalc(overrideToUse, optionsToUse);
      resolvePendingBadgeCoalesce(runPromise);
    });
  }
  return badgeRecalcCoalescePromise;
}

function recalculateToolbarBadge(storageOverride, options) {
  if (badgeRecalcMicrotaskScheduled) {
    var overrideToUse =
      storageOverride !== undefined ? storageOverride : pendingBadgeRecalcStorageOverride;
    pendingBadgeRecalcStorageOverride = undefined;
    pendingBadgeRecalcOptions = undefined;
    var runPromise = startSingleFlightBadgeRecalc(overrideToUse, options);
    resolvePendingBadgeCoalesce(runPromise);
    return runPromise;
  }
  return startSingleFlightBadgeRecalc(storageOverride, options);
}

function resolveNowMs(nowMs) {
  return typeof nowMs === 'number' && isFinite(nowMs) ? nowMs : Date.now();
}

function getLocalDateKey(nowMs) {
  var d = new Date(resolveNowMs(nowMs));
  var m = d.getMonth() + 1;
  var day = d.getDate();
  return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
}

function normalizeHourValue(value, fallbackHour) {
  var num = Number(value);
  if (value !== null && value !== undefined && value !== '' && isFinite(num)) {
    var rounded = Math.round(num);
    if (rounded >= 0 && rounded <= 23) return rounded;
  }
  return fallbackHour;
}

function isWithinQuietHours(settings, nowDate) {
  if (!settings || settings.quietHoursEnabled !== true) return false;
  var ref = nowDate instanceof Date ? nowDate : new Date();
  var start = normalizeHourValue(settings.quietHoursStart, 22);
  var end = normalizeHourValue(settings.quietHoursEnd, 8);
  if (start === end) return false;
  var hour = ref.getHours();
  return start > end ? hour >= start || hour < end : hour >= start && hour < end;
}

function computeQuietHoursEndTimestamp(settings, nowDate) {
  var ref = nowDate instanceof Date ? nowDate : new Date();
  var end = normalizeHourValue(settings && settings.quietHoursEnd, 8);
  var candidate = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), end, 0, 0, 0);
  if (candidate.getTime() <= ref.getTime()) {
    candidate.setDate(candidate.getDate() + 1);
  }
  return candidate.getTime();
}

function computeNextDigestTimestamp(cadence, digestHour, nowDate) {
  if (cadence !== 'daily' && cadence !== 'weekly') return null;
  var ref = nowDate instanceof Date ? nowDate : new Date();
  var hour = normalizeHourValue(digestHour, 9);
  var candidate = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), hour, 0, 0, 0);
  if (cadence === 'daily') {
    if (candidate.getTime() <= ref.getTime()) {
      candidate.setDate(candidate.getDate() + 1);
    }
    return candidate.getTime();
  }
  var daysUntilMonday = (1 - candidate.getDay() + 7) % 7;
  candidate.setDate(candidate.getDate() + daysUntilMonday);
  if (candidate.getTime() <= ref.getTime()) {
    candidate.setDate(candidate.getDate() + 7);
  }
  return candidate.getTime();
}

function hasNotificationsPermission() {
  if (typeof chrome !== 'undefined' && chrome.permissions && chrome.permissions.contains) {
    return new Promise(function (resolve) {
      chrome.permissions.contains({ permissions: ['notifications'] }, function (granted) {
        resolve(Boolean(!(chrome.runtime && chrome.runtime.lastError) && granted));
      });
    });
  }
  return Promise.resolve(
    Boolean(typeof chrome !== 'undefined' && chrome.notifications && chrome.notifications.create)
  );
}

function readLocalStorageValue(key, fallbackVal) {
  var chromeStorage = getChromeStorage();
  if (!chromeStorage || !chromeStorage.isAvailable('local', 'get')) {
    return Promise.resolve(fallbackVal);
  }
  return chromeStorage.get('local', [key]).then(function (getRes) {
    return getRes.ok && getRes.data && getRes.data[key] !== undefined
      ? getRes.data[key]
      : fallbackVal;
  });
}

function writeLocalStorageValue(key, value) {
  var chromeStorage = getChromeStorage();
  if (!chromeStorage || !chromeStorage.isAvailable('local', 'set')) {
    return Promise.resolve(false);
  }
  var payload = {};
  payload[key] = value;
  return chromeStorage.set('local', payload).then(function (setRes) {
    return Boolean(setRes && setRes.ok);
  });
}

async function hasNotificationBeenSent(dedupKey, nowMs) {
  if (!dedupKey) return false;
  var ts = resolveNowMs(nowMs);
  var map = await readLocalStorageValue(NOTIFICATION_DEDUP_KEY, {});
  var sentAt = map && map[dedupKey];
  return typeof sentAt === 'number' && ts - sentAt < NOTIFICATION_DEDUP_TTL_MS;
}

async function markNotificationSent(dedupKey, nowMs) {
  if (!dedupKey) return;
  var ts = resolveNowMs(nowMs);
  var raw = await readLocalStorageValue(NOTIFICATION_DEDUP_KEY, {});
  var map = Object.assign({}, raw);
  Object.keys(map).forEach(function (k) {
    if (typeof map[k] !== 'number' || ts - map[k] >= NOTIFICATION_DEDUP_TTL_MS) {
      delete map[k];
    }
  });
  map[dedupKey] = ts;
  await writeLocalStorageValue(NOTIFICATION_DEDUP_KEY, map);
}

async function saveNotificationMeta(notificationId, meta) {
  var raw = await readLocalStorageValue(NOTIFICATION_META_KEY, {});
  var map = Object.assign({}, raw);
  map[notificationId] = Object.assign({ createdAt: Date.now() }, meta);
  var keys = Object.keys(map);
  if (keys.length > MAX_NOTIFICATION_META_ENTRIES) {
    keys
      .sort(function (a, b) {
        return map[a].createdAt - map[b].createdAt;
      })
      .slice(0, keys.length - MAX_NOTIFICATION_META_ENTRIES)
      .forEach(function (k) {
        delete map[k];
      });
  }
  await writeLocalStorageValue(NOTIFICATION_META_KEY, map);
}

async function getNotificationMeta(notificationId) {
  var raw = await readLocalStorageValue(NOTIFICATION_META_KEY, {});
  return (raw && raw[notificationId]) || null;
}

async function removeNotificationMeta(notificationId) {
  var raw = await readLocalStorageValue(NOTIFICATION_META_KEY, {});
  if (!raw || !Object.prototype.hasOwnProperty.call(raw, notificationId)) return;
  var map = Object.assign({}, raw);
  delete map[notificationId];
  await writeLocalStorageValue(NOTIFICATION_META_KEY, map);
}

function getNotificationIconUrl() {
  return typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL
    ? chrome.runtime.getURL('icons/icon128.png')
    : 'icons/icon128.png';
}

function formatCelebrationTitleSafe(ev) {
  if (!ev) return 'Upcoming celebration';
  var title = String(ev.title || ev.rawTitle || '').trim();
  if (title) return title;
  var name = String(ev.recipientName || '').trim();
  var type = String(ev.celebrationType || '').trim();
  if (name && type) {
    return name + "'s " + type.charAt(0).toUpperCase() + type.slice(1);
  }
  return name || 'Upcoming celebration';
}

function formatDaysRemainingLabel(daysUntil) {
  var rounded = Math.round(daysUntil);
  if (rounded === 0) return 'today';
  if (rounded === 1) return 'tomorrow';
  if (rounded > 1) return 'in ' + rounded + ' days';
  if (rounded === -1) return 'yesterday';
  return Math.abs(rounded) + ' days ago';
}

function buildSnoozeWakeNotification(eventItem) {
  var safeTitle = formatCelebrationTitleSafe(eventItem);
  var hasDays =
    eventItem && typeof eventItem.daysUntil === 'number' && isFinite(eventItem.daysUntil);
  var message = hasDays
    ? 'Coming up ' +
      formatDaysRemainingLabel(eventItem.daysUntil) +
      ' — ready to act on this celebration?'
    : 'Your snoozed celebration reminder is ready.';
  return {
    type: 'basic',
    iconUrl: getNotificationIconUrl(),
    title: 'Reminder: ' + safeTitle,
    message: message,
    buttons: [{ title: 'Open Yearly' }, { title: 'Snooze 1 day' }],
    priority: 1,
  };
}

function filterUpcomingCelebrationsForDigest(events, options) {
  var opts = options || {};
  var nowMs = resolveNowMs(opts.now);
  var storage = opts.storage || resolveBackgroundStorage();
  var giftHistory = Array.isArray(opts.giftHistory) ? opts.giftHistory : [];
  var ignoredEvents = Array.isArray(opts.ignoredEvents) ? opts.ignoredEvents : [];
  var giftHistoryIndex =
    giftHistory.length > 0 &&
    storage &&
    typeof storage.buildGiftHistoryIndex === 'function' &&
    typeof storage.lookupGiftSentRecordInIndex === 'function'
      ? storage.buildGiftHistoryIndex(giftHistory)
      : null;
  var ignoredEventsIndex =
    ignoredEvents.length > 0 &&
    storage &&
    typeof storage.buildIgnoredEventsIndex === 'function' &&
    typeof storage.isEventIgnoredInIndex === 'function'
      ? storage.buildIgnoredEventsIndex(ignoredEvents)
      : null;
  return (Array.isArray(events) ? events : [])
    .filter(function (e) {
      return (
        e &&
        typeof e.daysUntil === 'number' &&
        e.daysUntil >= 0 &&
        e.daysUntil <= 7 &&
        !isEventSentForBadge(e, giftHistory, storage, giftHistoryIndex) &&
        !isEventDismissedForBadge(e, ignoredEvents, storage, ignoredEventsIndex) &&
        !isEventSnoozedForBadge(e, opts.snoozedEvents || {}, storage, nowMs)
      );
    })
    .sort(function (a, b) {
      return a.daysUntil - b.daysUntil;
    });
}

function buildDigestNotification(upcomingEvents, cadence) {
  if (!Array.isArray(upcomingEvents) || upcomingEvents.length === 0) {
    return null;
  }
  var count = upcomingEvents.length;
  var label = cadence === 'weekly' ? 'Weekly Digest' : 'Daily Digest';
  var title = 'Yearly ' + label + ': ' + count + ' upcoming celebration' + (count === 1 ? '' : 's');
  var parts = upcomingEvents.slice(0, 3).map(function (ev) {
    return formatCelebrationTitleSafe(ev) + ' (' + formatDaysRemainingLabel(ev.daysUntil) + ')';
  });
  var message = parts.join(', ') + (count > 3 ? ' (+' + (count - 3) + ' more)' : '');
  return {
    type: 'basic',
    iconUrl: getNotificationIconUrl(),
    title: title,
    message: message,
    buttons: [{ title: 'Open Yearly' }],
    priority: 1,
  };
}

function createChromeNotification(notificationId, options) {
  if (typeof chrome === 'undefined' || !chrome.notifications || !chrome.notifications.create) {
    return Promise.resolve({ ok: false, error: 'Notifications API unavailable.' });
  }
  return new Promise(function (resolve) {
    chrome.notifications.create(notificationId, options, function (createdId) {
      if (chrome.runtime && chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve({ ok: true, notificationId: createdId || notificationId });
    });
  });
}

async function queueDeferredAlert(alertPayload, settings, nowMs) {
  var ts = resolveNowMs(nowMs);
  var raw = await readLocalStorageValue(DEFERRED_ALERTS_KEY, []);
  var queue = Array.isArray(raw) ? raw.slice() : [];
  var exists = queue.some(function (item) {
    return item && alertPayload.dedupKey && item.dedupKey === alertPayload.dedupKey;
  });
  if (!exists) {
    queue.push(Object.assign({ queuedAt: ts }, alertPayload));
    await writeLocalStorageValue(DEFERRED_ALERTS_KEY, queue);
  }
  var wakeAt = computeQuietHoursEndTimestamp(settings, new Date(ts));
  if (typeof chrome !== 'undefined' && chrome.alarms && chrome.alarms.create) {
    chrome.alarms.create(QUIET_HOURS_WAKE_ALARM_NAME, { when: wakeAt });
  }
  return { ok: true, deferred: true, wakeAt: wakeAt };
}

async function dispatchDesktopNotification(alertPayload, options) {
  var opts = options || {};
  var nowMs = resolveNowMs(opts.now);
  var storage = resolveBackgroundStorage(opts.storage);
  var settings =
    opts.settings ||
    (storage && typeof storage.getSettings === 'function' ? await storage.getSettings() : null);

  if (
    !opts.isTest &&
    (!settings || settings.remindersMuted === true || settings.desktopNotificationsEnabled !== true)
  ) {
    return { ok: false, skipped: true, reason: 'desktop_alerts_disabled' };
  }

  if (!(await hasNotificationsPermission())) {
    return { ok: false, skipped: true, reason: 'permission_denied' };
  }

  var dedupKey = alertPayload.dedupKey ? String(alertPayload.dedupKey) : '';
  if (!opts.isTest && dedupKey && (await hasNotificationBeenSent(dedupKey, nowMs))) {
    return { ok: true, skipped: true, reason: 'duplicate' };
  }

  if (!opts.isTest && isWithinQuietHours(settings, new Date(nowMs))) {
    return queueDeferredAlert(alertPayload, settings, nowMs);
  }

  var notificationId =
    alertPayload.notificationId ||
    NOTIFICATION_ID_PREFIX +
      alertPayload.type +
      '_' +
      nowMs +
      '_' +
      Math.random().toString(36).slice(2, 7);
  var createRes = await createChromeNotification(notificationId, alertPayload.notificationOptions);
  if (!createRes.ok) return createRes;

  if (alertPayload.meta) {
    await saveNotificationMeta(createRes.notificationId, alertPayload.meta);
  }
  if (!opts.isTest && dedupKey) {
    await markNotificationSent(dedupKey, nowMs);
  }
  return { ok: true, notificationId: createRes.notificationId };
}

async function flushDeferredAlerts(storageOverride, nowMs) {
  var ts = resolveNowMs(nowMs);
  var storage = resolveBackgroundStorage(storageOverride);
  var settings =
    storage && typeof storage.getSettings === 'function' ? await storage.getSettings() : null;
  var queue = await readLocalStorageValue(DEFERRED_ALERTS_KEY, []);
  if (!Array.isArray(queue) || queue.length === 0) {
    return { ok: true, flushed: 0 };
  }
  if (
    !settings ||
    settings.remindersMuted === true ||
    settings.desktopNotificationsEnabled !== true
  ) {
    await writeLocalStorageValue(DEFERRED_ALERTS_KEY, []);
    return { ok: true, flushed: 0, skipped: true, reason: 'desktop_alerts_disabled' };
  }
  if (isWithinQuietHours(settings, new Date(ts))) {
    var wakeAt = computeQuietHoursEndTimestamp(settings, new Date(ts));
    if (typeof chrome !== 'undefined' && chrome.alarms && chrome.alarms.create) {
      chrome.alarms.create(QUIET_HOURS_WAKE_ALARM_NAME, { when: wakeAt });
    }
    return { ok: true, flushed: 0, deferred: true, wakeAt: wakeAt };
  }

  await writeLocalStorageValue(DEFERRED_ALERTS_KEY, []);
  var flushed = 0;
  for (var i = 0; i < queue.length; i++) {
    var res = await dispatchDesktopNotification(queue[i], {
      storage: storage,
      settings: settings,
      now: ts,
    });
    if (res.ok && !res.skipped && !res.deferred) {
      flushed++;
    }
  }
  return { ok: true, flushed: flushed };
}

async function syncDigestAlarm(storageOverride, settingsOverride, nowMs) {
  var ts = resolveNowMs(nowMs);
  var storage = resolveBackgroundStorage(storageOverride);
  var settings =
    settingsOverride ||
    (storage && typeof storage.getSettings === 'function' ? await storage.getSettings() : null);

  var shouldSchedule = Boolean(
    settings &&
    settings.remindersMuted !== true &&
    settings.desktopNotificationsEnabled === true &&
    (settings.digestCadence === 'daily' || settings.digestCadence === 'weekly')
  );

  if (!shouldSchedule) {
    if (typeof chrome !== 'undefined' && chrome.alarms && chrome.alarms.clear) {
      chrome.alarms.clear(DIGEST_ALARM_NAME);
    }
    return { ok: true, scheduled: false };
  }

  var when = computeNextDigestTimestamp(settings.digestCadence, settings.digestHour, new Date(ts));
  var periodInMinutes = settings.digestCadence === 'weekly' ? 10080 : 1440;
  if (typeof chrome !== 'undefined' && chrome.alarms && chrome.alarms.create) {
    chrome.alarms.create(DIGEST_ALARM_NAME, {
      when: when,
      periodInMinutes: periodInMinutes,
    });
  }
  return { ok: true, scheduled: true, when: when, periodInMinutes: periodInMinutes };
}

async function handleDigestAlarm(storageOverride, nowMs) {
  var ts = resolveNowMs(nowMs);
  var storage = resolveBackgroundStorage(storageOverride);
  var settings =
    storage && typeof storage.getSettings === 'function' ? await storage.getSettings() : null;
  if (
    !settings ||
    settings.remindersMuted === true ||
    settings.desktopNotificationsEnabled !== true ||
    (settings.digestCadence !== 'daily' && settings.digestCadence !== 'weekly')
  ) {
    return { ok: false, skipped: true, reason: 'digest_disabled' };
  }

  var events = await getCachedCelebrationsFromLocal(storage);
  var giftHistory =
    storage && typeof storage.getCelebrationHistory === 'function'
      ? await storage.getCelebrationHistory()
      : [];
  var ignoredEvents =
    storage && typeof storage.getIgnoredEvents === 'function'
      ? await storage.getIgnoredEvents()
      : [];
  var snoozedEvents = await getSnoozedEventsFromLocal(storage);

  var upcoming = filterUpcomingCelebrationsForDigest(events, {
    giftHistory: giftHistory,
    ignoredEvents: ignoredEvents,
    snoozedEvents: snoozedEvents,
    storage: storage,
    now: ts,
  });
  var notifOptions = buildDigestNotification(upcoming, settings.digestCadence);
  if (!notifOptions) {
    return { ok: true, skipped: true, reason: 'no_upcoming_celebrations' };
  }

  var dedupKey = 'digest::' + settings.digestCadence + '::' + getLocalDateKey(ts);
  return dispatchDesktopNotification(
    {
      type: 'digest',
      dedupKey: dedupKey,
      notificationOptions: notifOptions,
      meta: { type: 'digest', cadence: settings.digestCadence },
    },
    { storage: storage, settings: settings, now: ts }
  );
}

async function sendTestDesktopNotification(storageOverride) {
  if (!(await hasNotificationsPermission())) {
    return { ok: false, error: 'Notifications permission is not granted.' };
  }
  return dispatchDesktopNotification(
    {
      type: 'test',
      notificationOptions: {
        type: 'basic',
        iconUrl: getNotificationIconUrl(),
        title: 'Yearly Desktop Alerts Active',
        message: 'You will receive reminders for due & snoozed celebrations here.',
        buttons: [{ title: 'Open Yearly' }],
        priority: 1,
      },
      meta: { type: 'test' },
    },
    { storage: resolveBackgroundStorage(storageOverride), isTest: true }
  );
}

async function openYearlyFromNotification() {
  if (typeof chrome !== 'undefined' && chrome.action && chrome.action.openPopup) {
    try {
      await Promise.resolve(chrome.action.openPopup());
      return { ok: true, target: 'popup' };
    } catch (_) {}
  }
  await openOrFocusGoogleCalendar();
  return { ok: true, target: 'calendar' };
}

async function handleNotificationClicked(notificationId) {
  if (typeof chrome !== 'undefined' && chrome.notifications && chrome.notifications.clear) {
    chrome.notifications.clear(notificationId);
  }
  await removeNotificationMeta(notificationId);
  return openYearlyFromNotification();
}

async function handleNotificationButtonClicked(notificationId, buttonIndex, storageOverride) {
  var meta = await getNotificationMeta(notificationId);
  if (typeof chrome !== 'undefined' && chrome.notifications && chrome.notifications.clear) {
    chrome.notifications.clear(notificationId);
  }
  await removeNotificationMeta(notificationId);

  if (buttonIndex === 1 && meta && (meta.eventId || meta.eventKey)) {
    var storage = resolveBackgroundStorage(storageOverride);
    if (storage && typeof storage.snoozeEvent === 'function') {
      await storage.snoozeEvent(
        {
          id: meta.eventId || meta.eventKey,
          calendarId: meta.calendarId || '',
          recipientName: meta.recipientName || '',
          date: meta.date || '',
        },
        'tomorrow'
      );
    }
    await recalculateToolbarBadge(storageOverride);
    return { ok: true, action: 'snoozed_1_day' };
  }

  return openYearlyFromNotification();
}

function findMatchedCelebration(events, recEventId, eventKey) {
  if (!Array.isArray(events)) return null;
  for (var i = 0; i < events.length; i++) {
    var ev = events[i];
    if (!ev) continue;
    var evId = String(ev.id || ev.eventId || '').trim();
    var compositeKey = ev.calendarId && evId ? String(ev.calendarId).trim() + '::' + evId : '';
    if ((recEventId && evId === recEventId) || (eventKey && compositeKey === eventKey)) {
      return ev;
    }
  }
  return null;
}

async function handleSnoozeWakeAlarm(alarmName, storageOverride, nowMs) {
  var ts = resolveNowMs(nowMs);
  var storage = resolveBackgroundStorage(storageOverride);
  var chromeStorage = getChromeStorage();
  var wokenRecords = [];
  var preloadedSnoozedEvents = null;

  if (storage && typeof storage.clearExpiredSnoozes === 'function') {
    var pruned = await runBackgroundStorageTask(
      'handleSnoozeWakeAlarm',
      'clearExpiredSnoozes',
      null,
      function () {
        return storage.clearExpiredSnoozes(ts, alarmName);
      }
    );
    if (pruned && isValidSnoozedEventsMap(pruned.remaining)) {
      preloadedSnoozedEvents = pruned.remaining;
    }
    if (pruned && Array.isArray(pruned.clearedRecords)) {
      wokenRecords = pruned.clearedRecords;
    } else if (pruned && Array.isArray(pruned.clearedKeys)) {
      wokenRecords = pruned.clearedKeys.map(function (k) {
        return { eventKey: k, eventId: k };
      });
    }
  } else if (
    chromeStorage &&
    chromeStorage.isAvailable('local', 'get') &&
    chromeStorage.isAvailable('local', 'set')
  ) {
    await runBackgroundStorageTask(
      'handleSnoozeWakeAlarm',
      'clearExpiredSnoozesLocal',
      null,
      async function () {
        var currentMap = await getSnoozedEventsFromLocal(null);
        var keys = Object.keys(currentMap);
        var changed = false;
        for (var i = 0; i < keys.length; i++) {
          var rec = currentMap[keys[i]];
          if (!rec || rec.wakeAt <= ts || (alarmName && rec.alarmName === alarmName)) {
            delete currentMap[keys[i]];
            changed = true;
          }
        }
        if (changed) {
          var payload = {};
          payload[SNOOZED_EVENTS_KEY] = currentMap;
          var setRes = await chromeStorage.set('local', payload);
          if (setRes && setRes.ok === false) {
            var setErrMsg = formatStorageError(setRes.error, 'Storage write error');
            reportBackgroundIssue('WARN', 'Failed to persist snooze wakeup cleanup: ' + setErrMsg, {
              phase: 'handleSnoozeWakeAlarm',
              operation: 'set',
            });
          }
        }
        preloadedSnoozedEvents = currentMap;
      }
    );
  }
  await recalculateToolbarBadge(
    storageOverride,
    preloadedSnoozedEvents ? { snoozedEvents: preloadedSnoozedEvents } : undefined
  );

  if (wokenRecords.length === 0) return;

  var settings =
    storage && typeof storage.getSettings === 'function'
      ? await runBackgroundStorageTask('handleSnoozeWakeAlarm', 'getSettings', null, function () {
          return storage.getSettings();
        })
      : null;
  if (
    !settings ||
    settings.remindersMuted === true ||
    settings.desktopNotificationsEnabled !== true
  ) {
    return;
  }

  var events = await getCachedCelebrationsFromLocal(storage);
  var giftHistory =
    storage && typeof storage.getCelebrationHistory === 'function'
      ? await runBackgroundStorageTask(
          'handleSnoozeWakeAlarm',
          'getCelebrationHistory',
          [],
          function () {
            return storage.getCelebrationHistory();
          }
        )
      : [];
  var ignoredEvents =
    storage && typeof storage.getIgnoredEvents === 'function'
      ? await runBackgroundStorageTask(
          'handleSnoozeWakeAlarm',
          'getIgnoredEvents',
          [],
          function () {
            return storage.getIgnoredEvents();
          }
        )
      : [];

  var dateKey = getLocalDateKey(ts);
  for (var j = 0; j < wokenRecords.length; j++) {
    var recItem = wokenRecords[j];
    var recEventId = String(recItem.eventId || recItem.eventKey || '').trim();
    var matchedEvent = findMatchedCelebration(events, recEventId, recItem.eventKey);
    var targetEvent = matchedEvent || {
      id: recEventId,
      recipientName: recItem.recipientName || '',
      date: recItem.date || '',
    };
    if (
      isEventDismissedForBadge(targetEvent, ignoredEvents, storage) ||
      isEventSentForBadge(targetEvent, giftHistory, storage)
    ) {
      continue;
    }
    var dedupKey = 'snooze::' + (recEventId || 'unknown') + '::' + dateKey;
    await dispatchDesktopNotification(
      {
        type: 'snooze_wake',
        dedupKey: dedupKey,
        notificationOptions: buildSnoozeWakeNotification(targetEvent),
        meta: {
          type: 'snooze_wake',
          eventId: String(targetEvent.id || recEventId),
          eventKey: String(recItem.eventKey || recEventId),
          calendarId: String(targetEvent.calendarId || ''),
          recipientName: String(targetEvent.recipientName || ''),
          date: String(targetEvent.date || ''),
        },
      },
      { storage: storage, settings: settings, now: ts }
    );
  }
}

function isAuthError(errMsg) {
  if (!errMsg) return false;
  return /auth|token|permission|401|consent|sign.?in|login|oauth/i.test(String(errMsg));
}

function acquireSyncLock() {
  if (localSyncLockHeld) {
    return Promise.resolve(null);
  }
  localSyncLockHeld = true;

  var lockId = 'lock-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  var chromeStorage = getChromeStorage();

  if (
    !chromeStorage ||
    !chromeStorage.isAvailable('session', 'get') ||
    !chromeStorage.isAvailable('session', 'set')
  ) {
    activeSyncLockId = lockId;
    lastSyncLockHeartbeatAt = Date.now();
    return Promise.resolve(lockId);
  }

  return chromeStorage.get('session', [SYNC_LOCK_KEY]).then(function (getRes) {
    if (!getRes.ok) {
      if (getRes.error instanceof Error) {
        console.warn('[Yearly Background] Sync lock acquire error:', getRes.error);
        reportBackgroundIssue(
          'ERROR',
          'Sync lock acquire error',
          { phase: 'acquireSyncLock' },
          getRes.error
        );
      } else {
        var readErrMsg = formatStorageError(getRes.error, 'Storage read error');
        console.warn('[Yearly Background] Failed to read sync lock:', readErrMsg);
        reportBackgroundIssue('WARN', 'Failed to read sync lock: ' + readErrMsg, {
          phase: 'acquireSyncLock',
          operation: 'get',
        });
      }
      activeSyncLockId = lockId;
      lastSyncLockHeartbeatAt = Date.now();
      return lockId;
    }

    var existing = getRes.data && getRes.data[SYNC_LOCK_KEY];
    var now = Date.now();
    var lockTs =
      existing && typeof existing.heartbeatAt === 'number' && isFinite(existing.heartbeatAt)
        ? existing.heartbeatAt
        : existing && typeof existing.lockedAt === 'number' && isFinite(existing.lockedAt)
          ? existing.lockedAt
          : null;
    if (existing && typeof lockTs === 'number' && now - lockTs < SYNC_LOCK_STALE_MS) {
      localSyncLockHeld = false;
      activeSyncLockId = null;
      lastSyncLockHeartbeatAt = 0;
      return null;
    }

    var payload = {};
    payload[SYNC_LOCK_KEY] = {
      lockedAt: now,
      heartbeatAt: now,
      lockId: lockId,
    };

    return chromeStorage.set('session', payload).then(function (setRes) {
      if (!setRes.ok) {
        if (setRes.error instanceof Error) {
          console.warn('[Yearly Background] Sync lock acquire error:', setRes.error);
          reportBackgroundIssue(
            'ERROR',
            'Sync lock acquire error',
            { phase: 'acquireSyncLock' },
            setRes.error
          );
        } else {
          var setErrMsg = formatStorageError(setRes.error, 'Storage write error');
          console.warn('[Yearly Background] Failed to set sync lock:', setErrMsg);
          reportBackgroundIssue('WARN', 'Failed to set sync lock: ' + setErrMsg, {
            phase: 'acquireSyncLock',
            operation: 'set',
          });
        }
      }
      activeSyncLockId = lockId;
      lastSyncLockHeartbeatAt = now;
      return lockId;
    });
  });
}

function refreshSyncLockHeartbeat(forceRefresh) {
  if (!localSyncLockHeld || !activeSyncLockId) {
    return;
  }
  var chromeStorage = getChromeStorage();
  if (!chromeStorage || !chromeStorage.isAvailable('session', 'set')) {
    return;
  }
  var now = Date.now();
  if (!forceRefresh && now - lastSyncLockHeartbeatAt < SYNC_LOCK_HEARTBEAT_INTERVAL_MS) {
    return;
  }
  lastSyncLockHeartbeatAt = now;
  var payload = {};
  payload[SYNC_LOCK_KEY] = {
    lockedAt: now,
    heartbeatAt: now,
    lockId: activeSyncLockId,
  };
  chromeStorage.set('session', payload);
}

function releaseSyncLock() {
  localSyncLockHeld = false;
  activeSyncLockId = null;
  lastSyncLockHeartbeatAt = 0;

  var chromeStorage = getChromeStorage();
  if (!chromeStorage || !chromeStorage.isAvailable('session', 'remove')) {
    return Promise.resolve();
  }

  return chromeStorage.remove('session', [SYNC_LOCK_KEY]).then(function (res) {
    if (!res.ok) {
      if (res.error instanceof Error) {
        console.warn('[Yearly Background] Sync lock release error:', res.error);
        reportBackgroundIssue(
          'ERROR',
          'Sync lock release error',
          { phase: 'releaseSyncLock' },
          res.error
        );
      } else {
        var releaseErrMsg = formatStorageError(res.error, 'Storage remove error');
        console.warn('[Yearly Background] Failed to release sync lock:', releaseErrMsg);
        reportBackgroundIssue('WARN', 'Failed to release sync lock: ' + releaseErrMsg, {
          phase: 'releaseSyncLock',
          operation: 'remove',
        });
      }
    }
  });
}

function reconcileStaleSyncStatus(options) {
  var opts = options || {};
  var allowBeforeLock = opts.allowBeforeLock === true;
  if (localSyncLockHeld || (!allowBeforeLock && inFlightSyncPromise)) {
    return Promise.resolve(false);
  }
  var chromeStorage = getChromeStorage();
  if (
    !chromeStorage ||
    !chromeStorage.isAvailable('local', 'get') ||
    !chromeStorage.isAvailable('local', 'set')
  ) {
    return Promise.resolve(false);
  }

  return chromeStorage.get('local', [SYNC_STATUS_KEY]).then(function (getRes) {
    if (!getRes.ok) {
      return false;
    }
    if (localSyncLockHeld || (!allowBeforeLock && inFlightSyncPromise)) {
      return false;
    }
    var status = getRes.data && getRes.data[SYNC_STATUS_KEY];
    if (!status || status.inProgress !== true) {
      return false;
    }
    var recoveredStatus = {
      inProgress: false,
      stage: 'interrupted',
      lastError: 'Previous sync was interrupted before completion.',
      interruptedAt: Date.now(),
    };
    if (typeof status.startTime === 'number' && isFinite(status.startTime)) {
      recoveredStatus.startTime = status.startTime;
    }
    var payload = {};
    payload[SYNC_STATUS_KEY] = recoveredStatus;
    return chromeStorage.set('local', payload).then(function () {
      return true;
    });
  });
}

function clearOrphanedSyncLockOnStartup() {
  if (inFlightSyncPromise || localSyncLockHeld) {
    return Promise.resolve(false);
  }
  var chromeStorage = getChromeStorage();
  if (
    !chromeStorage ||
    !chromeStorage.isAvailable('session', 'get') ||
    !chromeStorage.isAvailable('session', 'remove')
  ) {
    return Promise.resolve(false);
  }

  return chromeStorage.get('session', [SYNC_LOCK_KEY]).then(function (getRes) {
    if (!getRes.ok) {
      return false;
    }
    if (inFlightSyncPromise || localSyncLockHeld) {
      return false;
    }
    if (!getRes.data || !getRes.data[SYNC_LOCK_KEY]) {
      return false;
    }
    return chromeStorage.remove('session', [SYNC_LOCK_KEY]).then(function () {
      return true;
    });
  });
}

function recoverStaleSyncStateOnStartup() {
  return Promise.all([clearOrphanedSyncLockOnStartup(), reconcileStaleSyncStatus()]).then(
    function (results) {
      return {
        clearedLock: Boolean(results[0]),
        reconciledStatus: Boolean(results[1]),
      };
    }
  );
}

// ==========================================
// Background Bulk Import Coordinator
// ==========================================

function enqueueBulkImportJobWrite(operation) {
  var next = bulkImportJobWriteQueue.then(operation, operation);
  bulkImportJobWriteQueue = next.catch(function () {});
  return next;
}

function acquireBulkImportLock() {
  if (localBulkImportLockHeld) {
    return Promise.resolve(null);
  }
  localBulkImportLockHeld = true;

  var lockId = 'imp-lock-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  var chromeStorage = getChromeStorage();

  if (
    !chromeStorage ||
    !chromeStorage.isAvailable('session', 'get') ||
    !chromeStorage.isAvailable('session', 'set')
  ) {
    activeBulkImportLockId = lockId;
    lastBulkImportLockHeartbeatAt = Date.now();
    return Promise.resolve(lockId);
  }

  return chromeStorage.get('session', [BULK_IMPORT_LOCK_KEY]).then(function (getRes) {
    if (!getRes.ok) {
      activeBulkImportLockId = lockId;
      lastBulkImportLockHeartbeatAt = Date.now();
      return lockId;
    }

    var existing = getRes.data && getRes.data[BULK_IMPORT_LOCK_KEY];
    var now = Date.now();
    var lockTs =
      existing && typeof existing.heartbeatAt === 'number' && isFinite(existing.heartbeatAt)
        ? existing.heartbeatAt
        : existing && typeof existing.lockedAt === 'number' && isFinite(existing.lockedAt)
          ? existing.lockedAt
          : null;
    if (existing && typeof lockTs === 'number' && now - lockTs < BULK_IMPORT_LOCK_STALE_MS) {
      localBulkImportLockHeld = false;
      activeBulkImportLockId = null;
      lastBulkImportLockHeartbeatAt = 0;
      return null;
    }

    var payload = {};
    payload[BULK_IMPORT_LOCK_KEY] = {
      lockedAt: now,
      heartbeatAt: now,
      lockId: lockId,
    };

    return chromeStorage.set('session', payload).then(function () {
      activeBulkImportLockId = lockId;
      lastBulkImportLockHeartbeatAt = now;
      return lockId;
    });
  });
}

function refreshBulkImportLockHeartbeat(forceRefresh) {
  if (!localBulkImportLockHeld || !activeBulkImportLockId) {
    return;
  }
  var chromeStorage = getChromeStorage();
  if (!chromeStorage || !chromeStorage.isAvailable('session', 'set')) {
    return;
  }
  var now = Date.now();
  if (
    !forceRefresh &&
    now - lastBulkImportLockHeartbeatAt < BULK_IMPORT_LOCK_HEARTBEAT_INTERVAL_MS
  ) {
    return;
  }
  lastBulkImportLockHeartbeatAt = now;
  var payload = {};
  payload[BULK_IMPORT_LOCK_KEY] = {
    lockedAt: now,
    heartbeatAt: now,
    lockId: activeBulkImportLockId,
  };
  chromeStorage.set('session', payload);
}

function releaseBulkImportLock() {
  localBulkImportLockHeld = false;
  activeBulkImportLockId = null;
  lastBulkImportLockHeartbeatAt = 0;

  var chromeStorage = getChromeStorage();
  if (!chromeStorage || !chromeStorage.isAvailable('session', 'remove')) {
    return Promise.resolve();
  }

  return chromeStorage.remove('session', [BULK_IMPORT_LOCK_KEY]).then(function () {});
}

function clearOrphanedBulkImportLockOnStartup() {
  if (inFlightBulkImportPromise || localBulkImportLockHeld) {
    return Promise.resolve(false);
  }
  var chromeStorage = getChromeStorage();
  if (
    !chromeStorage ||
    !chromeStorage.isAvailable('session', 'get') ||
    !chromeStorage.isAvailable('session', 'remove')
  ) {
    return Promise.resolve(false);
  }

  return chromeStorage.get('session', [BULK_IMPORT_LOCK_KEY]).then(function (getRes) {
    if (!getRes.ok || inFlightBulkImportPromise || localBulkImportLockHeld) {
      return false;
    }
    if (!getRes.data || !getRes.data[BULK_IMPORT_LOCK_KEY]) {
      return false;
    }
    return chromeStorage.remove('session', [BULK_IMPORT_LOCK_KEY]).then(function () {
      return true;
    });
  });
}

function getBulkImportJob() {
  var chromeStorage = getChromeStorage();
  if (!chromeStorage || !chromeStorage.isAvailable('local', 'get')) {
    return Promise.resolve(null);
  }
  return chromeStorage.get('local', [BULK_IMPORT_JOB_KEY]).then(function (getRes) {
    if (!getRes.ok) return null;
    var job = getRes.data && getRes.data[BULK_IMPORT_JOB_KEY];
    return job && typeof job === 'object' ? job : null;
  });
}

function saveBulkImportJob(job) {
  return enqueueBulkImportJobWrite(function () {
    var chromeStorage = getChromeStorage();
    if (!chromeStorage || !chromeStorage.isAvailable('local', 'set')) {
      return Promise.resolve({ ok: false, error: 'Storage unavailable' });
    }
    var payload = {};
    payload[BULK_IMPORT_JOB_KEY] = job;
    return chromeStorage.set('local', payload).then(function (setRes) {
      if (!setRes.ok) {
        return { ok: false, error: formatStorageError(setRes.error, 'Storage write error') };
      }
      return { ok: true, job: job };
    });
  });
}

function clearBulkImportJob() {
  if (inFlightBulkImportPromise || localBulkImportLockHeld) {
    return Promise.resolve({
      ok: false,
      inProgress: true,
      error: 'Cannot clear a bulk import while it is running.',
    });
  }
  return enqueueBulkImportJobWrite(function () {
    var chromeStorage = getChromeStorage();
    if (!chromeStorage || !chromeStorage.isAvailable('local', 'remove')) {
      return Promise.resolve({ ok: false, error: 'Storage unavailable' });
    }
    return chromeStorage.remove('local', [BULK_IMPORT_JOB_KEY]).then(function (res) {
      if (!res.ok) {
        return { ok: false, error: formatStorageError(res.error, 'Storage remove error') };
      }
      return { ok: true };
    });
  });
}

function recomputeBulkImportJobCounts(job) {
  var rows = job && Array.isArray(job.rows) ? job.rows : [];
  var importedCount = 0;
  var failedCount = 0;
  var pendingCount = 0;
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    if (!row) continue;
    if (row.status === 'created') {
      importedCount += 1;
    } else if (row.status === 'failed') {
      failedCount += 1;
    } else if (row.status === 'pending') {
      pendingCount += 1;
    }
  }
  job.totalRows = rows.length;
  job.importedCount = importedCount;
  job.failedCount = failedCount;
  job.pendingCount = pendingCount;
  return job;
}

function buildBulkImportRowRecord(jobId, rawRow, index) {
  var r = rawRow && typeof rawRow === 'object' ? rawRow : {};
  var rowId = r.rowId ? String(r.rowId) : 'row-' + index;
  var name = String(r.recipientName || r.name || '').trim();
  var occasion = r.occasion === 'anniversary' || r.occasion === 'other' ? r.occasion : 'birthday';
  var month = Number(r.month) || 0;
  var day = Number(r.day) || 0;
  var originYear =
    r.originYear !== undefined && r.originYear !== null
      ? Number(r.originYear) || null
      : r.year !== undefined && r.year !== null
        ? Number(r.year) || null
        : null;
  var idempotencyKey =
    r.idempotencyKey && String(r.idempotencyKey).trim()
      ? String(r.idempotencyKey).trim()
      : jobId + ':' + rowId + ':' + occasion + ':' + month + ':' + day;
  return {
    rowId: rowId,
    index: typeof r.index === 'number' ? r.index : index,
    rowNumber: typeof r.rowNumber === 'number' ? r.rowNumber : index + 2,
    idempotencyKey: idempotencyKey,
    recipientName: name,
    occasion: occasion,
    month: month,
    day: day,
    year: originYear,
    originYear: originYear,
    turningAge: typeof r.turningAge === 'number' ? r.turningAge : null,
    dateLabel: typeof r.dateLabel === 'string' ? r.dateLabel : '',
    repeatYearly: r.repeatYearly !== false,
    includeGiftLinks: r.includeGiftLinks !== false,
    status: 'pending',
    eventId: null,
    error: null,
  };
}

function reconcileStaleBulkImportJobOnStartup() {
  if (inFlightBulkImportPromise || localBulkImportLockHeld) {
    return Promise.resolve(false);
  }
  return getBulkImportJob().then(function (job) {
    if (!job || job.status !== 'running') {
      return false;
    }
    if (inFlightBulkImportPromise || localBulkImportLockHeld) {
      return false;
    }
    recomputeBulkImportJobCounts(job);
    if (job.pendingCount > 0) {
      job.status = 'interrupted';
      job.lastError =
        'Previous import was interrupted before completion. Resume to finish remaining rows.';
    } else if (job.failedCount > 0) {
      job.status = job.importedCount > 0 ? 'completed_with_errors' : 'failed';
      job.completedAt = Date.now();
    } else {
      job.status = 'completed';
      job.completedAt = Date.now();
    }
    job.updatedAt = Date.now();
    return saveBulkImportJob(job).then(function (res) {
      return Boolean(res && res.ok);
    });
  });
}

function recoverStaleBulkImportStateOnStartup() {
  return Promise.all([
    clearOrphanedBulkImportLockOnStartup(),
    reconcileStaleBulkImportJobOnStartup(),
  ]).then(function (results) {
    return {
      clearedLock: Boolean(results[0]),
      reconciledJob: Boolean(results[1]),
    };
  });
}

function runBulkImportJob(jobId, options) {
  var opts = options || {};
  if (inFlightBulkImportPromise) {
    return inFlightBulkImportPromise;
  }

  var runPromise = (async function () {
    var storage = resolveBackgroundStorage(opts.storageOverride);
    var lockId = await acquireBulkImportLock();
    if (!lockId) {
      return {
        ok: false,
        skipped: true,
        reason: 'locked',
        error: 'A bulk import is already running.',
      };
    }

    var job = null;
    var checkpointTimer = null;
    var inFlightCheckpointPromise = Promise.resolve();
    var clearCheckpointTimer = function () {
      if (checkpointTimer !== null) {
        clearTimeout(checkpointTimer);
        checkpointTimer = null;
      }
    };

    try {
      if (!storage || typeof storage.createCelebrationEventsBatch !== 'function') {
        throw new Error('Calendar storage unavailable.');
      }
      job = await getBulkImportJob();
      if (!job || (jobId && job.jobId !== jobId)) {
        return { ok: false, error: 'Bulk import job not found.' };
      }

      var pendingIndices = [];
      var batchInputs = [];
      for (var i = 0; i < job.rows.length; i++) {
        var row = job.rows[i];
        if (row && row.status === 'pending') {
          pendingIndices.push(i);
          var itemInput = {
            recipientName: row.recipientName,
            occasion: row.occasion,
            month: row.month,
            day: row.day,
            repeatYearly: row.repeatYearly !== false,
            includeGiftLinks: row.includeGiftLinks !== false,
            idempotencyKey: row.idempotencyKey,
          };
          if (row.originYear) {
            itemInput.originYear = row.originYear;
          }
          batchInputs.push(itemInput);
        }
      }

      if (batchInputs.length === 0) {
        recomputeBulkImportJobCounts(job);
        job.status =
          job.failedCount > 0
            ? job.importedCount > 0
              ? 'completed_with_errors'
              : 'failed'
            : 'completed';
        job.completedAt = Date.now();
        job.updatedAt = Date.now();
        await saveBulkImportJob(job);
        await recalculateToolbarBadge(storage);
        return { ok: job.importedCount > 0, job: job };
      }

      job.status = 'running';
      job.authFailed = false;
      job.lastError = null;
      job.updatedAt = Date.now();
      recomputeBulkImportJobCounts(job);
      await saveBulkImportJob(job);

      var checkpointBatchSize =
        typeof opts.checkpointBatchSize === 'number' &&
        isFinite(opts.checkpointBatchSize) &&
        opts.checkpointBatchSize >= 1
          ? Math.floor(opts.checkpointBatchSize)
          : BULK_IMPORT_CHECKPOINT_BATCH_SIZE;
      var checkpointIntervalMs =
        typeof opts.checkpointIntervalMs === 'number' &&
        isFinite(opts.checkpointIntervalMs) &&
        opts.checkpointIntervalMs >= 1
          ? Math.floor(opts.checkpointIntervalMs)
          : BULK_IMPORT_CHECKPOINT_INTERVAL_MS;

      var dirtyRowsSinceCheckpoint = 0;
      var completedBatchRows = 0;
      var lastCheckpointAt = Date.now();

      var flushJobCheckpoint = function () {
        clearCheckpointTimer();
        if (dirtyRowsSinceCheckpoint === 0) {
          return inFlightCheckpointPromise;
        }
        dirtyRowsSinceCheckpoint = 0;
        lastCheckpointAt = Date.now();
        recomputeBulkImportJobCounts(job);
        job.updatedAt = lastCheckpointAt;
        var checkpointPromise = saveBulkImportJob(job).catch(function () {});
        inFlightCheckpointPromise = inFlightCheckpointPromise.then(
          function () {
            return checkpointPromise;
          },
          function () {
            return checkpointPromise;
          }
        );
        return checkpointPromise;
      };

      var batchRes;
      try {
        batchRes = await storage.createCelebrationEventsBatch(batchInputs, {
          interactive: opts.interactive !== false,
          recipientProfiles: opts.recipientProfiles,
          referenceDate: opts.referenceDate,
          skipCacheUpdate: false,
          incrementalCacheUpdate: true,
          onRowResult: function (batchIdx, rowRes) {
            var originalIdx = pendingIndices[batchIdx];
            var targetRow = job.rows[originalIdx];
            if (!targetRow) return;
            var wasPending = targetRow.status === 'pending';
            if (rowRes && rowRes.ok) {
              targetRow.status = 'created';
              targetRow.eventId =
                rowRes.eventId || (rowRes.celebration && rowRes.celebration.id) || null;
              targetRow.error = null;
              if (wasPending) {
                job.importedCount = (job.importedCount || 0) + 1;
                job.pendingCount = Math.max(0, (job.pendingCount || 0) - 1);
              }
            } else {
              targetRow.status = 'failed';
              targetRow.error = (rowRes && rowRes.error) || 'Failed to create celebration.';
              if (wasPending) {
                job.failedCount = (job.failedCount || 0) + 1;
                job.pendingCount = Math.max(0, (job.pendingCount || 0) - 1);
              }
            }
            job.updatedAt = Date.now();
            refreshBulkImportLockHeartbeat(false);
            completedBatchRows += 1;
            dirtyRowsSinceCheckpoint += 1;
            if (completedBatchRows < pendingIndices.length) {
              if (
                dirtyRowsSinceCheckpoint >= checkpointBatchSize ||
                Date.now() - lastCheckpointAt >= checkpointIntervalMs
              ) {
                flushJobCheckpoint();
              } else if (checkpointTimer === null) {
                checkpointTimer = setTimeout(function () {
                  checkpointTimer = null;
                  flushJobCheckpoint();
                }, checkpointIntervalMs);
              }
            } else {
              clearCheckpointTimer();
            }
          },
        });
      } finally {
        clearCheckpointTimer();
        await inFlightCheckpointPromise;
      }

      if (batchRes && batchRes.authFailed) {
        var authErr = batchRes.error || 'Google authorization was not completed.';
        for (var a = 0; a < pendingIndices.length; a++) {
          var pRow = job.rows[pendingIndices[a]];
          if (pRow && pRow.status === 'pending') {
            pRow.status = 'failed';
            pRow.error = authErr;
          }
        }
        job.authFailed = true;
        job.lastError = authErr;
      } else {
        // Ensure any remaining pending rows that didn't hit onRowResult are reconciled
        var resultsArr = batchRes && Array.isArray(batchRes.results) ? batchRes.results : [];
        for (var r = 0; r < pendingIndices.length; r++) {
          var rowRec = job.rows[pendingIndices[r]];
          if (!rowRec || rowRec.status !== 'pending') continue;
          var rRes = resultsArr[r];
          if (rRes && rRes.ok) {
            rowRec.status = 'created';
            rowRec.eventId = rRes.eventId || (rRes.celebration && rRes.celebration.id) || null;
            rowRec.error = null;
          } else {
            rowRec.status = 'failed';
            rowRec.error =
              (rRes && rRes.error) ||
              (batchRes && batchRes.error) ||
              'Failed to create celebration.';
          }
        }
      }

      recomputeBulkImportJobCounts(job);
      if (job.failedCount === 0) {
        job.status = 'completed';
        job.lastError = null;
      } else if (job.importedCount > 0) {
        job.status = 'completed_with_errors';
      } else {
        job.status = 'failed';
        if (!job.lastError) {
          job.lastError =
            (batchRes && batchRes.error) ||
            'Could not import selected celebrations. Please check your Google Calendar connection.';
        }
      }
      job.completedAt = Date.now();
      job.updatedAt = Date.now();
      await saveBulkImportJob(job);

      if (job.importedCount > 0) {
        await recalculateToolbarBadge(storage);
      }

      return {
        ok: job.importedCount > 0 && job.failedCount === 0 ? true : job.importedCount > 0,
        job: job,
      };
    } catch (err) {
      var errMsg = err && err.message ? err.message : String(err);
      reportBackgroundIssue(
        'ERROR',
        'Bulk import execution failed',
        { phase: 'runBulkImportJob', jobId: jobId || null },
        err
      );
      try {
        clearCheckpointTimer();
        await inFlightCheckpointPromise.catch(function () {});
        var failedJob = job || (await getBulkImportJob());
        if (failedJob && (!jobId || failedJob.jobId === jobId)) {
          for (var j = 0; j < failedJob.rows.length; j++) {
            if (failedJob.rows[j] && failedJob.rows[j].status === 'pending') {
              failedJob.rows[j].status = 'failed';
              failedJob.rows[j].error = errMsg;
            }
          }
          recomputeBulkImportJobCounts(failedJob);
          failedJob.status = failedJob.importedCount > 0 ? 'completed_with_errors' : 'failed';
          failedJob.lastError = errMsg;
          failedJob.completedAt = Date.now();
          failedJob.updatedAt = Date.now();
          await saveBulkImportJob(failedJob);
        }
      } catch (_) {}
      return { ok: false, error: errMsg };
    } finally {
      inFlightBulkImportPromise = null;
      await releaseBulkImportLock();
    }
  })();

  inFlightBulkImportPromise = runPromise;
  return runPromise;
}

async function startBulkImportJob(payload, options) {
  var opts = options || {};
  if (bulkImportStartupRecoveryPromise) {
    await bulkImportStartupRecoveryPromise;
  }

  var rawRows = payload && Array.isArray(payload.rows) ? payload.rows : [];
  if (rawRows.length === 0) {
    return { ok: false, error: 'Select at least one valid row to import.' };
  }

  if (inFlightBulkImportPromise || localBulkImportLockHeld) {
    var activeJob = await getBulkImportJob();
    return {
      ok: false,
      inProgress: true,
      job: activeJob,
      error: 'A bulk import is already in progress.',
    };
  }

  var now = Date.now();
  var jobId = 'imp-' + now + '-' + Math.random().toString(36).slice(2, 8);
  var normalizedRows = [];
  for (var i = 0; i < rawRows.length; i++) {
    normalizedRows.push(buildBulkImportRowRecord(jobId, rawRows[i], i));
  }

  var job = recomputeBulkImportJobCounts({
    jobId: jobId,
    format: (payload && payload.format) || 'csv',
    status: 'running',
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    totalRows: normalizedRows.length,
    importedCount: 0,
    failedCount: 0,
    pendingCount: normalizedRows.length,
    lastError: null,
    authFailed: false,
    rows: normalizedRows,
  });

  var saveRes = await saveBulkImportJob(job);
  if (!saveRes || !saveRes.ok) {
    return { ok: false, error: (saveRes && saveRes.error) || 'Failed to persist import job.' };
  }

  var runPromise = runBulkImportJob(jobId, {
    interactive: payload && payload.interactive !== false,
    recipientProfiles: payload && payload.recipientProfiles,
    referenceDate: opts.referenceDate,
    storageOverride: opts.storageOverride,
  });

  if (opts.awaitCompletion === true) {
    var finalRes = await runPromise;
    return {
      ok: Boolean(finalRes && finalRes.ok),
      startedInBackground: true,
      job: (finalRes && finalRes.job) || (await getBulkImportJob()) || job,
      error: finalRes && finalRes.error ? finalRes.error : undefined,
    };
  }

  return {
    ok: true,
    startedInBackground: true,
    job: job,
  };
}

async function resumeBulkImportJob(options) {
  var opts = options || {};
  if (bulkImportStartupRecoveryPromise) {
    await bulkImportStartupRecoveryPromise;
  }

  if (inFlightBulkImportPromise || localBulkImportLockHeld) {
    var activeJob = await getBulkImportJob();
    return {
      ok: true,
      inProgress: true,
      startedInBackground: true,
      job: activeJob,
    };
  }

  var job = await getBulkImportJob();
  if (!job || !Array.isArray(job.rows) || job.rows.length === 0) {
    return { ok: false, error: 'No bulk import job found to resume.' };
  }

  var retryFailed = opts.retryFailed === true;
  var hasRowIdFilter = Array.isArray(opts.rowIds) && opts.rowIds.length > 0;
  var selectedRowIdMap = null;
  if (hasRowIdFilter) {
    selectedRowIdMap = {};
    for (var f = 0; f < opts.rowIds.length; f++) {
      selectedRowIdMap[String(opts.rowIds[f])] = true;
    }
  }

  for (var i = 0; i < job.rows.length; i++) {
    var row = job.rows[i];
    if (!row || row.status === 'created') continue;
    if (hasRowIdFilter) {
      if (selectedRowIdMap[String(row.rowId)]) {
        row.status = 'pending';
        row.error = null;
      } else if (row.status === 'failed' || row.status === 'pending') {
        row.status = 'skipped';
      }
    } else if (retryFailed && row.status === 'failed') {
      row.status = 'pending';
      row.error = null;
    }
  }

  recomputeBulkImportJobCounts(job);
  if (job.pendingCount === 0) {
    job.status =
      job.failedCount > 0
        ? job.importedCount > 0
          ? 'completed_with_errors'
          : 'failed'
        : 'completed';
    job.completedAt = Date.now();
    job.updatedAt = Date.now();
    await saveBulkImportJob(job);
    return { ok: job.importedCount > 0, job: job };
  }

  job.status = 'running';
  job.authFailed = false;
  job.lastError = null;
  job.updatedAt = Date.now();
  await saveBulkImportJob(job);

  var runPromise = runBulkImportJob(job.jobId, {
    interactive: opts.interactive !== false,
    recipientProfiles: opts.recipientProfiles,
    referenceDate: opts.referenceDate,
    storageOverride: opts.storageOverride,
  });

  if (opts.awaitCompletion === true) {
    var finalRes = await runPromise;
    return {
      ok: Boolean(finalRes && finalRes.ok),
      startedInBackground: true,
      job: (finalRes && finalRes.job) || (await getBulkImportJob()) || job,
      error: finalRes && finalRes.error ? finalRes.error : undefined,
    };
  }

  return {
    ok: true,
    startedInBackground: true,
    job: job,
  };
}

async function getBulkImportStatus() {
  if (bulkImportStartupRecoveryPromise) {
    await bulkImportStartupRecoveryPromise;
  }
  var job = await getBulkImportJob();
  return {
    ok: true,
    job: job,
    inProgress: Boolean(inFlightBulkImportPromise || (job && job.status === 'running')),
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

/**
 * Focuses an existing Google Calendar tab (prioritizing the active tab in the current window) or opens a new tab.
 */
async function openOrFocusGoogleCalendar() {
  if (typeof chrome === 'undefined' || !chrome.tabs || !chrome.tabs.query) {
    return null;
  }

  return new Promise(function (resolve) {
    function openNewTab(queryError) {
      if (!chrome.tabs || !chrome.tabs.create) {
        resolve(null);
        return;
      }
      try {
        chrome.tabs.create({ url: 'https://calendar.google.com/' }, function (newTab) {
          var createError = chrome.runtime && chrome.runtime.lastError;
          if (createError && (!queryError || createError !== queryError || !newTab)) {
            resolve(null);
            return;
          }
          resolve(newTab || null);
        });
      } catch (_) {
        resolve(null);
      }
    }

    function focusTab(existingTab) {
      try {
        chrome.tabs.update(existingTab.id, { active: true }, function (updatedTab) {
          if (chrome.runtime && chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          if (
            typeof chrome.windows !== 'undefined' &&
            chrome.windows.update &&
            existingTab.windowId
          ) {
            try {
              chrome.windows.update(existingTab.windowId, { focused: true }, function () {
                if (chrome.runtime && chrome.runtime.lastError) {
                  return;
                }
              });
            } catch (_) {
              // Ignore window focus errors after tab activation succeeds
            }
          }
          resolve(updatedTab || existingTab);
        });
      } catch (_) {
        resolve(null);
      }
    }

    function queryFallbackCalendarTabs() {
      try {
        chrome.tabs.query({ url: '*://calendar.google.com/*' }, function (tabs) {
          if (chrome.runtime && chrome.runtime.lastError) {
            openNewTab(chrome.runtime.lastError);
            return;
          }

          var fallbackTab = pickPreferredCalendarTab(tabs);
          if (fallbackTab) {
            focusTab(fallbackTab);
          } else {
            openNewTab(null);
          }
        });
      } catch (_) {
        resolve(null);
      }
    }

    try {
      chrome.tabs.query(
        { url: '*://calendar.google.com/*', active: true, currentWindow: true },
        function (activeTabs) {
          if (chrome.runtime && chrome.runtime.lastError) {
            openNewTab(chrome.runtime.lastError);
            return;
          }

          var hasExplicitlyInactiveOnly =
            Array.isArray(activeTabs) &&
            activeTabs.length > 0 &&
            activeTabs.every(function (t) {
              return t && t.active === false;
            });
          var activeTab =
            Array.isArray(activeTabs) && activeTabs.length > 0 && !hasExplicitlyInactiveOnly
              ? pickPreferredCalendarTab(activeTabs)
              : null;
          if (activeTab) {
            focusTab(activeTab);
          } else {
            queryFallbackCalendarTabs();
          }
        }
      );
    } catch (_) {
      resolve(null);
    }
  });
}

function sendSyncProgressMessage(progress) {
  lastBroadcastSentAt = Date.now();
  if (
    typeof chrome !== 'undefined' &&
    chrome.runtime &&
    typeof chrome.runtime.sendMessage === 'function'
  ) {
    try {
      chrome.runtime.sendMessage({ action: 'sync_progress', progress: progress }, function () {
        void (chrome.runtime && chrome.runtime.lastError);
      });
    } catch (_) {}
  }
}

function clearPendingProgressBroadcast(resetStage) {
  if (pendingProgressTimer !== null) {
    clearTimeout(pendingProgressTimer);
    pendingProgressTimer = null;
  }
  pendingProgressBroadcast = null;
  if (resetStage) {
    lastBroadcastStage = null;
    lastBroadcastSentAt = 0;
  }
}

function broadcastSyncProgress(progress, startTime) {
  if (!progress || typeof progress !== 'object') return;

  var stage = progress.stage || 'syncing';
  var isStageChange = stage !== lastBroadcastStage;
  var isCompleteProgress =
    stage === 'complete' ||
    progress.percent >= 100 ||
    (typeof progress.current === 'number' &&
      typeof progress.total === 'number' &&
      progress.total > 0 &&
      progress.current >= progress.total);

  if (isStageChange) {
    lastBroadcastStage = stage;
    var chromeStorage = getChromeStorage();
    if (chromeStorage) {
      chromeStorage.set('local', {
        yearly_sync_status: {
          inProgress: true,
          startTime: startTime,
          stage: stage,
          progress: progress,
          lastError: null,
        },
      });
    }
  }

  refreshSyncLockHeartbeat(isStageChange);

  var now = Date.now();
  var elapsed = now - lastBroadcastSentAt;

  if (isStageChange || isCompleteProgress || elapsed >= SYNC_PROGRESS_BROADCAST_INTERVAL_MS) {
    clearPendingProgressBroadcast(false);
    sendSyncProgressMessage(progress);
    return;
  }

  pendingProgressBroadcast = progress;
  if (pendingProgressTimer === null) {
    var delay = Math.max(1, SYNC_PROGRESS_BROADCAST_INTERVAL_MS - elapsed);
    pendingProgressTimer = setTimeout(function () {
      pendingProgressTimer = null;
      var latest = pendingProgressBroadcast;
      pendingProgressBroadcast = null;
      sendSyncProgressMessage(latest);
    }, delay);
  }
}

/**
 * Executes a calendar sync with optional user interactivity, cooldown enforcement,
 * in-flight promise deduplication, and optional calendar tab launch.
 * Survives popup window closure when Google OAuth prompts for user consent.
 */
function performBackgroundSync(options) {
  var opts = options || {};
  var hasExplicitDays = typeof opts.days === 'number' && isFinite(opts.days) && opts.days > 0;
  var explicitDays = hasExplicitDays ? Math.round(opts.days) : null;
  var explicitSelectedCalendarIds = Array.isArray(opts.selectedCalendarIds)
    ? opts.selectedCalendarIds
    : null;
  var isInteractive = opts.interactive === true;
  var isSelectAccount = opts.selectAccount === true;
  var includeOverdueLookback = opts.includeOverdueLookback === true;
  var isForced = opts.force === true || isSelectAccount;
  var shouldOpenCalendar = opts.openCalendar === true;

  // Join any currently running in-flight sync in this service worker
  if (inFlightSyncPromise) {
    var existingPromise = inFlightSyncPromise;
    var wasInteractive = inFlightSyncInteractive;

    return existingPromise.then(async function (existingRes) {
      if (existingRes && existingRes.ok) {
        if (isForced && existingRes.fromCache) {
          var retryOpts = {
            interactive: isInteractive,
            force: true,
            openCalendar: shouldOpenCalendar,
          };
          if (hasExplicitDays) retryOpts.days = explicitDays;
          if (explicitSelectedCalendarIds) {
            retryOpts.selectedCalendarIds = explicitSelectedCalendarIds;
          }
          return performBackgroundSync(retryOpts);
        }
        if (shouldOpenCalendar) {
          await openOrFocusGoogleCalendar();
        }
        return existingRes;
      }

      // If an overlapping silent sync failed with an auth error, upgrade to one interactive sync
      if (isInteractive && !wasInteractive && isAuthError(existingRes && existingRes.error)) {
        var upgradeOpts = {
          interactive: true,
          force: true,
          openCalendar: shouldOpenCalendar,
        };
        if (hasExplicitDays) upgradeOpts.days = explicitDays;
        if (explicitSelectedCalendarIds) {
          upgradeOpts.selectedCalendarIds = explicitSelectedCalendarIds;
        }
        return performBackgroundSync(upgradeOpts);
      }

      return existingRes;
    });
  }

  var runPromise = (async function () {
    var lockId = null;

    try {
      var partnerConfigReady = waitForPartnerConfigReady();
      if (partnerConfigReady) {
        await partnerConfigReady;
      }

      var storage = typeof AutoGifterStorage !== 'undefined' ? AutoGifterStorage : null;
      if (!storage && typeof require !== 'undefined') {
        try {
          storage = require('./storage.js');
        } catch (_) {}
      }

      async function filterIgnoredFromStorage(eventsList) {
        if (
          !Array.isArray(eventsList) ||
          !storage ||
          typeof storage.getIgnoredEvents !== 'function'
        ) {
          return Array.isArray(eventsList) ? eventsList : [];
        }
        var hasFilterHelper = typeof storage.filterIgnoredCelebrations === 'function';
        var hasIndexedHelpers =
          typeof storage.buildIgnoredEventsIndex === 'function' &&
          typeof storage.isEventIgnoredInIndex === 'function';
        if (
          !hasFilterHelper &&
          !hasIndexedHelpers &&
          typeof storage.isEventIgnored !== 'function'
        ) {
          return eventsList;
        }
        var ignored = await storage.getIgnoredEvents();
        if (hasFilterHelper) {
          return storage.filterIgnoredCelebrations(eventsList, ignored);
        }
        if (hasIndexedHelpers) {
          var ignoredIndex = storage.buildIgnoredEventsIndex(ignored);
          if (ignoredIndex && ignoredIndex.isEmpty) return eventsList;
          return eventsList.filter(function (ev) {
            if (!ev) return false;
            return !storage.isEventIgnoredInIndex(
              ignoredIndex,
              ev.id,
              ev.rawTitle || ev.title || ev.summary || ''
            );
          });
        }
        return eventsList.filter(function (ev) {
          return !storage.isEventIgnored(ev, ignored);
        });
      }

      // Enforce 15-minute persistent cooldown for non-forced automatic syncs
      if (!isForced) {
        var lastSyncAt = await getLastSyncAt();
        if (typeof lastSyncAt === 'number' && Date.now() - lastSyncAt < SYNC_COOLDOWN_MS) {
          var cachedEvents = await filterIgnoredFromStorage(
            await getCachedCelebrationsFromLocal(storage)
          );
          var cachedSettings = null;
          if (storage && typeof storage.getSettings === 'function') {
            try {
              cachedSettings = await storage.getSettings();
            } catch (_) {}
          }
          var cachedHistory =
            storage && typeof storage.getCelebrationHistory === 'function'
              ? await storage.getCelebrationHistory().catch(function () {
                  return [];
                })
              : [];
          var cachedSnoozedEvents = await getSnoozedEventsFromLocal(storage);
          updateToolbarBadge(cachedEvents, cachedSettings, {
            giftHistory: cachedHistory,
            snoozedEvents: cachedSnoozedEvents,
            storage: storage,
          });
          return {
            ok: true,
            fromCache: true,
            data: {
              status: 'ok',
              sync: {
                scanned: cachedEvents.length,
                enriched: cachedEvents.length,
                events: cachedEvents,
                fromCache: true,
              },
            },
          };
        }
      }

      if (startupRecoveryPromise) {
        await startupRecoveryPromise;
      }
      await reconcileStaleSyncStatus({ allowBeforeLock: true });

      lockId = await acquireSyncLock();
      if (!lockId) {
        return {
          ok: false,
          skipped: true,
          reason: 'sync_in_progress',
          error: 'Sync already in progress',
        };
      }

      if (!storage || !storage.fetchCalendarEventsViaOAuth) {
        return { ok: false, error: 'Storage module unavailable' };
      }

      var syncStartTime = Date.now();
      var chromeStorage = getChromeStorage();
      if (chromeStorage) {
        chromeStorage.set('local', {
          yearly_sync_status: {
            inProgress: true,
            startTime: syncStartTime,
            lastError: null,
          },
        });
      }

      var savedSettings = null;
      if (storage && typeof storage.getSettings === 'function') {
        try {
          savedSettings = await storage.getSettings();
        } catch (_) {}
      }
      var defaultWindowDays =
        savedSettings &&
        typeof savedSettings.syncWindowDays === 'number' &&
        isFinite(savedSettings.syncWindowDays) &&
        savedSettings.syncWindowDays > 0
          ? Math.round(savedSettings.syncWindowDays)
          : 365;
      var syncDays = hasExplicitDays ? explicitDays : defaultWindowDays;
      var selectedCalendarIds =
        explicitSelectedCalendarIds !== null
          ? explicitSelectedCalendarIds
          : savedSettings && Array.isArray(savedSettings.selectedCalendarIds)
            ? savedSettings.selectedCalendarIds
            : null;

      clearPendingProgressBroadcast(true);
      var oauthOpts = {
        onProgress: function (progress) {
          broadcastSyncProgress(progress, syncStartTime);
        },
      };
      if (isSelectAccount) {
        oauthOpts.selectAccount = true;
      }
      if (includeOverdueLookback) {
        oauthOpts.includeOverdueLookback = true;
      }
      if (selectedCalendarIds !== null) {
        oauthOpts.selectedCalendarIds = selectedCalendarIds;
      }
      var res = await storage.fetchCalendarEventsViaOAuth(syncDays, isInteractive, oauthOpts);
      clearPendingProgressBroadcast(true);

      if (res && res.ok && res.data && res.data.sync) {
        var rawEvents = Array.isArray(res.data.sync.events) ? res.data.sync.events : [];
        var alreadyFilteredIgnored = Boolean(
          res.ignoredFiltered === true ||
          res.data.sync.ignoredFiltered === true ||
          res.source === 'oauth' ||
          res.data.sync.source === 'oauth'
        );
        var events = alreadyFilteredIgnored ? rawEvents : await filterIgnoredFromStorage(rawEvents);
        res.data.sync.events = events;
        var completedAt = Date.now();
        var isPartialFailure = Boolean(res.partialFailure || res.data.sync.partialFailure);
        var failedCalendars = Array.isArray(res.failedCalendars)
          ? res.failedCalendars
          : Array.isArray(res.data.sync.failedCalendars)
            ? res.data.sync.failedCalendars
            : [];
        if (isPartialFailure) {
          reportBackgroundIssue(
            'WARN',
            'Background sync completed with partial calendar failures',
            {
              interactive: isInteractive,
              days: syncDays,
              failedCalendars: failedCalendars,
              failedCount: failedCalendars.length,
            }
          );
        }
        var freshHistory =
          storage && typeof storage.getCelebrationHistory === 'function'
            ? await storage.getCelebrationHistory().catch(function () {
                return [];
              })
            : [];
        var freshSnoozedEvents = await getSnoozedEventsFromLocal(storage);
        updateToolbarBadge(events, savedSettings, {
          giftHistory: freshHistory,
          snoozedEvents: freshSnoozedEvents,
          storage: storage,
        });

        if (chromeStorage) {
          var syncStatusPayload = {
            inProgress: false,
            lastSyncTime: completedAt,
            celebrationCount: events.length,
            lastError: null,
          };
          if (isPartialFailure) {
            syncStatusPayload.partialFailure = true;
            syncStatusPayload.failedCalendars = failedCalendars;
          }
          var syncStatePayload = {
            yearly_sync_status: syncStatusPayload,
          };
          syncStatePayload[LAST_SYNC_AT_KEY] = completedAt;
          chromeStorage.set('local', syncStatePayload);
        }

        if (storage.saveSettings) {
          try {
            await storage.saveSettings({ hasConnectedCalendar: true });
          } catch (_) {}
        }

        if (shouldOpenCalendar) {
          await openOrFocusGoogleCalendar();
        }

        return res;
      } else {
        var errMsg = (res && res.error) || 'Failed to sync calendar events';
        reportBackgroundIssue(
          'ERROR',
          'Background sync failed: ' + errMsg,
          { interactive: isInteractive, days: syncDays },
          new Error(errMsg)
        );
        if (chromeStorage) {
          chromeStorage.set('local', {
            yearly_sync_status: {
              inProgress: false,
              lastError: errMsg,
            },
          });
        }
        return { ok: false, error: errMsg };
      }
    } catch (err) {
      var caughtMsg = err && err.message ? err.message : String(err);
      console.warn('[Yearly Background] Sync notice:', err);
      reportBackgroundIssue(
        'ERROR',
        'Background sync exception',
        { interactive: isInteractive, days: syncDays },
        err
      );
      var catchChromeStorage = getChromeStorage();
      if (catchChromeStorage) {
        catchChromeStorage.set('local', {
          yearly_sync_status: {
            inProgress: false,
            lastError: caughtMsg,
          },
        });
      }
      return { ok: false, error: caughtMsg };
    } finally {
      clearPendingProgressBroadcast(true);
      if (lockId) {
        await releaseSyncLock();
      }
      if (inFlightSyncPromise === runPromise) {
        inFlightSyncPromise = null;
        inFlightSyncInteractive = false;
      }
    }
  })();

  inFlightSyncPromise = runPromise;
  inFlightSyncInteractive = isInteractive;
  return runPromise;
}

function hasLegacyOAuthConsentInLocalStorage() {
  var chromeStorage = getChromeStorage();
  if (!chromeStorage || !chromeStorage.isAvailable('local', 'get')) {
    return Promise.resolve(false);
  }
  return chromeStorage.get('local', [OAUTH_CONSENTED_KEY]).then(function (getRes) {
    if (!getRes.ok) {
      return false;
    }
    return Boolean(getRes.data && getRes.data[OAUTH_CONSENTED_KEY] === true);
  });
}

async function shouldRunSilentBackgroundSync() {
  var storage = typeof AutoGifterStorage !== 'undefined' ? AutoGifterStorage : null;
  if (!storage && typeof require !== 'undefined') {
    try {
      storage = require('./storage.js');
    } catch (_) {}
  }
  if (storage && typeof storage.getSettings === 'function') {
    try {
      var settings = await storage.getSettings();
      if (settings && settings.hasConnectedCalendar === false) {
        return false;
      }
      if (settings && settings.hasConnectedCalendar === true) {
        return true;
      }
    } catch (_) {}
  }
  return hasLegacyOAuthConsentInLocalStorage();
}

if (typeof chrome !== 'undefined' && chrome.storage) {
  startupRecoveryPromise = recoverStaleSyncStateOnStartup();
  bulkImportStartupRecoveryPromise = recoverStaleBulkImportStateOnStartup();
}

if (typeof chrome !== 'undefined' && chrome.runtime) {
  if (chrome.runtime.onInstalled) {
    chrome.runtime.onInstalled.addListener(function (details) {
      if (chrome.alarms && chrome.alarms.create) {
        chrome.alarms.create(
          ALARM_NAME,
          {
            periodInMinutes: 1440, // Daily 24-hour rolling sync
          },
          function () {
            if (chrome.runtime && chrome.runtime.lastError) {
              console.warn(
                '[Yearly Background] Failed to create periodic sync alarm:',
                chrome.runtime.lastError.message
              );
              reportBackgroundIssue(
                'ERROR',
                'Failed to create periodic sync alarm: ' + chrome.runtime.lastError.message,
                { hook: 'onInstalled', alarmName: ALARM_NAME }
              );
            }
          }
        );
      }

      // Automatically open or focus Google Calendar when first installed;
      // skip silent OAuth sync until the user explicitly connects an account.
      if (details && details.reason === 'install') {
        openOrFocusGoogleCalendar();
        return;
      }

      shouldRunSilentBackgroundSync().then(function (canSync) {
        if (canSync) {
          performBackgroundSync();
        }
      });
      syncDigestAlarm();
    });
  }

  if (chrome.runtime.onStartup) {
    chrome.runtime.onStartup.addListener(function () {
      if (chrome.alarms && chrome.alarms.get) {
        chrome.alarms.get(ALARM_NAME, function (alarm) {
          if (chrome.runtime && chrome.runtime.lastError) {
            console.warn(
              '[Yearly Background] Failed to check periodic sync alarm:',
              chrome.runtime.lastError.message
            );
            reportBackgroundIssue(
              'ERROR',
              'Failed to check periodic sync alarm: ' + chrome.runtime.lastError.message,
              { hook: 'onStartup', alarmName: ALARM_NAME }
            );
            return;
          }
          if (!alarm && chrome.alarms.create) {
            chrome.alarms.create(
              ALARM_NAME,
              {
                periodInMinutes: 1440,
              },
              function () {
                if (chrome.runtime && chrome.runtime.lastError) {
                  console.warn(
                    '[Yearly Background] Failed to create periodic sync alarm on startup:',
                    chrome.runtime.lastError.message
                  );
                  reportBackgroundIssue(
                    'ERROR',
                    'Failed to create periodic sync alarm on startup: ' +
                      chrome.runtime.lastError.message,
                    { hook: 'onStartup', alarmName: ALARM_NAME }
                  );
                }
              }
            );
          }
        });
      }
      syncDigestAlarm();
      Promise.all([recoverStaleSyncStateOnStartup(), recoverStaleBulkImportStateOnStartup()]).then(
        function () {
          shouldRunSilentBackgroundSync().then(function (canSync) {
            if (canSync) {
              performBackgroundSync();
            }
          });
        }
      );
    });
  }

  if (chrome.alarms && chrome.alarms.onAlarm) {
    chrome.alarms.onAlarm.addListener(function (alarm) {
      if (chrome.runtime && chrome.runtime.lastError) {
        console.warn('[Yearly Background] Alarm listener error:', chrome.runtime.lastError.message);
        reportBackgroundIssue(
          'ERROR',
          'Alarm listener error: ' + chrome.runtime.lastError.message,
          { hook: 'onAlarm' }
        );
        return;
      }
      if (alarm && alarm.name === ALARM_NAME) {
        shouldRunSilentBackgroundSync().then(function (canSync) {
          if (canSync) {
            performBackgroundSync();
          }
        });
      } else if (alarm && alarm.name === DIGEST_ALARM_NAME) {
        handleDigestAlarm();
      } else if (alarm && alarm.name === QUIET_HOURS_WAKE_ALARM_NAME) {
        flushDeferredAlerts();
      } else if (alarm && alarm.name && alarm.name.indexOf(SNOOZE_ALARM_PREFIX) === 0) {
        handleSnoozeWakeAlarm(alarm.name);
      }
    });
  }

  if (chrome.notifications) {
    if (chrome.notifications.onClicked && chrome.notifications.onClicked.addListener) {
      chrome.notifications.onClicked.addListener(function (notificationId) {
        handleNotificationClicked(notificationId);
      });
    }
    if (chrome.notifications.onButtonClicked && chrome.notifications.onButtonClicked.addListener) {
      chrome.notifications.onButtonClicked.addListener(function (notificationId, buttonIndex) {
        handleNotificationButtonClicked(notificationId, buttonIndex);
      });
    }
  }

  if (
    typeof chrome !== 'undefined' &&
    chrome.storage &&
    chrome.storage.onChanged &&
    chrome.storage.onChanged.addListener
  ) {
    chrome.storage.onChanged.addListener(function (changes, areaName) {
      var isLocalOrUnspecified = !areaName || areaName === 'local';
      if (
        isLocalOrUnspecified &&
        changes &&
        (changes[GIFT_HISTORY_KEY] ||
          changes[IGNORED_EVENTS_KEY] ||
          changes[SNOOZED_EVENTS_KEY] ||
          changes[CACHED_CELEBRATIONS_KEY] ||
          changes[SETTINGS_KEY])
      ) {
        scheduleToolbarBadgeRecalculation();
      }
      if (
        changes &&
        (changes[SETTINGS_KEY] ||
          changes.desktopNotificationsEnabled ||
          changes.digestCadence ||
          changes.digestHour ||
          changes.remindersMuted)
      ) {
        syncDigestAlarm();
      }
    });
  }

  // Communication channel with popup and content scripts
  if (chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
      if (!message || typeof message !== 'object') return false;

      var action = message.action || message.type;
      if (action === 'TELEMETRY_APPEND_LOGS') {
        appendTelemetryLogs(message.entries).then(function (res) {
          sendResponse(res);
        });
        return true;
      }

      if (action === 'TELEMETRY_CLEAR_LOGS') {
        clearTelemetryLogs().then(function (res) {
          sendResponse(res);
        });
        return true;
      }

      if (action === 'sync_calendar_events' || action === 'trigger_sync') {
        var interactive = message.interactive !== false;
        var force = message.force !== undefined ? message.force === true : interactive;
        var days =
          typeof message.days === 'number' && isFinite(message.days) && message.days > 0
            ? Math.round(message.days)
            : undefined;
        var selectedCalendarIds = Array.isArray(message.selectedCalendarIds)
          ? message.selectedCalendarIds
          : undefined;
        var openCalendar = message.openCalendar === true;
        var selectAccount = message.selectAccount === true;
        var includeOverdueLookback = message.includeOverdueLookback === true;

        (async function () {
          try {
            var syncPayload = {
              interactive: interactive,
              force: force,
              openCalendar: openCalendar,
            };
            if (selectAccount) {
              syncPayload.selectAccount = true;
            }
            if (includeOverdueLookback) {
              syncPayload.includeOverdueLookback = true;
            }
            if (days !== undefined) {
              syncPayload.days = days;
            }
            if (selectedCalendarIds !== undefined) {
              syncPayload.selectedCalendarIds = selectedCalendarIds;
            }
            var syncRes = await performBackgroundSync(syncPayload);
            sendResponse(syncRes);
          } catch (err) {
            sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
          }
        })();
        return true; // Keep message channel open for async response
      }

      if (action === 'start_bulk_import') {
        (async function () {
          try {
            var startRes = await startBulkImportJob({
              format: message.format || 'csv',
              rows: Array.isArray(message.rows) ? message.rows : [],
              interactive: message.interactive !== false,
              recipientProfiles: message.recipientProfiles,
            });
            sendResponse(startRes);
          } catch (err) {
            sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
          }
        })();
        return true;
      }

      if (action === 'get_bulk_import_status') {
        (async function () {
          try {
            var statusRes = await getBulkImportStatus();
            sendResponse(statusRes);
          } catch (err) {
            sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
          }
        })();
        return true;
      }

      if (action === 'resume_bulk_import') {
        (async function () {
          try {
            var resumeRes = await resumeBulkImportJob({
              interactive: message.interactive !== false,
              retryFailed: message.retryFailed === true,
              rowIds: Array.isArray(message.rowIds) ? message.rowIds : undefined,
              recipientProfiles: message.recipientProfiles,
            });
            sendResponse(resumeRes);
          } catch (err) {
            sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
          }
        })();
        return true;
      }

      if (action === 'clear_bulk_import_job') {
        (async function () {
          try {
            var clearRes = await clearBulkImportJob();
            sendResponse(clearRes);
          } catch (err) {
            sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
          }
        })();
        return true;
      }

      if (action === 'SEND_TEST_DESKTOP_ALERT') {
        sendTestDesktopNotification().then(
          function (res) {
            sendResponse(res);
          },
          function (err) {
            sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
          }
        );
        return true;
      }

      if (action === 'SYNC_DIGEST_ALARM') {
        syncDigestAlarm(null, message.settings || null).then(
          function (res) {
            sendResponse(res);
          },
          function (err) {
            sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
          }
        );
        return true;
      }

      if (action === 'open_calendar') {
        (async function () {
          try {
            var tab = await openOrFocusGoogleCalendar();
            sendResponse({ ok: true, tab: tab });
          } catch (err) {
            sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
          }
        })();
        return true;
      }

      if (action === 'SUPPRESS_EVENT_REMINDERS' || action === 'RESTORE_EVENT_REMINDERS') {
        (async function () {
          try {
            var storage = typeof AutoGifterStorage !== 'undefined' ? AutoGifterStorage : null;
            if (!storage) {
              sendResponse({ ok: false, skipped: true, reason: 'storage_unavailable' });
              return;
            }
            var eventItem = message.event || null;
            var res =
              action === 'SUPPRESS_EVENT_REMINDERS' &&
              typeof storage.suppressEventReminders === 'function'
                ? await storage.suppressEventReminders(eventItem, { interactive: false })
                : action === 'RESTORE_EVENT_REMINDERS' &&
                    typeof storage.restoreEventReminders === 'function'
                  ? await storage.restoreEventReminders(eventItem, { interactive: false })
                  : { ok: false, skipped: true, reason: 'unsupported' };
            sendResponse(res);
          } catch (err) {
            sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
          }
        })();
        return true;
      }

      if (action === 'RESOLVE_CELEBRATION_EVENT') {
        (async function () {
          try {
            var storage = typeof AutoGifterStorage !== 'undefined' ? AutoGifterStorage : null;
            if (!storage || typeof storage.resolveCelebrationEvent !== 'function') {
              sendResponse({ ok: false, error: 'Storage service unavailable.' });
              return;
            }
            var res = await storage.resolveCelebrationEvent(
              {
                eventId: message.eventId || (message.event && message.event.id) || '',
                calendarId:
                  message.calendarId || (message.event && message.event.calendarId) || 'primary',
              },
              { interactive: message.interactive === true }
            );
            sendResponse(res);
          } catch (err) {
            sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
          }
        })();
        return true;
      }

      if (
        action === 'UPDATE_CELEBRATION_EVENT' ||
        action === 'DELETE_CELEBRATION_EVENT' ||
        action === 'RESTORE_DELETED_CELEBRATION' ||
        action === 'UNDO_CELEBRATION_EDIT'
      ) {
        (async function () {
          try {
            var storage = typeof AutoGifterStorage !== 'undefined' ? AutoGifterStorage : null;
            if (!storage) {
              sendResponse({ ok: false, error: 'Storage service unavailable.' });
              return;
            }
            var interactiveOpt = message.interactive !== false;
            var res;
            if (action === 'UPDATE_CELEBRATION_EVENT') {
              res = await storage.updateCelebrationEvent(message.event, message.updates, {
                interactive: interactiveOpt,
              });
            } else if (action === 'DELETE_CELEBRATION_EVENT') {
              res = await storage.deleteCelebrationEvent(message.event, {
                interactive: interactiveOpt,
              });
            } else if (action === 'RESTORE_DELETED_CELEBRATION') {
              res = await storage.restoreDeletedCelebrationEvent(message.snapshot, {
                interactive: interactiveOpt,
              });
            } else {
              res = await storage.undoCelebrationEdit(message.snapshot, {
                interactive: interactiveOpt,
              });
            }
            if (res && res.ok) {
              await recalculateToolbarBadge();
            }
            sendResponse(res);
          } catch (err) {
            sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
          }
        })();
        return true;
      }

      return false;
    });
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    performBackgroundSync: performBackgroundSync,
    shouldRunSilentBackgroundSync: shouldRunSilentBackgroundSync,
    recoverStaleBulkImportStateOnStartup: recoverStaleBulkImportStateOnStartup,
    clearOrphanedBulkImportLockOnStartup: clearOrphanedBulkImportLockOnStartup,
    startBulkImportJob: startBulkImportJob,
    resumeBulkImportJob: resumeBulkImportJob,
    getBulkImportStatus: getBulkImportStatus,
    getBulkImportJob: getBulkImportJob,
    clearBulkImportJob: clearBulkImportJob,
    openOrFocusGoogleCalendar: openOrFocusGoogleCalendar,
    updateToolbarBadge: updateToolbarBadge,
    recalculateToolbarBadge: recalculateToolbarBadge,
    handleSnoozeWakeAlarm: handleSnoozeWakeAlarm,
    isWithinQuietHours: isWithinQuietHours,
    computeQuietHoursEndTimestamp: computeQuietHoursEndTimestamp,
    computeNextDigestTimestamp: computeNextDigestTimestamp,
    syncDigestAlarm: syncDigestAlarm,
    handleDigestAlarm: handleDigestAlarm,
    flushDeferredAlerts: flushDeferredAlerts,
    sendTestDesktopNotification: sendTestDesktopNotification,
    handleNotificationClicked: handleNotificationClicked,
    handleNotificationButtonClicked: handleNotificationButtonClicked,
    buildSnoozeWakeNotification: buildSnoozeWakeNotification,
    buildDigestNotification: buildDigestNotification,
    filterUpcomingCelebrationsForDigest: filterUpcomingCelebrationsForDigest,
    dispatchDesktopNotification: dispatchDesktopNotification,
    hasNotificationBeenSent: hasNotificationBeenSent,
    markNotificationSent: markNotificationSent,
    appendTelemetryLogs: appendTelemetryLogs,
    ALARM_NAME: ALARM_NAME,
    DIGEST_ALARM_NAME: DIGEST_ALARM_NAME,
    QUIET_HOURS_WAKE_ALARM_NAME: QUIET_HOURS_WAKE_ALARM_NAME,
    NOTIFICATION_DEDUP_KEY: NOTIFICATION_DEDUP_KEY,
    DEFERRED_ALERTS_KEY: DEFERRED_ALERTS_KEY,
    NOTIFICATION_META_KEY: NOTIFICATION_META_KEY,
    SNOOZE_ALARM_PREFIX: SNOOZE_ALARM_PREFIX,
    SNOOZED_EVENTS_KEY: SNOOZED_EVENTS_KEY,
    SYNC_LOCK_KEY: SYNC_LOCK_KEY,
    BULK_IMPORT_JOB_KEY: BULK_IMPORT_JOB_KEY,
    BULK_IMPORT_LOCK_KEY: BULK_IMPORT_LOCK_KEY,
    BULK_IMPORT_LOCK_STALE_MS: BULK_IMPORT_LOCK_STALE_MS,
    BULK_IMPORT_LOCK_HEARTBEAT_INTERVAL_MS: BULK_IMPORT_LOCK_HEARTBEAT_INTERVAL_MS,
    BULK_IMPORT_CHECKPOINT_BATCH_SIZE: BULK_IMPORT_CHECKPOINT_BATCH_SIZE,
    BULK_IMPORT_CHECKPOINT_INTERVAL_MS: BULK_IMPORT_CHECKPOINT_INTERVAL_MS,
    OAUTH_CONSENTED_KEY: OAUTH_CONSENTED_KEY,
    SYNC_LOCK_STALE_MS: SYNC_LOCK_STALE_MS,
    SYNC_LOCK_HEARTBEAT_INTERVAL_MS: SYNC_LOCK_HEARTBEAT_INTERVAL_MS,
    LAST_SYNC_AT_KEY: LAST_SYNC_AT_KEY,
    SYNC_COOLDOWN_MS: SYNC_COOLDOWN_MS,
  };
}
