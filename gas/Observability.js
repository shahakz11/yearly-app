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
var GIFT_TRACKER_STATUSES = ['ordered', 'shipped', 'delivered', 'thanked'];
var MAX_GIFT_THANK_YOU_NOTE_LENGTH = 140;
var MAX_GIFT_URL_LENGTH = 200;
var MAX_GIFT_CODE_LENGTH = 32;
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
      return writeBoundedUserRingBuffer(propKey, existing, maxEntries);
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
 * Reads a bounded UserProperties ring buffer newest-first, optionally normalizing
 * entries and slicing to a positive limit.
 *
 * @param {string} propKey
 * @param {number} [limit]
 * @param {Object<string, string>|null} [preloadedUserProps]
 * @param {Function} [transformFn]
 * @return {Array<Object>}
 */
function readNewestFirstRingBuffer(propKey, limit, preloadedUserProps, transformFn) {
  var items = readBoundedUserRingBuffer(propKey, preloadedUserProps);
  var reversed = items.slice().reverse();
  if (typeof transformFn === 'function') {
    reversed = reversed.map(transformFn).filter(Boolean);
  }
  if (typeof limit === 'number' && limit > 0) {
    return reversed.slice(0, limit);
  }
  return reversed;
}

/**
 * Retrieves recent diagnostic health logs from UserProperties ring buffer (newest first).
 *
 * @param {number} [limit=25]
 * @return {Array<Object>}
 */
function getHealthLogs(limit) {
  return readNewestFirstRingBuffer(HEALTH_LOGS_PROP_KEY, limit);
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
 * Normalizes a gift fulfillment status, mapping legacy 'sent' records to 'ordered'.
 *
 * @param {string} status
 * @return {string}
 */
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

/**
 * Validates and sanitizes an optional https:// URL for tracking or reorder links.
 *
 * @param {string} url
 * @param {number} [maxLen=200]
 * @return {string}
 */
function sanitizeHttpsGiftUrl(url, maxLen) {
  if (url === null || url === undefined) return '';
  var trimmed = String(url).trim();
  if (!trimmed) return '';
  var limit = typeof maxLen === 'number' && maxLen > 0 ? maxLen : MAX_GIFT_URL_LENGTH;
  if (trimmed.length > limit) {
    trimmed = trimmed.slice(0, limit);
  }
  if (!/^https:\/\//i.test(trimmed)) return '';
  if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:[/?#][^\s]*)?$/i.test(trimmed)) {
    return '';
  }
  return trimmed;
}

/**
 * Sanitizes a gift thank-you note and caps it at 140 characters.
 *
 * @param {string} note
 * @return {string}
 */
function sanitizeGiftThankYouNote(note) {
  if (note === null || note === undefined) return '';
  return String(note)
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, MAX_GIFT_THANK_YOU_NOTE_LENGTH);
}

/**
 * Sanitizes a FloristOne product code.
 *
 * @param {string} code
 * @return {string}
 */
function sanitizeGiftCode(code) {
  if (code === null || code === undefined) return '';
  return String(code)
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, MAX_GIFT_CODE_LENGTH);
}

/**
 * Normalizes a gift history entry on read so legacy 'sent' records map cleanly to 'ordered'.
 *
 * @param {Object} entry
 * @return {Object|null}
 */
function normalizeGiftHistoryEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  var copy = {};
  for (var k in entry) {
    if (Object.prototype.hasOwnProperty.call(entry, k)) {
      copy[k] = entry[k];
    }
  }
  copy.status = normalizeGiftStatus(entry.status);
  var cleanTracking = sanitizeHttpsGiftUrl(entry.trackingUrl, MAX_GIFT_URL_LENGTH);
  if (cleanTracking) {
    copy.trackingUrl = cleanTracking;
  } else {
    delete copy.trackingUrl;
  }
  var cleanNote = sanitizeGiftThankYouNote(entry.thankYouNote);
  if (cleanNote) {
    copy.thankYouNote = cleanNote;
  } else {
    delete copy.thankYouNote;
  }
  var cleanCode = sanitizeGiftCode(entry.giftCode);
  if (cleanCode) {
    copy.giftCode = cleanCode;
  } else {
    delete copy.giftCode;
  }
  var cleanReorder = sanitizeHttpsGiftUrl(entry.reorderUrl, MAX_GIFT_URL_LENGTH);
  if (cleanReorder) {
    copy.reorderUrl = cleanReorder;
  } else {
    delete copy.reorderUrl;
  }
  return copy;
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
    status: normalizeGiftStatus(item.status),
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
  var cleanTracking = sanitizeHttpsGiftUrl(item.trackingUrl, MAX_GIFT_URL_LENGTH);
  if (cleanTracking) {
    compact.trackingUrl = cleanTracking;
  }
  var cleanNote = sanitizeGiftThankYouNote(item.thankYouNote);
  if (cleanNote) {
    compact.thankYouNote = cleanNote;
  }
  var cleanCode = sanitizeGiftCode(item.giftCode);
  if (cleanCode) {
    compact.giftCode = cleanCode;
  }
  var cleanReorder = sanitizeHttpsGiftUrl(item.reorderUrl, MAX_GIFT_URL_LENGTH);
  if (cleanReorder) {
    compact.reorderUrl = cleanReorder;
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
 * Updates an existing gift history entry in place by record key or query.
 *
 * @param {Object|string} query
 * @param {Object} updates
 * @return {{ ok: boolean, record?: Object, error?: string }}
 */
function updateGiftHistory(query, updates) {
  if (!query || !updates || typeof updates !== 'object') {
    return { ok: false, error: 'Missing query or updates.' };
  }
  if (updates.trackingUrl !== undefined && updates.trackingUrl !== null) {
    var rawTracking = String(updates.trackingUrl).trim();
    if (rawTracking && !sanitizeHttpsGiftUrl(rawTracking, MAX_GIFT_URL_LENGTH)) {
      return { ok: false, error: 'Tracking URL must be a valid https:// URL.' };
    }
  }
  if (updates.reorderUrl !== undefined && updates.reorderUrl !== null) {
    var rawReorder = String(updates.reorderUrl).trim();
    if (rawReorder && !sanitizeHttpsGiftUrl(rawReorder, MAX_GIFT_URL_LENGTH)) {
      return { ok: false, error: 'Reorder URL must be a valid https:// URL.' };
    }
  }

  return withObservabilityUserLock(function () {
    var existing = readBoundedUserRingBuffer(GIFT_HISTORY_PROP_KEY);
    var keyStr = typeof query === 'string' ? query.trim() : '';
    var queryObj = typeof query === 'object' ? query : null;
    var targetIdx = -1;

    for (var i = existing.length - 1; i >= 0; i--) {
      var rec = existing[i];
      if (!rec) continue;
      if (keyStr) {
        if (
          (rec.eventId && String(rec.eventId) === keyStr) ||
          (rec.timestamp && String(rec.timestamp) === keyStr)
        ) {
          targetIdx = i;
          break;
        }
      } else if (queryObj) {
        if (
          (queryObj.timestamp &&
            rec.timestamp &&
            String(rec.timestamp) === String(queryObj.timestamp)) ||
          matchesGiftHistoryEntry(rec, queryObj)
        ) {
          targetIdx = i;
          break;
        }
      }
    }

    if (targetIdx === -1) {
      return { ok: false, error: 'Gift history entry not found.' };
    }

    var updated = normalizeGiftHistoryEntry(existing[targetIdx]);
    if (updates.status !== undefined) {
      updated.status = normalizeGiftStatus(updates.status);
    }
    if (updates.trackingUrl !== undefined) {
      var cleanTracking = sanitizeHttpsGiftUrl(updates.trackingUrl, MAX_GIFT_URL_LENGTH);
      if (cleanTracking) {
        updated.trackingUrl = cleanTracking;
      } else {
        delete updated.trackingUrl;
      }
    }
    if (updates.thankYouNote !== undefined) {
      var cleanNote = sanitizeGiftThankYouNote(updates.thankYouNote);
      if (cleanNote) {
        updated.thankYouNote = cleanNote;
      } else {
        delete updated.thankYouNote;
      }
    }
    if (updates.giftCode !== undefined) {
      var cleanCode = sanitizeGiftCode(updates.giftCode);
      if (cleanCode) {
        updated.giftCode = cleanCode;
      } else {
        delete updated.giftCode;
      }
    }
    if (updates.reorderUrl !== undefined) {
      var cleanReorder = sanitizeHttpsGiftUrl(updates.reorderUrl, MAX_GIFT_URL_LENGTH);
      if (cleanReorder) {
        updated.reorderUrl = cleanReorder;
      } else {
        delete updated.reorderUrl;
      }
    }

    existing[targetIdx] = updated;
    var persisted = writeBoundedUserRingBuffer(
      GIFT_HISTORY_PROP_KEY,
      existing,
      MAX_GIFT_HISTORY_ENTRIES
    );
    if (!persisted) {
      return { ok: false, error: 'Failed to persist gift history update.' };
    }
    return { ok: true, record: updated };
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
      if (
        query.timestamp &&
        entry &&
        entry.timestamp &&
        String(entry.timestamp) === String(query.timestamp)
      ) {
        return false;
      }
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
  return readNewestFirstRingBuffer(
    GIFT_HISTORY_PROP_KEY,
    limit,
    preloadedUserProps,
    normalizeGiftHistoryEntry
  );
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
  GIFT_TRACKER_STATUSES: GIFT_TRACKER_STATUSES,
  MAX_GIFT_THANK_YOU_NOTE_LENGTH: MAX_GIFT_THANK_YOU_NOTE_LENGTH,
  MAX_GIFT_URL_LENGTH: MAX_GIFT_URL_LENGTH,
  normalizeGiftStatus: normalizeGiftStatus,
  sanitizeHttpsGiftUrl: sanitizeHttpsGiftUrl,
  utf8ByteLength: utf8ByteLength,
  log: log,
  measure: measure,
  writeBoundedUserRingBuffer: writeBoundedUserRingBuffer,
  recordHealthLog: recordHealthLog,
  getHealthLogs: getHealthLogs,
  recordGiftHistory: recordGiftHistory,
  updateGiftHistory: updateGiftHistory,
  removeGiftHistory: removeGiftHistory,
  getGiftHistory: getGiftHistory,
  getCelebrationHistory: getCelebrationHistory,
  findGiftHistoryRecord: findGiftHistoryRecord,
  matchesGiftHistoryEntry: matchesGiftHistoryEntry,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = Observability;
}
