/**
 * Auto-Gifter Observability Engine (Google Apps Script & Node.js compatible)
 *
 * Responsibilities:
 * - Structured logging with severity levels (DEBUG, INFO, WARN, ERROR, CRITICAL).
 * - Execution duration measurement (measure).
 * - Integration with Google Cloud Logging (Stackdriver) only.
 * - Zero external webhook or email alert dispatches.
 */

/* global Utilities, console, PiiRedactor, PropertiesService, LockService */

var _pii =
  typeof PiiRedactor !== 'undefined'
    ? PiiRedactor
    : typeof require !== 'undefined'
      ? (function () {
          try {
            return require('./PiiRedactor');
          } catch (_) {
            return null;
          }
        })()
      : null;

function getPiiRedactor() {
  if (_pii) return _pii;
  if (typeof PiiRedactor !== 'undefined') return PiiRedactor;
  return null;
}

var HEALTH_LOGS_PROP_KEY = 'AUTOGIFTER_HEALTH_LOGS';
var GIFT_HISTORY_PROP_KEY = 'AUTOGIFTER_GIFT_HISTORY';
var MAX_PROPERTY_BYTES = 7500;
var MAX_HEALTH_LOG_ENTRIES = 25;
var MAX_GIFT_HISTORY_ENTRIES = 30;
var USER_LOCK_TIMEOUT_MS = 2000;
var _obsUserLockDepth = 0;

/**
 * Serializes UserProperties ring-buffer mutations under LockService.getUserLock()
 * with re-entrancy support and fail-open fallback when LockService is unavailable
 * or already held by an outer execution context.
 *
 * @param {Function} fn
 * @return {*}
 */
function withObservabilityUserLock(fn) {
  if (_obsUserLockDepth > 0) {
    return fn();
  }
  if (
    typeof LockService === 'undefined' ||
    !LockService ||
    typeof LockService.getUserLock !== 'function'
  ) {
    return fn();
  }
  var lock = null;
  var acquired = false;
  try {
    lock = LockService.getUserLock();
    if (!lock || typeof lock.tryLock !== 'function') {
      return fn();
    }
    if (typeof lock.hasLock === 'function' && lock.hasLock()) {
      return fn();
    }
    acquired = Boolean(lock.tryLock(USER_LOCK_TIMEOUT_MS));
    if (!acquired) {
      console.warn(
        '[Observability] Could not acquire user lock within ' +
          USER_LOCK_TIMEOUT_MS +
          'ms; proceeding without lock.'
      );
      return fn();
    }
  } catch (lockErr) {
    console.warn(
      '[Observability] LockService unavailable, proceeding without lock: ' +
        (lockErr && lockErr.message ? lockErr.message : String(lockErr))
    );
    return fn();
  }

  _obsUserLockDepth++;
  try {
    return fn();
  } finally {
    _obsUserLockDepth--;
    if (acquired && lock && typeof lock.releaseLock === 'function') {
      try {
        lock.releaseLock();
      } catch (_) {}
    }
  }
}

/**
 * Computes UTF-8 byte length of a string using Apps Script Utilities.newBlob
 * with Node Buffer and TextEncoder fallbacks.
 *
 * @param {string} str
 * @return {number}
 */
function utf8ByteLength(str) {
  if (!str) return 0;
  var text = String(str);
  try {
    if (typeof Utilities !== 'undefined' && Utilities && typeof Utilities.newBlob === 'function') {
      return Utilities.newBlob(text).getBytes().length;
    }
    if (
      typeof globalThis !== 'undefined' &&
      globalThis.Buffer &&
      typeof globalThis.Buffer.byteLength === 'function'
    ) {
      return globalThis.Buffer.byteLength(text, 'utf8');
    }
    if (typeof globalThis !== 'undefined' && typeof globalThis.TextEncoder === 'function') {
      return new globalThis.TextEncoder().encode(text).length;
    }
  } catch (_) {
    // Fall back to conservative UTF-16 estimate below
  }
  return text.length * 2;
}

/**
 * Reads a JSON array ring buffer from PropertiesService.getUserProperties(),
 * or from an optional preloaded UserProperties map to avoid redundant RPCs.
 * Logs storage or parse errors explicitly to Google Cloud Logging via console.error.
 *
 * @param {string} propKey
 * @param {Object<string, string>|null} [preloadedUserProps]
 * @return {Array<Object>}
 */
function readBoundedUserRingBuffer(propKey, preloadedUserProps) {
  try {
    var raw = null;
    if (preloadedUserProps && typeof preloadedUserProps === 'object') {
      raw = preloadedUserProps[propKey];
    } else {
      if (
        typeof PropertiesService === 'undefined' ||
        !PropertiesService ||
        !PropertiesService.getUserProperties
      ) {
        return [];
      }
      raw = PropertiesService.getUserProperties().getProperty(propKey);
    }
    if (!raw) return [];
    var parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error(
      '[Observability] Failed to read user property "' +
        propKey +
        '": ' +
        (err && err.message ? err.message : String(err))
    );
    return [];
  }
}

/**
 * Appends a record to a bounded JSON ring buffer in PropertiesService.getUserProperties(),
 * trimming oldest entries to stay under both maxEntries and MAX_PROPERTY_BYTES (< 9 KB limit).
 * Logs any persistence failure explicitly to Google Cloud Logging via console.error.
 *
 * @param {string} propKey
 * @param {Object} record
 * @param {number} maxEntries
 * @return {boolean}
 */
function appendBoundedUserRingBuffer(propKey, record, maxEntries) {
  if (
    typeof PropertiesService === 'undefined' ||
    !PropertiesService ||
    !PropertiesService.getUserProperties
  ) {
    return false;
  }
  return withObservabilityUserLock(function () {
    try {
      var userProps = PropertiesService.getUserProperties();
      var existing = [];
      var raw = userProps.getProperty(propKey);
      if (raw) {
        try {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            existing = parsed;
          }
        } catch (parseErr) {
          console.error(
            '[Observability] Corrupted JSON in user property "' +
              propKey +
              '", resetting ring buffer: ' +
              (parseErr && parseErr.message ? parseErr.message : String(parseErr))
          );
          existing = [];
        }
      }

      existing.push(record);

      while (existing.length > maxEntries) {
        existing.shift();
      }

      var serialized = JSON.stringify(existing);
      while (existing.length > 1 && utf8ByteLength(serialized) > MAX_PROPERTY_BYTES) {
        existing.shift();
        serialized = JSON.stringify(existing);
      }

      if (utf8ByteLength(serialized) > MAX_PROPERTY_BYTES) {
        return false;
      }

      userProps.setProperty(propKey, serialized);
      return true;
    } catch (err) {
      console.error(
        '[Observability] Failed to persist user property "' +
          propKey +
          '": ' +
          (err && err.message ? err.message : String(err))
      );
      return false;
    }
  });
}

/**
 * Determines whether a structured log entry should be persisted to the
 * bounded UserProperties health logs ring buffer.
 *
 * Only WARN, ERROR, CRITICAL, or explicit milestone opt-in (meta.persistHealthLog === true)
 * entries are persisted; routine DEBUG/INFO logs go to Cloud Logging only.
 *
 * @param {string} severity
 * @param {Object} [meta]
 * @return {boolean}
 */
function shouldPersistHealthLog(severity, meta) {
  var level = String(severity || 'INFO').toUpperCase();
  if (level === 'WARN' || level === 'ERROR' || level === 'CRITICAL') {
    return true;
  }
  return Boolean(meta && meta.persistHealthLog === true);
}

/**
 * Records a compact, PII-redacted diagnostic log entry in UserProperties ring buffer.
 *
 * @param {Object} entry
 * @param {Object} [options]
 * @param {boolean} [options.alreadyRedacted] Set true internally when entry was already redacted
 * @return {boolean}
 */
function recordHealthLog(entry, options) {
  var skipRedaction = Boolean(options && options.alreadyRedacted === true);
  var safe;
  if (skipRedaction) {
    safe = entry || {};
  } else {
    var redactor = getPiiRedactor();
    safe = redactor && redactor.redactEntry ? redactor.redactEntry(entry || {}) : entry || {};
  }
  var compact = {
    traceId: String(safe.traceId || '').slice(0, 12),
    timestamp: String(safe.timestamp || new Date().toISOString()).slice(0, 32),
    surface: String(safe.surface || 'gas_addon').slice(0, 24),
    severity: String(safe.severity || 'INFO').slice(0, 12),
    component: String(safe.component || 'General').slice(0, 60),
    message: String(safe.message || '').slice(0, 200),
  };
  if (typeof safe.durationMs === 'number') {
    compact.durationMs = safe.durationMs;
  }
  return appendBoundedUserRingBuffer(HEALTH_LOGS_PROP_KEY, compact, MAX_HEALTH_LOG_ENTRIES);
}

/**
 * Retrieves recent diagnostic health logs from UserProperties ring buffer (newest first).
 *
 * @param {number} [limit=25]
 * @return {Array<Object>}
 */
function getHealthLogs(limit) {
  var items = readBoundedUserRingBuffer(HEALTH_LOGS_PROP_KEY);
  var reversed = items.slice().reverse();
  if (typeof limit === 'number' && limit > 0) {
    return reversed.slice(0, limit);
  }
  return reversed;
}

function resolveGiftHistoryYear(obj) {
  if (obj && typeof obj.year === 'number' && isFinite(obj.year) && obj.year >= 1970) {
    return Math.round(obj.year);
  }
  var dateStr = (obj && (obj.eventDate || obj.date)) || '';
  if (dateStr) {
    var m = String(dateStr)
      .trim()
      .match(/^(\d{4})-(\d{2})-(\d{2})/);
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

function normalizeGiftRecipient(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normalizeGiftDate(dateStr) {
  if (!dateStr) return '';
  var str = String(dateStr).trim();
  var m = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[1] + '-' + m[2] + '-' + m[3];
  return '';
}

/**
 * Matches a gift history entry against a query using (eventId, year)
 * with fallback to (recipientName, eventDate) so annual celebrations reset next year.
 *
 * @param {Object} record
 * @param {Object} target
 * @return {boolean}
 */
function matchesGiftHistoryEntry(record, target) {
  if (!record || !target || record.status === 'undone') return false;
  if (resolveGiftHistoryYear(record) !== resolveGiftHistoryYear(target)) return false;

  var recEventId = String(record.eventId || '').trim();
  var targetEventId = String(target.eventId || target.id || '').trim();
  if (recEventId && targetEventId && recEventId === targetEventId) {
    return true;
  }

  var recName = normalizeGiftRecipient(record.recipientName);
  var targetName = normalizeGiftRecipient(target.recipientName);
  if (!recName || !targetName || recName !== targetName) {
    return false;
  }

  var recDate = normalizeGiftDate(record.eventDate || record.date);
  var targetDate = normalizeGiftDate(target.eventDate || target.date);
  if (recDate && targetDate) {
    return recDate === targetDate;
  }
  return false;
}

/**
 * Persists a full bounded array to PropertiesService.getUserProperties().
 *
 * @param {string} propKey
 * @param {Array<Object>} list
 * @param {number} maxEntries
 * @return {boolean}
 */
function writeBoundedUserRingBuffer(propKey, list, maxEntries) {
  if (
    typeof PropertiesService === 'undefined' ||
    !PropertiesService ||
    !PropertiesService.getUserProperties
  ) {
    return false;
  }
  return withObservabilityUserLock(function () {
    try {
      var existing = Array.isArray(list) ? list.slice() : [];
      while (existing.length > maxEntries) {
        existing.shift();
      }
      var serialized = JSON.stringify(existing);
      while (existing.length > 1 && utf8ByteLength(serialized) > MAX_PROPERTY_BYTES) {
        existing.shift();
        serialized = JSON.stringify(existing);
      }
      if (utf8ByteLength(serialized) > MAX_PROPERTY_BYTES) {
        return false;
      }
      PropertiesService.getUserProperties().setProperty(propKey, serialized);
      return true;
    } catch (err) {
      console.error(
        '[Observability] Failed to persist user property "' +
          propKey +
          '": ' +
          (err && err.message ? err.message : String(err))
      );
      return false;
    }
  });
}

/**
 * Records a gift-sent history item in UserProperties ring buffer.
 *
 * @param {Object} record
 * @return {boolean}
 */
function recordGiftHistory(record) {
  var item = record || {};
  var normalizedDate = normalizeGiftDate(item.eventDate || item.date);
  var compact = {
    timestamp: String(item.timestamp || new Date().toISOString()).slice(0, 32),
    eventId: String(item.eventId || '').slice(0, 64),
    recipientName: String(item.recipientName || 'Friend').slice(0, 60),
    celebrationType: String(item.celebrationType || 'birthday').slice(0, 32),
    status: String(item.status || 'sent').slice(0, 24),
  };
  if (item.calendarId) {
    var trimmedCalId = String(item.calendarId).trim();
    if (trimmedCalId) {
      compact.calendarId = trimmedCalId.slice(0, 128);
    }
  }
  if (normalizedDate) {
    compact.eventDate = normalizedDate;
  }
  if (typeof item.year === 'number' && isFinite(item.year) && item.year >= 1970) {
    compact.year = Math.round(item.year);
  } else if (normalizedDate) {
    compact.year = resolveGiftHistoryYear({ eventDate: normalizedDate });
  }
  if (item.giftName) {
    compact.giftName = String(item.giftName).slice(0, 60);
  }
  if (item.brand) {
    compact.brand = String(item.brand).slice(0, 40);
  }

  // Deduplicate only when an explicit eventId or eventDate is present so ring-buffer stress tests remain intact
  return withObservabilityUserLock(function () {
    if (compact.eventId || compact.eventDate) {
      var existing = readBoundedUserRingBuffer(GIFT_HISTORY_PROP_KEY);
      var filtered = existing.filter(function (entry) {
        return !matchesGiftHistoryEntry(entry, compact);
      });
      filtered.push(compact);
      return writeBoundedUserRingBuffer(GIFT_HISTORY_PROP_KEY, filtered, MAX_GIFT_HISTORY_ENTRIES);
    }

    return appendBoundedUserRingBuffer(GIFT_HISTORY_PROP_KEY, compact, MAX_GIFT_HISTORY_ENTRIES);
  });
}

/**
 * Removes matching gift-sent record(s) from UserProperties ring buffer (Undo action).
 *
 * @param {Object} query
 * @return {boolean} true if at least one record was removed
 */
function removeGiftHistory(query) {
  if (!query) return false;
  return withObservabilityUserLock(function () {
    var existing = readBoundedUserRingBuffer(GIFT_HISTORY_PROP_KEY);
    var next = existing.filter(function (entry) {
      return !matchesGiftHistoryEntry(entry, query);
    });
    if (next.length === existing.length) {
      return false;
    }
    return writeBoundedUserRingBuffer(GIFT_HISTORY_PROP_KEY, next, MAX_GIFT_HISTORY_ENTRIES);
  });
}

/**
 * Retrieves recent gift history records from UserProperties ring buffer (newest first).
 *
 * @param {number} [limit=30]
 * @param {Object<string, string>|null} [preloadedUserProps]
 * @return {Array<Object>}
 */
function getGiftHistory(limit, preloadedUserProps) {
  var items = readBoundedUserRingBuffer(GIFT_HISTORY_PROP_KEY, preloadedUserProps);
  var reversed = items.slice().reverse();
  if (typeof limit === 'number' && limit > 0) {
    return reversed.slice(0, limit);
  }
  return reversed;
}

/**
 * Alias for getGiftHistory for parity across surfaces.
 *
 * @param {number} [limit=30]
 * @param {Object<string, string>|null} [preloadedUserProps]
 * @return {Array<Object>}
 */
function getCelebrationHistory(limit, preloadedUserProps) {
  return getGiftHistory(limit, preloadedUserProps);
}

/**
 * Finds the matching sent gift record for an event/celebration in the given year.
 *
 * @param {Object} query
 * @param {Object<string, string>|Array<Object>|null} [preloadedUserProps]
 * @return {Object|null}
 */
function findGiftHistoryRecord(query, preloadedUserProps) {
  if (!query) return null;
  var items = Array.isArray(preloadedUserProps)
    ? preloadedUserProps
    : getGiftHistory(undefined, preloadedUserProps);
  for (var i = 0; i < items.length; i++) {
    if (matchesGiftHistoryEntry(items[i], query)) {
      return items[i];
    }
  }
  return null;
}

/**
 * Returns true if the event/celebration is marked as Gift Sent for its occurrence year.
 *
 * @param {Object} query
 * @param {Object<string, string>|Array<Object>|null} [preloadedUserProps]
 * @return {boolean}
 */
function isCelebrationGiftSent(query, preloadedUserProps) {
  return Boolean(findGiftHistoryRecord(query, preloadedUserProps));
}
/**
 * Generates an 8-character trace identifier.
 *
 * @return {string}
 */
function generateTraceId() {
  if (typeof Utilities !== 'undefined' && Utilities.getUuid) {
    return Utilities.getUuid().slice(0, 8);
  }
  return Math.random().toString(36).substring(2, 10);
}

/**
 * Main structured logger.
 * Writes JSON-structured entries strictly to Google Cloud Logging (Stackdriver)
 * via console methods with zero external HTTP or email transmissions.
 *
 * @param {string} severity 'DEBUG'|'INFO'|'WARN'|'ERROR'|'CRITICAL'
 * @param {string} component Component name (e.g. 'AddOn', 'DailyScan', 'Extension')
 * @param {string} message Summary of the log event
 * @param {Object} [meta] Optional metadata (duration, count, etc.)
 * @param {Error|Object} [error] Optional error instance
 * @param {string} [surface] Optional surface identifier ('gas_addon'|'gas_trigger'|'extension')
 * @return {Object} The structured log entry
 */
function log(severity, component, message, meta, error, surface) {
  var entry = {
    traceId: generateTraceId(),
    timestamp: new Date().toISOString(),
    surface: surface || 'gas_addon',
    severity: severity || 'INFO',
    component: component || 'General',
    message: message || '',
    meta: meta || {},
  };

  if (meta && typeof meta.durationMs === 'number') {
    entry.durationMs = meta.durationMs;
  }

  if (error) {
    entry.error = {
      name: error.name || 'Error',
      message: error.message || String(error),
      stack: error.stack || null,
    };
  }

  // Apply PII redaction once before writing to Google Cloud Logging (Stackdriver)
  var redactor = getPiiRedactor();
  var wasRedacted = false;
  if (redactor && redactor.redactEntry) {
    entry = redactor.redactEntry(entry);
    wasRedacted = true;
  }

  // Output to standard console (Google Cloud Logging / Stackdriver)
  var normalizedSeverity = String(entry.severity || 'INFO').toUpperCase();
  var logPayload = JSON.stringify(entry);
  if (normalizedSeverity === 'CRITICAL' || normalizedSeverity === 'ERROR') {
    console.error(logPayload);
  } else if (normalizedSeverity === 'WARN') {
    console.warn(logPayload);
  } else {
    console.log(logPayload);
  }

  // Persist compact entry to bounded UserProperties ring buffer (local-only, < 9 KB)
  // only for WARN/ERROR/CRITICAL or explicit milestone opt-in (meta.persistHealthLog === true)
  if (shouldPersistHealthLog(normalizedSeverity, meta)) {
    try {
      recordHealthLog(entry, { alreadyRedacted: wasRedacted });
    } catch (persistErr) {
      console.error(
        '[Observability] Failed to record health log: ' +
          (persistErr && persistErr.message ? persistErr.message : String(persistErr))
      );
    }
  }

  return entry;
}

/**
 * Measures synchronous execution time and logs outcome.
 *
 * @param {string} component
 * @param {string} operationName
 * @param {Function} fn
 * @param {string} [surface]
 * @return {*} Result of fn()
 */
function measure(component, operationName, fn, surface) {
  var start = new Date().getTime();
  try {
    var result = fn();
    var duration = new Date().getTime() - start;
    log(
      'INFO',
      component,
      operationName + ' succeeded (' + duration + 'ms)',
      { durationMs: duration },
      null,
      surface
    );
    return result;
  } catch (err) {
    var errDuration = new Date().getTime() - start;
    log(
      'ERROR',
      component,
      operationName + ' failed (' + errDuration + 'ms): ' + (err.message || err),
      { durationMs: errDuration },
      err,
      surface
    );
    throw err;
  }
}

var Observability = {
  HEALTH_LOGS_PROP_KEY: HEALTH_LOGS_PROP_KEY,
  GIFT_HISTORY_PROP_KEY: GIFT_HISTORY_PROP_KEY,
  MAX_PROPERTY_BYTES: MAX_PROPERTY_BYTES,
  MAX_HEALTH_LOG_ENTRIES: MAX_HEALTH_LOG_ENTRIES,
  MAX_GIFT_HISTORY_ENTRIES: MAX_GIFT_HISTORY_ENTRIES,
  log: log,
  measure: measure,
  writeBoundedUserRingBuffer: writeBoundedUserRingBuffer,
  recordHealthLog: recordHealthLog,
  getHealthLogs: getHealthLogs,
  recordGiftHistory: recordGiftHistory,
  removeGiftHistory: removeGiftHistory,
  getGiftHistory: getGiftHistory,
  getCelebrationHistory: getCelebrationHistory,
  findGiftHistoryRecord: findGiftHistoryRecord,
  isCelebrationGiftSent: isCelebrationGiftSent,
  matchesGiftHistoryEntry: matchesGiftHistoryEntry,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = Observability;
}
