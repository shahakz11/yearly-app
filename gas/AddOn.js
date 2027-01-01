/**
 * Auto-Gifter Google Workspace Add-on (Google Apps Script)
 *
 * Plugs directly into Google Calendar (desktop and mobile web/app).
 * On calendar event open trigger, renders CardService contextual UI:
 * - Shows detected celebration status (type, celebrant, confidence)
 * - Offers 1-click Calendar Enrichment adding Top 5 FloristOne bestsellers & 7d/3d reminders
 * - Shows Top 5 FloristOne flower bouquets with direct cart links
 * - Shows Gift Brand chips ($15, $25, $50, $100)
 * - Renders personalized greeting with 1-tap WhatsApp and Email deep-links
 */

/* global CardService, Calendar, CacheService, PropertiesService, ScriptApp, LockService, Observability, Session, Utilities */

var MANUAL_SYNC_BUDGET_MS = 3500;
var MANUAL_SYNC_MAX_ENRICH = 10;
var MANUAL_SYNC_PAGE_SIZE = 25;
var WEEKLY_SYNC_BUDGET_MS = 270000;
var EVENTS_LIST_MAX_RESULTS = 2500;
var EVENTS_LIST_FIELDS =
  'nextPageToken,items(id,summary,description,start,end,reminders,recurringEventId)';
var EVENT_GET_FIELDS =
  'id,summary,description,start,end,reminders,recurringEventId,recurrence,location';
var CALENDAR_LIST_MAX_RESULTS = 250;
var CALENDAR_LIST_FIELDS =
  'nextPageToken,items(id,summary,summaryOverride,primary,accessRole,timeZone,hidden,deleted,selected)';
var SELECTED_CALENDAR_IDS_PROP_KEY = 'autogifter_selected_calendar_ids';
var CACHED_CALENDAR_LIST_CACHE_KEY = 'autogifter_calendar_list_v1';
var CACHED_CALENDAR_LIST_PROP_KEY = 'autogifter_cached_calendars';
var CALENDAR_LIST_CACHE_TTL_SECONDS = 3600;
var MAX_CACHED_CALENDARS_PROP_BYTES = 6000;
var BULK_IMPORT_MAX_ROWS = 50;
var BULK_IMPORT_PREVIEW_CACHE_KEY_PREFIX = 'autogifter_bulk_import_preview_';
var BULK_IMPORT_PREVIEW_TTL_SECONDS = 21600;
var BULK_IMPORT_EXECUTION_BUDGET_MS = 22000;
var BULK_IMPORT_RESULT_MAX_FAILED_ITEMS = 10;
var MAX_CALENDAR_LIST_PAGES = 20;
var MAX_EVENTS_PAGES_PER_CALENDAR = 20;
var CALENDAR_API_MAX_RETRIES = 3;
var CALENDAR_API_BASE_DELAY_MS = 250;
var CALENDAR_API_MAX_DELAY_MS = 2000;
var MAX_ENRICHMENT_SNAPSHOTS = 50;
var MAX_SNAPSHOT_PROPERTY_BYTES = 7500;
var MAX_SNAPSHOT_TOTAL_BYTES = 450 * 1024;
var SNAPSHOT_INDEX_PROP = 'autogifter_snapshot_index';
var SNAPSHOT_PROP_PREFIX = 'autogifter_snap_';
var SYNC_CURSOR_PROP_KEY = 'autogifter_sync_cursor';
var SYNC_LEASE_PROP_KEY = 'AUTOGIFTER_SYNC_LEASE';
var SYNC_LEASE_TTL_MS = 60000;
var SYNC_LEASE_RENEW_INTERVAL_MS = 30000;
var SYNC_LEASE_MAX_BYTES = 256;
var _syncLeaseTokenSeq = 0;
var YEARLY_SUPPORT_URL = 'https://yearly.click/support.html';
var OPEN_LINK_URL_PREFIXES = [
  'https://www.floristone.com/',
  'https://floristone.com/',
  'https://www.giftcards.com/',
  'https://www.amazon.com/',
  'https://www.starbucks.com/',
  'https://www.doordash.com/',
  'https://www.target.com/',
  'https://www.ongoody.com/',
  'https://api.whatsapp.com/',
  'https://mail.google.com/',
  'https://yearly.click/',
  'https://support.google.com/',
  'https://contacts.google.com/',
  'https://www.ups.com/',
  'https://www.fedex.com/',
  'https://tools.usps.com/',
  'https://www.dhl.com/',
];

/**
 * Normalizes an HTTPS URL's scheme and host to lowercase while preserving path,
 * query, and fragment. Returns empty string for invalid or non-HTTPS URLs.
 *
 * @param {*} url
 * @return {string}
 */
function normalizeOpenLinkUrl(url) {
  if (typeof url !== 'string') return '';
  var trimmed = url.trim();
  if (!trimmed || /\s/.test(trimmed)) return '';
  for (var i = 0; i < trimmed.length; i++) {
    var code = trimmed.charCodeAt(i);
    if (code < 32 || code === 127) return '';
  }
  var match = /^(https):\/\/([^/?#]+)(.*)$/i.exec(trimmed);
  if (!match) return '';
  var authority = match[2].toLowerCase();
  if (!authority || authority.indexOf('@') !== -1) return '';
  var rest = match[3] || '';
  return 'https://' + authority + rest;
}

/**
 * Returns true when the given URL matches an allowlisted prefix from
 * gas/appsscript.json addOns.common.openLinkUrlPrefixes after normalizing
 * the URL scheme and host to lowercase.
 *
 * @param {*} url
 * @return {boolean}
 */
function isAllowlistedOpenLinkUrl(url) {
  var normalized = normalizeOpenLinkUrl(url);
  if (!normalized) return false;
  for (var i = 0; i < OPEN_LINK_URL_PREFIXES.length; i++) {
    if (normalized.indexOf(OPEN_LINK_URL_PREFIXES[i]) === 0) {
      return true;
    }
  }
  return false;
}

/**
 * Escapes HTML special characters in untrusted text before interpolation into
 * CardService widgets that parse HTML markup (DecoratedText, TextParagraph).
 *
 * @param {*} value
 * @return {string}
 */
function escapeCardHtml(value) {
  if (value === null || value === undefined) {
    return '';
  }
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Formats a plain-text CardService action button label with item context
 * (WCAG 2.2 SC 2.4.6 / Technique G131), normalizing whitespace, stripping
 * control characters, truncating long target names cleanly with an ellipsis,
 * and falling back when target text is empty.
 *
 * @param {string} actionPrefix
 * @param {*} targetText
 * @param {string} fallbackLabel
 * @param {number} [maxTargetLength=28]
 * @return {string}
 */
function formatContextualActionLabel(actionPrefix, targetText, fallbackLabel, maxTargetLength) {
  var prefix = typeof actionPrefix === 'string' ? actionPrefix.trim() : '';
  var fallback =
    typeof fallbackLabel === 'string' && fallbackLabel.trim() ? fallbackLabel.trim() : prefix;
  var limit =
    typeof maxTargetLength === 'number' && maxTargetLength > 0 ? Math.floor(maxTargetLength) : 28;

  if (targetText === null || targetText === undefined) {
    return fallback;
  }

  var normalized = String(targetText).replace(/\s+/g, ' ');
  var sanitized = '';
  for (var i = 0; i < normalized.length; i++) {
    var code = normalized.charCodeAt(i);
    if (code >= 32 && code !== 127) {
      sanitized += normalized.charAt(i);
    }
  }
  sanitized = sanitized.replace(/\s+/g, ' ').trim();

  if (!sanitized) {
    return fallback;
  }

  if (sanitized.length > limit) {
    if (limit <= 1) {
      sanitized = '…';
    } else {
      var sliceEnd = limit - 1;
      var lastCode = sanitized.charCodeAt(sliceEnd - 1);
      if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
        sliceEnd -= 1;
      }
      sanitized = sanitized.slice(0, sliceEnd).replace(/\s+$/, '') + '…';
    }
  }

  return prefix ? prefix + ' ' + sanitized : sanitized;
}

/**
 * Resolves the Observability module in both GAS and Node.js test runtimes.
 *
 * @return {Object|null}
 */
function getObservability() {
  if (typeof Observability !== 'undefined' && Observability) {
    return Observability;
  }
  if (typeof require !== 'undefined') {
    try {
      return require('./Observability');
    } catch (_) {
      return null;
    }
  }
  return null;
}

/**
 * Computes UTF-8 byte length of a string by delegating to Observability.utf8ByteLength
 * with a conservative UTF-16 fallback when Observability is unavailable.
 *
 * @param {string} str
 * @return {number}
 */
function getUtf8ByteLength(str) {
  if (!str) return 0;
  var obs = getObservability();
  if (obs && typeof obs.utf8ByteLength === 'function') {
    return obs.utf8ByteLength(str);
  }
  return String(str).length * 2;
}

function logAddOnInfo(message, meta) {
  var obs = getObservability();
  if (obs && typeof obs.log === 'function') {
    obs.log('INFO', 'AddOn', message, meta);
  } else {
    console.warn(message);
  }
}

function logAddOnWarn(component, message, meta, error, surface) {
  var obs = getObservability();
  if (obs && typeof obs.log === 'function') {
    obs.log('WARN', component || 'AddOn', message, meta || {}, error || null, surface);
  } else {
    console.warn('[' + (component || 'AddOn') + '] ' + message);
  }
}

function logAddOnError(component, message, meta, error, surface) {
  var obs = getObservability();
  if (obs && typeof obs.log === 'function') {
    obs.log('ERROR', component || 'AddOn', message, meta || {}, error || null, surface);
  } else {
    console.error('[' + (component || 'AddOn') + '] ' + message);
  }
}

/**
 * Attempts to acquire LockService.getUserLock() if LockService is available.
 * Returns:
 * - lock object if acquired (caller must release in finally)
 * - false if LockService is available but another execution holds the lock
 * - null if LockService is unavailable in the current runtime
 *
 * @param {number} waitMs
 * @return {Object|boolean|null}
 */
function acquireUserLock(waitMs) {
  if (
    typeof LockService === 'undefined' ||
    !LockService ||
    typeof LockService.getUserLock !== 'function'
  ) {
    return null;
  }
  try {
    var lock = LockService.getUserLock();
    if (!lock || typeof lock.tryLock !== 'function') {
      return null;
    }
    if (!lock.tryLock(waitMs)) {
      return false;
    }
    return lock;
  } catch (err) {
    logAddOnWarn('AddOn:acquireUserLock', '[Auto-Gifter] LockService note: ' + err, {}, err);
    return null;
  }
}

/**
 * Safely releases an acquired LockService lock.
 *
 * @param {Object|boolean|null} lock
 */
function releaseUserLock(lock) {
  if (lock && typeof lock.releaseLock === 'function') {
    try {
      lock.releaseLock();
    } catch (_) {}
  }
}

/**
 * Generates a short, collision-resistant, PII-free token for sync lease ownership.
 *
 * @param {number} now
 * @return {string}
 */
function generateSyncLeaseToken(now) {
  _syncLeaseTokenSeq = (_syncLeaseTokenSeq + 1) % 1000000;
  var tsPart = Math.max(0, Math.floor(Number(now) || Date.now())).toString(36);
  var seqPart = _syncLeaseTokenSeq.toString(36);
  var randPart = Math.floor(Math.random() * 1679616).toString(36);
  return tsPart + '_' + seqPart + '_' + randPart;
}

/**
 * Normalizes a sync lease owner identifier to a short, PII-free label.
 *
 * @param {*} owner
 * @return {string}
 */
function normalizeSyncLeaseOwner(owner) {
  var raw = typeof owner === 'string' ? owner.trim().toLowerCase() : '';
  var safe = raw.replace(/[^a-z0-9_-]/g, '').slice(0, 24);
  return safe || 'sync';
}

/**
 * Safely parses the persisted sync lease JSON payload from UserProperties.
 *
 * @param {Object|null} userProps
 * @return {{ token: string, owner: string, acquiredAt: number, expiresAt: number }|null}
 */
function readSyncLeaseRecord(userProps) {
  if (!userProps || typeof userProps.getProperty !== 'function') {
    return null;
  }
  try {
    var raw = userProps.getProperty(SYNC_LEASE_PROP_KEY);
    if (!raw || typeof raw !== 'string') {
      return null;
    }
    var parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.token !== 'string' ||
      !parsed.token ||
      typeof parsed.expiresAt !== 'number' ||
      !isFinite(parsed.expiresAt)
    ) {
      return null;
    }
    return {
      token: parsed.token,
      owner: typeof parsed.owner === 'string' ? parsed.owner : 'sync',
      acquiredAt:
        typeof parsed.acquiredAt === 'number' && isFinite(parsed.acquiredAt)
          ? parsed.acquiredAt
          : 0,
      expiresAt: parsed.expiresAt,
    };
  } catch (_) {
    return null;
  }
}

/**
 * Acquires the per-user sync lease stored in UserProperties under AUTOGIFTER_SYNC_LEASE.
 * Takes LockService.getUserLock() only for the brief check-and-write critical section
 * and always releases it in finally before returning.
 *
 * Returns:
 * - lease handle object when acquired
 * - false when an unexpired lease exists or LockService.getUserLock() timed out
 *
 * @param {string} owner Short PII-free owner label (e.g. 'manual', 'weekly')
 * @param {Object} [options] Optional { waitMs, ttlMs }
 * @return {{ token: string, owner: string, acquiredAt: number, expiresAt: number, ttlMs: number, lastRenewedAt: number }|boolean}
 */
function acquireSyncLease(owner, options) {
  var opts = options || {};
  var waitMs = typeof opts.waitMs === 'number' && opts.waitMs >= 0 ? Math.floor(opts.waitMs) : 1000;
  var ttlMs =
    typeof opts.ttlMs === 'number' && opts.ttlMs > 0 ? Math.floor(opts.ttlMs) : SYNC_LEASE_TTL_MS;
  var normalizedOwner = normalizeSyncLeaseOwner(owner);

  var lock = acquireUserLock(waitMs);
  if (lock === false) {
    return false;
  }

  try {
    var now = Date.now();
    var userProps =
      typeof PropertiesService !== 'undefined' &&
      PropertiesService &&
      typeof PropertiesService.getUserProperties === 'function'
        ? PropertiesService.getUserProperties()
        : null;

    if (userProps) {
      var existing = readSyncLeaseRecord(userProps);
      if (existing && existing.expiresAt > now) {
        return false;
      }
    }

    var token = generateSyncLeaseToken(now);
    var payload = {
      token: token,
      owner: normalizedOwner,
      acquiredAt: now,
      expiresAt: now + ttlMs,
    };
    var serialized = JSON.stringify(payload);
    if (getUtf8ByteLength(serialized) > SYNC_LEASE_MAX_BYTES) {
      payload.owner = 'sync';
      serialized = JSON.stringify(payload);
    }

    if (userProps && typeof userProps.setProperty === 'function') {
      try {
        userProps.setProperty(SYNC_LEASE_PROP_KEY, serialized);
      } catch (writeErr) {
        logAddOnWarn(
          'AddOn:acquireSyncLease',
          '[Auto-Gifter] Note writing sync lease property: ' + writeErr,
          { owner: normalizedOwner },
          writeErr
        );
      }
    }

    return {
      token: payload.token,
      owner: payload.owner,
      acquiredAt: payload.acquiredAt,
      expiresAt: payload.expiresAt,
      ttlMs: ttlMs,
      lastRenewedAt: now,
    };
  } finally {
    releaseUserLock(lock);
  }
}

/**
 * Periodically renews the active sync lease expiresAt heartbeat inside a brief
 * LockService.getUserLock() critical section. No-ops without locking when called
 * before minIntervalMs has elapsed unless options.force is true.
 *
 * @param {Object|null} lease
 * @param {Object} [options] Optional { minIntervalMs, ttlMs, waitMs, force }
 * @return {boolean}
 */
function renewSyncLease(lease, options) {
  if (!lease || typeof lease !== 'object' || typeof lease.token !== 'string' || !lease.token) {
    return false;
  }
  var opts = options || {};
  var now = Date.now();
  var minIntervalMs =
    typeof opts.minIntervalMs === 'number' && opts.minIntervalMs >= 0
      ? Math.floor(opts.minIntervalMs)
      : SYNC_LEASE_RENEW_INTERVAL_MS;
  var lastRenewedAt =
    typeof lease.lastRenewedAt === 'number' && isFinite(lease.lastRenewedAt)
      ? lease.lastRenewedAt
      : typeof lease.acquiredAt === 'number' && isFinite(lease.acquiredAt)
        ? lease.acquiredAt
        : 0;
  if (!opts.force && now - lastRenewedAt < minIntervalMs) {
    return true;
  }

  if (
    typeof PropertiesService === 'undefined' ||
    !PropertiesService ||
    typeof PropertiesService.getUserProperties !== 'function'
  ) {
    return false;
  }

  var waitMs = typeof opts.waitMs === 'number' && opts.waitMs >= 0 ? Math.floor(opts.waitMs) : 1000;
  var ttlMs =
    typeof opts.ttlMs === 'number' && opts.ttlMs > 0
      ? Math.floor(opts.ttlMs)
      : typeof lease.ttlMs === 'number' && lease.ttlMs > 0
        ? lease.ttlMs
        : SYNC_LEASE_TTL_MS;

  var lock = acquireUserLock(waitMs);
  if (lock === false) {
    return false;
  }

  try {
    var userProps = PropertiesService.getUserProperties();
    var stored = readSyncLeaseRecord(userProps);
    if (!stored || stored.token !== lease.token) {
      return false;
    }
    var renewNow = Date.now();
    var nextPayload = {
      token: stored.token,
      owner: stored.owner,
      acquiredAt: stored.acquiredAt,
      expiresAt: renewNow + ttlMs,
    };
    if (typeof userProps.setProperty === 'function') {
      userProps.setProperty(SYNC_LEASE_PROP_KEY, JSON.stringify(nextPayload));
    }
    lease.expiresAt = nextPayload.expiresAt;
    lease.lastRenewedAt = renewNow;
    return true;
  } catch (err) {
    logAddOnWarn('AddOn:renewSyncLease', '[Auto-Gifter] Note renewing sync lease: ' + err, {}, err);
    return false;
  } finally {
    releaseUserLock(lock);
  }
}

/**
 * Releases the per-user sync lease inside a brief LockService.getUserLock() critical
 * section, deleting AUTOGIFTER_SYNC_LEASE only when the stored token matches lease.token.
 *
 * @param {Object|null} lease
 * @param {Object} [options] Optional { waitMs }
 * @return {boolean}
 */
function releaseSyncLease(lease, options) {
  if (!lease || typeof lease !== 'object' || typeof lease.token !== 'string' || !lease.token) {
    return false;
  }
  if (
    typeof PropertiesService === 'undefined' ||
    !PropertiesService ||
    typeof PropertiesService.getUserProperties !== 'function'
  ) {
    return false;
  }

  var opts = options || {};
  var waitMs = typeof opts.waitMs === 'number' && opts.waitMs >= 0 ? Math.floor(opts.waitMs) : 2000;
  var lock = acquireUserLock(waitMs);
  if (lock === false) {
    logAddOnWarn(
      'AddOn:releaseSyncLease',
      '[Auto-Gifter] releaseSyncLease deferred: another execution holds the user lock.',
      { skippedDueToLock: true }
    );
    return false;
  }

  try {
    var userProps = PropertiesService.getUserProperties();
    var stored = readSyncLeaseRecord(userProps);
    if (!stored || stored.token !== lease.token) {
      return false;
    }
    if (typeof userProps.deleteProperty === 'function') {
      userProps.deleteProperty(SYNC_LEASE_PROP_KEY);
    } else if (typeof userProps.setProperty === 'function') {
      userProps.setProperty(SYNC_LEASE_PROP_KEY, '');
    }
    return true;
  } catch (err) {
    logAddOnWarn(
      'AddOn:releaseSyncLease',
      '[Auto-Gifter] Note releasing sync lease: ' + err,
      {},
      err
    );
    return false;
  } finally {
    releaseUserLock(lock);
  }
}

/**
 * Returns true when an event description already contains the current
 * Yearly / FloristOne enrichment block and does not use legacy formats.
 *
 * @param {string} notes
 * @return {boolean}
 */
function isAlreadyEnriched(notes) {
  return getBatchSyncHelper().isDescriptionEnriched(notes);
}

var _core =
  typeof AutoGifterCore !== 'undefined'
    ? AutoGifterCore
    : typeof require !== 'undefined'
      ? require('./CoreEngine')
      : null;

var _reminderHelper =
  typeof ReminderHelper !== 'undefined'
    ? ReminderHelper
    : typeof require !== 'undefined'
      ? (function () {
          try {
            return require('./ReminderHelper');
          } catch (_) {
            return null;
          }
        })()
      : null;

var _batchSyncHelper =
  typeof BatchSyncHelper !== 'undefined'
    ? BatchSyncHelper
    : typeof require !== 'undefined'
      ? (function () {
          try {
            return require('./BatchSyncHelper');
          } catch (_) {
            return null;
          }
        })()
      : null;

/**
 * Lazily resolves BatchSyncHelper in both Node.js and Google Apps Script,
 * where AddOn.js may evaluate before BatchSyncHelper.js.
 *
 * @return {Object}
 */
function getBatchSyncHelper() {
  var helper =
    _batchSyncHelper || (typeof BatchSyncHelper !== 'undefined' ? BatchSyncHelper : null);
  if (!helper) {
    throw new Error('BatchSyncHelper is not available.');
  }
  return helper;
}

var PRIMARY_CALENDAR_META_CACHE_KEY = 'autogifter_primary_calendar_meta_v1';

/**
 * Resolves the ReminderHelper module in both Node.js and Google Apps Script.
 *
 * @return {Object|null}
 */
function getReminderHelper() {
  return _reminderHelper || (typeof ReminderHelper !== 'undefined' ? ReminderHelper : null);
}

/**
 * Shared primary calendar metadata lookup helper.
 * Checks module memory first, then CacheService.getUserCache() (1-hour TTL),
 * before fetching only `id` and `timeZone` via a single masked
 * Calendar.CalendarList.get('primary', { fields: 'id,timeZone' }) RPC.
 *
 * @param {{ requireId?: boolean }} [options]
 * @return {{ id?: string, timeZone?: string, idChecked?: boolean }|null}
 */
function getPrimaryCalendarMetadata(options) {
  var helper = getReminderHelper();
  if (helper && typeof helper.getPrimaryCalendarMetadata === 'function') {
    return helper.getPrimaryCalendarMetadata(options);
  }
  return null;
}

/**
 * Clears cached primary calendar identity and timezone from module memory and UserCache.
 */
function clearPrimaryCalendarMetadataCache() {
  var helper = getReminderHelper();
  if (helper && typeof helper.resetCache === 'function') {
    helper.resetCache();
  }
  try {
    if (
      typeof CacheService !== 'undefined' &&
      CacheService &&
      typeof CacheService.getUserCache === 'function'
    ) {
      var userCache = CacheService.getUserCache();
      if (userCache && typeof userCache.remove === 'function') {
        var cacheKey =
          (helper && helper.PRIMARY_CALENDAR_META_CACHE_KEY) || PRIMARY_CALENDAR_META_CACHE_KEY;
        userCache.remove(cacheKey);
      }
    }
  } catch (_) {}
}

/**
 * Resolves the user's primary Google Calendar timezone with fallback to Session.getScriptTimeZone().
 *
 * @return {string}
 */
function resolveUserTimeZone() {
  var helper = getReminderHelper();
  if (helper && typeof helper.resolveUserTimeZone === 'function') {
    return helper.resolveUserTimeZone();
  }
  return 'Etc/UTC';
}

var _wallClockFormatterCache = Object.create(null);
var _v3EventDateFormatterCache = Object.create(null);

/**
 * Clears module-level Intl.DateTimeFormat caches (intended for test isolation).
 */
function resetFormatterCaches() {
  _wallClockFormatterCache = Object.create(null);
  _v3EventDateFormatterCache = Object.create(null);
}

/**
 * Converts a Date instant into a wall-clock Date whose local getters
 * (.getFullYear(), .getMonth(), .getDate(), .getHours(), .getMinutes())
 * reflect the wall-clock date and time in the specified IANA timezone.
 * Falls back safely to UTC date parts if Intl.DateTimeFormat fails.
 *
 * @param {Date} [date]
 * @param {string} [timeZone]
 * @return {Date}
 */
function getLocalWallClockDate(date, timeZone) {
  var baseDate = date instanceof Date && !isNaN(date.getTime()) ? date : new Date();
  var resolvedTz =
    typeof timeZone === 'string' && timeZone.trim() ? timeZone.trim() : resolveUserTimeZone();
  var tz = typeof resolvedTz === 'string' && resolvedTz.trim() ? resolvedTz.trim() : 'Etc/UTC';

  try {
    if (typeof Intl !== 'undefined' && Intl.DateTimeFormat) {
      var formatter = _wallClockFormatterCache[tz];
      if (!formatter) {
        formatter = new Intl.DateTimeFormat('en-US', {
          timeZone: tz,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hourCycle: 'h23',
        });
        _wallClockFormatterCache[tz] = formatter;
      }
      var parts = formatter.formatToParts(baseDate);
      var year = NaN;
      var month = NaN;
      var day = NaN;
      var hour = NaN;
      var minute = NaN;
      var second = NaN;
      for (var i = 0; i < parts.length; i++) {
        if (parts[i].type === 'year') {
          year = parseInt(parts[i].value, 10);
        } else if (parts[i].type === 'month') {
          month = parseInt(parts[i].value, 10);
        } else if (parts[i].type === 'day') {
          day = parseInt(parts[i].value, 10);
        } else if (parts[i].type === 'hour') {
          hour = parseInt(parts[i].value, 10);
        } else if (parts[i].type === 'minute') {
          minute = parseInt(parts[i].value, 10);
        } else if (parts[i].type === 'second') {
          second = parseInt(parts[i].value, 10);
        }
      }
      if (
        !isNaN(year) &&
        !isNaN(month) &&
        !isNaN(day) &&
        !isNaN(hour) &&
        !isNaN(minute) &&
        !isNaN(second)
      ) {
        if (hour === 24) hour = 0;
        return new Date(year, month - 1, day, hour, minute, second);
      }
    }
  } catch (_) {}

  return new Date(
    baseDate.getUTCFullYear(),
    baseDate.getUTCMonth(),
    baseDate.getUTCDate(),
    baseDate.getUTCHours(),
    baseDate.getUTCMinutes(),
    baseDate.getUTCSeconds()
  );
}

/**
 * Pads a number to 2 digits for YYYY-MM-DD formatting.
 *
 * @param {number} n
 * @return {string}
 */
function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

/**
 * Formats year, 0-indexed month, and day into YYYY-MM-DD.
 *
 * @param {number} year
 * @param {number} monthZeroIndexed
 * @param {number} day
 * @return {string}
 */
function formatDateYMD(year, monthZeroIndexed, day) {
  return year + '-' + pad2(monthZeroIndexed + 1) + '-' + pad2(day);
}

/**
 * Returns true if a Calendar API v3 event is an all-day event.
 *
 * @param {Object} event Calendar v3 Event resource
 * @return {boolean}
 */
function isAllDayV3Event(event) {
  return Boolean(event && event.start && event.start.date && !event.start.dateTime);
}

/**
 * Extracts a safe local Date from a Calendar API v3 event's start field.
 * For all-day events (`start.date` = YYYY-MM-DD), constructs local noon so
 * date components are timezone-invariant.
 *
 * @param {Object} event Calendar v3 Event resource
 * @return {Date}
 */
function getV3EventStartDate(event) {
  if (event && event.start) {
    if (event.start.date) {
      var parts = String(event.start.date).split('-');
      if (parts.length === 3) {
        return new Date(
          parseInt(parts[0], 10),
          parseInt(parts[1], 10) - 1,
          parseInt(parts[2], 10),
          12,
          0,
          0
        );
      }
    }
    if (event.start.dateTime) {
      var parsed = new Date(event.start.dateTime);
      if (!isNaN(parsed.getTime())) return parsed;
    }
  }
  return new Date();
}

/**
 * Extracts a YYYY-MM-DD local date string from a Calendar API v3 event
 * in the calendar's timezone using Utilities.formatDate, with Intl and local date-getter fallbacks.
 *
 * @param {Object} event Calendar API v3 Event resource
 * @param {string} [timeZone] Optional IANA timezone override
 * @return {string}
 */
function getV3EventDateString(event, timeZone) {
  if (event && event.start && event.start.date && !event.start.dateTime) {
    return String(event.start.date).slice(0, 10);
  }
  var d = getV3EventStartDate(event);
  if (!d || isNaN(d.getTime())) {
    return 'Upcoming';
  }
  var tz =
    (typeof timeZone === 'string' && timeZone.trim()) ||
    (event &&
      event.start &&
      typeof event.start.timeZone === 'string' &&
      event.start.timeZone.trim()) ||
    (event &&
      event._calendar &&
      typeof event._calendar.timeZone === 'string' &&
      event._calendar.timeZone.trim()) ||
    resolveUserTimeZone();
  try {
    if (
      typeof Utilities !== 'undefined' &&
      Utilities &&
      typeof Utilities.formatDate === 'function'
    ) {
      return Utilities.formatDate(d, tz, 'yyyy-MM-dd');
    }
  } catch (_) {}
  try {
    if (typeof Intl !== 'undefined' && Intl.DateTimeFormat) {
      var formatter = _v3EventDateFormatterCache[tz];
      if (!formatter) {
        formatter = new Intl.DateTimeFormat('en-US', {
          timeZone: tz,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        });
        _v3EventDateFormatterCache[tz] = formatter;
      }
      var parts = formatter.formatToParts(d);
      var y = '';
      var m = '';
      var day = '';
      for (var i = 0; i < parts.length; i++) {
        if (parts[i].type === 'year') y = parts[i].value;
        else if (parts[i].type === 'month') m = parts[i].value;
        else if (parts[i].type === 'day') day = parts[i].value;
      }
      if (y && m && day) {
        return y + '-' + m + '-' + day;
      }
    }
  } catch (_) {}
  try {
    return formatDateYMD(d.getFullYear(), d.getMonth(), d.getDate());
  } catch (_) {
    return 'Upcoming';
  }
}

/**
 * Extracts the end Date from a Calendar API v3 event.
 *
 * @param {Object} event Calendar v3 Event resource
 * @param {Date} fallbackStart
 * @return {Date}
 */
function getV3EventEndDate(event, fallbackStart) {
  if (event && event.end) {
    if (event.end.dateTime) {
      var parsed = new Date(event.end.dateTime);
      if (!isNaN(parsed.getTime())) return parsed;
    }
    if (event.end.date) {
      var parts = String(event.end.date).split('-');
      if (parts.length === 3) {
        return new Date(
          parseInt(parts[0], 10),
          parseInt(parts[1], 10) - 1,
          parseInt(parts[2], 10),
          12,
          0,
          0
        );
      }
    }
  }
  var base = fallbackStart || getV3EventStartDate(event);
  return new Date(base.getTime() + 3600000);
}

/**
 * Normalizes CalendarList entries into accessible non-hidden, non-deleted calendars
 * with owner, writer, or reader access roles.
 *
 * @param {Array<Object>} entries Raw CalendarListEntry items
 * @return {Array<Object>}
 */
function normalizeAccessibleCalendars(entries) {
  var result = [];
  if (!Array.isArray(entries)) {
    return result;
  }
  var seen = {};
  for (var i = 0; i < entries.length; i++) {
    var item = entries[i];
    if (!item || !item.id) continue;
    if (item.hidden === true || item.deleted === true) continue;
    var role = String(item.accessRole || 'owner').toLowerCase();
    if (role !== 'owner' && role !== 'writer' && role !== 'reader') continue;

    var calId = String(item.id).trim();
    if (!calId) continue;
    var normId = calId.toLowerCase();
    if (seen[normId]) continue;
    seen[normId] = true;

    var isPrimary = item.primary === true || calId === 'primary';
    var summary =
      String(item.summaryOverride || item.summary || '').trim() ||
      (isPrimary ? 'Primary Calendar' : calId);
    result.push({
      id: calId,
      summary: summary,
      primary: isPrimary,
      accessRole: role,
      isReadOnly: role !== 'owner' && role !== 'writer',
      selected: item.selected !== false,
      timeZone: item.timeZone ? String(item.timeZone) : '',
    });
  }

  var roleOrder = { owner: 1, writer: 2, reader: 3 };
  result.sort(function (a, b) {
    if (a.primary && !b.primary) return -1;
    if (!a.primary && b.primary) return 1;
    var ra = roleOrder[a.accessRole] || 9;
    var rb = roleOrder[b.accessRole] || 9;
    if (ra !== rb) return ra - rb;
    return String(a.summary || '').localeCompare(String(b.summary || ''));
  });
  return result;
}

/**
 * Returns true when a calendar matches the default scan rules (primary, owned,
 * holiday/observance, or contacts/birthday calendars).
 *
 * @param {Object} cal
 * @return {boolean}
 */
function isDefaultScannedCalendar(cal) {
  if (!cal || !cal.id) return false;
  if (cal.hidden === true || cal.deleted === true) return false;
  if (cal.primary === true || cal.id === 'primary') return true;
  var role = String(cal.accessRole || '').toLowerCase();
  if (role === 'owner') return true;

  var aId = String(cal.id).toLowerCase();
  var cName = String(cal.summaryOverride || cal.summary || '').toLowerCase();
  var isHolidayOrObservance =
    aId.indexOf('holiday') !== -1 ||
    aId.indexOf('group.v.calendar.google.com') !== -1 ||
    cName.indexOf('holiday') !== -1 ||
    cName.indexOf('observance') !== -1 ||
    cName.indexOf('festivo') !== -1 ||
    cName.indexOf('feriado') !== -1 ||
    cName.indexOf('dia') !== -1;
  var isContacts =
    aId.indexOf('contacts') !== -1 ||
    cName.indexOf('birthday') !== -1 ||
    cName.indexOf('cumpleaño') !== -1;

  return isHolidayOrObservance || isContacts;
}

/**
 * Formats a calendar label with role context for CardService checkboxes and dropdowns.
 *
 * @param {Object} cal Normalized calendar object
 * @param {{ forDropdown?: boolean }} [options]
 * @return {string}
 */
function formatCalendarPickerLabel(cal, options) {
  var opts = options && typeof options === 'object' ? options : {};
  var name = String((cal && (cal.summaryOverride || cal.summary || cal.id)) || 'Calendar').trim();
  var role = String((cal && cal.accessRole) || 'owner').toLowerCase();
  var aId = String((cal && cal.id) || '').toLowerCase();
  var isContactsOrHoliday =
    aId.indexOf('contacts') !== -1 ||
    aId.indexOf('holiday') !== -1 ||
    aId.indexOf('group.v.calendar.google.com') !== -1;

  var roleLabel;
  if (role === 'owner') {
    roleLabel = 'Owner';
  } else if (role === 'writer') {
    roleLabel = opts.forDropdown ? 'Writer' : 'Shared · Writer';
  } else if (isContactsOrHoliday) {
    roleLabel = 'Read-only';
  } else {
    roleLabel = 'Shared · Reader';
  }
  return name + ' (' + roleLabel + ')';
}

/**
 * Parses saved selected calendar IDs from a preloaded UserProperties map.
 * Returns null if no preference has been saved yet.
 *
 * @param {Object|null} propsMap
 * @return {Array<string>|null}
 */
function parseSavedSelectedCalendarIdsFromMap(propsMap) {
  if (!propsMap || typeof propsMap !== 'object') {
    return null;
  }
  var raw = propsMap[SELECTED_CALENDAR_IDS_PROP_KEY];
  if (typeof raw !== 'string' || !raw.trim()) {
    return null;
  }
  try {
    var parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return null;
    }
    var seen = {};
    var cleaned = [];
    for (var i = 0; i < parsed.length; i++) {
      var id = String(parsed[i] || '').trim();
      if (!id) continue;
      var key = id.toLowerCase();
      if (!seen[key]) {
        seen[key] = true;
        cleaned.push(id);
      }
    }
    return cleaned;
  } catch (_) {
    return null;
  }
}

/**
 * Reads saved selected calendar IDs from UserProperties (or preloaded map).
 * Returns null when the user has not saved custom calendar selections yet.
 *
 * @param {Object|null} [propsMap]
 * @return {Array<string>|null}
 */
function getSavedSelectedCalendarIds(propsMap) {
  if (propsMap && typeof propsMap === 'object') {
    return parseSavedSelectedCalendarIdsFromMap(propsMap);
  }
  try {
    if (
      typeof PropertiesService !== 'undefined' &&
      PropertiesService &&
      typeof PropertiesService.getUserProperties === 'function'
    ) {
      var raw = PropertiesService.getUserProperties().getProperty(SELECTED_CALENDAR_IDS_PROP_KEY);
      if (typeof raw !== 'string' || !raw.trim()) {
        return null;
      }
      var tempMap = {};
      tempMap[SELECTED_CALENDAR_IDS_PROP_KEY] = raw;
      return parseSavedSelectedCalendarIdsFromMap(tempMap);
    }
  } catch (_) {}
  return null;
}

/**
 * Persists selected calendar IDs in UserProperties. Requires at least one calendar ID.
 *
 * @param {Array<string>} calendarIds
 * @return {{ ok: boolean, calendarIds?: Array<string>, error?: string }}
 */
function saveSelectedCalendarIds(calendarIds) {
  var list = Array.isArray(calendarIds) ? calendarIds : [];
  var seen = {};
  var cleaned = [];
  for (var i = 0; i < list.length; i++) {
    var id = String(list[i] || '').trim();
    if (!id) continue;
    var key = id.toLowerCase();
    if (!seen[key]) {
      seen[key] = true;
      cleaned.push(id);
    }
  }
  if (cleaned.length === 0) {
    return {
      ok: false,
      error: 'Please select at least one calendar to scan before saving.',
    };
  }
  try {
    if (
      typeof PropertiesService !== 'undefined' &&
      PropertiesService &&
      typeof PropertiesService.getUserProperties === 'function'
    ) {
      PropertiesService.getUserProperties().setProperty(
        SELECTED_CALENDAR_IDS_PROP_KEY,
        JSON.stringify(cleaned)
      );
    }
  } catch (err) {
    logAddOnWarn(
      'AddOn:saveSelectedCalendarIds',
      '[Auto-Gifter] Note saving selected calendars: ' + err,
      {},
      err
    );
  }
  return { ok: true, calendarIds: cleaned };
}

/**
 * Reads cached accessible calendars from UserCache or preloaded UserProperties map.
 * Never performs a network RPC.
 *
 * @param {Object|null} [propsMap]
 * @return {Array<Object>|null}
 */
function readCachedAccessibleCalendars(propsMap) {
  try {
    if (
      typeof CacheService !== 'undefined' &&
      CacheService &&
      typeof CacheService.getUserCache === 'function'
    ) {
      var userCache = CacheService.getUserCache();
      if (userCache && typeof userCache.get === 'function') {
        var rawCache = userCache.get(CACHED_CALENDAR_LIST_CACHE_KEY);
        if (typeof rawCache === 'string' && rawCache.trim()) {
          var parsedCache = JSON.parse(rawCache);
          if (Array.isArray(parsedCache) && parsedCache.length > 0) {
            return normalizeAccessibleCalendars(parsedCache);
          }
        }
      }
    }
  } catch (_) {}

  try {
    var rawProp =
      propsMap && typeof propsMap === 'object'
        ? propsMap[CACHED_CALENDAR_LIST_PROP_KEY]
        : typeof PropertiesService !== 'undefined' &&
            PropertiesService &&
            typeof PropertiesService.getUserProperties === 'function'
          ? PropertiesService.getUserProperties().getProperty(CACHED_CALENDAR_LIST_PROP_KEY)
          : null;
    if (typeof rawProp === 'string' && rawProp.trim()) {
      var parsedProp = JSON.parse(rawProp);
      if (Array.isArray(parsedProp) && parsedProp.length > 0) {
        return normalizeAccessibleCalendars(parsedProp);
      }
    }
  } catch (_) {}

  return null;
}

/**
 * Writes normalized accessible calendars to UserCache (1-hour TTL) and optionally
 * to UserProperties as a bounded compact cache for fast cold homepage loads.
 *
 * @param {Array<Object>} calendars
 * @param {boolean} [persistToUserProps=false]
 */
function writeCachedAccessibleCalendars(calendars, persistToUserProps) {
  var normalized = normalizeAccessibleCalendars(calendars);
  if (normalized.length === 0) {
    return;
  }
  var compact = normalized.map(function (c) {
    return {
      id: c.id,
      summary: c.summary,
      primary: c.primary,
      accessRole: c.accessRole,
      selected: c.selected,
    };
  });
  var serialized = JSON.stringify(compact);
  try {
    if (
      typeof CacheService !== 'undefined' &&
      CacheService &&
      typeof CacheService.getUserCache === 'function'
    ) {
      var userCache = CacheService.getUserCache();
      if (userCache && typeof userCache.put === 'function') {
        userCache.put(CACHED_CALENDAR_LIST_CACHE_KEY, serialized, CALENDAR_LIST_CACHE_TTL_SECONDS);
      }
    }
  } catch (_) {}

  if (persistToUserProps) {
    try {
      if (
        typeof PropertiesService !== 'undefined' &&
        PropertiesService &&
        typeof PropertiesService.getUserProperties === 'function'
      ) {
        var trimmed = compact.slice();
        var propPayload = serialized;
        while (
          trimmed.length > 1 &&
          getUtf8ByteLength(propPayload) > MAX_CACHED_CALENDARS_PROP_BYTES
        ) {
          trimmed.pop();
          propPayload = JSON.stringify(trimmed);
        }
        if (getUtf8ByteLength(propPayload) <= MAX_CACHED_CALENDARS_PROP_BYTES) {
          PropertiesService.getUserProperties().setProperty(
            CACHED_CALENDAR_LIST_PROP_KEY,
            propPayload
          );
        }
      }
    } catch (err) {
      logAddOnWarn(
        'AddOn:writeCachedAccessibleCalendars',
        '[Auto-Gifter] Note persisting cached calendar list: ' +
          (err && err.message ? err.message : err),
        {},
        err
      );
    }
  }
}

/**
 * Determines whether a Calendar Advanced Service error is transient and safe to retry.
 * Retries HTTP 429, HTTP 5xx, and 403 rate-limit/quota errors, while immediately rejecting
 * OAuth/authorization errors, 400/401/404 errors, and 403 permission errors.
 *
 * @param {*} err
 * @return {boolean}
 */
function isRetryableCalendarApiError(err) {
  if (!err) return false;
  if (isAuthorizationError(err)) return false;

  var statusCode = null;
  if (typeof err === 'object') {
    var rawCode =
      err.code !== undefined
        ? err.code
        : err.status !== undefined
          ? err.status
          : err.statusCode !== undefined
            ? err.statusCode
            : err.details && err.details.code !== undefined
              ? err.details.code
              : null;
    if (rawCode !== null && rawCode !== undefined && rawCode !== '') {
      var parsedCode = Number(rawCode);
      if (!isNaN(parsedCode) && parsedCode > 0) {
        statusCode = parsedCode;
      }
    }
  }

  var textParts = [];
  if (typeof err === 'string') {
    textParts.push(err);
  } else if (typeof err === 'object') {
    if (err.message) textParts.push(String(err.message));
    if (err.reason) textParts.push(String(err.reason));
    if (err.details && typeof err.details === 'object') {
      if (err.details.message) textParts.push(String(err.details.message));
      if (Array.isArray(err.details.errors)) {
        for (var ei = 0; ei < err.details.errors.length; ei++) {
          var detailErr = err.details.errors[ei];
          if (detailErr && detailErr.reason) textParts.push(String(detailErr.reason));
          if (detailErr && detailErr.message) textParts.push(String(detailErr.message));
        }
      }
    }
  }
  if (textParts.length === 0) {
    textParts.push(String(err));
  }
  var combinedLower = textParts.join(' ').toLowerCase();

  if (statusCode === null) {
    var statusMatch = combinedLower.match(/\b(400|401|403|404|429|5\d{2})\b/);
    if (statusMatch) {
      statusCode = parseInt(statusMatch[1], 10);
    }
  }

  if (statusCode === 400 || statusCode === 401 || statusCode === 404) {
    return false;
  }

  if (statusCode === 429 || (statusCode !== null && statusCode >= 500 && statusCode <= 599)) {
    return true;
  }

  if (
    combinedLower.indexOf('ratelimitexceeded') !== -1 ||
    combinedLower.indexOf('userratelimitexceeded') !== -1 ||
    combinedLower.indexOf('quotaexceeded') !== -1 ||
    combinedLower.indexOf('rate limit exceeded') !== -1 ||
    combinedLower.indexOf('too many requests') !== -1 ||
    combinedLower.indexOf('backend error') !== -1 ||
    combinedLower.indexOf('service unavailable') !== -1 ||
    combinedLower.indexOf('internal error') !== -1 ||
    combinedLower.indexOf('internal server error') !== -1 ||
    combinedLower.indexOf('bad gateway') !== -1 ||
    combinedLower.indexOf('gateway timeout') !== -1
  ) {
    return true;
  }

  return false;
}

/**
 * Executes a Google Calendar Advanced Service RPC with bounded exponential backoff and jitter.
 * Retries transient 429, 403 rate-limit, and 5xx errors via Utilities.sleep while rethrowing
 * non-retryable errors immediately.
 *
 * @param {string} operationName Short operation identifier for structured diagnostics
 * @param {function(): *} fn RPC invocation callback
 * @param {Object} [options] Optional `{ maxRetries, baseDelayMs, maxDelayMs, sleepFn, randomFn }`
 * @return {*}
 */
function callCalendarApiWithRetry(operationName, fn, options) {
  var opts = options || {};
  var maxRetries =
    typeof opts.maxRetries === 'number' && opts.maxRetries >= 0
      ? Math.floor(opts.maxRetries)
      : CALENDAR_API_MAX_RETRIES;
  var baseDelayMs =
    typeof opts.baseDelayMs === 'number' && opts.baseDelayMs > 0
      ? opts.baseDelayMs
      : CALENDAR_API_BASE_DELAY_MS;
  var maxDelayMs =
    typeof opts.maxDelayMs === 'number' && opts.maxDelayMs > 0
      ? opts.maxDelayMs
      : CALENDAR_API_MAX_DELAY_MS;
  var sleepFn =
    typeof opts.sleepFn === 'function'
      ? opts.sleepFn
      : typeof Utilities !== 'undefined' && Utilities && typeof Utilities.sleep === 'function'
        ? function (ms) {
            Utilities.sleep(ms);
          }
        : null;
  var randomFn = typeof opts.randomFn === 'function' ? opts.randomFn : Math.random;

  var attempt = 0;
  while (true) {
    try {
      return fn();
    } catch (err) {
      if (attempt >= maxRetries || !isRetryableCalendarApiError(err)) {
        throw err;
      }
      var expDelay = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt));
      var jitterCap = Math.min(100, Math.max(1, Math.floor(baseDelayMs / 2)));
      var jitter = Math.floor(Math.max(0, Math.min(0.999999, Number(randomFn()) || 0)) * jitterCap);
      var delayMs = Math.min(maxDelayMs, expDelay + jitter);
      attempt += 1;
      logAddOnWarn(
        'AddOn:callCalendarApiWithRetry',
        '[Auto-Gifter] Retrying transient Calendar API error on ' +
          (operationName || 'Calendar.RPC') +
          ' (attempt ' +
          attempt +
          '/' +
          maxRetries +
          ', wait ' +
          delayMs +
          'ms): ' +
          err,
        {
          operation: operationName || 'Calendar.RPC',
          attempt: attempt,
          maxRetries: maxRetries,
          delayMs: delayMs,
        },
        err
      );
      if (sleepFn) {
        try {
          sleepFn(delayMs);
        } catch (_) {}
      }
    }
  }
}

/**
 * Lists all CalendarList entries via Calendar Advanced Service with bounded pagination,
 * cycle detection, and transient retry backoff.
 * Falls back gracefully if CalendarList is unavailable.
 *
 * @return {Array<Object>}
 */
function listAllCalendarListEntries() {
  var entries = [];
  if (
    typeof Calendar === 'undefined' ||
    !Calendar.CalendarList ||
    typeof Calendar.CalendarList.list !== 'function'
  ) {
    return entries;
  }
  try {
    var pageToken = null;
    var pageCount = 0;
    var seenPageTokens = {};
    do {
      var args = {
        maxResults: CALENDAR_LIST_MAX_RESULTS,
        fields: CALENDAR_LIST_FIELDS,
      };
      if (pageToken) {
        args.pageToken = pageToken;
      }
      var resp = callCalendarApiWithRetry('CalendarList.list', function () {
        return Calendar.CalendarList.list(args);
      });
      if (resp && Array.isArray(resp.items)) {
        for (var i = 0; i < resp.items.length; i++) {
          entries.push(resp.items[i]);
        }
      }
      pageToken = resp && resp.nextPageToken ? resp.nextPageToken : null;
      pageCount += 1;
      if (pageToken) {
        if (seenPageTokens[pageToken]) {
          logAddOnWarn(
            'AddOn:listAllCalendarListEntries',
            '[Auto-Gifter] Stopping CalendarList pagination due to repeated nextPageToken.',
            { pageCount: pageCount }
          );
          break;
        }
        seenPageTokens[pageToken] = true;
        if (pageCount >= MAX_CALENDAR_LIST_PAGES) {
          logAddOnWarn(
            'AddOn:listAllCalendarListEntries',
            '[Auto-Gifter] Reached MAX_CALENDAR_LIST_PAGES (' +
              MAX_CALENDAR_LIST_PAGES +
              '); stopping pagination.',
            { pageCount: pageCount, maxPages: MAX_CALENDAR_LIST_PAGES }
          );
          break;
        }
      }
    } while (pageToken && pageCount < MAX_CALENDAR_LIST_PAGES);
  } catch (err) {
    logAddOnWarn(
      'AddOn:listAllCalendarListEntries',
      '[Auto-Gifter] Note listing CalendarList entries: ' + err,
      {},
      err
    );
  }
  if (entries.length > 0) {
    writeCachedAccessibleCalendars(entries, false);
  }
  return entries;
}

/**
 * Lists all events in a calendar within [startDate, endDate] via Calendar.Events.list
 * with bounded pagination, cycle detection, and transient retry backoff.
 *
 * @param {string} calendarId
 * @param {Date} startDate
 * @param {Date} endDate
 * @return {Array<Object>}
 */
function listEventsInRange(calendarId, startDate, endDate) {
  var items = [];
  if (
    typeof Calendar === 'undefined' ||
    !Calendar.Events ||
    typeof Calendar.Events.list !== 'function'
  ) {
    return items;
  }
  var pageToken = null;
  var pageCount = 0;
  var seenPageTokens = {};
  do {
    var args = {
      timeMin: startDate.toISOString(),
      timeMax: endDate.toISOString(),
      singleEvents: true,
      orderBy: 'startTime',
      maxResults: EVENTS_LIST_MAX_RESULTS,
      fields: EVENTS_LIST_FIELDS,
    };
    if (pageToken) {
      args.pageToken = pageToken;
    }
    var resp = callCalendarApiWithRetry('Events.list', function () {
      return Calendar.Events.list(calendarId, args);
    });
    if (resp && Array.isArray(resp.items)) {
      for (var i = 0; i < resp.items.length; i++) {
        items.push(resp.items[i]);
      }
    }
    pageToken = resp && resp.nextPageToken ? resp.nextPageToken : null;
    pageCount += 1;
    if (pageToken) {
      if (seenPageTokens[pageToken]) {
        logAddOnWarn(
          'AddOn:listEventsInRange',
          '[Auto-Gifter] Stopping Events.list pagination due to repeated nextPageToken.',
          { calendarId: calendarId, pageCount: pageCount }
        );
        break;
      }
      seenPageTokens[pageToken] = true;
      if (pageCount >= MAX_EVENTS_PAGES_PER_CALENDAR) {
        logAddOnWarn(
          'AddOn:listEventsInRange',
          '[Auto-Gifter] Reached MAX_EVENTS_PAGES_PER_CALENDAR (' +
            MAX_EVENTS_PAGES_PER_CALENDAR +
            '); stopping pagination.',
          {
            calendarId: calendarId,
            pageCount: pageCount,
            maxPages: MAX_EVENTS_PAGES_PER_CALENDAR,
          }
        );
        break;
      }
    }
  } while (pageToken && pageCount < MAX_EVENTS_PAGES_PER_CALENDAR);
  return items;
}

/**
 * Determines whether a CalendarList entry / calendarId represents a read-only calendar.
 *
 * @param {Object|null} calEntry CalendarListEntry
 * @param {string} calendarId
 * @return {boolean}
 */
function isCalendarReadOnly(calEntry, calendarId) {
  return getBatchSyncHelper().isReadOnlyCalendar(calEntry, calendarId);
}

/**
 * Detects whether an exception thrown by Google Calendar Advanced Service
 * indicates a routine 404 / not-found event probe miss.
 *
 * @param {*} err
 * @return {boolean}
 */
function isCalendarNotFoundError(err) {
  if (!err) return false;
  if (typeof err === 'object') {
    if (err.code === 404 || String(err.code) === '404') {
      return true;
    }
    if (err.details && (err.details.code === 404 || String(err.details.code) === '404')) {
      return true;
    }
  }
  var message = err && err.message ? String(err.message) : '';
  var combined = (message + ' ' + String(err)).trim();
  if (!combined) return false;
  return /(not\s+found|no\s+such\s+event|deleted|does\s+not\s+exist|\b404\b)/i.test(combined);
}

/**
 * Helper to reliably resolve a Calendar API v3 Event across ID formats and calendars.
 *
 * @param {string|Object} calendarIdOrEntry
 * @param {string} eventId
 * @return {Object|null} Event resource (with `_calendarId` and `_calendar` metadata attached) or null
 */
function findCalendarEvent(calendarIdOrEntry, eventId) {
  if (!eventId) return null;
  if (
    typeof Calendar === 'undefined' ||
    !Calendar.Events ||
    typeof Calendar.Events.get !== 'function'
  ) {
    return null;
  }

  var initialCalId =
    typeof calendarIdOrEntry === 'string'
      ? calendarIdOrEntry
      : calendarIdOrEntry && calendarIdOrEntry.id
        ? calendarIdOrEntry.id
        : 'primary';
  var initialCalEntry =
    calendarIdOrEntry && typeof calendarIdOrEntry === 'object' ? calendarIdOrEntry : null;

  // Clean and prepare variations of the ID
  var idsToTry = [eventId];
  if (eventId.indexOf('@google.com') !== -1) {
    idsToTry.push(eventId.replace(/@google\.com$/, ''));
  }

  // If recurring instance ID (e.g. contains recurrence timestamp or underscore), also try base ID
  if (eventId.indexOf('_') !== -1) {
    var baseId = eventId.split('_')[0];
    if (idsToTry.indexOf(baseId) === -1) {
      idsToTry.push(baseId);
    }
  }

  function tryResolveInCalendar(calId, calEntry) {
    for (var j = 0; j < idsToTry.length; j++) {
      var candidateId = idsToTry[j];
      try {
        var event = callCalendarApiWithRetry('Events.get', function () {
          return Calendar.Events.get(calId, candidateId, { fields: EVENT_GET_FIELDS });
        });
        if (event) {
          logAddOnInfo(
            '[Auto-Gifter] Found event by ID: ' + candidateId + ' in calendar: ' + calId
          );
          event._calendarId = calId;
          event._calendar = calEntry || null;
          return event;
        }
      } catch (err) {
        if (isAuthorizationError(err)) {
          throw err;
        }
        if (isCalendarNotFoundError(err)) {
          logAddOnInfo(
            '[Auto-Gifter] Calendar.Events.get miss (' + calId + '/' + candidateId + '): ' + err
          );
        } else {
          logAddOnWarn(
            'AddOn:findCalendarEvent',
            '[Auto-Gifter] Calendar.Events.get note (' + calId + '/' + candidateId + '): ' + err,
            {},
            err
          );
        }
      }
    }
    return null;
  }

  var triedCalIds = {};

  // 1. Try the target calendar first without scanning all calendars
  if (initialCalId) {
    triedCalIds[initialCalId] = true;
    var directMatch = tryResolveInCalendar(initialCalId, initialCalEntry);
    if (directMatch) return directMatch;
  }

  // 2. Fallback to primary calendar if target calendar was different
  if (!triedCalIds['primary']) {
    triedCalIds['primary'] = true;
    var primaryMatch = tryResolveInCalendar('primary', null);
    if (primaryMatch) return primaryMatch;
  }

  // 3. Final fallback: enumerate CalendarList only when target/primary lookup misses
  var allEntries = listAllCalendarListEntries();
  for (var a = 0; a < allEntries.length; a++) {
    var entry = allEntries[a];
    if (!entry || !entry.id || triedCalIds[entry.id]) continue;
    triedCalIds[entry.id] = true;
    var fallbackMatch = tryResolveInCalendar(entry.id, entry);
    if (fallbackMatch) return fallbackMatch;
  }

  var probedCalendarCount = Object.keys(triedCalIds).length;
  logAddOnWarn(
    'AddOn:findCalendarEvent',
    '[Auto-Gifter] Could not resolve event with ID: ' +
      eventId +
      ' after probing ' +
      probedCalendarCount +
      ' calendar(s)',
    {
      eventId: eventId,
      probedCalendarCount: probedCalendarCount,
    }
  );
  return null;
}

/**
 * Normalizes an alert hour to an integer in [0, 23], defaulting to 11 (11:00 AM).
 *
 * @param {*} hour
 * @return {number}
 */
function normalizeAlertHour(hour) {
  var helper = getReminderHelper();
  if (helper && typeof helper.normalizeAlertHour === 'function') {
    return helper.normalizeAlertHour(hour);
  }
  return 11;
}

/**
 * Normalizes reminder delivery channel to 'popup', 'email', or 'both'.
 *
 * @param {*} channel
 * @return {string}
 */
function normalizeReminderChannel(channel) {
  var str = typeof channel === 'string' ? channel.trim().toLowerCase() : '';
  if (str === 'popup' || str === 'email' || str === 'both') {
    return str;
  }
  return 'popup';
}

/**
 * Formats an integer hour (0-23) as a human-readable 12-hour clock label.
 *
 * @param {number} hour
 * @return {string}
 */
function formatAlertHourLabel(hour) {
  var h = normalizeAlertHour(hour);
  var suffix = h >= 12 ? 'PM' : 'AM';
  var displayHour = h % 12 === 0 ? 12 : h % 12;
  return displayHour + ':00 ' + suffix;
}

/**
 * Reads all UserProperties in a single bulk RPC when getProperties() is available.
 * Rethrows authorization errors so Workspace OAuth flows trigger properly; returns null
 * if PropertiesService or getProperties() is unavailable so callers can fall back cleanly.
 *
 * @return {Object<string, string>|null}
 */
function readUserPropertiesBulk() {
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      var userProps = PropertiesService.getUserProperties();
      if (userProps && typeof userProps.getProperties === 'function') {
        var all = userProps.getProperties();
        if (all && typeof all === 'object') {
          return all;
        }
      }
    }
  } catch (err) {
    if (isAuthorizationError(err)) {
      throw err;
    }
  }
  return null;
}

/**
 * Parses reminder lead days from a pre-read UserProperties map.
 *
 * @param {Object<string, string>} propsMap
 * @return {number[]}
 */
function parseUserReminderSettingsFromMap(propsMap) {
  try {
    var val = propsMap ? propsMap['autogifter_reminders'] : null;
    if (val !== null && val !== undefined && val !== '') {
      var parsed = JSON.parse(val);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (_) {}
  return [7, 3];
}

/**
 * Parses unified reminder preferences from a pre-read UserProperties map.
 *
 * @param {Object<string, string>} propsMap
 * @param {number[]} [existingReminders]
 * @return {{ reminders: number[], remindersMuted: boolean, alertHour: number, reminderChannel: string }}
 */
function parseUserReminderPreferencesFromMap(propsMap, existingReminders) {
  var reminders = Array.isArray(existingReminders)
    ? existingReminders
    : parseUserReminderSettingsFromMap(propsMap);
  var remindersMuted = false;
  var alertHour = 11;
  var reminderChannel = 'popup';
  if (propsMap && typeof propsMap === 'object') {
    var rawMuted = propsMap['autogifter_reminders_muted'];
    if (rawMuted === 'true') {
      remindersMuted = true;
    } else if (rawMuted === 'false') {
      remindersMuted = false;
    }
    var rawHour = propsMap['autogifter_alert_hour'];
    if (rawHour !== null && rawHour !== undefined && rawHour !== '') {
      alertHour = normalizeAlertHour(rawHour);
    }
    var rawChannel = propsMap['autogifter_reminder_channel'];
    if (rawChannel !== null && rawChannel !== undefined && rawChannel !== '') {
      reminderChannel = normalizeReminderChannel(rawChannel);
    }
  }
  return {
    reminders: reminders,
    remindersMuted: remindersMuted,
    alertHour: alertHour,
    reminderChannel: reminderChannel,
  };
}

/**
 * Parses sync window days from a pre-read UserProperties map.
 *
 * @param {Object<string, string>} propsMap
 * @return {number}
 */
function parseUserSyncWindowDaysFromMap(propsMap) {
  try {
    var raw = propsMap ? propsMap['autogifter_sync_window_days'] : null;
    if (raw !== null && raw !== undefined && raw !== '') {
      var parsed = parseInt(raw, 10);
      if (!isNaN(parsed) && parsed > 0) {
        return parsed;
      }
    }
  } catch (_) {}
  return DEFAULT_SYNC_WINDOW_DAYS;
}

/**
 * Parses weekly auto-sync opt-in flag from a pre-read UserProperties map.
 *
 * @param {Object<string, string>} propsMap
 * @return {boolean}
 */
function parseWeeklyAutoSyncEnabledFromMap(propsMap) {
  return Boolean(propsMap && propsMap['autogifter_weekly_auto_sync'] === 'true');
}

/**
 * Parses auto-enrich-on-sync opt-in flag from a pre-read UserProperties map.
 *
 * @param {Object<string, string>} propsMap
 * @return {boolean}
 */
function parseAutoEnrichOnSyncEnabledFromMap(propsMap) {
  return Boolean(propsMap && propsMap['autogifter_auto_enrich_on_sync'] === 'true');
}

/**
 * Parses dismissed (ignored) events array from a pre-read UserProperties map.
 *
 * @param {Object<string, string>} propsMap
 * @return {Array<Object>}
 */
function parseIgnoredEventsFromMap(propsMap) {
  try {
    var raw = propsMap ? propsMap[IGNORED_EVENTS_PROP_KEY] : null;
    if (raw) {
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (_) {}
  return [];
}

/**
 * Parses gift history records (newest first) from a pre-read UserProperties map.
 *
 * @param {Object<string, string>} propsMap
 * @param {number} [limit]
 * @return {Array<Object>}
 */
function normalizeGasGiftStatus(status) {
  var obs = getObservability();
  if (obs && typeof obs.normalizeGiftStatus === 'function') {
    return obs.normalizeGiftStatus(status);
  }
  var raw = String(status || '')
    .trim()
    .toLowerCase();
  if (raw === 'undone') return 'undone';
  if (raw === 'sent' || !raw) return 'ordered';
  if (raw === 'ordered' || raw === 'shipped' || raw === 'delivered' || raw === 'thanked') {
    return raw;
  }
  return 'ordered';
}

function sanitizeGasHttpsUrl(url, maxLen) {
  var obs = getObservability();
  if (obs && typeof obs.sanitizeHttpsGiftUrl === 'function') {
    return obs.sanitizeHttpsGiftUrl(url, maxLen || 200);
  }
  if (url === null || url === undefined) return '';
  var trimmed = String(url).trim();
  if (!trimmed) return '';
  var limit = typeof maxLen === 'number' && maxLen > 0 ? maxLen : 200;
  if (trimmed.length > limit) trimmed = trimmed.slice(0, limit);
  if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:[/?#][^\s]*)?$/i.test(trimmed)) {
    return '';
  }
  return trimmed;
}

function normalizeGasGiftHistoryEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  var copy = {};
  for (var k in entry) {
    if (Object.prototype.hasOwnProperty.call(entry, k)) {
      copy[k] = entry[k];
    }
  }
  copy.status = normalizeGasGiftStatus(entry.status);
  var cleanTracking = sanitizeGasHttpsUrl(entry.trackingUrl, 200);
  if (cleanTracking) {
    copy.trackingUrl = cleanTracking;
  } else {
    delete copy.trackingUrl;
  }
  var cleanReorder = sanitizeGasHttpsUrl(entry.reorderUrl, 200);
  if (cleanReorder) {
    copy.reorderUrl = cleanReorder;
  } else {
    delete copy.reorderUrl;
  }
  if (entry.thankYouNote) {
    var cleanNote = String(entry.thankYouNote)
      .replace(/[\r\n]+/g, ' ')
      .trim()
      .slice(0, 140);
    if (cleanNote) {
      copy.thankYouNote = cleanNote;
    } else {
      delete copy.thankYouNote;
    }
  } else {
    delete copy.thankYouNote;
  }
  return copy;
}

function parseGiftHistoryFromMap(propsMap, limit) {
  try {
    var raw = propsMap ? propsMap['AUTOGIFTER_GIFT_HISTORY'] : null;
    if (raw) {
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        var reversed = parsed.slice().reverse().map(normalizeGasGiftHistoryEntry).filter(Boolean);
        if (typeof limit === 'number' && limit > 0) {
          return reversed.slice(0, limit);
        }
        return reversed;
      }
    }
  } catch (_) {}
  return [];
}

/**
 * Extracts the primary calendar's IANA timezone from a pre-fetched CalendarList array.
 *
 * @param {Array<Object>} cals
 * @return {string}
 */
function extractPrimaryTimeZone(cals) {
  if (Array.isArray(cals)) {
    for (var i = 0; i < cals.length; i++) {
      if (
        cals[i] &&
        (cals[i].primary || cals[i].id === 'primary') &&
        typeof cals[i].timeZone === 'string' &&
        cals[i].timeZone.trim()
      ) {
        return cals[i].timeZone.trim();
      }
    }
  }
  return '';
}

/**
 * Helper to get user-configured reminder days from persistent PropertiesService,
 * or from an optional preloaded UserProperties map.
 * Preserves an explicitly saved empty array ([]) to represent reminders turned off.
 *
 * @param {Object<string, string>|null} [preloadedUserProps]
 * @return {number[]}
 */
function getUserReminderSettings(preloadedUserProps) {
  if (preloadedUserProps && typeof preloadedUserProps === 'object') {
    return parseUserReminderSettingsFromMap(preloadedUserProps);
  }
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      var val = PropertiesService.getUserProperties().getProperty('autogifter_reminders');
      if (val !== null && val !== undefined && val !== '') {
        var parsed = JSON.parse(val);
        if (Array.isArray(parsed)) return parsed;
      }
    }
  } catch (err) {
    if (isAuthorizationError(err)) {
      throw err;
    }
  }
  return [7, 3];
}

/**
 * Helper to save user-configured reminder days to persistent PropertiesService.
 */
function saveUserReminderSettings(reminders) {
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      PropertiesService.getUserProperties().setProperty(
        'autogifter_reminders',
        JSON.stringify(Array.isArray(reminders) ? reminders : [])
      );
    }
  } catch (_) {}
}

var RECIPIENT_REMINDERS_PROP_KEY = 'autogifter_recipient_reminders';
var MAX_RECIPIENT_REMINDERS_PROP_BYTES = 7500;

function normalizeRecipientReminderKey(name) {
  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  if (core && typeof core.normalizeRecipientKey === 'function') {
    return core.normalizeRecipientKey(name);
  }
  if (name === null || name === undefined) return '';
  return String(name)
    .replace(/[’`]/g, "'")
    .replace(/'s\b/gi, '')
    .replace(/^[\s.,;:!?~*#_"'()[\]{}<>-]+|[\s.,;:!?~*#_"'()[\]{}<>-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function sanitizeRecipientReminderDays(input) {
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
  return cleaned.slice(0, 5);
}

function getUserRecipientReminderOverrides(userPropsMap) {
  var out = {};
  try {
    var raw = null;
    if (userPropsMap && typeof userPropsMap === 'object') {
      raw = userPropsMap[RECIPIENT_REMINDERS_PROP_KEY];
    } else if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      raw = PropertiesService.getUserProperties().getProperty(RECIPIENT_REMINDERS_PROP_KEY);
    }
    if (raw) {
      var parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        var keys = Object.keys(parsed);
        for (var i = 0; i < keys.length; i++) {
          var normKey = normalizeRecipientReminderKey(keys[i]);
          if (!normKey) continue;
          var days = sanitizeRecipientReminderDays(parsed[keys[i]]);
          if (days) {
            out[normKey] = days;
          }
        }
      }
    }
  } catch (err) {
    if (isAuthorizationError(err)) {
      throw err;
    }
    logAddOnWarn(
      'AddOn:getUserRecipientReminderOverrides',
      '[Auto-Gifter] Note loading recipient reminder overrides: ' +
        (err && err.message ? err.message : err),
      {},
      err
    );
  }
  return out;
}

function getRecipientReminderDays(recipientName, userPropsMap, reminderOverridesMap) {
  var key = normalizeRecipientReminderKey(recipientName);
  if (!key) return null;
  var overrides =
    reminderOverridesMap &&
    typeof reminderOverridesMap === 'object' &&
    !Array.isArray(reminderOverridesMap)
      ? reminderOverridesMap
      : getUserRecipientReminderOverrides(userPropsMap);
  return Array.isArray(overrides[key]) && overrides[key].length > 0 ? overrides[key].slice() : null;
}

function saveRecipientReminderDays(recipientName, reminderDays) {
  var key = normalizeRecipientReminderKey(recipientName);
  if (!key) return null;
  var sanitized = sanitizeRecipientReminderDays(reminderDays);
  var lock = acquireUserLock(2000);
  if (lock === false) {
    logAddOnWarn(
      'AddOn:saveRecipientReminderDays',
      '[Auto-Gifter] saveRecipientReminderDays deferred: another execution holds the user lock.',
      { skippedDueToLock: true }
    );
    return null;
  }
  try {
    var overrides = getUserRecipientReminderOverrides();
    if (sanitized) {
      delete overrides[key];
      overrides[key] = sanitized;
    } else {
      delete overrides[key];
    }
    var serialized = JSON.stringify(overrides);
    while (getUtf8ByteLength(serialized) > MAX_RECIPIENT_REMINDERS_PROP_BYTES) {
      var overrideKeys = Object.keys(overrides);
      var evictKey = null;
      for (var i = 0; i < overrideKeys.length; i++) {
        if (overrideKeys[i] !== key) {
          evictKey = overrideKeys[i];
          break;
        }
      }
      if (!evictKey) break;
      delete overrides[evictKey];
      serialized = JSON.stringify(overrides);
    }
    if (getUtf8ByteLength(serialized) > MAX_RECIPIENT_REMINDERS_PROP_BYTES) {
      logAddOnWarn(
        'AddOn:saveRecipientReminderDays',
        '[Auto-Gifter] Recipient reminder override payload exceeds byte limit after eviction.',
        { byteLength: getUtf8ByteLength(serialized), maxBytes: MAX_RECIPIENT_REMINDERS_PROP_BYTES }
      );
      return null;
    }
    try {
      if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
        PropertiesService.getUserProperties().setProperty(RECIPIENT_REMINDERS_PROP_KEY, serialized);
      }
    } catch (err) {
      logAddOnWarn(
        'AddOn:saveRecipientReminderDays',
        '[Auto-Gifter] Note saving recipient reminder overrides: ' +
          (err && err.message ? err.message : err),
        { keyCount: Object.keys(overrides).length, byteLength: getUtf8ByteLength(serialized) },
        err
      );
      return null;
    }
    return sanitized ? sanitized.slice() : null;
  } finally {
    releaseUserLock(lock);
  }
}

function resolveEffectiveReminderDays(
  recipientName,
  fallbackReminders,
  userPropsMap,
  reminderOverridesMap
) {
  var override = getRecipientReminderDays(recipientName, userPropsMap, reminderOverridesMap);
  if (override && override.length > 0) {
    return override;
  }
  return Array.isArray(fallbackReminders) ? fallbackReminders.slice() : getUserReminderSettings();
}

/**
 * Returns the unified reminder preferences object from PropertiesService,
 * seamlessly migrating legacy users who only have `autogifter_reminders`.
 *
 * @param {number[]} [existingReminders] Optional pre-read reminders array to avoid duplicate property reads
 * @param {Object<string, string>|null} [preloadedUserProps] Optional pre-read UserProperties map
 * @return {{ reminders: number[], remindersMuted: boolean, alertHour: number, reminderChannel: string }}
 */
function getUserReminderPreferences(existingReminders, preloadedUserProps) {
  if (preloadedUserProps && typeof preloadedUserProps === 'object') {
    return parseUserReminderPreferencesFromMap(preloadedUserProps, existingReminders);
  }
  var reminders = Array.isArray(existingReminders) ? existingReminders : getUserReminderSettings();
  var remindersMuted = false;
  var alertHour = 11;
  var reminderChannel = 'popup';
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      var props = PropertiesService.getUserProperties();
      var rawMuted = props.getProperty('autogifter_reminders_muted');
      if (rawMuted === 'true') {
        remindersMuted = true;
      } else if (rawMuted === 'false') {
        remindersMuted = false;
      }
      var rawHour = props.getProperty('autogifter_alert_hour');
      if (rawHour !== null && rawHour !== undefined && rawHour !== '') {
        alertHour = normalizeAlertHour(rawHour);
      }
      var rawChannel = props.getProperty('autogifter_reminder_channel');
      if (rawChannel !== null && rawChannel !== undefined && rawChannel !== '') {
        reminderChannel = normalizeReminderChannel(rawChannel);
      }
    }
  } catch (err) {
    if (isAuthorizationError(err)) {
      throw err;
    }
  }
  return {
    reminders: reminders,
    remindersMuted: remindersMuted,
    alertHour: alertHour,
    reminderChannel: reminderChannel,
  };
}

/**
 * Persists unified reminder preferences to PropertiesService.
 *
 * @param {{ reminders?: number[], remindersMuted?: boolean, alertHour?: number, reminderChannel?: string }} prefs
 */
function saveUserReminderPreferences(prefs) {
  var p = prefs || {};
  if (Array.isArray(p.reminders)) {
    saveUserReminderSettings(p.reminders);
  }
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      var props = PropertiesService.getUserProperties();
      if (typeof p.remindersMuted === 'boolean') {
        props.setProperty('autogifter_reminders_muted', p.remindersMuted ? 'true' : 'false');
      }
      if (p.alertHour !== undefined && p.alertHour !== null) {
        props.setProperty('autogifter_alert_hour', String(normalizeAlertHour(p.alertHour)));
      }
      if (p.reminderChannel !== undefined && p.reminderChannel !== null) {
        props.setProperty(
          'autogifter_reminder_channel',
          normalizeReminderChannel(p.reminderChannel)
        );
      }
    }
  } catch (_) {}
}

var RECIPIENT_REGION_PROP_KEY = 'autogifter_recipient_region';

/**
 * Normalizes a persisted or form-submitted recipient region value to 'US', 'GLOBAL', or ''.
 *
 * @param {*} value
 * @return {string}
 */
function normalizeGasRecipientRegion(value) {
  if (typeof value !== 'string') return '';
  var upper = value.trim().toUpperCase();
  if (upper === 'US' || upper === 'CA') return 'US';
  if (upper === 'GLOBAL' || upper === 'INTL' || upper === 'INTERNATIONAL') return 'GLOBAL';
  return '';
}

/**
 * Parses persisted recipient region from a bulk UserProperties map without extra RPCs.
 *
 * @param {Object|null} userPropsMap
 * @return {string}
 */
function parseUserRecipientRegionFromMap(userPropsMap) {
  if (!userPropsMap || typeof userPropsMap !== 'object') return '';
  return normalizeGasRecipientRegion(userPropsMap[RECIPIENT_REGION_PROP_KEY]);
}

/**
 * Reads the user's persisted recipient region preference from UserProperties.
 *
 * @param {Object|null} [userPropsMap]
 * @return {string} 'US', 'GLOBAL', or '' when unset
 */
function getUserRecipientRegion(userPropsMap) {
  if (userPropsMap && typeof userPropsMap === 'object') {
    return parseUserRecipientRegionFromMap(userPropsMap);
  }
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      var raw = PropertiesService.getUserProperties().getProperty(RECIPIENT_REGION_PROP_KEY);
      return normalizeGasRecipientRegion(raw);
    }
  } catch (err) {
    if (isAuthorizationError(err)) {
      throw err;
    }
  }
  return '';
}

/**
 * Persists the user's recipient region preference ('US' or 'GLOBAL') to UserProperties.
 *
 * @param {string} region
 * @return {string}
 */
function saveUserRecipientRegion(region) {
  var normalized = normalizeGasRecipientRegion(region) || 'US';
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      PropertiesService.getUserProperties().setProperty(RECIPIENT_REGION_PROP_KEY, normalized);
    }
  } catch (_) {}
  return normalized;
}

/**
 * Resolves the effective gifting region for Workspace Add-on cards:
 * explicit override -> persisted UserProperties preference -> locale detection.
 *
 * @param {Object|null} core
 * @param {string} [userLocale]
 * @param {string} [explicitRegion]
 * @param {Object|null} [userPropsMap]
 * @return {string}
 */
function resolveEffectiveGasRegion(core, userLocale, explicitRegion, userPropsMap) {
  var explicit = normalizeGasRecipientRegion(explicitRegion);
  if (explicit) return explicit;
  var saved = getUserRecipientRegion(userPropsMap);
  if (saved) return saved;
  if (core && typeof core.detectUserRegion === 'function') {
    return core.detectUserRegion(userLocale);
  }
  return 'US';
}

/**
 * Default sync window in days for the Workspace Add-on (full year).
 */
var DEFAULT_SYNC_WINDOW_DAYS = 365;

/**
 * Helper to get user-configured sync window days from persistent PropertiesService.
 * Defaults to 365 days (full year).
 *
 * @return {number}
 */
function getUserSyncWindowDays() {
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      var raw = PropertiesService.getUserProperties().getProperty('autogifter_sync_window_days');
      if (raw !== null && raw !== undefined && raw !== '') {
        var parsed = parseInt(raw, 10);
        if (!isNaN(parsed) && parsed > 0) {
          return parsed;
        }
      }
    }
  } catch (_) {}
  return DEFAULT_SYNC_WINDOW_DAYS;
}

/**
 * Helper to persist user-configured sync window days in PropertiesService.
 *
 * @param {number|string} days
 */
function saveUserSyncWindowDays(days) {
  var parsed = parseInt(days, 10);
  var validDays = !isNaN(parsed) && parsed > 0 ? parsed : DEFAULT_SYNC_WINDOW_DAYS;
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      PropertiesService.getUserProperties().setProperty(
        'autogifter_sync_window_days',
        String(validDays)
      );
    }
  } catch (_) {}
}

/**
 * Helper to check whether the user explicitly opted into automatic enrichment during sync.
 * Defaults to false (strictly read-only sync unless opted in).
 *
 * @return {boolean}
 */
function getAutoEnrichOnSyncEnabled() {
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      var val = PropertiesService.getUserProperties().getProperty('autogifter_auto_enrich_on_sync');
      return val === 'true';
    }
  } catch (err) {
    if (isAuthorizationError(err)) {
      throw err;
    }
  }
  return false;
}

/**
 * Helper to persist the user's auto-enrich-on-sync preference.
 *
 * @param {boolean} enabled
 */
function saveAutoEnrichOnSyncEnabled(enabled) {
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      PropertiesService.getUserProperties().setProperty(
        'autogifter_auto_enrich_on_sync',
        enabled ? 'true' : 'false'
      );
    }
  } catch (_) {}
  invalidateSyncResultsCache();
}

function buildSnapshotKey(calendarId, eventId) {
  return String(calendarId || 'primary') + '::' + String(eventId || '');
}

function cloneRemindersForSnapshot(reminders) {
  if (!reminders || typeof reminders !== 'object') {
    return null;
  }
  var cloned = {};
  if (typeof reminders.useDefault === 'boolean') {
    cloned.useDefault = reminders.useDefault;
  }
  if (Array.isArray(reminders.overrides)) {
    cloned.overrides = reminders.overrides.map(function (o) {
      return { method: String(o.method || 'popup'), minutes: Number(o.minutes) };
    });
  }
  return cloned;
}

function parseSnapshotIndexFromMap(userPropsMap) {
  if (!userPropsMap || typeof userPropsMap !== 'object') return [];
  try {
    var raw = userPropsMap[SNAPSHOT_INDEX_PROP];
    if (!raw) return [];
    var parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function readSnapshotIndex(userProps) {
  if (!userProps || typeof userProps.getProperty !== 'function') return [];
  try {
    var raw = userProps.getProperty(SNAPSHOT_INDEX_PROP);
    if (!raw) return [];
    var parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

/**
 * Retrieves a saved pre-enrichment snapshot for a calendar event from PropertiesService,
 * or from an optional preloaded UserProperties map.
 *
 * @param {string} calendarId
 * @param {string} eventId
 * @param {Object<string, string>|null} [preloadedUserProps]
 * @return {Object|null}
 */
function getEnrichmentSnapshot(calendarId, eventId, preloadedUserProps) {
  if (!eventId) return null;
  try {
    var key = buildSnapshotKey(calendarId, eventId);
    var raw = null;
    if (preloadedUserProps && typeof preloadedUserProps === 'object') {
      raw = preloadedUserProps[SNAPSHOT_PROP_PREFIX + key];
    } else {
      if (typeof PropertiesService === 'undefined' || !PropertiesService.getUserProperties) {
        return null;
      }
      var userProps = PropertiesService.getUserProperties();
      raw = userProps.getProperty(SNAPSHOT_PROP_PREFIX + key);
    }
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

/**
 * Truncates a string so its JSON.stringify() representation fits within maxJsonBytes UTF-8 bytes,
 * preserving valid UTF-16 surrogate pairs.
 *
 * @param {string} str
 * @param {number} maxJsonBytes
 * @return {string}
 */
function truncateJsonStringToUtf8Bytes(str, maxJsonBytes) {
  if (!str || maxJsonBytes <= 2) return '';
  var text = String(str);
  if (getUtf8ByteLength(JSON.stringify(text)) <= maxJsonBytes) {
    return text;
  }
  var lo = 0;
  var hi = text.length;
  while (lo < hi) {
    var mid = Math.ceil((lo + hi) / 2);
    var candidate = text.slice(0, mid);
    if (getUtf8ByteLength(JSON.stringify(candidate)) <= maxJsonBytes) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  if (lo > 0 && lo < text.length) {
    var code = text.charCodeAt(lo - 1);
    if (code >= 0xd800 && code <= 0xdbff) {
      lo--;
    }
  }
  return text.slice(0, lo);
}

/**
 * Bounds a snapshot record so JSON.stringify(record) stays under maxBytes UTF-8 bytes
 * by truncating originalDescription and masterOriginalDescription as needed.
 *
 * @param {Object} record
 * @param {number} maxBytes
 * @return {string} Serialized JSON string bounded under maxBytes
 */
function boundSnapshotRecordToBytes(record, maxBytes) {
  var serialized = JSON.stringify(record);
  if (getUtf8ByteLength(serialized) <= maxBytes) {
    return serialized;
  }

  var hasOrig =
    typeof record.originalDescription === 'string' && record.originalDescription.length > 0;
  var hasMaster =
    typeof record.masterOriginalDescription === 'string' &&
    record.masterOriginalDescription.length > 0;

  var shell = Object.assign({}, record, {
    originalDescription: '',
    masterOriginalDescription: record.masterOriginalDescription !== null ? '' : null,
    descriptionTruncated: true,
  });
  var baseBytes = getUtf8ByteLength(JSON.stringify(shell));
  var remaining = Math.max(0, maxBytes - baseBytes);

  var origBefore = record.originalDescription;
  var masterBefore = record.masterOriginalDescription;

  if (hasOrig && hasMaster) {
    var origJsonExtra = getUtf8ByteLength(JSON.stringify(record.originalDescription)) - 2;
    var masterJsonExtra = getUtf8ByteLength(JSON.stringify(record.masterOriginalDescription)) - 2;
    var half = Math.floor(remaining / 2);
    var origBudget;
    var masterBudget;
    if (origJsonExtra <= half) {
      origBudget = origJsonExtra;
      masterBudget = Math.max(0, remaining - origBudget);
    } else if (masterJsonExtra <= half) {
      masterBudget = masterJsonExtra;
      origBudget = Math.max(0, remaining - masterBudget);
    } else {
      origBudget = half;
      masterBudget = Math.max(0, remaining - half);
    }
    record.originalDescription = truncateJsonStringToUtf8Bytes(
      record.originalDescription,
      origBudget + 2
    );
    record.masterOriginalDescription = truncateJsonStringToUtf8Bytes(
      record.masterOriginalDescription,
      masterBudget + 2
    );
  } else if (hasOrig) {
    record.originalDescription = truncateJsonStringToUtf8Bytes(
      record.originalDescription,
      remaining + 2
    );
  } else if (hasMaster) {
    record.masterOriginalDescription = truncateJsonStringToUtf8Bytes(
      record.masterOriginalDescription,
      remaining + 2
    );
  }

  if (
    record.originalDescription !== origBefore ||
    record.masterOriginalDescription !== masterBefore
  ) {
    record.descriptionTruncated = true;
  }

  serialized = JSON.stringify(record);
  if (getUtf8ByteLength(serialized) > maxBytes) {
    record.originalDescription = '';
    if (record.masterOriginalDescription !== null) {
      record.masterOriginalDescription = '';
    }
    record.descriptionTruncated = true;
    serialized = JSON.stringify(record);
  }
  if (record.descriptionTruncated) {
    logAddOnWarn(
      'AddOn:saveEnrichmentSnapshot',
      '[Auto-Gifter] Truncated oversized Undo snapshot description to fit UserProperties 9 KB limit.',
      {
        eventId: record.eventId || '',
        maxBytes: maxBytes,
        finalBytes: getUtf8ByteLength(serialized),
        descriptionTruncated: true,
      }
    );
  }
  return serialized;
}

/**
 * Builds a merged enrichment snapshot record, never overwriting original pre-enrichment
 * descriptions or reminders when a prior snapshot already exists.
 *
 * @param {string} calendarId
 * @param {string} eventId
 * @param {Object} snapshotData
 * @param {Object|null} existing
 * @return {Object}
 */
function buildEnrichmentSnapshotRecord(calendarId, eventId, snapshotData, existing) {
  var key = buildSnapshotKey(calendarId, eventId);
  var data = snapshotData || {};

  return existing
    ? {
        key: key,
        calendarId: existing.calendarId || String(calendarId || 'primary'),
        eventId: existing.eventId || String(eventId),
        originalDescription:
          typeof existing.originalDescription === 'string'
            ? existing.originalDescription
            : String(data.originalDescription || ''),
        originalReminders:
          existing.originalReminders !== undefined
            ? existing.originalReminders
            : cloneRemindersForSnapshot(data.originalReminders),
        recurringEventId: existing.recurringEventId || data.recurringEventId || null,
        masterOriginalDescription:
          typeof existing.masterOriginalDescription === 'string'
            ? existing.masterOriginalDescription
            : typeof data.masterOriginalDescription === 'string'
              ? data.masterOriginalDescription
              : null,
        masterOriginalReminders:
          existing.masterOriginalReminders !== undefined
            ? existing.masterOriginalReminders
            : cloneRemindersForSnapshot(data.masterOriginalReminders),
        companionEventId: data.companionEventId || existing.companionEventId || null,
        companionCalendarId:
          data.companionCalendarId ||
          existing.companionCalendarId ||
          (data.companionEventId ? 'primary' : null),
        isReadOnlySource: Boolean(existing.isReadOnlySource || data.isReadOnlySource),
        updatedAt: Date.now(),
      }
    : {
        key: key,
        calendarId: String(calendarId || 'primary'),
        eventId: String(eventId),
        originalDescription: String(data.originalDescription || ''),
        originalReminders: cloneRemindersForSnapshot(data.originalReminders),
        recurringEventId: data.recurringEventId || null,
        masterOriginalDescription:
          typeof data.masterOriginalDescription === 'string'
            ? data.masterOriginalDescription
            : null,
        masterOriginalReminders: cloneRemindersForSnapshot(data.masterOriginalReminders),
        companionEventId: data.companionEventId || null,
        companionCalendarId: data.companionCalendarId || (data.companionEventId ? 'primary' : null),
        isReadOnlySource: Boolean(data.isReadOnlySource),
        updatedAt: Date.now(),
      };
}

/**
 * In-memory batch context for enrichment snapshots during manual and weekly sync loops.
 * Reads existing snapshot records and the LRU index from a bulk-loaded UserProperties map
 * with zero per-event getProperty RPCs, stages updates/evictions in memory, and flushes all
 * staged records plus the updated index in a single setProperties(pendingWrites, false) RPC.
 *
 * @param {Object<string, string>|null} [preloadedUserProps]
 */
function SnapshotBatchContext(preloadedUserProps) {
  this._hasBulkMap = Boolean(preloadedUserProps && typeof preloadedUserProps === 'object');
  this._records = {};
  this._persistedKeys = {};
  this._pendingWrites = {};
  this._evictedKeys = {};
  this._dirty = false;

  if (this._hasBulkMap) {
    this._index = parseSnapshotIndexFromMap(preloadedUserProps).slice();
    var propKeys = Object.keys(preloadedUserProps);
    for (var i = 0; i < propKeys.length; i++) {
      var propName = propKeys[i];
      if (propName.indexOf(SNAPSHOT_PROP_PREFIX) === 0) {
        var snapKey = propName.slice(SNAPSHOT_PROP_PREFIX.length);
        var rawVal = preloadedUserProps[propName];
        if (rawVal !== undefined && rawVal !== null && rawVal !== '') {
          this._records[snapKey] = String(rawVal);
          this._persistedKeys[snapKey] = true;
        }
      }
    }
  } else {
    var fallbackProps =
      typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties
        ? PropertiesService.getUserProperties()
        : null;
    this._index = fallbackProps ? readSnapshotIndex(fallbackProps) : [];
    for (var j = 0; j < this._index.length; j++) {
      this._persistedKeys[this._index[j]] = true;
    }
  }
}

SnapshotBatchContext.prototype.getSnapshot = function (calendarId, eventId) {
  if (!eventId) return null;
  var key = buildSnapshotKey(calendarId, eventId);
  var raw = Object.prototype.hasOwnProperty.call(this._records, key)
    ? this._records[key]
    : undefined;
  if (raw === undefined && !this._hasBulkMap) {
    var loaded = getEnrichmentSnapshot(calendarId, eventId);
    if (loaded) {
      this._records[key] = JSON.stringify(loaded);
      this._persistedKeys[key] = true;
    } else {
      this._records[key] = null;
    }
    return loaded;
  }
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
};

SnapshotBatchContext.prototype.stageSnapshot = function (
  calendarId,
  eventId,
  snapshotData,
  existingSnapshot
) {
  if (!eventId) return null;
  var key = buildSnapshotKey(calendarId, eventId);
  var existing =
    existingSnapshot !== undefined ? existingSnapshot : this.getSnapshot(calendarId, eventId);
  var record = buildEnrichmentSnapshotRecord(calendarId, eventId, snapshotData, existing);
  var serializedRecord = boundSnapshotRecordToBytes(record, MAX_SNAPSHOT_PROPERTY_BYTES);

  this._records[key] = serializedRecord;
  this._pendingWrites[SNAPSHOT_PROP_PREFIX + key] = serializedRecord;
  delete this._evictedKeys[key];

  var nextIndex = [];
  for (var i = 0; i < this._index.length; i++) {
    if (this._index[i] !== key) {
      nextIndex.push(this._index[i]);
    }
  }
  nextIndex.push(key);
  this._index = nextIndex;

  while (this._index.length > MAX_ENRICHMENT_SNAPSHOTS) {
    var evictedKey = this._index.shift();
    if (evictedKey) {
      delete this._records[evictedKey];
      delete this._pendingWrites[SNAPSHOT_PROP_PREFIX + evictedKey];
      if (this._persistedKeys[evictedKey]) {
        this._evictedKeys[evictedKey] = true;
      }
    }
  }

  // Enforce total snapshot storage cap (~450 KB) in memory without RPCs
  var entrySizes = {};
  var totalSnapshotBytes = 0;
  for (var idx = 0; idx < this._index.length; idx++) {
    var entryKey = this._index[idx];
    var propName = SNAPSHOT_PROP_PREFIX + entryKey;
    var rawVal = this._records[entryKey];
    var bytes = rawVal ? getUtf8ByteLength(propName) + getUtf8ByteLength(rawVal) : 0;
    entrySizes[entryKey] = bytes;
    totalSnapshotBytes += bytes;
  }

  while (this._index.length > 1 && totalSnapshotBytes > MAX_SNAPSHOT_TOTAL_BYTES) {
    var quotaEvictedKey = this._index.shift();
    totalSnapshotBytes -= entrySizes[quotaEvictedKey] || 0;
    if (quotaEvictedKey) {
      delete this._records[quotaEvictedKey];
      delete this._pendingWrites[SNAPSHOT_PROP_PREFIX + quotaEvictedKey];
      if (this._persistedKeys[quotaEvictedKey]) {
        this._evictedKeys[quotaEvictedKey] = true;
      }
    }
  }

  this._dirty = true;
  return record;
};

SnapshotBatchContext.prototype.flush = function () {
  if (!this._dirty) {
    return { flushedCount: 0, evictedCount: 0 };
  }
  var lock = null;
  try {
    if (typeof PropertiesService === 'undefined' || !PropertiesService.getUserProperties) {
      return { flushedCount: 0, evictedCount: 0 };
    }
    lock = acquireUserLock(2000);
    if (lock === false) {
      logAddOnWarn(
        'AddOn:SnapshotBatchContext.flush',
        '[Auto-Gifter] SnapshotBatchContext.flush deferred: another execution holds the user lock.',
        { skippedDueToLock: true }
      );
      return { flushedCount: 0, evictedCount: 0, skippedDueToLock: true };
    }
    var userProps = PropertiesService.getUserProperties();
    var pendingWrites = {};
    var stagedKeys = Object.keys(this._pendingWrites);
    for (var i = 0; i < stagedKeys.length; i++) {
      pendingWrites[stagedKeys[i]] = this._pendingWrites[stagedKeys[i]];
    }
    pendingWrites[SNAPSHOT_INDEX_PROP] = JSON.stringify(this._index);

    var persisted = false;
    while (!persisted) {
      try {
        if (typeof userProps.setProperties === 'function') {
          userProps.setProperties(pendingWrites, false);
        } else {
          var fallbackKeys = Object.keys(pendingWrites);
          for (var fi = 0; fi < fallbackKeys.length; fi++) {
            userProps.setProperty(fallbackKeys[fi], pendingWrites[fallbackKeys[fi]]);
          }
        }
        persisted = true;
      } catch (writeErr) {
        if (this._index.length > 1) {
          var oldestKey = this._index.shift();
          if (oldestKey) {
            delete this._records[oldestKey];
            delete pendingWrites[SNAPSHOT_PROP_PREFIX + oldestKey];
            delete this._pendingWrites[SNAPSHOT_PROP_PREFIX + oldestKey];
            if (this._persistedKeys[oldestKey]) {
              this._evictedKeys[oldestKey] = true;
            }
            if (typeof userProps.deleteProperty === 'function') {
              try {
                userProps.deleteProperty(SNAPSHOT_PROP_PREFIX + oldestKey);
                delete this._evictedKeys[oldestKey];
                delete this._persistedKeys[oldestKey];
              } catch (_) {}
            }
            pendingWrites[SNAPSHOT_INDEX_PROP] = JSON.stringify(this._index);
          }
        } else {
          throw writeErr;
        }
      }
    }

    var flushedKeys = Object.keys(pendingWrites);
    var flushedCount = 0;
    for (var pi = 0; pi < flushedKeys.length; pi++) {
      var fk = flushedKeys[pi];
      if (fk.indexOf(SNAPSHOT_PROP_PREFIX) === 0) {
        this._persistedKeys[fk.slice(SNAPSHOT_PROP_PREFIX.length)] = true;
        flushedCount++;
      }
    }

    var evictedList = Object.keys(this._evictedKeys);
    var evictedCount = 0;
    if (typeof userProps.deleteProperty === 'function') {
      for (var ei = 0; ei < evictedList.length; ei++) {
        var evKey = evictedList[ei];
        try {
          userProps.deleteProperty(SNAPSHOT_PROP_PREFIX + evKey);
          delete this._persistedKeys[evKey];
          evictedCount++;
        } catch (_) {}
      }
    }

    this._pendingWrites = {};
    this._evictedKeys = {};
    this._dirty = false;
    return { flushedCount: flushedCount, evictedCount: evictedCount };
  } catch (err) {
    logAddOnError(
      'AddOn:SnapshotBatchContext.flush',
      '[Auto-Gifter] Note flushing batched enrichment snapshots: ' + err,
      {},
      err
    );
    return { flushedCount: 0, evictedCount: 0 };
  } finally {
    releaseUserLock(lock);
  }
};

/**
 * Persists a pre-enrichment snapshot in PropertiesService.getUserProperties()
 * with LRU eviction capped at MAX_ENRICHMENT_SNAPSHOTS (50) entries, per-property
 * UTF-8 byte capping under MAX_SNAPSHOT_PROPERTY_BYTES (7,500 bytes), and total
 * snapshot store eviction under MAX_SNAPSHOT_TOTAL_BYTES (450 KB) or on quota errors.
 * Never overwrites the original pre-enrichment description/reminders if a snapshot already exists.
 *
 * @param {string} calendarId
 * @param {string} eventId
 * @param {Object} snapshotData
 * @param {Object|null} [existingSnapshot] Optional already-read snapshot (pass null if confirmed absent)
 * @param {Object<string, string>|null} [preloadedUserProps] Optional bulk-loaded UserProperties map
 * @return {Object|null}
 */
function saveEnrichmentSnapshot(
  calendarId,
  eventId,
  snapshotData,
  existingSnapshot,
  preloadedUserProps
) {
  if (!eventId) return null;
  try {
    if (typeof PropertiesService === 'undefined' || !PropertiesService.getUserProperties) {
      return null;
    }
    var userProps = PropertiesService.getUserProperties();
    var key = buildSnapshotKey(calendarId, eventId);
    var hasBulkMap = Boolean(preloadedUserProps && typeof preloadedUserProps === 'object');
    var existing =
      existingSnapshot !== undefined
        ? existingSnapshot
        : getEnrichmentSnapshot(calendarId, eventId, hasBulkMap ? preloadedUserProps : undefined);
    var record = buildEnrichmentSnapshotRecord(calendarId, eventId, snapshotData, existing);

    var serializedRecord = boundSnapshotRecordToBytes(record, MAX_SNAPSHOT_PROPERTY_BYTES);

    var currentIndex = hasBulkMap
      ? parseSnapshotIndexFromMap(preloadedUserProps)
      : readSnapshotIndex(userProps);
    var index = currentIndex.filter(function (k) {
      return k !== key;
    });
    index.push(key);

    while (index.length > MAX_ENRICHMENT_SNAPSHOTS) {
      var evictedKey = index.shift();
      if (evictedKey && typeof userProps.deleteProperty === 'function') {
        try {
          userProps.deleteProperty(SNAPSHOT_PROP_PREFIX + evictedKey);
        } catch (_) {}
      }
    }

    // Enforce total snapshot storage cap (~450 KB) by evicting oldest snapshots first
    var entrySizes = {};
    var totalSnapshotBytes =
      getUtf8ByteLength(SNAPSHOT_PROP_PREFIX + key) + getUtf8ByteLength(serializedRecord);
    for (var idx = 0; idx < index.length - 1; idx++) {
      var existingKey = index[idx];
      var propName = SNAPSHOT_PROP_PREFIX + existingKey;
      var rawVal = hasBulkMap ? preloadedUserProps[propName] : userProps.getProperty(propName);
      var bytes = rawVal ? getUtf8ByteLength(propName) + getUtf8ByteLength(rawVal) : 0;
      entrySizes[existingKey] = bytes;
      totalSnapshotBytes += bytes;
    }

    var totalQuotaEvictedCount = 0;
    while (index.length > 1 && totalSnapshotBytes > MAX_SNAPSHOT_TOTAL_BYTES) {
      var quotaEvictedKey = index.shift();
      totalSnapshotBytes -= entrySizes[quotaEvictedKey] || 0;
      totalQuotaEvictedCount += 1;
      if (quotaEvictedKey && typeof userProps.deleteProperty === 'function') {
        try {
          userProps.deleteProperty(SNAPSHOT_PROP_PREFIX + quotaEvictedKey);
        } catch (_) {}
      }
    }
    if (totalQuotaEvictedCount > 0) {
      logAddOnWarn(
        'AddOn:saveEnrichmentSnapshot',
        '[Auto-Gifter] Evicted ' +
          totalQuotaEvictedCount +
          ' oldest Undo snapshot(s) to stay within total UserProperties budget.',
        {
          evictedCount: totalQuotaEvictedCount,
          remainingBytes: totalSnapshotBytes,
          maxTotalBytes: MAX_SNAPSHOT_TOTAL_BYTES,
        }
      );
    }

    // Persist snapshot and index, evicting oldest snapshots if PropertiesService throws a quota error
    var persisted = false;
    var writeErrorEvictedCount = 0;
    while (!persisted) {
      try {
        userProps.setProperty(SNAPSHOT_PROP_PREFIX + key, serializedRecord);
        userProps.setProperty(SNAPSHOT_INDEX_PROP, JSON.stringify(index));
        persisted = true;
      } catch (writeErr) {
        if (index.length > 1) {
          var oldestKey = index.shift();
          writeErrorEvictedCount += 1;
          if (oldestKey && typeof userProps.deleteProperty === 'function') {
            try {
              userProps.deleteProperty(SNAPSHOT_PROP_PREFIX + oldestKey);
            } catch (_) {}
          }
        } else {
          throw writeErr;
        }
      }
    }
    if (writeErrorEvictedCount > 0) {
      logAddOnWarn(
        'AddOn:saveEnrichmentSnapshot',
        '[Auto-Gifter] Evicted ' +
          writeErrorEvictedCount +
          ' oldest Undo snapshot(s) after PropertiesService quota error.',
        { evictedCount: writeErrorEvictedCount }
      );
    }

    return record;
  } catch (err) {
    logAddOnError(
      'AddOn:saveEnrichmentSnapshot',
      '[Auto-Gifter] Note saving enrichment snapshot: ' + err,
      {},
      err
    );
    return null;
  }
}

/**
 * Deletes a stored enrichment snapshot and removes it from the LRU index.
 *
 * @param {string} calendarId
 * @param {string} eventId
 */
function removeEnrichmentSnapshot(calendarId, eventId) {
  if (!eventId) return;
  try {
    if (typeof PropertiesService === 'undefined' || !PropertiesService.getUserProperties) {
      return;
    }
    var userProps = PropertiesService.getUserProperties();
    var key = buildSnapshotKey(calendarId, eventId);
    if (typeof userProps.deleteProperty === 'function') {
      userProps.deleteProperty(SNAPSHOT_PROP_PREFIX + key);
    }
    var index = readSnapshotIndex(userProps).filter(function (k) {
      return k !== key;
    });
    userProps.setProperty(SNAPSHOT_INDEX_PROP, JSON.stringify(index));
  } catch (_) {}
}

/**
 * Helper to check whether the user explicitly opted into weekly automatic background sync.
 * Defaults to false (opt-in only).
 *
 * @return {boolean}
 */
function getWeeklyAutoSyncEnabled() {
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      var val = PropertiesService.getUserProperties().getProperty('autogifter_weekly_auto_sync');
      return val === 'true';
    }
  } catch (err) {
    if (isAuthorizationError(err)) {
      throw err;
    }
  }
  return false;
}

/**
 * Helper to persist the user's weekly automatic background sync preference.
 *
 * @param {boolean} enabled
 */
function saveWeeklyAutoSyncEnabled(enabled) {
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      PropertiesService.getUserProperties().setProperty(
        'autogifter_weekly_auto_sync',
        enabled ? 'true' : 'false'
      );
    }
  } catch (_) {}
}

var IGNORED_EVENTS_PROP_KEY = 'autogifter_ignored_events';
var MAX_IGNORED_EVENTS_PROP = 50;
var MAX_IGNORED_PROPERTY_BYTES = 7500;

function normalizeIgnoredTitle(title) {
  return String(title || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Returns the user's persisted list of dismissed (ignored) events from UserProperties.
 *
 * @return {Array<{id: string, title: string, normalizedTitle: string, dismissedAt: number}>}
 */
function getIgnoredEvents() {
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      var raw = PropertiesService.getUserProperties().getProperty(IGNORED_EVENTS_PROP_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    }
  } catch (err) {
    if (isAuthorizationError(err)) {
      throw err;
    }
  }
  return [];
}

/**
 * Persists the user's list of dismissed (ignored) events to UserProperties
 * using a bounded ring buffer strictly under 7500 UTF-8 bytes.
 *
 * @param {Array<Object>} list
 */
function saveIgnoredEvents(list) {
  var entries = Array.isArray(list) ? list.slice() : [];
  if (entries.length > MAX_IGNORED_EVENTS_PROP) {
    entries = entries.slice(entries.length - MAX_IGNORED_EVENTS_PROP);
  }
  try {
    var obs = getObservability();
    if (obs && typeof obs.writeBoundedUserRingBuffer === 'function') {
      var persisted = obs.writeBoundedUserRingBuffer(
        IGNORED_EVENTS_PROP_KEY,
        entries,
        MAX_IGNORED_EVENTS_PROP
      );
      if (
        !persisted &&
        typeof PropertiesService !== 'undefined' &&
        PropertiesService.getUserProperties
      ) {
        logAddOnWarn(
          'AddOn:saveIgnoredEvents',
          '[Auto-Gifter] Failed to persist ignored events ring buffer.',
          { entryCount: entries.length }
        );
      }
      return;
    }
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      var serialized = JSON.stringify(entries);
      while (entries.length > 0 && getUtf8ByteLength(serialized) > MAX_IGNORED_PROPERTY_BYTES) {
        entries.shift();
        serialized = JSON.stringify(entries);
      }
      PropertiesService.getUserProperties().setProperty(IGNORED_EVENTS_PROP_KEY, serialized);
    }
  } catch (err) {
    logAddOnWarn(
      'AddOn:saveIgnoredEvents',
      '[Auto-Gifter] Note saving ignored events: ' + (err && err.message ? err.message : err),
      { entryCount: entries.length },
      err
    );
  }
}

/**
 * Builds an O(1) lookup index for dismissed (ignored) events keyed by exact ID
 * and whitespace/case-normalized title.
 *
 * @param {Array<Object>|Object} list Raw ignored-events array or an already-built index
 * @return {{isIgnoredIndex: boolean, isEmpty: boolean, ids: Object<string, boolean>, normalizedTitles: Object<string, boolean>}}
 */
function buildIgnoredEventsIndex(list) {
  if (list && typeof list === 'object' && list.isIgnoredIndex === true) {
    return list;
  }
  var ids = Object.create(null);
  var normalizedTitles = Object.create(null);
  var isEmpty = true;
  if (Array.isArray(list)) {
    for (var i = 0; i < list.length; i++) {
      var entry = list[i];
      if (!entry) continue;
      var entryId = entry.id ? String(entry.id).trim() : '';
      if (entryId) {
        ids[entryId] = true;
        isEmpty = false;
      }
      var entryNorm = entry.normalizedTitle || normalizeIgnoredTitle(entry.title);
      if (entryNorm) {
        normalizedTitles[entryNorm] = true;
        isEmpty = false;
      }
    }
  }
  return {
    isIgnoredIndex: true,
    isEmpty: isEmpty,
    ids: ids,
    normalizedTitles: normalizedTitles,
  };
}

/**
 * Checks whether an event ID or title is in the user's dismissed ignore list.
 *
 * @param {string|Object} eventOrId
 * @param {string} [title]
 * @param {Array<Object>|Object} [preloadedList] Optional pre-read ignored events list or prebuilt index to avoid repeated property RPCs and linear scans
 * @return {boolean}
 */
function isEventIgnored(eventOrId, title, preloadedList) {
  var isPrebuiltIndex = Boolean(
    preloadedList && typeof preloadedList === 'object' && preloadedList.isIgnoredIndex === true
  );
  if (isPrebuiltIndex && preloadedList.isEmpty) {
    return false;
  }
  var list = isPrebuiltIndex
    ? null
    : Array.isArray(preloadedList)
      ? preloadedList
      : getIgnoredEvents();
  if (!isPrebuiltIndex && (!list || list.length === 0)) return false;

  var eventId = '';
  var eventTitle = title || '';
  if (eventOrId && typeof eventOrId === 'object') {
    eventId = String(eventOrId.id || '').trim();
    eventTitle = eventTitle || String(eventOrId.summary || eventOrId.title || '');
  } else if (eventOrId) {
    eventId = String(eventOrId).trim();
  }
  var baseId = eventId && eventId.indexOf('_') !== -1 ? eventId.split('_')[0] : '';

  if (isPrebuiltIndex) {
    if (eventId && (preloadedList.ids[eventId] || (baseId && preloadedList.ids[baseId]))) {
      return true;
    }
    var indexedNormTitle = normalizeIgnoredTitle(eventTitle);
    if (indexedNormTitle && preloadedList.normalizedTitles[indexedNormTitle]) {
      return true;
    }
    return false;
  }

  var normTitle = normalizeIgnoredTitle(eventTitle);

  for (var i = 0; i < list.length; i++) {
    var entry = list[i];
    if (!entry) continue;
    var entryId = entry.id ? String(entry.id).trim() : '';
    if (eventId && entryId && (entryId === eventId || (baseId && entryId === baseId))) {
      return true;
    }
    var entryNorm = entry.normalizedTitle || normalizeIgnoredTitle(entry.title);
    if (normTitle && entryNorm && entryNorm === normTitle) {
      return true;
    }
  }
  return false;
}

/**
 * Records an event ID/title in the user's ignored events list.
 *
 * @param {string} eventId
 * @param {string} title
 * @return {Array<Object>}
 */
function ignoreEvent(eventId, title) {
  var idStr = eventId ? String(eventId).trim() : '';
  var rawTitle = title ? String(title).trim() : '';
  var normTitle = normalizeIgnoredTitle(rawTitle);
  var list = getIgnoredEvents().slice();

  if (!idStr && !normTitle) return list;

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
    saveIgnoredEvents(list);
  }
  return list;
}

/**
 * Removes an event ID/title from the user's ignored events list.
 *
 * @param {string} eventId
 * @param {string} title
 * @return {Array<Object>}
 */
function restoreIgnoredEvent(eventId, title) {
  var idStr = eventId ? String(eventId).trim() : '';
  var baseId = idStr && idStr.indexOf('_') !== -1 ? idStr.split('_')[0] : '';
  var normTitle = normalizeIgnoredTitle(title);
  var list = getIgnoredEvents().filter(function (entry) {
    if (!entry) return false;
    var entryId = entry.id ? String(entry.id).trim() : '';
    if (idStr && entryId && (entryId === idStr || (baseId && entryId === baseId))) {
      return false;
    }
    var entryNorm = entry.normalizedTitle || normalizeIgnoredTitle(entry.title);
    if (normTitle && entryNorm && entryNorm === normTitle) {
      return false;
    }
    return true;
  });
  saveIgnoredEvents(list);
  return list;
}

/**
 * Removes Yearly-managed popup reminder offsets from an event while preserving
 * all user-configured email/SMS or custom popup reminders.
 * Returns null if no Yearly popup reminders were present.
 *
 * @param {Object} event Calendar v3 Event resource
 * @param {number[]} userReminders
 * @return {Object|null}
 */
function buildCleanedRemindersPayload(event, userReminders) {
  if (!event || !event.reminders || !Array.isArray(event.reminders.overrides)) {
    return null;
  }
  var standardDays = [14, 7, 3, 1];
  var combinedDays = standardDays.slice();
  if (Array.isArray(userReminders)) {
    for (var r = 0; r < userReminders.length; r++) {
      if (combinedDays.indexOf(userReminders[r]) === -1) {
        combinedDays.push(userReminders[r]);
      }
    }
  }
  var yearlyMinutesSet = {};
  for (var d = 0; d < combinedDays.length; d++) {
    var mins = getReminderMinutesFor11Am(event, combinedDays[d]);
    if (typeof mins === 'number' && isFinite(mins)) {
      yearlyMinutesSet[mins] = true;
    }
  }

  var kept = [];
  var removedAny = false;
  for (var i = 0; i < event.reminders.overrides.length; i++) {
    var ov = event.reminders.overrides[i];
    if (ov && ov.method === 'popup' && yearlyMinutesSet[Number(ov.minutes)]) {
      removedAny = true;
    } else if (ov) {
      kept.push(ov);
    }
  }
  if (!removedAny) {
    return null;
  }
  return {
    useDefault: kept.length === 0 ? true : false,
    overrides: kept,
  };
}

/**
 * Helper to read configured FloristOne affiliate ID from PropertiesService with default fallback.
 * Uses bulk getProperties() reads (1 RPC per store) with fallback to getProperty() when unavailable.
 *
 * @param {Object|null} [core]
 * @param {Object<string, string>|null} [preloadedUserProps] Optional pre-read UserProperties map
 * @param {Object<string, string>|null} [preloadedScriptProps] Optional pre-read ScriptProperties map
 * @return {string}
 */
function getConfiguredFloristAffiliateId(core, preloadedUserProps, preloadedScriptProps) {
  try {
    if (preloadedUserProps && typeof preloadedUserProps === 'object') {
      var preVal =
        preloadedUserProps['floristAffiliateId'] ||
        preloadedUserProps['autogifter_florist_affiliate_id'];
      if (preVal && String(preVal).trim()) {
        return String(preVal).trim();
      }
    }
    if (typeof PropertiesService !== 'undefined') {
      if (!preloadedUserProps) {
        var userProps = PropertiesService.getUserProperties
          ? PropertiesService.getUserProperties()
          : null;
        var userVal = null;
        if (userProps) {
          if (typeof userProps.getProperties === 'function') {
            var uAll = userProps.getProperties() || {};
            userVal = uAll['floristAffiliateId'] || uAll['autogifter_florist_affiliate_id'];
          } else if (typeof userProps.getProperty === 'function') {
            userVal =
              userProps.getProperty('floristAffiliateId') ||
              userProps.getProperty('autogifter_florist_affiliate_id');
          }
        }
        if (userVal && String(userVal).trim()) {
          return String(userVal).trim();
        }
      }
      var scriptVal = null;
      if (preloadedScriptProps && typeof preloadedScriptProps === 'object') {
        scriptVal =
          preloadedScriptProps['floristAffiliateId'] ||
          preloadedScriptProps['autogifter_florist_affiliate_id'];
      } else {
        var scriptProps = PropertiesService.getScriptProperties
          ? PropertiesService.getScriptProperties()
          : null;
        if (scriptProps) {
          if (typeof scriptProps.getProperties === 'function') {
            var sAll = scriptProps.getProperties() || {};
            scriptVal = sAll['floristAffiliateId'] || sAll['autogifter_florist_affiliate_id'];
          } else if (typeof scriptProps.getProperty === 'function') {
            scriptVal =
              scriptProps.getProperty('floristAffiliateId') ||
              scriptProps.getProperty('autogifter_florist_affiliate_id');
          }
        }
      }
      if (scriptVal && String(scriptVal).trim()) {
        return String(scriptVal).trim();
      }
    }
  } catch (_) {}
  return (core && core.FLORIST_ONE_AFFILIATE_ID) || '2026097209';
}

var PARTNER_CREDENTIAL_SCRIPT_PROP_KEYS = [
  'GIFTCARDS_COM_AFFILIATE_ID',
  'AMAZON_ASSOCIATES_TAG',
  'IMPACT_PARTNER_ID',
  'CJ_PUBLISHER_ID',
  'TARGET_IMPACT_PARTNER_ID',
  'GOODY_PARTNER_ID',
  'FLORISTONE_AFFILIATE_ID',
];

/**
 * Performs a single bulk read of PropertiesService.getScriptProperties().getProperties()
 * when available, returning null on missing permissions or errors.
 *
 * @return {Object<string, string>|null}
 */
function readScriptPropertiesBulk() {
  try {
    if (
      typeof PropertiesService !== 'undefined' &&
      PropertiesService &&
      typeof PropertiesService.getScriptProperties === 'function'
    ) {
      var scriptProps = PropertiesService.getScriptProperties();
      if (scriptProps && typeof scriptProps.getProperties === 'function') {
        return scriptProps.getProperties() || {};
      }
    }
  } catch (_) {}
  return null;
}

/**
 * Hydrates supported partner credentials from Apps Script Properties into
 * CoreEngine so configured partners activate at runtime without code changes.
 * Ignores blank values and fails closed if script properties are unavailable.
 *
 * @param {Object|null} [coreArg]
 * @param {Object<string, string>|null} [preloadedScriptProps] Optional pre-read ScriptProperties map
 * @return {Object} Map of non-empty hydrated credential keys
 */
function hydratePartnerCredentialsFromScriptProperties(coreArg, preloadedScriptProps) {
  var hydrated = {};
  var core = coreArg || _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  if (!core || typeof core.configurePartnerCredentials !== 'function') {
    return hydrated;
  }
  try {
    var rawMap =
      preloadedScriptProps && typeof preloadedScriptProps === 'object'
        ? preloadedScriptProps
        : null;
    var scriptProps = null;
    if (!rawMap) {
      if (
        typeof PropertiesService === 'undefined' ||
        !PropertiesService ||
        typeof PropertiesService.getScriptProperties !== 'function'
      ) {
        return hydrated;
      }
      scriptProps = PropertiesService.getScriptProperties();
      if (!scriptProps) {
        return hydrated;
      }
      if (typeof scriptProps.getProperties === 'function') {
        rawMap = scriptProps.getProperties() || {};
      }
    }

    var keys = PARTNER_CREDENTIAL_SCRIPT_PROP_KEYS.slice();
    if (Array.isArray(core.PARTNER_REGISTRY)) {
      core.PARTNER_REGISTRY.forEach(function (partner) {
        if (
          partner &&
          typeof partner.affiliateIdEnvKey === 'string' &&
          partner.affiliateIdEnvKey.trim() &&
          keys.indexOf(partner.affiliateIdEnvKey.trim()) === -1
        ) {
          keys.push(partner.affiliateIdEnvKey.trim());
        }
      });
    }

    var hasAny = false;
    keys.forEach(function (key) {
      var val = null;
      if (rawMap) {
        val = rawMap[key];
      } else if (scriptProps && typeof scriptProps.getProperty === 'function') {
        val = scriptProps.getProperty(key);
      }
      if (typeof val === 'string') {
        var trimmed = val.trim();
        if (trimmed) {
          hydrated[key] = trimmed;
          hasAny = true;
        }
      }
    });

    if (hasAny) {
      core.configurePartnerCredentials(hydrated);
    }
  } catch (_) {}
  return hydrated;
}

/**
 * Provisions supported partner affiliate credentials into Apps Script ScriptProperties
 * and hydrates CoreEngine immediately so GAS achieves parity with Chrome extension builds.
 * Ignores unknown keys, blank values, and placeholder IDs without logging secret values.
 *
 * @param {Object<string, string>} credentialsMap
 * @param {Object|null} [coreArg]
 * @return {{ configuredKeys: string[], activeNonFloralPartners: string[] }}
 */
function provisionPartnerScriptProperties(credentialsMap, coreArg) {
  var configuredKeys = [];
  var activeNonFloralPartners = [];
  var core = coreArg || _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  if (!credentialsMap || typeof credentialsMap !== 'object') {
    return { configuredKeys: configuredKeys, activeNonFloralPartners: activeNonFloralPartners };
  }
  try {
    if (
      typeof PropertiesService === 'undefined' ||
      !PropertiesService ||
      typeof PropertiesService.getScriptProperties !== 'function'
    ) {
      return { configuredKeys: configuredKeys, activeNonFloralPartners: activeNonFloralPartners };
    }
    var scriptProps = PropertiesService.getScriptProperties();
    if (!scriptProps) {
      return { configuredKeys: configuredKeys, activeNonFloralPartners: activeNonFloralPartners };
    }
    var allowedKeys = PARTNER_CREDENTIAL_SCRIPT_PROP_KEYS.slice();
    var toStore = {};
    allowedKeys.forEach(function (key) {
      var raw = credentialsMap[key];
      if (typeof raw === 'string') {
        var trimmed = raw.trim();
        if (trimmed) {
          toStore[key] = trimmed;
          configuredKeys.push(key);
        }
      }
    });
    if (configuredKeys.length > 0) {
      if (typeof scriptProps.setProperties === 'function') {
        scriptProps.setProperties(toStore, false);
      } else if (typeof scriptProps.setProperty === 'function') {
        configuredKeys.forEach(function (k) {
          scriptProps.setProperty(k, toStore[k]);
        });
      }
    }
    hydratePartnerCredentialsFromScriptProperties(core);
    if (core && typeof core.getActivePartners === 'function') {
      activeNonFloralPartners = core
        .getActivePartners()
        .filter(function (p) {
          return p && p.category !== 'flowers';
        })
        .map(function (p) {
          return p.id;
        });
    }
  } catch (_) {}
  return { configuredKeys: configuredKeys, activeNonFloralPartners: activeNonFloralPartners };
}

/**
 * Resolves the HTTPS FloristOne browse URL with configured affiliate attribution
 * and optional tracking options, falling back safely if CoreEngine is unavailable.
 *
 * @param {Object|null} [core]
 * @param {Object} [options]
 * @return {string}
 */
function getBrowseFlowersUrl(core, options) {
  var resolvedCore = core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : _core);
  var opts = options || {};
  var affiliateId = opts.affiliateId || getConfiguredFloristAffiliateId(resolvedCore);
  if (resolvedCore && typeof resolvedCore.getFloristOneBrowseUrl === 'function') {
    return resolvedCore.getFloristOneBrowseUrl({
      surface: opts.surface || 'gas_addon',
      occasion: opts.occasion || 'general',
      slot: opts.slot !== undefined ? opts.slot : 'browse',
      affiliateId: affiliateId,
    });
  }
  return (
    'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=' +
    encodeURIComponent(affiliateId)
  );
}

/**
 * Calculates reminder minutes before a Calendar API v3 event so alerts trigger at
 * the configured alertHour (0-23) in the user's Google Calendar timezone.
 */
function getReminderMinutesForHour(event, days, alertHour, timeZone) {
  var helper = _reminderHelper || (typeof ReminderHelper !== 'undefined' ? ReminderHelper : null);
  if (helper && typeof helper.getReminderMinutesForHour === 'function') {
    return helper.getReminderMinutesForHour(event, days, alertHour, timeZone);
  }
  var d = Number(days);
  if (isNaN(d) || d < 0) d = 0;
  var hour = normalizeAlertHour(alertHour);
  return Math.max(0, Math.round((d * 24 - hour) * 60));
}

/**
 * Calculates reminder minutes before a Calendar API v3 event so alerts trigger at
 * 11:00 AM in the user's Google Calendar timezone.
 */
function getReminderMinutesFor11Am(event, days, timeZone) {
  var helper = _reminderHelper || (typeof ReminderHelper !== 'undefined' ? ReminderHelper : null);
  if (helper && typeof helper.getReminderMinutesFor11Am === 'function') {
    return helper.getReminderMinutesFor11Am(event, days, timeZone);
  }
  var d = Number(days);
  if (isNaN(d) || d < 0) d = 1;
  return Math.max(0, Math.round((d * 24 - 11) * 60));
}

/**
 * Merges desired Yearly reminder overrides into an event's existing reminders
 * without deleting any pre-existing email, SMS, or popup reminders unless muted.
 * When options.muted === true, returns `{ useDefault: false, overrides: [] }`.
 * Returns null when desired list is empty and not muted, signaling
 * that the caller must leave existing event reminders untouched.
 *
 * @param {Object|null|undefined} existingReminders Calendar v3 event.reminders object
 * @param {Array<number|{method:string,minutes:number}>} desiredEntries
 * @param {Object} [options] Optional `{ muted?: boolean }`
 * @return {Object|null}
 */
function mergeEventReminders(existingReminders, desiredEntries, options) {
  if (options && options.muted === true) {
    return {
      useDefault: false,
      overrides: [],
    };
  }
  var desired = Array.isArray(desiredEntries) ? desiredEntries : [];
  var normalizedDesired = [];
  for (var di = 0; di < desired.length; di++) {
    var entry = desired[di];
    if (typeof entry === 'number' && isFinite(entry) && entry >= 0) {
      normalizedDesired.push({ method: 'popup', minutes: Math.round(entry) });
    } else if (
      entry &&
      typeof entry === 'object' &&
      typeof entry.minutes === 'number' &&
      isFinite(entry.minutes) &&
      entry.minutes >= 0
    ) {
      normalizedDesired.push({
        method: String(entry.method || 'popup').toLowerCase(),
        minutes: Math.round(entry.minutes),
      });
    }
  }
  if (normalizedDesired.length === 0) {
    return null;
  }

  var merged = [];
  var seen = {};

  if (existingReminders && Array.isArray(existingReminders.overrides)) {
    for (var i = 0; i < existingReminders.overrides.length; i++) {
      var existing = existingReminders.overrides[i];
      if (
        !existing ||
        !existing.method ||
        typeof existing.minutes !== 'number' ||
        !isFinite(existing.minutes)
      ) {
        continue;
      }
      var method = String(existing.method);
      var mins = Number(existing.minutes);
      var key = method + ':' + mins;
      if (!seen[key]) {
        seen[key] = true;
        merged.push({ method: method, minutes: mins });
      }
    }
  }

  for (var j = 0; j < normalizedDesired.length && merged.length < 5; j++) {
    var want = normalizedDesired[j];
    var wantKey = want.method + ':' + want.minutes;
    if (!seen[wantKey]) {
      seen[wantKey] = true;
      merged.push({ method: want.method, minutes: want.minutes });
    }
  }

  return {
    useDefault: false,
    overrides: merged.slice(0, 5),
  };
}

/**
 * Pure parser for polymorphic `(prefs, timeZone)` arguments shared across
 * reminder payload builders and appliers. Never reads UserProperties.
 *
 * @param {Object|string} [prefs]
 * @param {string} [timeZone]
 * @return {{ _parsedReminderArgs: boolean, prefsObj: Object|undefined, fallbackTimeZone: string }}
 */
function parseReminderPrefsArg(prefs, timeZone) {
  var fallbackTimeZone = typeof timeZone === 'string' ? timeZone : '';
  var prefsObj = prefs;
  if (typeof prefs === 'string') {
    fallbackTimeZone = prefs;
    prefsObj = undefined;
  } else if (
    !fallbackTimeZone &&
    prefs &&
    typeof prefs === 'object' &&
    typeof prefs.timeZone === 'string'
  ) {
    fallbackTimeZone = prefs.timeZone;
  }
  return {
    _parsedReminderArgs: true,
    prefsObj: prefsObj && typeof prefsObj === 'object' ? prefsObj : undefined,
    fallbackTimeZone: fallbackTimeZone,
  };
}

/**
 * Resolves normalized reminder options from polymorphic `(reminders, prefs, timeZone)` arguments.
 *
 * @param {number[]} [reminders]
 * @param {Object|string} [prefs]
 * @param {string} [timeZone]
 * @param {{ includeRecipientOverride?: boolean }} [options]
 * @return {{ prefsObj: Object|undefined, resolvedPrefs: Object, list: number[], isMuted: boolean, alertHour: number, channel: string, fallbackTimeZone: string }}
 */
function resolveReminderOptions(reminders, prefs, timeZone, options) {
  var parsed =
    prefs && typeof prefs === 'object' && prefs._parsedReminderArgs === true
      ? prefs
      : parseReminderPrefsArg(prefs, timeZone);
  var prefsObj = parsed.prefsObj;
  var resolvedPrefs = prefsObj
    ? prefsObj
    : getUserReminderPreferences(Array.isArray(reminders) ? reminders : undefined);
  var recipientOverride = null;
  var applyRecipientOverride = !(options && options.includeRecipientOverride === false);
  if (applyRecipientOverride && prefsObj) {
    if (Array.isArray(prefsObj.recipientReminderDays)) {
      recipientOverride = sanitizeRecipientReminderDays(prefsObj.recipientReminderDays);
    } else if (typeof prefsObj.recipientName === 'string' && prefsObj.recipientName.trim()) {
      recipientOverride = getRecipientReminderDays(
        prefsObj.recipientName,
        prefsObj.userPropsMap,
        prefsObj.reminderOverridesMap
      );
    }
  }
  var list =
    recipientOverride && recipientOverride.length > 0
      ? recipientOverride
      : Array.isArray(reminders)
        ? reminders
        : resolvedPrefs.reminders;
  return {
    prefsObj: prefsObj,
    resolvedPrefs: resolvedPrefs,
    list: list,
    isMuted: resolvedPrefs.remindersMuted === true,
    alertHour: normalizeAlertHour(resolvedPrefs.alertHour),
    channel: normalizeReminderChannel(resolvedPrefs.reminderChannel),
    fallbackTimeZone: parsed.fallbackTimeZone,
  };
}

/**
 * Resolves the effective IANA timezone for a Calendar v3 event with optional fallback.
 *
 * @param {Object} event
 * @param {string} [fallbackTimeZone]
 * @return {string|undefined}
 */
function resolveEventEffectiveTimeZone(event, fallbackTimeZone) {
  return (
    (event &&
      event.start &&
      typeof event.start.timeZone === 'string' &&
      event.start.timeZone.trim()) ||
    (fallbackTimeZone && fallbackTimeZone.trim()) ||
    undefined
  );
}

/**
 * Builds the Calendar API v3 reminders object for configured reminder preferences,
 * preserving any pre-existing email, SMS, or popup overrides on the event.
 * Returns `{ useDefault: false, overrides: [] }` when remindersMuted is true,
 * or null when reminders are empty and not explicitly muted.
 *
 * @param {Object} event Calendar v3 Event resource
 * @param {number[]} [reminders]
 * @param {Object|string} [prefs] Optional `{ remindersMuted, alertHour, reminderChannel, timeZone }` or fallback IANA timezone
 * @param {string} [timeZone] Optional fallback IANA timezone (used only when event.start.timeZone is absent)
 * @return {Object|null}
 */
function buildPopupRemindersPayload(event, reminders, prefs, timeZone) {
  var opts = resolveReminderOptions(reminders, prefs, timeZone);
  if (opts.isMuted) {
    return {
      useDefault: false,
      overrides: [],
    };
  }
  if (!Array.isArray(opts.list) || opts.list.length === 0) {
    return null;
  }
  var methods = opts.channel === 'both' ? ['popup', 'email'] : [opts.channel];
  var effectiveTimeZone = resolveEventEffectiveTimeZone(event, opts.fallbackTimeZone);
  var desiredOverrides = [];
  for (var i = 0; i < opts.list.length; i++) {
    var days = Number(opts.list[i]);
    if (!isNaN(days) && days >= 0) {
      var mins = getReminderMinutesForHour(event, days, opts.alertHour, effectiveTimeZone);
      for (var m = 0; m < methods.length && desiredOverrides.length < 5; m++) {
        desiredOverrides.push({ method: methods[m], minutes: mins });
      }
    }
  }
  return mergeEventReminders(event && event.reminders, desiredOverrides);
}

/**
 * Returns true if the event already contains all target Yearly reminders
 * (or is silenced when remindersMuted is true), without requiring deletion of user's custom reminders.
 *
 * @param {Object} event Calendar v3 Event resource
 * @param {number[]} [reminders]
 * @param {Object|string} [prefs] Optional `{ remindersMuted, alertHour, reminderChannel, timeZone }` or fallback IANA timezone
 * @param {string} [timeZone] Optional fallback IANA timezone (used only when event.start.timeZone is absent)
 * @return {boolean}
 */
function remindersAlreadyMatch(event, reminders, prefs, timeZone) {
  var opts = resolveReminderOptions(reminders, prefs, timeZone);
  var calcFn = function (evt, d) {
    var evtTz = resolveEventEffectiveTimeZone(evt, opts.fallbackTimeZone);
    return getReminderMinutesForHour(evt, d, opts.alertHour, evtTz);
  };
  return getBatchSyncHelper().remindersAlreadyMatch(event, opts.list, calcFn, {
    remindersMuted: opts.isMuted,
    reminderChannel: opts.channel,
  });
}

/**
 * Builds a normalized lookup query for checking whether an event is marked Gift Sent.
 *
 * @param {Object} event Calendar v3 Event resource
 * @param {Object} [classification]
 * @return {Object}
 */
function buildGiftSentLookupQuery(event, classification) {
  var rawStart =
    (event && event.start && (event.start.date || event.start.dateTime)) ||
    (event && (event.eventDate || event.date)) ||
    '';
  var eventDate = '';
  var year = new Date().getFullYear();

  if (rawStart) {
    var rawMatch = String(rawStart)
      .trim()
      .match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (rawMatch) {
      eventDate = rawMatch[1] + '-' + rawMatch[2] + '-' + rawMatch[3];
      year = parseInt(rawMatch[1], 10);
    } else {
      var parsedRaw = new Date(rawStart);
      if (!isNaN(parsedRaw.getTime())) {
        eventDate = parsedRaw.toISOString().slice(0, 10);
        year = parsedRaw.getUTCFullYear();
      }
    }
  } else {
    var policyDate = getEventStartDateForPolicy(event);
    if (policyDate instanceof Date && !isNaN(policyDate.getTime())) {
      eventDate = policyDate.toISOString().slice(0, 10);
      year = policyDate.getUTCFullYear();
    } else if (policyDate) {
      var policyMatch = String(policyDate)
        .trim()
        .match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (policyMatch) {
        eventDate = policyMatch[1] + '-' + policyMatch[2] + '-' + policyMatch[3];
        year = parseInt(policyMatch[1], 10);
      }
    }
  }

  var recipientName =
    (classification && classification.recipientName) || (event && event.recipientName) || '';
  return {
    eventId: (event && event.id) || '',
    recipientName: recipientName,
    eventDate: eventDate,
    year: year,
  };
}

/**
 * Returns the active gift-sent record for the given calendar event & year, or null.
 *
 * @param {Object} event
 * @param {Object} [classification]
 * @param {Array<Object>} [preloadedHistory] Optional pre-read gift history (newest first)
 * @return {Object|null}
 */
function getEventGiftSentRecord(event, classification, preloadedHistory) {
  if (!event) return null;
  var query = buildGiftSentLookupQuery(event, classification);
  if (Array.isArray(preloadedHistory)) {
    for (var pi = 0; pi < preloadedHistory.length; pi++) {
      var pRec = preloadedHistory[pi];
      if (!pRec || pRec.status === 'undone') continue;
      var pRecYear =
        typeof pRec.year === 'number'
          ? pRec.year
          : pRec.eventDate
            ? parseInt(String(pRec.eventDate).slice(0, 4), 10)
            : new Date(pRec.timestamp || Date.now()).getFullYear();
      if (pRecYear !== query.year) continue;
      if (query.eventId && pRec.eventId && String(pRec.eventId) === String(query.eventId)) {
        return pRec;
      }
      if (
        query.recipientName &&
        pRec.recipientName &&
        query.eventDate &&
        pRec.eventDate &&
        String(pRec.recipientName).trim().toLowerCase() ===
          String(query.recipientName).trim().toLowerCase() &&
        String(pRec.eventDate).slice(0, 10) === String(query.eventDate).slice(0, 10)
      ) {
        return pRec;
      }
    }
    return null;
  }
  var obs = getObservability();
  if (obs && typeof obs.findGiftHistoryRecord === 'function') {
    return obs.findGiftHistoryRecord(query);
  }
  if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
    try {
      var raw = PropertiesService.getUserProperties().getProperty('AUTOGIFTER_GIFT_HISTORY');
      var list = raw ? JSON.parse(raw) : [];
      if (Array.isArray(list)) {
        for (var i = list.length - 1; i >= 0; i--) {
          var rec = list[i];
          if (!rec || rec.status === 'undone') continue;
          var recYear =
            typeof rec.year === 'number'
              ? rec.year
              : rec.eventDate
                ? parseInt(String(rec.eventDate).slice(0, 4), 10)
                : new Date(rec.timestamp || Date.now()).getFullYear();
          if (recYear !== query.year) continue;
          if (query.eventId && rec.eventId && String(rec.eventId) === String(query.eventId)) {
            return rec;
          }
          if (
            query.recipientName &&
            rec.recipientName &&
            query.eventDate &&
            rec.eventDate &&
            String(rec.recipientName).trim().toLowerCase() ===
              String(query.recipientName).trim().toLowerCase() &&
            String(rec.eventDate).slice(0, 10) === String(query.eventDate).slice(0, 10)
          ) {
            return rec;
          }
        }
      }
    } catch (_) {}
  }
  return null;
}

/**
 * Returns true if the calendar event is already marked Gift Sent for its occurrence year.
 *
 * @param {Object} event
 * @param {Object} [classification]
 * @param {Array<Object>} [preloadedHistory] Optional pre-read gift history (newest first)
 * @return {boolean}
 */
function isEventMarkedGiftSent(event, classification, preloadedHistory) {
  return Boolean(getEventGiftSentRecord(event, classification, preloadedHistory));
}

/**
 * Clears pending popup reminders on a Calendar event when marked Gift Sent.
 * Uses Calendar Advanced Service (Calendar.Events.patch) with empty overrides.
 *
 * @param {Object} event
 * @param {string} [calendarId]
 * @return {boolean}
 */
function clearEventPopupReminders(event, calendarId) {
  if (!event) return false;
  if (
    !event.id ||
    typeof Calendar === 'undefined' ||
    !Calendar.Events ||
    typeof Calendar.Events.patch !== 'function'
  ) {
    return false;
  }
  var targetCalId = calendarId || event._calendarId || 'primary';
  var emptyReminders = { useDefault: false, overrides: [] };
  try {
    callCalendarApiWithRetry('Events.patch', function () {
      return Calendar.Events.patch({ reminders: emptyReminders }, targetCalId, event.id);
    });
    event.reminders = emptyReminders;
    logAddOnInfo('[Auto-Gifter] Cleared popup reminders for sent celebration ' + event.id);
    return true;
  } catch (err) {
    logAddOnWarn(
      'AddOn:clearEventPopupReminders',
      '[Auto-Gifter] Note clearing popup reminders: ' + err,
      {},
      err
    );
    return false;
  }
}

/**
 * Helper to apply configured reminders (popup, email, both, or muted) to an event
 * via Calendar Advanced Service v3 (`Calendar.Events.patch`).
 * Skips applying reminders when the event is already marked Gift Sent for its occurrence year.
 */
function applyPopupReminders(event, reminders, calendarId, prefs, timeZone) {
  if (!event) return;
  var parsed = parseReminderPrefsArg(prefs, timeZone);
  var preloadedGiftHistory =
    parsed.prefsObj && Array.isArray(parsed.prefsObj.giftHistory)
      ? parsed.prefsObj.giftHistory
      : undefined;
  if (isEventMarkedGiftSent(event, undefined, preloadedGiftHistory)) {
    logAddOnInfo(
      '[Auto-Gifter] Skipping popup reminders for handled celebration ' + (event.id || '')
    );
    return;
  }
  var opts = resolveReminderOptions(reminders, parsed, undefined, {
    includeRecipientOverride: false,
  });
  var resolvedPrefs = opts.resolvedPrefs;
  var list = opts.list;
  var isMuted = opts.isMuted;
  var fallbackTimeZone = opts.fallbackTimeZone;

  if (!event.id) return;
  if (
    typeof Calendar === 'undefined' ||
    !Calendar.Events ||
    typeof Calendar.Events.patch !== 'function'
  )
    return;

  if (!isMuted && (!Array.isArray(list) || list.length === 0)) return;
  if (remindersAlreadyMatch(event, list, resolvedPrefs, fallbackTimeZone)) return;

  var targetCalId = calendarId || event._calendarId || 'primary';
  var remindersPayload = buildPopupRemindersPayload(event, list, resolvedPrefs, fallbackTimeZone);
  if (!remindersPayload) return;

  try {
    callCalendarApiWithRetry('Events.patch', function () {
      return Calendar.Events.patch({ reminders: remindersPayload }, targetCalId, event.id);
    });
    event.reminders = remindersPayload;
    logAddOnInfo(
      '[Auto-Gifter] Applied reminders (' +
        remindersPayload.overrides
          .map(function (o) {
            return o.method + ':' + o.minutes + 'm';
          })
          .join(', ') +
        ') on ' +
        event.id
    );
  } catch (err) {
    logAddOnWarn(
      'AddOn:applyPopupReminders',
      '[Auto-Gifter] Note applying reminders: ' + err,
      {},
      err
    );
  }
}

/**
 * Helper to safely enrich event description and schedule reminders via Calendar Advanced Service.
 * Preserves existing user notes and reminders. Never silently bridges read-only events to the
 * primary calendar unless options.allowReadOnlyBridge === true (explicit user opt-in).
 */
function extractGasEventDateIso(eventObj) {
  if (!eventObj || typeof eventObj !== 'object') {
    return undefined;
  }
  var raw =
    (eventObj.start && typeof eventObj.start.date === 'string' && eventObj.start.date) ||
    (eventObj.start &&
      typeof eventObj.start.dateTime === 'string' &&
      eventObj.start.dateTime.slice(0, 10)) ||
    (typeof eventObj.date === 'string' && eventObj.date) ||
    '';
  var m = String(raw)
    .trim()
    .match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : undefined;
}

function resolveGasRecipientDeliveryZip(recipientName, preloadedUserProps, profilesMap) {
  if (!recipientName) return undefined;
  try {
    var profile = getGasRecipientProfile(recipientName, preloadedUserProps, profilesMap);
    if (profile && typeof profile.deliveryZip === 'string' && profile.deliveryZip.trim()) {
      return profile.deliveryZip.trim();
    }
  } catch (_) {
    // Ignore profile lookup errors when PropertiesService is unavailable
  }
  return undefined;
}

function resolveUpcomingGasReorderDeliveryDate(entry, core, nowInput) {
  var rawDate = String((entry && (entry.eventDate || entry.date)) || '').trim();
  var dm = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!dm) return '';
  var now =
    nowInput instanceof Date && !isNaN(nowInput.getTime())
      ? nowInput
      : nowInput
        ? new Date(nowInput)
        : new Date();
  if (isNaN(now.getTime())) now = new Date();
  var todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  var year = parseInt(dm[1], 10);
  var month = parseInt(dm[2], 10);
  var day = parseInt(dm[3], 10);
  var isLeap = function (y) {
    return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  };
  if (Date.UTC(year, month - 1, day) < todayUtc) {
    year = now.getFullYear();
    if (month === 2 && day === 29) {
      if (!isLeap(year) || Date.UTC(year, 1, 29) < todayUtc) {
        year += 1;
        while (!isLeap(year)) year += 1;
      }
    } else if (Date.UTC(year, month - 1, day) < todayUtc) {
      year += 1;
    }
  }
  var candidateIso = formatDateYMD(year, month - 1, day);
  if (core && typeof core.resolveSafeDeliveryDateIso === 'function') {
    return core.resolveSafeDeliveryDateIso(candidateIso, { now: now }) || candidateIso;
  }
  return candidateIso;
}

function enrichCalendarEvent(
  event,
  cal,
  calendarId,
  eventId,
  classification,
  existingNotes,
  core,
  customReminders,
  userLocale,
  options
) {
  if (!event || !classification || !core) return false;
  if (typeof Calendar === 'undefined' || !Calendar.Events) return false;
  var opts = options || {};
  var allowReadOnlyBridge = opts.allowReadOnlyBridge === true;
  var success = false;

  var recipientName = classification.recipientName || 'Friend';
  var celebrationType = classification.celebrationType || 'birthday';
  var occasionCategory = classification.occasionCategory || celebrationType;
  var reminderOverridesMap =
    opts.reminderOverridesMap &&
    typeof opts.reminderOverridesMap === 'object' &&
    !Array.isArray(opts.reminderOverridesMap)
      ? opts.reminderOverridesMap
      : opts.reminderPrefs &&
          opts.reminderPrefs.reminderOverridesMap &&
          typeof opts.reminderPrefs.reminderOverridesMap === 'object' &&
          !Array.isArray(opts.reminderPrefs.reminderOverridesMap)
        ? opts.reminderPrefs.reminderOverridesMap
        : undefined;
  var reminderDays = resolveEffectiveReminderDays(
    recipientName,
    Array.isArray(customReminders) ? customReminders : getUserReminderSettings(),
    opts.userProps || (opts.reminderPrefs && opts.reminderPrefs.userPropsMap),
    reminderOverridesMap
  );

  var targetCalId = calendarId || event._calendarId || (cal && cal.id) || 'primary';
  var targetEventId = event.id || eventId;
  var isReadOnly = isCalendarReadOnly(cal || event._calendar, targetCalId);

  if (isReadOnly && !allowReadOnlyBridge) {
    logAddOnInfo(
      '[Auto-Gifter] Read-only event detected; skipping silent primary calendar bridge until user opts in.'
    );
    return false;
  }

  // 1. Build rich description with verified digital gift cards & Top 5 FloristOne bouquets
  var fallbackTimeZone =
    (typeof opts.timeZone === 'string' && opts.timeZone.trim()) ||
    (cal && typeof cal.timeZone === 'string' && cal.timeZone.trim()) ||
    '';
  var affiliateId =
    typeof opts.affiliateId === 'string' && opts.affiliateId.trim()
      ? opts.affiliateId.trim()
      : getConfiguredFloristAffiliateId(core);
  var enrichUserProps = opts.userProps || (opts.reminderPrefs && opts.reminderPrefs.userPropsMap);
  var enrichDeliveryZip =
    (typeof opts.deliveryZip === 'string' && opts.deliveryZip.trim()) ||
    resolveGasRecipientDeliveryZip(recipientName, enrichUserProps, opts.profilesMap);
  var enrichedDescription = core.buildEnrichedEventDescription({
    recipientName: recipientName,
    celebrationType: celebrationType,
    occasionCategory: occasionCategory,
    milestoneNumber:
      classification && classification.milestoneNumber ? classification.milestoneNumber : undefined,
    existingNotes: existingNotes,
    reminders: reminderDays,
    locale: userLocale,
    affiliateId: affiliateId,
    surface: 'gas_cal_desc',
    deliveryDate: extractGasEventDateIso(event),
    deliveryZip: enrichDeliveryZip,
  });

  var preloadedGiftHistory = Array.isArray(opts.giftHistory) ? opts.giftHistory : undefined;
  var isSentForYear = isEventMarkedGiftSent(event, classification, preloadedGiftHistory);
  var baseReminderPrefs =
    opts.reminderPrefs && typeof opts.reminderPrefs === 'object'
      ? opts.reminderPrefs
      : !isSentForYear
        ? getUserReminderPreferences(reminderDays)
        : null;
  var reminderPrefs = baseReminderPrefs
    ? Object.assign({}, baseReminderPrefs, { recipientReminderDays: reminderDays })
    : null;
  var remindersPayload = isSentForYear
    ? null
    : buildPopupRemindersPayload(event, reminderDays, reminderPrefs, fallbackTimeZone);
  var descriptionChanged = (existingNotes || '') !== enrichedDescription;
  var remindersChanged =
    !isSentForYear &&
    Boolean(remindersPayload) &&
    !remindersAlreadyMatch(event, reminderDays, reminderPrefs, fallbackTimeZone);

  if (!isReadOnly && targetEventId && typeof Calendar.Events.patch === 'function') {
    if (!descriptionChanged && !remindersChanged) {
      logAddOnInfo(
        '[Auto-Gifter] Event description and reminders already match; skipping redundant Calendar.Events.patch.'
      );
      success = true;
    } else {
      // 2. Capture pre-enrichment snapshot BEFORE writing to Google Calendar
      var snapshotBatch =
        opts.snapshotBatch && typeof opts.snapshotBatch.stageSnapshot === 'function'
          ? opts.snapshotBatch
          : null;
      var existingSnapshot = snapshotBatch
        ? snapshotBatch.getSnapshot(targetCalId, targetEventId)
        : getEnrichmentSnapshot(targetCalId, targetEventId, opts.userProps);
      var hadPriorSnapshot = Boolean(existingSnapshot);
      var masterOrigDesc = null;
      var masterOrigReminders = null;
      if (
        event.recurringEventId &&
        event.recurringEventId !== targetEventId &&
        typeof Calendar.Events.get === 'function'
      ) {
        try {
          var masterBefore = callCalendarApiWithRetry('Events.get', function () {
            return Calendar.Events.get(targetCalId, event.recurringEventId, {
              fields: 'description,reminders',
            });
          });
          if (masterBefore) {
            masterOrigDesc =
              typeof masterBefore.description === 'string' ? masterBefore.description : '';
            masterOrigReminders = cloneRemindersForSnapshot(masterBefore.reminders);
          }
        } catch (_) {}
      }
      var snapshotPayload = {
        calendarId: targetCalId,
        eventId: targetEventId,
        originalDescription: existingNotes || '',
        originalReminders: cloneRemindersForSnapshot(event.reminders),
        recurringEventId:
          event.recurringEventId && event.recurringEventId !== targetEventId
            ? event.recurringEventId
            : null,
        masterOriginalDescription: masterOrigDesc,
        masterOriginalReminders: masterOrigReminders,
      };
      if (!snapshotBatch) {
        saveEnrichmentSnapshot(
          targetCalId,
          targetEventId,
          snapshotPayload,
          existingSnapshot,
          opts.userProps
        );
      }

      // 3. Patch only changed description and/or merged reminders on owned/editable event
      var patchBody = {};
      if (descriptionChanged) {
        patchBody.description = enrichedDescription;
      }
      if (remindersChanged) {
        patchBody.reminders = remindersPayload;
      }
      var instancePatched = false;
      try {
        callCalendarApiWithRetry('Events.patch', function () {
          return Calendar.Events.patch(patchBody, targetCalId, targetEventId);
        });
        if (descriptionChanged) {
          event.description = enrichedDescription;
        }
        if (remindersChanged) {
          event.reminders = remindersPayload;
        }
        instancePatched = true;
        logAddOnInfo(
          '[Auto-Gifter] Calendar.Events.patch() applied successfully on owned event! (length: ' +
            enrichedDescription.length +
            ' chars)'
        );
        success = true;
      } catch (err) {
        if (!snapshotBatch && !hadPriorSnapshot) {
          removeEnrichmentSnapshot(targetCalId, targetEventId);
        }
        logAddOnWarn(
          'AddOn:enrichCalendarEvent',
          '[Auto-Gifter] Note updating event directly: ' + err,
          {},
          err
        );
      }

      if (snapshotBatch && instancePatched) {
        snapshotBatch.stageSnapshot(targetCalId, targetEventId, snapshotPayload, existingSnapshot);
      }

      // 4. Update recurring master event if applicable
      if (event.recurringEventId && event.recurringEventId !== targetEventId) {
        try {
          callCalendarApiWithRetry('Events.patch', function () {
            return Calendar.Events.patch(patchBody, targetCalId, event.recurringEventId);
          });
          logAddOnInfo('[Auto-Gifter] Recurring series description updated.');
          success = true;
        } catch (err) {
          logAddOnWarn(
            'AddOn:enrichCalendarEvent',
            '[Auto-Gifter] Recurring series note: ' + err,
            {},
            err
          );
        }
      }
    }
  }

  // 4. Only create/update an editable companion event on primary calendar when explicitly requested by user
  if (!success && allowReadOnlyBridge) {
    try {
      var isAllDay = isAllDayV3Event(event);
      var startTime = getV3EventStartDate(event);
      var celebrationEmoji =
        core && typeof core.getCelebrationEmoji === 'function'
          ? core.getCelebrationEmoji(celebrationType)
          : '🎂';

      var rawTitle = event.summary ? String(event.summary).trim() : '';
      var celebrantTitle;
      if (rawTitle && /^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(rawTitle)) {
        celebrantTitle = rawTitle;
      } else if (celebrationType === 'birthday' && classification.recipientName) {
        celebrantTitle = celebrationEmoji + ' ' + classification.recipientName;
      } else if (rawTitle) {
        celebrantTitle = celebrationEmoji + ' ' + rawTitle;
      } else {
        celebrantTitle = celebrationEmoji + ' ' + (classification.recipientName || 'Celebration');
      }

      var eventYear = startTime.getFullYear();
      var eventMonth = startTime.getMonth();
      var eventDay = startTime.getDate();
      var dateKey = formatDateYMD(eventYear, eventMonth, eventDay);

      var targetEvent = null;
      if (
        opts.primaryEventsByDate &&
        typeof opts.primaryEventsByDate === 'object' &&
        _batchSyncHelper &&
        typeof _batchSyncHelper.findCompanionEventInIndex === 'function'
      ) {
        targetEvent = _batchSyncHelper.findCompanionEventInIndex(
          opts.primaryEventsByDate,
          event,
          classification,
          dateKey
        );
      } else {
        var searchStart = new Date(eventYear, eventMonth, eventDay, 0, 0, 0);
        var searchEnd = new Date(eventYear, eventMonth, eventDay, 23, 59, 59);
        var existingPrimaryEvents = listEventsInRange('primary', searchStart, searchEnd);
        if (_batchSyncHelper && typeof _batchSyncHelper.findCompanionEventInList === 'function') {
          targetEvent = _batchSyncHelper.findCompanionEventInList(
            existingPrimaryEvents,
            event,
            classification
          );
        }
      }

      if (targetEvent && typeof Calendar.Events.patch === 'function') {
        var companionPrefs = reminderPrefs || getUserReminderPreferences(reminderDays);
        if (isAlreadyEnriched(targetEvent.description || '')) {
          // Companion event is already enriched: skip rewriting description and reconcile reminders once
          applyPopupReminders(
            targetEvent,
            reminderDays,
            'primary',
            preloadedGiftHistory
              ? {
                  reminders: companionPrefs.reminders,
                  remindersMuted: companionPrefs.remindersMuted,
                  alertHour: companionPrefs.alertHour,
                  reminderChannel: companionPrefs.reminderChannel,
                  giftHistory: preloadedGiftHistory,
                }
              : companionPrefs,
            fallbackTimeZone
          );
          if (opts.result && typeof opts.result === 'object') {
            opts.result.alreadyEnriched = true;
          }
          success = true;
        } else {
          var targetNotes = targetEvent.description || existingNotes;
          var targetDescription = core.buildEnrichedEventDescription({
            recipientName: recipientName,
            celebrationType: celebrationType,
            occasionCategory: occasionCategory,
            milestoneNumber:
              classification && classification.milestoneNumber
                ? classification.milestoneNumber
                : undefined,
            existingNotes: targetNotes,
            reminders: reminderDays,
            locale: userLocale,
            affiliateId: affiliateId,
            surface: 'gas_cal_desc',
            deliveryDate: extractGasEventDateIso(targetEvent) || extractGasEventDateIso(event),
            deliveryZip: enrichDeliveryZip,
          });
          var targetReminders = buildPopupRemindersPayload(
            targetEvent,
            reminderDays,
            companionPrefs,
            fallbackTimeZone
          );
          var targetPatch = { description: targetDescription };
          if (targetReminders) {
            targetPatch.reminders = targetReminders;
          }
          callCalendarApiWithRetry('Events.patch', function () {
            return Calendar.Events.patch(targetPatch, 'primary', targetEvent.id);
          });
          targetEvent.description = targetDescription;
          if (targetReminders) {
            targetEvent.reminders = targetReminders;
          }
          logAddOnInfo(
            '[Auto-Gifter] Enriched existing editable celebration event on primary calendar (celebrationType=' +
              celebrationType +
              ').'
          );
          success = true;
        }
      } else if (typeof Calendar.Events.insert === 'function') {
        var newEventResource;
        if (isAllDay) {
          var startDateStr = dateKey;
          var nextDay = new Date(eventYear, eventMonth, eventDay + 1, 12, 0, 0);
          var endDateStr = formatDateYMD(
            nextDay.getFullYear(),
            nextDay.getMonth(),
            nextDay.getDate()
          );
          newEventResource = {
            summary: celebrantTitle,
            description: enrichedDescription,
            start: { date: startDateStr },
            end: { date: endDateStr },
          };
        } else {
          var endTime = getV3EventEndDate(event, startTime);
          newEventResource = {
            summary: celebrantTitle,
            description: enrichedDescription,
            start: { dateTime: startTime.toISOString() },
            end: { dateTime: endTime.toISOString() },
          };
        }
        if (remindersPayload) {
          newEventResource.reminders = remindersPayload;
        }

        var created = callCalendarApiWithRetry('Events.insert', function () {
          return Calendar.Events.insert(newEventResource, 'primary');
        });
        if (created) {
          if (targetEventId && created.id) {
            var companionSnapshotPayload = {
              calendarId: targetCalId,
              eventId: targetEventId,
              originalDescription: existingNotes || '',
              originalReminders: cloneRemindersForSnapshot(event.reminders),
              companionEventId: created.id,
              companionCalendarId: 'primary',
              isReadOnlySource: true,
            };
            if (opts.snapshotBatch && typeof opts.snapshotBatch.stageSnapshot === 'function') {
              opts.snapshotBatch.stageSnapshot(
                targetCalId,
                targetEventId,
                companionSnapshotPayload
              );
            } else {
              saveEnrichmentSnapshot(
                targetCalId,
                targetEventId,
                companionSnapshotPayload,
                undefined,
                opts.userProps
              );
            }
          }
          if (
            opts.primaryEventsByDate &&
            typeof opts.primaryEventsByDate === 'object' &&
            _batchSyncHelper &&
            typeof _batchSyncHelper.addEventToDateIndex === 'function'
          ) {
            _batchSyncHelper.addEventToDateIndex(opts.primaryEventsByDate, created, dateKey);
          }
          logAddOnInfo(
            '[Auto-Gifter] Created new enriched celebration on primary calendar with ' +
              reminderDays.join(',') +
              'd reminders (celebrationType=' +
              celebrationType +
              ').'
          );
          success = true;
        }
      }
    } catch (bridgeErr) {
      logAddOnWarn(
        'AddOn:enrichCalendarEvent',
        '[Auto-Gifter] Primary calendar bridge note: ' + bridgeErr,
        {},
        bridgeErr
      );
    }
  }

  return success;
}

/**
 * Trigger function invoked when a user opens an event in Google Calendar.
 *
 * @param {Object} e Contextual trigger event object from Google Workspace
 * @return {CardService.Card}
 */
function onCalendarEventOpen(e) {
  logAddOnInfo('[Auto-Gifter] === onCalendarEventOpen triggered ===');
  var start = new Date().getTime();
  var calendarId = 'primary';
  var eventId = '';
  try {
    calendarId =
      (e && e.calendar && e.calendar.calendarId) ||
      (e && e.calendarId) ||
      (e && e.parameters && e.parameters.calendarId) ||
      'primary';
    eventId =
      (e && e.calendar && (e.calendar.id || e.calendar.eventId)) ||
      (e && e.eventId) ||
      (e && e.parameters && e.parameters.eventId) ||
      '';
    if (calendarId === eventId) {
      calendarId = 'primary';
    }
    logAddOnInfo('[Auto-Gifter] calendarId: ' + calendarId + ', eventId: ' + eventId);

    if (!eventId) {
      logAddOnInfo('[Auto-Gifter] No event ID provided in trigger object.');
      return buildEmptyCard('No calendar event selected.', calendarId, null);
    }

    var event = findCalendarEvent(calendarId, eventId);
    if (!event) {
      logAddOnInfo('[Auto-Gifter] Event could not be loaded for ID: ' + eventId);
      return buildEmptyCard('Calendar event could not be found or loaded.', {
        calendarId: calendarId,
        eventId: eventId,
      });
    }

    var resolvedCalId = event._calendarId || calendarId;
    var title = event.summary || '';
    var notes = event.description || '';

    logAddOnInfo(
      '[Auto-Gifter] Loaded Event: hasTitle=' +
        Boolean(title) +
        ', titleLength=' +
        title.length +
        ', notesLength=' +
        notes.length
    );

    var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
    if (!core) {
      logAddOnError('AddOn:onCalendarEventOpen', 'CoreEngine is not loaded.');
      return buildEmptyCard(
        'Yearly could not finish loading. Please refresh Google Calendar and try again.',
        {
          calendarId: resolvedCalId,
          eventId: event.id || eventId,
        }
      );
    }
    var scriptProps = readScriptPropertiesBulk();
    hydratePartnerCredentialsFromScriptProperties(core, scriptProps);
    var userProps = readUserPropertiesBulk();

    var classification = core.classifyEvent(
      title,
      notes,
      getEventStartDateForPolicy(event, resolveUserTimeZone())
    );
    logAddOnInfo(
      '[Auto-Gifter] Classification: isCelebration=' +
        Boolean(classification.isCelebration) +
        ', hasRecipient=' +
        Boolean(classification.recipientName) +
        ', type=' +
        (classification.celebrationType || 'none')
    );

    var userLocale =
      (e && e.commonEventObject && e.commonEventObject.userLocale) ||
      (e && e.parameters && e.parameters.locale) ||
      '';

    var card;
    var resolvedEventId = event.id || eventId;
    var preloadedIgnoredEvents = userProps ? parseIgnoredEventsFromMap(userProps) : undefined;
    if (isEventIgnored(resolvedEventId, title, preloadedIgnoredEvents)) {
      card = buildNonCelebrationCard(event, {
        dismissed: true,
        calendarId: resolvedCalId,
        eventId: resolvedEventId,
        userLocale: userLocale,
      });
    } else if (classification.isCelebration) {
      // Strictly read-only on event open: never mutate calendar events or properties until the user clicks an action button
      var alreadyEnriched = isAlreadyEnriched(notes);
      var hydratedProfile = classification.recipientName
        ? getGasRecipientProfile(classification.recipientName, userProps)
        : null;
      var initialGreetingOptions = hydratedProfile
        ? {
            tone: hydratedProfile.tone,
            relationship: hydratedProfile.relationship,
            notes: hydratedProfile.notes,
          }
        : null;
      card = buildCelebrationCard(
        event,
        classification,
        core,
        resolvedCalId,
        resolvedEventId,
        userLocale,
        initialGreetingOptions,
        alreadyEnriched,
        undefined,
        { userProps: userProps, scriptProps: scriptProps }
      );
    } else {
      card = buildNonCelebrationCard(event, resolvedCalId, event.id || eventId, core);
    }

    var duration = new Date().getTime() - start;
    if (duration > 1500) {
      logAddOnWarn('AddOn:onCalendarEventOpen', 'Slow card render (' + duration + 'ms)', {
        durationMs: duration,
      });
    }

    return card;
  } catch (err) {
    logAddOnError(
      'AddOn:onCalendarEventOpen',
      (err && err.message) || String(err),
      { durationMs: new Date().getTime() - start },
      err
    );
    if (isAuthorizationError(err)) {
      return handleAuthorizationError('Calendar Event');
    }
    var retryContext = eventId ? { calendarId: calendarId || 'primary', eventId: eventId } : null;
    return buildEmptyCard(formatAddonErrorMessage(err), retryContext);
  }
}

/**
 * Maps raw technical exceptions to plain, user-friendly guidance for Add-on cards
 * without exposing stack traces or internal exception strings.
 *
 * @param {*} err
 * @return {string}
 */
function formatAddonErrorMessage(err) {
  var name = err && err.name ? String(err.name) : '';
  var message = err && err.message ? String(err.message) : '';
  var combined = (name + ' ' + message + ' ' + (err ? String(err) : '')).trim();

  if (
    /(permission|forbidden|unauthorized|access\s+denied|access\s+not\s+granted|insufficient|authorization|oauth|\b401\b|\b403\b)/i.test(
      combined
    )
  ) {
    return "Yearly doesn't have permission to access this calendar event. Please check your Google Calendar permissions and try again.";
  }

  if (
    /(timeout|timed?\s*out|deadline|service\s+invoked\s+too\s+many\s+times|rate\s*limit|quota|temporarily\s+unavailable|network|\b429\b|\b503\b|\b504\b)/i.test(
      combined
    )
  ) {
    return 'Google Calendar took too long to respond. Please wait a moment and tap Retry.';
  }

  if (/(not\s+found|no\s+such\s+event|deleted|does\s+not\s+exist|\b404\b)/i.test(combined)) {
    return "We couldn't find this calendar event. It may have been moved or deleted.";
  }

  return 'Something went wrong while loading this event. Please try again or return to Home.';
}

/**
 * Detects whether an exception thrown by Google Apps Script / Workspace Add-ons
 * indicates missing, expired, or revoked OAuth authorization.
 *
 * @param {*} err
 * @return {boolean}
 */
function isAuthorizationError(err) {
  if (!err) return false;
  var name = err && err.name ? String(err.name) : '';
  var message = err && err.message ? String(err.message) : '';
  var combined = (name + ' ' + message + ' ' + String(err)).trim();
  if (!combined) return false;
  return /(authorization\s+is\s+required|you\s+do\s+not\s+have\s+permission|insufficient\s+(authentication\s+scopes|permissions?)|access\s+not\s+granted|oauth|auth\s*error|specified\s+permissions\s+are\s+not\s+sufficient|re-?authoriz|permission\s+denied|login\s+required|token\s+has\s+been\s+expired\s+or\s+revoked)/i.test(
    combined
  );
}

/**
 * Safely resolves the Google Workspace OAuth authorization URL for the current script.
 * Returns an empty string when unavailable or when ScriptApp.getAuthorizationInfo throws.
 *
 * @return {string}
 */
function resolveAuthorizationUrl() {
  try {
    if (
      typeof ScriptApp !== 'undefined' &&
      typeof ScriptApp.getAuthorizationInfo === 'function' &&
      ScriptApp.AuthMode &&
      ScriptApp.AuthMode.FULL
    ) {
      var authInfo = ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL);
      if (authInfo && typeof authInfo.getAuthorizationUrl === 'function') {
        var url = authInfo.getAuthorizationUrl();
        return typeof url === 'string' ? url.trim() : '';
      }
    }
  } catch (err) {
    logAddOnWarn(
      'AddOn:getOAuthAuthorizationUrl',
      '[Auto-Gifter] Unable to resolve OAuth authorization URL: ' + err,
      {},
      err
    );
  }
  return '';
}

/**
 * Triggers Google Workspace's official OAuth consent flow when available,
 * or falls back cleanly to the re-authorization card when unavailable or when
 * an authorization URL cannot be resolved.
 *
 * @param {string} [contextLabel]
 * @return {CardService.Card}
 */
function handleAuthorizationError(contextLabel) {
  var authUrl = resolveAuthorizationUrl();
  if (
    authUrl &&
    typeof CardService !== 'undefined' &&
    typeof CardService.newAuthorizationException === 'function'
  ) {
    var authException = CardService.newAuthorizationException();
    if (typeof authException.setAuthorizationUrl === 'function') {
      authException.setAuthorizationUrl(authUrl);
    }
    if (typeof authException.setResourceDisplayName === 'function') {
      authException.setResourceDisplayName('Yearly for Google Calendar');
    }
    if (typeof authException.setCustomUiCallback === 'function') {
      authException.setCustomUiCallback('buildReauthorizationCard');
    }
    if (typeof authException.throwException === 'function') {
      authException.throwException();
    }
    throw authException;
  }
  return buildReauthorizationCard(contextLabel, authUrl);
}

/**
 * Builds a plain-language re-authorization card that launches Google Workspace's
 * OAuth consent flow and reloads the Add-on after permission grant.
 *
 * @param {string|Object} [contextLabel]
 * @param {string} [authUrl]
 * @return {CardService.Card}
 */
function buildReauthorizationCard(contextLabel, authUrl) {
  var resolvedContext = 'Yearly Add-on';
  if (typeof contextLabel === 'string' && contextLabel.trim()) {
    resolvedContext = contextLabel.trim();
  } else if (contextLabel && typeof contextLabel === 'object' && contextLabel.calendar) {
    resolvedContext = 'Calendar Event';
  }

  var resolvedAuthUrl = typeof authUrl === 'string' ? authUrl.trim() : resolveAuthorizationUrl();

  var card = CardService.newCardBuilder().setHeader(
    buildCardHeader('Yearly 🌸', 'Authorization Required')
  );

  var section = CardService.newCardSection().setHeader('Reconnect Google Calendar');
  section.addWidget(
    CardService.newDecoratedText()
      .setTopLabel(escapeCardHtml(resolvedContext))
      .setText('<b>Re-authorize Yearly to continue</b>')
      .setBottomLabel(
        'Your Google Calendar access for Yearly expired or needs permission. Reconnect so Yearly can find celebrations, add optional gift reminders, and manage weekly sync.'
      )
      .setWrapText(true)
  );

  section.addWidget(
    CardService.newTextParagraph().setText(
      '<b>What Yearly accesses:</b><br>' +
        '• View your calendars and events to detect upcoming celebrations<br>' +
        '• Update opted-in events with gift ideas and reminders<br>' +
        '• Run optional weekly sync when you turn it on'
    )
  );

  var primaryBtn = CardService.newTextButton().setTextButtonStyle(
    CardService.TextButtonStyle.FILLED
  );

  if (resolvedAuthUrl) {
    primaryBtn.setText('Authorize Google Calendar');
    if (
      typeof CardService !== 'undefined' &&
      typeof CardService.newAuthorizationAction === 'function' &&
      typeof primaryBtn.setAuthorizationAction === 'function'
    ) {
      primaryBtn.setAuthorizationAction(
        CardService.newAuthorizationAction().setAuthorizationUrl(resolvedAuthUrl)
      );
    } else {
      var authOpenLink = CardService.newOpenLink()
        .setUrl(resolvedAuthUrl)
        .setOpenAs(CardService.OpenAs.OVERLAY);
      if (
        typeof CardService !== 'undefined' &&
        CardService.OnClose &&
        CardService.OnClose.RELOAD_ADD_ON &&
        typeof authOpenLink.setOnClose === 'function'
      ) {
        authOpenLink.setOnClose(CardService.OnClose.RELOAD_ADD_ON);
      }
      primaryBtn.setOpenLink(authOpenLink);
    }
  } else {
    primaryBtn
      .setText('Retry Connection')
      .setOnClickAction(CardService.newAction().setFunctionName('onBackToHome'));
  }

  var helpBtn = CardService.newTextButton()
    .setText('Re-authorization Help')
    .setOpenLink(
      CardService.newOpenLink()
        .setUrl('https://yearly.click/support.html')
        .setOpenAs(CardService.OpenAs.FULL_SIZE)
    );

  section.addWidget(CardService.newButtonSet().addButton(primaryBtn).addButton(helpBtn));
  card.addSection(section);
  return card.build();
}

/**
 * Helper to build consistent Yearly card headers with the brand logo.
 *
 * @param {string} title
 * @param {string} subtitle
 * @return {CardService.CardHeader}
 */
function buildCardHeader(title, subtitle) {
  var header = CardService.newCardHeader()
    .setTitle(title)
    .setSubtitle(subtitle)
    .setImageUrl('https://yearly.click/assets/icon-128.png');
  if (typeof header.setImageAltText === 'function') {
    header.setImageAltText('Yearly logo');
  }
  if (
    typeof CardService !== 'undefined' &&
    CardService.ImageStyle &&
    CardService.ImageStyle.CIRCLE &&
    typeof header.setImageStyle === 'function'
  ) {
    header.setImageStyle(CardService.ImageStyle.CIRCLE);
  }
  return header;
}

/**
 * Parses the requested sync scan window (30, 90, or 365 days; defaults to user setting / 365)
 * from CardService action parameters or form inputs.
 *
 * @param {Object} e CardService event
 * @return {number}
 */
function parseSyncWindowDays(e) {
  var raw = null;
  if (e && e.parameters && e.parameters.syncWindowDays !== undefined) {
    raw = e.parameters.syncWindowDays;
  } else if (
    e &&
    e.commonEventObject &&
    e.commonEventObject.formInputs &&
    e.commonEventObject.formInputs.syncWindowDays &&
    e.commonEventObject.formInputs.syncWindowDays.stringInputs &&
    Array.isArray(e.commonEventObject.formInputs.syncWindowDays.stringInputs.value)
  ) {
    raw = e.commonEventObject.formInputs.syncWindowDays.stringInputs.value[0];
  } else if (e && e.formInputs && e.formInputs.syncWindowDays !== undefined) {
    raw = Array.isArray(e.formInputs.syncWindowDays)
      ? e.formInputs.syncWindowDays[0]
      : e.formInputs.syncWindowDays;
  } else if (e && e.formInput && e.formInput.syncWindowDays !== undefined) {
    raw = Array.isArray(e.formInput.syncWindowDays)
      ? e.formInput.syncWindowDays[0]
      : e.formInput.syncWindowDays;
  }
  var parsed = parseInt(String(raw), 10);
  if (parsed === 30 || parsed === 90 || parsed === 365) {
    return parsed;
  }
  return getUserSyncWindowDays();
}

/**
 * Trigger function for Google Calendar homepage trigger.
 *
 * @param {Object} e
 * @return {CardService.Card}
 */
function onCalendarHomepage(_e, renderOptions) {
  try {
    var renderOpts = renderOptions && typeof renderOptions === 'object' ? renderOptions : {};
    var expandReminderSettings = renderOpts.expandReminderSettings === true;
    var homeCore = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
    var homeScriptProps = readScriptPropertiesBulk();
    hydratePartnerCredentialsFromScriptProperties(homeCore, homeScriptProps);
    var homeUserProps = readUserPropertiesBulk();
    var defaultWindowDays = homeUserProps
      ? parseUserSyncWindowDaysFromMap(homeUserProps)
      : getUserSyncWindowDays();
    var homeAffiliateId = getConfiguredFloristAffiliateId(null, homeUserProps, homeScriptProps);
    var homeLocale = (_e && _e.commonEventObject && _e.commonEventObject.userLocale) || '';
    var homeEffectiveRegion = resolveEffectiveGasRegion(homeCore, homeLocale, null, homeUserProps);
    var isHomeGlobalMode = homeEffectiveRegion === 'GLOBAL';
    var card = CardService.newCardBuilder().setHeader(
      buildCardHeader('Yearly 🌸', 'Calendar Gifting Assistant')
    );

    var section = CardService.newCardSection().setHeader('Ready to Celebrate');

    section.addWidget(
      CardService.newDecoratedText()
        .setText('<b>Sync & Enrich Celebrations</b>')
        .setBottomLabel(
          'Scan upcoming birthdays, anniversaries, and holidays (default: next ' +
            defaultWindowDays +
            ' days, up to ' +
            MANUAL_SYNC_MAX_ENRICH +
            ' celebrations per batch), schedule reminders, and add FloristOne gift links. Select any calendar event to view bouquets.'
        )
        .setWrapText(true)
    );

    var windowSelect = CardService.newSelectionInput().setFieldName('syncWindowDays');
    var dropdownType =
      typeof CardService !== 'undefined' &&
      CardService.SelectionInputType &&
      CardService.SelectionInputType.DROPDOWN;
    if (dropdownType && typeof windowSelect.setType === 'function') {
      windowSelect.setType(dropdownType);
    }
    if (typeof windowSelect.setTitle === 'function') {
      windowSelect.setTitle('Scan Window');
    }
    windowSelect.addItem('Next 30 Days', '30', defaultWindowDays === 30);
    windowSelect.addItem('Next 90 Days', '90', defaultWindowDays === 90);
    windowSelect.addItem(
      'Next 365 Days (Default)',
      '365',
      defaultWindowDays !== 30 && defaultWindowDays !== 90
    );
    section.addWidget(windowSelect);

    var syncBtn = CardService.newTextButton()
      .setText('⚡ Scan Calendar')
      .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
      .setOnClickAction(CardService.newAction().setFunctionName('onSyncAllCelebrations'));

    var homeActionBtns = CardService.newButtonSet().addButton(syncBtn);
    if (!isHomeGlobalMode) {
      var browseFlowersBtn = CardService.newTextButton()
        .setText('💐 Browse Flowers')
        .setOpenLink(
          CardService.newOpenLink()
            .setUrl(
              getBrowseFlowersUrl(null, {
                surface: 'gas_addon',
                occasion: 'general',
                slot: 'browse',
                affiliateId: homeAffiliateId,
              })
            )
            .setOpenAs(CardService.OpenAs.FULL_SIZE)
        );
      homeActionBtns.addButton(browseFlowersBtn);
    }

    section.addWidget(homeActionBtns);

    card.addSection(section);
    // Warm shared primary calendar metadata (id + timeZone) once so Quick Add and
    // Account & Authorization reuse module/UserCache without issuing duplicate RPCs.
    getPrimaryCalendarMetadata();
    card.addSection(
      createQuickAddCelebrationSection({
        collapsible: true,
        numUncollapsibleWidgets: 0,
      })
    );

    try {
      var allHomeSentGifts;
      if (homeUserProps) {
        allHomeSentGifts = parseGiftHistoryFromMap(homeUserProps);
      } else {
        var homeObs = getObservability();
        allHomeSentGifts =
          homeObs && typeof homeObs.getCelebrationHistory === 'function'
            ? homeObs.getCelebrationHistory()
            : homeObs && typeof homeObs.getGiftHistory === 'function'
              ? homeObs.getGiftHistory()
              : [];
      }
      var homeSentGifts = Array.isArray(allHomeSentGifts) ? allHomeSentGifts.slice(0, 5) : [];
      if (homeSentGifts.length > 0) {
        var homeSentSection = CardService.newCardSection().setHeader(
          '✅ Sent Gifts (' + allHomeSentGifts.length + ')'
        );
        homeSentGifts.forEach(function (entry) {
          if (!entry) return;
          var recipientLabel = entry.recipientName || 'Friend';
          var giftDetail = entry.giftName || entry.brand || entry.celebrationType || 'Gift sent';
          var subParts = [];
          subParts.push(formatGasGiftStatusLabel(entry.status));
          if (entry.eventDate) subParts.push(entry.eventDate);
          if (entry.timestamp) subParts.push('Sent ' + String(entry.timestamp).slice(0, 10));
          homeSentSection.addWidget(
            CardService.newDecoratedText()
              .setText(
                '<b>✅ ' + escapeCardHtml(recipientLabel) + '</b> · ' + escapeCardHtml(giftDetail)
              )
              .setBottomLabel(escapeCardHtml(subParts.join(' • ') || 'Gift Sent'))
              .setWrapText(true)
          );
          if (entry.eventId) {
            homeSentSection.addWidget(
              CardService.newButtonSet().addButton(
                CardService.newTextButton()
                  .setText(
                    formatContextualActionLabel(
                      'Undo Sent for',
                      recipientLabel,
                      'Undo Sent for Friend'
                    )
                  )
                  .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
                  .setOnClickAction(
                    CardService.newAction()
                      .setFunctionName('onUndoMarkSent')
                      .setParameters({
                        eventId: String(entry.eventId),
                        calendarId: String(entry.calendarId || 'primary'),
                        recipientName: String(recipientLabel),
                        eventDate: String(entry.eventDate || ''),
                        source: 'homepage',
                      })
                  )
              )
            );
          }
        });
        homeSentSection.addWidget(
          CardService.newButtonSet().addButton(
            CardService.newTextButton()
              .setText('🔎 Open Gift Tracker (' + allHomeSentGifts.length + ')')
              .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
              .setOnClickAction(
                CardService.newAction()
                  .setFunctionName('onOpenGiftTracker')
                  .setParameters({ source: 'homepage' })
              )
          )
        );
        configureCollapsibleSection(homeSentSection, 0);
        card.addSection(homeSentSection);
      }
    } catch (hSentErr) {
      if (isAuthorizationError(hSentErr)) {
        throw hSentErr;
      }
      logAddOnWarn(
        'AddOn:onCalendarHomepage',
        '[Auto-Gifter] Note adding homepage sent gifts section: ' + hSentErr,
        {},
        hSentErr
      );
    }

    try {
      var homeIgnoredEvents = homeUserProps
        ? parseIgnoredEventsFromMap(homeUserProps)
        : getIgnoredEvents();
      if (Array.isArray(homeIgnoredEvents) && homeIgnoredEvents.length > 0) {
        var homeDismissedSection = CardService.newCardSection().setHeader(
          '🚫 Dismissed Events (' + homeIgnoredEvents.length + ')'
        );
        homeIgnoredEvents.slice(0, 10).forEach(function (entry) {
          if (!entry) return;
          var dismissedLabel = entry.title || entry.id || 'Dismissed event';
          homeDismissedSection.addWidget(
            CardService.newDecoratedText()
              .setText('<b>' + escapeCardHtml(dismissedLabel) + '</b>')
              .setBottomLabel('Dismissed from celebration reminders')
              .setWrapText(true)
          );
          homeDismissedSection.addWidget(
            CardService.newButtonSet().addButton(
              CardService.newTextButton()
                .setText(formatContextualActionLabel('Restore', dismissedLabel, 'Restore event'))
                .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
                .setOnClickAction(
                  CardService.newAction()
                    .setFunctionName('onRestoreCelebration')
                    .setParameters({
                      eventId: String(entry.id || ''),
                      title: String(dismissedLabel),
                      source: 'homepage',
                    })
                )
            )
          );
        });
        configureCollapsibleSection(homeDismissedSection, 0);
        card.addSection(homeDismissedSection);
      }
    } catch (hIgnErr) {
      if (isAuthorizationError(hIgnErr)) {
        throw hIgnErr;
      }
      logAddOnWarn(
        'AddOn:onCalendarHomepage',
        '[Auto-Gifter] Note adding homepage dismissed events section: ' + hIgnErr,
        {},
        hIgnErr
      );
    }

    try {
      var settingsOpts = {
        includeSyncWindow: false,
        includeSyncButton: false,
        syncWindowDays: defaultWindowDays,
        recipientRegion: homeEffectiveRegion,
        sourceCard: 'homepage',
        collapsible: !expandReminderSettings,
        numUncollapsibleWidgets: 0,
        reminderSaveState: renderOpts.reminderSaveState || null,
        userProps: homeUserProps,
        skipCalendarListFetch: true,
      };
      var homeReminders;
      if (homeUserProps) {
        var homeReminderPrefs = parseUserReminderPreferencesFromMap(homeUserProps);
        homeReminders = homeReminderPrefs.reminders;
        settingsOpts.reminders = homeReminderPrefs.reminders;
        settingsOpts.remindersMuted = homeReminderPrefs.remindersMuted;
        settingsOpts.alertHour = homeReminderPrefs.alertHour;
        settingsOpts.reminderChannel = homeReminderPrefs.reminderChannel;
        settingsOpts.weeklyAutoSyncEnabled = parseWeeklyAutoSyncEnabledFromMap(homeUserProps);
        settingsOpts.autoEnrichOnSyncEnabled = parseAutoEnrichOnSyncEnabledFromMap(homeUserProps);
      }
      var settingsSec = createReminderSettingsSection(homeReminders, settingsOpts);
      if (settingsSec) {
        card.addSection(settingsSec);
      }
    } catch (sErr) {
      if (isAuthorizationError(sErr)) {
        throw sErr;
      }
      logAddOnWarn(
        'AddOn:onCalendarHomepage',
        '[Auto-Gifter] Note adding settings section: ' + sErr,
        {},
        sErr
      );
    }

    try {
      var accountAuthSec = createAccountAuthorizationSection({
        collapsible: true,
        numUncollapsibleWidgets: 0,
      });
      if (accountAuthSec) {
        card.addSection(accountAuthSec);
      }
    } catch (aErr) {
      if (isAuthorizationError(aErr)) {
        throw aErr;
      }
      logAddOnWarn(
        'AddOn:onCalendarHomepage',
        '[Auto-Gifter] Note adding account authorization section: ' + aErr,
        {},
        aErr
      );
    }

    try {
      var disclosureSec = createAffiliateDisclosureSection(homeCore, {
        isGlobalMode: isHomeGlobalMode,
      });
      if (disclosureSec) {
        card.addSection(disclosureSec);
      }
    } catch (dErr) {
      if (isAuthorizationError(dErr)) {
        throw dErr;
      }
      logAddOnWarn(
        'AddOn:onCalendarHomepage',
        '[Auto-Gifter] Note adding disclosure section: ' + dErr,
        {},
        dErr
      );
    }

    return card.build();
  } catch (err) {
    logAddOnError('AddOn:onCalendarHomepage', (err && err.message) || String(err), {}, err);
    if (isAuthorizationError(err)) {
      return handleAuthorizationError('Calendar Homepage');
    }
    var fallbackCard = CardService.newCardBuilder().setHeader(
      buildCardHeader('Yearly 🌸', 'Calendar Assistant')
    );
    var fallbackSec = CardService.newCardSection().setHeader('Calendar Assistant Unavailable');
    fallbackSec.addWidget(
      CardService.newDecoratedText()
        .setText(escapeCardHtml(formatAddonErrorMessage(err)))
        .setBottomLabel('Your calendar events are safe. Retry reloads your upcoming celebrations.')
        .setWrapText(true)
    );
    var retryBtn = CardService.newTextButton()
      .setText('Retry')
      .setOnClickAction(CardService.newAction().setFunctionName('onBackToHome'));
    if (
      typeof retryBtn.setTextButtonStyle === 'function' &&
      CardService.TextButtonStyle &&
      CardService.TextButtonStyle.FILLED
    ) {
      retryBtn.setTextButtonStyle(CardService.TextButtonStyle.FILLED);
    }
    var supportLink = CardService.newOpenLink().setUrl(YEARLY_SUPPORT_URL);
    if (
      typeof supportLink.setOpenAs === 'function' &&
      CardService.OpenAs &&
      CardService.OpenAs.FULL_SIZE
    ) {
      supportLink.setOpenAs(CardService.OpenAs.FULL_SIZE);
    }
    var supportBtn = CardService.newTextButton().setText('Support & FAQ').setOpenLink(supportLink);
    if (
      typeof supportBtn.setTextButtonStyle === 'function' &&
      CardService.TextButtonStyle &&
      CardService.TextButtonStyle.OUTLINED
    ) {
      supportBtn.setTextButtonStyle(CardService.TextButtonStyle.OUTLINED);
    }
    fallbackSec.addWidget(CardService.newButtonSet().addButton(retryBtn).addButton(supportBtn));
    fallbackCard.addSection(fallbackSec);
    return fallbackCard.build();
  }
}

/**
 * Configures native CardSection collapsibility with typeof guards for minimal test mocks.
 *
 * @param {CardService.CardSection} section
 * @param {number} numUncollapsibleWidgets
 * @return {CardService.CardSection}
 */
function configureCollapsibleSection(section, numUncollapsibleWidgets) {
  if (!section) return section;
  if (typeof section.setCollapsible === 'function') {
    section.setCollapsible(true);
  }
  if (typeof section.setNumUncollapsibleWidgets === 'function') {
    section.setNumUncollapsibleWidgets(numUncollapsibleWidgets);
  }
  return section;
}

/**
 * Formats reminder lead days for inline status copy (e.g. "14 and 7 days", "Same Day").
 *
 * @param {number[]} daysList
 * @return {string}
 */
function formatReminderLeadDaysSummary(daysList) {
  if (!Array.isArray(daysList) || daysList.length === 0) {
    return '';
  }
  var numericDays = daysList
    .map(function (d) {
      return Number(d);
    })
    .filter(function (d) {
      return !isNaN(d) && d >= 0;
    });
  if (numericDays.length === 0) {
    return '';
  }
  if (numericDays.length === 2 && numericDays[0] > 0 && numericDays[1] > 0) {
    return numericDays[0] + ' and ' + numericDays[1] + ' days';
  }
  var labels = numericDays.map(function (d) {
    if (d === 0) return 'Same Day';
    return d === 1 ? '1 day' : d + ' days';
  });
  if (labels.length === 1) {
    return labels[0];
  }
  if (labels.length === 2) {
    return labels[0] + ' and ' + labels[1];
  }
  return labels.slice(0, -1).join(', ') + ', and ' + labels[labels.length - 1];
}

/**
 * Helper to create the Reminder & Sync Settings section.
 *
 * @param {number[]} [currentReminders]
 * @param {{ includeSyncWindow?: boolean, includeSyncButton?: boolean, collapsible?: boolean, numUncollapsibleWidgets?: number, sourceCard?: string, calendarId?: string, eventId?: string, reminderSaveState?: Object }} [options]
 */
function createReminderSettingsSection(currentReminders, options) {
  try {
    var opts = options && typeof options === 'object' ? options : {};
    var preloadedUserProps =
      opts.userProps && typeof opts.userProps === 'object' ? opts.userProps : null;
    var includeSyncWindow = opts.includeSyncWindow !== false;
    var includeSyncButton = opts.includeSyncButton !== false;
    var hasExplicitPrefs =
      Array.isArray(opts.reminders) ||
      typeof opts.remindersMuted === 'boolean' ||
      typeof opts.alertHour === 'number' ||
      typeof opts.reminderChannel === 'string';
    var prefs = hasExplicitPrefs
      ? opts
      : preloadedUserProps
        ? parseUserReminderPreferencesFromMap(
            preloadedUserProps,
            Array.isArray(currentReminders) ? currentReminders : undefined
          )
        : getUserReminderPreferences(
            Array.isArray(currentReminders) ? currentReminders : undefined
          );
    var reminders = Array.isArray(prefs.reminders) ? prefs.reminders : [];
    var isMuted = prefs.remindersMuted === true || reminders.length === 0;
    var alertHour = normalizeAlertHour(prefs.alertHour);
    var reminderChannel = normalizeReminderChannel(prefs.reminderChannel);
    var weeklyAutoSyncEnabled =
      typeof opts.weeklyAutoSyncEnabled === 'boolean'
        ? opts.weeklyAutoSyncEnabled
        : preloadedUserProps
          ? parseWeeklyAutoSyncEnabledFromMap(preloadedUserProps)
          : getWeeklyAutoSyncEnabled();

    var settingsSection = CardService.newCardSection().setHeader('⚙️ Reminder & Sync Settings');

    var dropdownType =
      typeof CardService !== 'undefined' &&
      CardService.SelectionInputType &&
      (CardService.SelectionInputType.DROPDOWN ||
        CardService.SelectionInputType.RADIO_BUTTON ||
        CardService.SelectionInputType.CHECK_BOX);
    var switchType =
      typeof CardService !== 'undefined' &&
      CardService.SelectionInputType &&
      (CardService.SelectionInputType.SWITCH || CardService.SelectionInputType.CHECK_BOX);

    if (includeSyncWindow) {
      var syncWindowDays =
        typeof opts.syncWindowDays === 'number' &&
        !isNaN(opts.syncWindowDays) &&
        opts.syncWindowDays > 0
          ? opts.syncWindowDays
          : preloadedUserProps
            ? parseUserSyncWindowDaysFromMap(preloadedUserProps)
            : getUserSyncWindowDays();
      var windowInput = CardService.newSelectionInput().setFieldName('syncWindowDays');
      if (dropdownType && typeof windowInput.setType === 'function') {
        windowInput.setType(dropdownType);
      }
      if (typeof windowInput.setTitle === 'function') {
        windowInput.setTitle('Sync Window');
      }
      windowInput.addItem('30 Days', '30', syncWindowDays === 30);
      windowInput.addItem('90 Days', '90', syncWindowDays === 90);
      windowInput.addItem(
        '365 Days (Full Year)',
        '365',
        syncWindowDays !== 30 && syncWindowDays !== 90
      );
      settingsSection.addWidget(windowInput);
    }

    var resolvedSettingsRegion =
      normalizeGasRecipientRegion(opts.recipientRegion) ||
      (opts.recipientRegion ? '' : getUserRecipientRegion(preloadedUserProps)) ||
      'US';
    var regionInput = CardService.newSelectionInput().setFieldName('recipientRegion');
    if (dropdownType && typeof regionInput.setType === 'function') {
      regionInput.setType(dropdownType);
    }
    if (typeof regionInput.setTitle === 'function') {
      regionInput.setTitle('Recipient Region');
    }
    regionInput.addItem('US & Canada', 'US', resolvedSettingsRegion !== 'GLOBAL');
    regionInput.addItem('International', 'GLOBAL', resolvedSettingsRegion === 'GLOBAL');
    if (typeof regionInput.setOnChangeAction === 'function') {
      var regionChangeAction = CardService.newAction().setFunctionName('onSelectRecipientRegion');
      if (opts.regionActionParams && typeof regionChangeAction.setParameters === 'function') {
        regionChangeAction.setParameters(opts.regionActionParams);
      }
      regionInput.setOnChangeAction(regionChangeAction);
    }
    settingsSection.addWidget(regionInput);

    var enableSwitch = CardService.newSelectionInput().setFieldName('enableReminders');
    if (switchType && typeof enableSwitch.setType === 'function') {
      enableSwitch.setType(switchType);
    }
    if (typeof enableSwitch.setTitle === 'function') {
      enableSwitch.setTitle('Enable Reminders');
    }
    enableSwitch.addItem(
      'Send calendar alerts before celebrations (turn off to pause without losing gift links)',
      'true',
      !isMuted
    );
    settingsSection.addWidget(enableSwitch);

    var selectionInput = CardService.newSelectionInput().setFieldName('reminders');

    var type =
      typeof CardService !== 'undefined' &&
      CardService.SelectionInputType &&
      (CardService.SelectionInputType.CHECK_BOX || CardService.SelectionInputType.CHECKBOX);
    if (type && typeof selectionInput.setType === 'function') {
      selectionInput.setType(type);
    }
    if (typeof selectionInput.setTitle === 'function') {
      selectionInput.setTitle('Choose Alert Times Before Celebrations');
    }

    selectionInput.addItem(
      '14 Days Before (Advance Planning)',
      '14',
      !isMuted && reminders.indexOf(14) !== -1
    );
    selectionInput.addItem(
      '7 Days Before (Recommended)',
      '7',
      !isMuted && reminders.indexOf(7) !== -1
    );
    selectionInput.addItem(
      '3 Days Before (Last Chance Order)',
      '3',
      !isMuted && reminders.indexOf(3) !== -1
    );
    selectionInput.addItem(
      '1 Day Before (Urgent Reminder)',
      '1',
      !isMuted && reminders.indexOf(1) !== -1
    );
    selectionInput.addItem('Same Day (On the Day)', '0', !isMuted && reminders.indexOf(0) !== -1);

    settingsSection.addWidget(selectionInput);

    var hourInput = CardService.newSelectionInput().setFieldName('alertHour');
    if (dropdownType && typeof hourInput.setType === 'function') {
      hourInput.setType(dropdownType);
    }
    if (typeof hourInput.setTitle === 'function') {
      hourInput.setTitle('Alert Time');
    }
    for (var h = 0; h < 24; h++) {
      hourInput.addItem(formatAlertHourLabel(h), String(h), alertHour === h);
    }
    settingsSection.addWidget(hourInput);

    var channelInput = CardService.newSelectionInput().setFieldName('reminderChannel');
    if (dropdownType && typeof channelInput.setType === 'function') {
      channelInput.setType(dropdownType);
    }
    if (typeof channelInput.setTitle === 'function') {
      channelInput.setTitle('Delivery Channel');
    }
    channelInput.addItem('Popup', 'popup', reminderChannel === 'popup');
    channelInput.addItem('Email', 'email', reminderChannel === 'email');
    channelInput.addItem('Both (Popup + Email, max 2 days)', 'both', reminderChannel === 'both');
    settingsSection.addWidget(channelInput);

    settingsSection.addWidget(
      CardService.newTextParagraph().setText(
        'Unchecking all or turning off Enable Reminders mutes Yearly alerts. With Both channels, Google Calendar limits alerts to 2 lead days (max 5 total). Changes apply to new enrichments or when you re-sync.'
      )
    );

    var saveState =
      opts.reminderSaveState && typeof opts.reminderSaveState === 'object'
        ? opts.reminderSaveState
        : null;
    var inlineStatusText = '';
    if (isMuted) {
      inlineStatusText =
        '<b>Status:</b> Reminders are muted. Enable Reminders or select at least one lead day and save to resume alerts.';
    } else if (reminderChannel === 'both') {
      var daysSummary = formatReminderLeadDaysSummary(reminders);
      if (saveState && saveState.wasCappedForBoth) {
        inlineStatusText =
          '<b>Note:</b> Capped to 2 lead days' +
          (daysSummary ? ' (' + daysSummary + ')' : '') +
          ' for Both channels. Google Calendar allows up to 5 reminders per event.';
      } else {
        inlineStatusText =
          '<b>Note:</b> Both channels (Popup + Email) are limited to 2 lead days' +
          (daysSummary ? ' (currently ' + daysSummary + ')' : '') +
          '. Google Calendar allows up to 5 reminders per event.';
      }
    }
    if (inlineStatusText) {
      settingsSection.addWidget(CardService.newTextParagraph().setText(inlineStatusText));
    }

    var weeklySwitch = CardService.newSelectionInput().setFieldName('weeklyAutoSync');
    if (switchType && typeof weeklySwitch.setType === 'function') {
      weeklySwitch.setType(switchType);
    }
    if (typeof weeklySwitch.setTitle === 'function') {
      weeklySwitch.setTitle('Automatic Background Sync');
    }
    weeklySwitch.addItem(
      'Enable weekly background sync (Mondays 2:00 AM)',
      'true',
      weeklyAutoSyncEnabled
    );
    settingsSection.addWidget(weeklySwitch);

    var autoEnrichOnSyncEnabled =
      typeof opts.autoEnrichOnSyncEnabled === 'boolean'
        ? opts.autoEnrichOnSyncEnabled
        : preloadedUserProps
          ? parseAutoEnrichOnSyncEnabledFromMap(preloadedUserProps)
          : getAutoEnrichOnSyncEnabled();
    var autoEnrichSwitch = CardService.newSelectionInput().setFieldName('autoEnrichOnSync');
    if (switchType && typeof autoEnrichSwitch.setType === 'function') {
      autoEnrichSwitch.setType(switchType);
    }
    if (typeof autoEnrichSwitch.setTitle === 'function') {
      autoEnrichSwitch.setTitle('Auto-Enrich During Sync');
    }
    autoEnrichSwitch.addItem(
      'Auto-enrich events during sync (off by default)',
      'true',
      autoEnrichOnSyncEnabled
    );
    settingsSection.addWidget(autoEnrichSwitch);

    var accessibleCalendars = Array.isArray(opts.calendars)
      ? normalizeAccessibleCalendars(opts.calendars)
      : readCachedAccessibleCalendars(preloadedUserProps);
    if (!accessibleCalendars || accessibleCalendars.length === 0) {
      if (opts.skipCalendarListFetch === true) {
        var primaryMeta = getPrimaryCalendarMetadata();
        var fallbackPrimaryId = primaryMeta && primaryMeta.id ? String(primaryMeta.id) : 'primary';
        accessibleCalendars = [
          {
            id: fallbackPrimaryId,
            summary: 'Primary Calendar',
            primary: true,
            accessRole: 'owner',
            isReadOnly: false,
            selected: true,
          },
        ];
      } else {
        accessibleCalendars = normalizeAccessibleCalendars(listAllCalendarListEntries());
        if (accessibleCalendars.length === 0) {
          accessibleCalendars = [
            {
              id: 'primary',
              summary: 'Primary Calendar',
              primary: true,
              accessRole: 'owner',
              isReadOnly: false,
              selected: true,
            },
          ];
        }
      }
    }

    var savedCalendarIds = Array.isArray(opts.selectedCalendarIds)
      ? opts.selectedCalendarIds
      : getSavedSelectedCalendarIds(preloadedUserProps);
    var savedCalSet = null;
    if (Array.isArray(savedCalendarIds) && savedCalendarIds.length > 0) {
      savedCalSet = {};
      for (var sc = 0; sc < savedCalendarIds.length; sc++) {
        savedCalSet[String(savedCalendarIds[sc]).toLowerCase()] = true;
      }
    }

    var calendarsInput = CardService.newSelectionInput().setFieldName('selectedCalendarIds');
    if (type && typeof calendarsInput.setType === 'function') {
      calendarsInput.setType(type);
    }
    if (typeof calendarsInput.setTitle === 'function') {
      calendarsInput.setTitle('Calendars to Scan');
    }
    for (var ci = 0; ci < accessibleCalendars.length; ci++) {
      var calItem = accessibleCalendars[ci];
      var calIdLower = String(calItem.id).toLowerCase();
      var isChecked = savedCalSet
        ? Boolean(savedCalSet[calIdLower] || (calItem.primary && savedCalSet['primary']))
        : isDefaultScannedCalendar(calItem);
      calendarsInput.addItem(formatCalendarPickerLabel(calItem), calItem.id, isChecked);
    }
    settingsSection.addWidget(calendarsInput);

    var saveAction = CardService.newAction().setFunctionName('onSaveAddonSettings');
    var saveActionParams = {};
    if (opts.sourceCard) {
      saveActionParams.sourceCard = String(opts.sourceCard);
    }
    if (opts.calendarId) {
      saveActionParams.calendarId = String(opts.calendarId);
    }
    if (opts.eventId) {
      saveActionParams.eventId = String(opts.eventId);
    }
    if (opts.isManualOverride === true || opts.isManualOverride === 'true') {
      saveActionParams.isManualOverride = 'true';
      if (opts.recipientName) {
        saveActionParams.recipientName = String(opts.recipientName);
      }
      if (opts.celebrationType) {
        saveActionParams.celebrationType = String(opts.celebrationType);
      }
    }
    if (
      Object.keys(saveActionParams).length > 0 &&
      typeof saveAction.setParameters === 'function'
    ) {
      saveAction.setParameters(saveActionParams);
    }

    var saveBtnStyle =
      opts.saveButtonStyle ||
      (opts.sourceCard === 'celebration'
        ? CardService.TextButtonStyle.OUTLINED
        : CardService.TextButtonStyle.FILLED);
    var saveBtn = CardService.newTextButton()
      .setText('Save Reminder Settings')
      .setTextButtonStyle(saveBtnStyle)
      .setOnClickAction(saveAction);

    var buttonSet = CardService.newButtonSet().addButton(saveBtn);
    if (includeSyncButton) {
      var syncAllBtn = CardService.newTextButton()
        .setText('Scan Calendar')
        .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
        .setOnClickAction(CardService.newAction().setFunctionName('onSyncAllCelebrations'));
      buttonSet.addButton(syncAllBtn);
    }

    settingsSection.addWidget(buttonSet);

    var refreshCalAction = CardService.newAction().setFunctionName('onRefreshCalendarList');
    var refreshCalParams = {};
    if (opts.sourceCard) refreshCalParams.sourceCard = String(opts.sourceCard);
    if (opts.calendarId) refreshCalParams.calendarId = String(opts.calendarId);
    if (opts.eventId) refreshCalParams.eventId = String(opts.eventId);
    if (opts.isManualOverride === true || opts.isManualOverride === 'true') {
      refreshCalParams.isManualOverride = 'true';
      if (opts.recipientName) refreshCalParams.recipientName = String(opts.recipientName);
      if (opts.celebrationType) refreshCalParams.celebrationType = String(opts.celebrationType);
    }
    if (
      Object.keys(refreshCalParams).length > 0 &&
      typeof refreshCalAction.setParameters === 'function'
    ) {
      refreshCalAction.setParameters(refreshCalParams);
    }
    var refreshCalsBtn = CardService.newTextButton()
      .setText('Refresh Calendars')
      .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
      .setOnClickAction(refreshCalAction);
    var dataBackupBtn = CardService.newTextButton()
      .setText('Data & Backup (JSON)')
      .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
      .setOnClickAction(
        CardService.newAction()
          .setFunctionName('onOpenDataBackupCard')
          .setParameters(refreshCalParams)
      );
    settingsSection.addWidget(
      CardService.newButtonSet().addButton(refreshCalsBtn).addButton(dataBackupBtn)
    );
    if (opts.collapsible) {
      var uncollapsibleCount =
        typeof opts.numUncollapsibleWidgets === 'number' ? opts.numUncollapsibleWidgets : 0;
      configureCollapsibleSection(settingsSection, uncollapsibleCount);
    }
    return settingsSection;
  } catch (err) {
    if (isAuthorizationError(err)) {
      throw err;
    }
    logAddOnWarn(
      'AddOn:createReminderSettingsSection',
      '[Auto-Gifter] Error building reminder section: ' + err,
      {},
      err
    );
    return null;
  }
}

/**
 * Resolves the active Google Calendar identity (email address) for display in the Add-on sidebar.
 * Checks module memory / UserCache and Session user email before issuing any Calendar API RPC,
 * then uses the shared masked primary calendar metadata lookup before falling back to masked
 * Calendar.Calendars.get / Calendar.CalendarList.list calls.
 *
 * @return {string}
 */
function getActiveCalendarIdentity() {
  var helper = getReminderHelper();
  var cachedMeta =
    helper && typeof helper.getCachedPrimaryCalendarMetadata === 'function'
      ? helper.getCachedPrimaryCalendarMetadata()
      : null;

  if (cachedMeta && typeof cachedMeta.id === 'string' && cachedMeta.id.indexOf('@') !== -1) {
    return cachedMeta.id.trim();
  }

  try {
    if (typeof Session !== 'undefined' && Session) {
      var activeUser = typeof Session.getActiveUser === 'function' ? Session.getActiveUser() : null;
      var activeEmail =
        activeUser && typeof activeUser.getEmail === 'function' ? activeUser.getEmail() : '';
      if (activeEmail && String(activeEmail).indexOf('@') !== -1) {
        var trimmedActive = String(activeEmail).trim();
        if (helper && typeof helper.cachePrimaryCalendarMetadata === 'function') {
          helper.cachePrimaryCalendarMetadata({ id: trimmedActive, idChecked: true });
        }
        return trimmedActive;
      }
      var effectiveUser =
        typeof Session.getEffectiveUser === 'function' ? Session.getEffectiveUser() : null;
      var effectiveEmail =
        effectiveUser && typeof effectiveUser.getEmail === 'function'
          ? effectiveUser.getEmail()
          : '';
      if (effectiveEmail && String(effectiveEmail).indexOf('@') !== -1) {
        var trimmedEffective = String(effectiveEmail).trim();
        if (helper && typeof helper.cachePrimaryCalendarMetadata === 'function') {
          helper.cachePrimaryCalendarMetadata({ id: trimmedEffective, idChecked: true });
        }
        return trimmedEffective;
      }
    }
  } catch (_) {}

  var primaryMeta = getPrimaryCalendarMetadata({ requireId: true });
  if (primaryMeta && typeof primaryMeta.id === 'string' && primaryMeta.id.indexOf('@') !== -1) {
    return primaryMeta.id.trim();
  }
  if (primaryMeta && primaryMeta.idChecked === true) {
    return 'Primary Google Calendar';
  }

  try {
    if (
      typeof Calendar !== 'undefined' &&
      Calendar &&
      Calendar.Calendars &&
      typeof Calendar.Calendars.get === 'function'
    ) {
      var primaryCal = callCalendarApiWithRetry('Calendars.get', function () {
        return Calendar.Calendars.get('primary', { fields: 'id' });
      });
      if (primaryCal && typeof primaryCal.id === 'string' && primaryCal.id.indexOf('@') !== -1) {
        var trimmedCalId = primaryCal.id.trim();
        if (helper && typeof helper.cachePrimaryCalendarMetadata === 'function') {
          helper.cachePrimaryCalendarMetadata({ id: trimmedCalId, idChecked: true });
        }
        return trimmedCalId;
      }
    }
  } catch (_) {}

  try {
    if (
      typeof Calendar !== 'undefined' &&
      Calendar &&
      Calendar.CalendarList &&
      typeof Calendar.CalendarList.list === 'function'
    ) {
      var calList = callCalendarApiWithRetry('CalendarList.list', function () {
        return Calendar.CalendarList.list({
          maxResults: CALENDAR_LIST_MAX_RESULTS,
          fields: CALENDAR_LIST_FIELDS,
        });
      });
      var items = calList && Array.isArray(calList.items) ? calList.items : [];
      for (var i = 0; i < items.length; i++) {
        if (
          items[i] &&
          items[i].primary &&
          typeof items[i].id === 'string' &&
          items[i].id.indexOf('@') !== -1
        ) {
          var trimmedListId = items[i].id.trim();
          if (helper && typeof helper.cachePrimaryCalendarMetadata === 'function') {
            helper.cachePrimaryCalendarMetadata({ id: trimmedListId, idChecked: true });
          }
          return trimmedListId;
        }
      }
    }
  } catch (_) {}

  return 'Primary Google Calendar';
}

/**
 * Creates the Account & Authorization CardSection displaying the active calendar identity
 * and a button to trigger calendar reauthorization directly from the Add-on sidebar.
 *
 * @param {{ collapsible?: boolean, numUncollapsibleWidgets?: number }} [options]
 * @return {CardService.CardSection|null}
 */
function createAccountAuthorizationSection(options) {
  try {
    var opts = options && typeof options === 'object' ? options : {};
    var activeIdentity = getActiveCalendarIdentity();
    var accountSection = CardService.newCardSection().setHeader('🔐 Account & Authorization');

    accountSection.addWidget(
      CardService.newDecoratedText()
        .setTopLabel('Active Calendar Identity')
        .setText('<b>' + escapeCardHtml(activeIdentity) + '</b>')
        .setBottomLabel(
          'Calendar access active. Re-authorize below if permissions or sync stop working.'
        )
        .setWrapText(true)
    );

    var reauthBtn = CardService.newTextButton()
      .setText('Re-authorize Calendar Access')
      .setOnClickAction(CardService.newAction().setFunctionName('onForceReauthorization'));

    accountSection.addWidget(CardService.newButtonSet().addButton(reauthBtn));
    if (opts.collapsible) {
      var uncollapsibleCount =
        typeof opts.numUncollapsibleWidgets === 'number' ? opts.numUncollapsibleWidgets : 0;
      configureCollapsibleSection(accountSection, uncollapsibleCount);
    }
    return accountSection;
  } catch (err) {
    if (isAuthorizationError(err)) {
      throw err;
    }
    logAddOnWarn(
      'AddOn:createAccountAuthorizationSection',
      '[Auto-Gifter] Error building account authorization section: ' + err,
      {},
      err
    );
    return null;
  }
}

/**
 * CardService action handler wired to the "Re-authorize Calendar Access" button.
 * Invokes forceReauthorization() and refreshes the sidebar card.
 *
 * @param {Object} e
 * @return {CardService.ActionResponse}
 */
function onForceReauthorization(e) {
  try {
    clearPrimaryCalendarMetadataCache();
    forceReauthorization();
    var refreshedCard = onCalendarHomepage(e);
    var nav = CardService.newNavigation().updateCard(refreshedCard);
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText(
          'Calendar authorization refreshed. Complete the Google prompt if requested.'
        )
      )
      .setNavigation(nav)
      .build();
  } catch (err) {
    logAddOnError(
      'AddOn:onForceReauthorization',
      '[Auto-Gifter] Error in onForceReauthorization: ' + err,
      {},
      err
    );
    if (isAuthorizationError(err)) {
      var authCard = buildReauthorizationCard('Calendar Re-authorization');
      return CardService.newActionResponseBuilder()
        .setNavigation(CardService.newNavigation().updateCard(authCard))
        .build();
    }
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText(
          'Could not reset authorization. Visit myaccount.google.com/connections to re-authorize.'
        )
      )
      .build();
  }
}

/**
 * Creates a compliant affiliate & partner disclosure section for add-on cards.
 */
function createAffiliateDisclosureSection(coreArg, options) {
  try {
    var opts = options && typeof options === 'object' ? options : {};
    if (opts.isGlobalMode) {
      return null;
    }
    var core = coreArg || _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
    var disclosureText =
      core && typeof core.buildAffiliateDisclosure === 'function'
        ? core.buildAffiliateDisclosure({ variant: 'gas' })
        : 'When you order bouquets through our curated FloristOne links, we may receive an affiliate commission at no additional cost to you.';
    var disclosureHeading =
      (core && typeof core.AFFILIATE_DISCLOSURE_HEADING === 'string'
        ? core.AFFILIATE_DISCLOSURE_HEADING
        : '') || 'Yearly is free & affiliate-supported';
    var sec = CardService.newCardSection().setHeader('ℹ️ Partner & Affiliate Disclosure');
    sec.addWidget(
      CardService.newDecoratedText()
        .setText('<b>' + escapeCardHtml(disclosureHeading) + '</b>')
        .setBottomLabel(disclosureText)
        .setWrapText(true)
    );
    return sec;
  } catch (err) {
    logAddOnWarn(
      'AddOn:createAffiliateDisclosureSection',
      '[Auto-Gifter] Note building disclosure section: ' + err,
      {},
      err
    );
    return null;
  }
}

/**
 * Universal action callback to view system health diagnostics info in CardService.
 * Reads bounded recent health logs from PropertiesService.getUserProperties()
 * and logs any storage errors explicitly to Google Cloud Logging via console.error.
 *
 * @param {Object} _e
 * @return {CardService.UniversalActionResponse}
 */
function onViewHealthLogsCard(_e) {
  var card = CardService.newCardBuilder().setHeader(
    buildCardHeader('Yearly 📊', 'System Health & Diagnostic Logs')
  );

  var section = CardService.newCardSection().setHeader('Cloud Logging (Stackdriver)');

  section.addWidget(
    CardService.newDecoratedText()
      .setText(
        'Diagnostic logs are recorded in Google Cloud Logging and recent entries are cached in your Google user properties.'
      )
      .setBottomLabel(
        'Yearly operates in least-privilege zero-database mode without Google Sheets access.'
      )
      .setWrapText(true)
  );

  var recentLogs = [];
  try {
    var obs = getObservability();
    if (obs && typeof obs.getHealthLogs === 'function') {
      recentLogs = obs.getHealthLogs(10);
    } else if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      var raw = PropertiesService.getUserProperties().getProperty('AUTOGIFTER_HEALTH_LOGS');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          recentLogs = parsed.slice(-10).reverse();
        }
      }
    }
  } catch (err) {
    console.error(
      '[Auto-Gifter] Failed to read health logs from UserProperties: ' +
        (err && err.message ? err.message : String(err))
    );
  }

  if (recentLogs.length > 0) {
    for (var i = 0; i < recentLogs.length; i++) {
      var entry = recentLogs[i] || {};
      var sev = escapeCardHtml(entry.severity || 'INFO');
      var comp = escapeCardHtml(entry.component || 'System');
      var msg = escapeCardHtml(entry.message || '');
      var ts = escapeCardHtml(entry.timestamp || '');
      var metaParts = [];
      if (ts) metaParts.push(ts);
      if (entry.surface) metaParts.push(escapeCardHtml(entry.surface));
      if (entry.durationMs !== undefined && entry.durationMs !== null && entry.durationMs !== '') {
        metaParts.push(escapeCardHtml(entry.durationMs) + 'ms');
      }
      section.addWidget(
        CardService.newDecoratedText()
          .setTopLabel(sev + ' • ' + comp)
          .setText(msg)
          .setBottomLabel(metaParts.join(' • '))
          .setWrapText(true)
      );
    }
  } else {
    section.addWidget(
      CardService.newDecoratedText()
        .setText('No recent diagnostic entries recorded yet.')
        .setBottomLabel('Run a calendar sync or open an event to populate local health logs.')
        .setWrapText(true)
    );
  }

  var backHomeBtn = CardService.newTextButton()
    .setText('← Back to Home')
    .setOnClickAction(CardService.newAction().setFunctionName('onBackToHome'));
  section.addWidget(CardService.newButtonSet().addButton(backHomeBtn));

  card.addSection(section);
  return CardService.newUniversalActionResponseBuilder().displayAddOnCards([card.build()]).build();
}

/**
 * Action callback to save reminder & weekly sync settings from the sidebar.
 * Allows saving an empty reminder list ([]) to turn Yearly reminders off,
 * and installs or removes autoSyncWeeklyTrigger based on the opt-in switch.
 */
/**
 * Validates a 1-indexed (month, day) pair for Quick Add, permitting February 29.
 *
 * @param {number|string} month
 * @param {number|string} day
 * @return {{ok: boolean, month?: number, day?: number, error?: string}}
 */
function validateQuickAddDate(month, day) {
  var maxDays = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  var monthLabels = [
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
  ];
  var m = parseInt(String(month), 10);
  var d = parseInt(String(day), 10);
  if (isNaN(m) || m < 1 || m > 12) {
    return { ok: false, error: 'Please choose a valid month (1-12).' };
  }
  if (isNaN(d) || d < 1 || d > maxDays[m - 1]) {
    return { ok: false, error: monthLabels[m - 1] + ' has at most ' + maxDays[m - 1] + ' days.' };
  }
  return { ok: true, month: m, day: d };
}

/**
 * Validates an optional four-digit origin year (birth or start year) for Workspace Add-on Quick Add.
 * Blank values are valid and resolve to null; non-empty values must be a 4-digit integer in [1900, eventYear - 1].
 *
 * @param {string|number|null|undefined} rawYear
 * @param {number} eventYear
 * @return {{ok: boolean, originYear?: number|null, error?: string}}
 */
function validateQuickAddOriginYear(rawYear, eventYear) {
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
 * Builds a Google Calendar v3 all-day event payload for the Workspace Add-on Quick Add form.
 *
 * @param {Object} input
 * @param {Object|null} core
 * @param {number[]} reminderDays
 * @param {Object|null} reminderPrefs
 * @param {string} affiliateId
 * @param {Date} [referenceDate]
 * @return {{ok: boolean, resource?: Object, summary?: string, startDate?: string, error?: string}}
 */
function buildQuickAddEventResource(
  input,
  core,
  reminderDays,
  reminderPrefs,
  affiliateId,
  referenceDate
) {
  var data = input || {};
  var name = String(data.recipientName || '').trim();
  if (!name) {
    return { ok: false, error: 'Please enter a recipient name.' };
  }
  if (name.length > 120) {
    name = name.slice(0, 120).trim();
  }

  var dateCheck = validateQuickAddDate(data.month, data.day);
  if (!dateCheck.ok) {
    return { ok: false, error: dateCheck.error };
  }

  var m = dateCheck.month;
  var d = dateCheck.day;
  var ref =
    referenceDate instanceof Date
      ? referenceDate
      : getLocalWallClockDate(new Date(), resolveUserTimeZone());
  var refYear = ref.getFullYear();
  var refMonth = ref.getMonth() + 1;
  var refDay = ref.getDate();

  var isLeap = function (y) {
    return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  };
  var year = refYear;
  if (m === 2 && d === 29) {
    if (!isLeap(year) || refMonth > 2 || (refMonth === 2 && refDay > 29)) {
      year += 1;
      while (!isLeap(year)) {
        year += 1;
      }
    }
  } else if (m < refMonth || (m === refMonth && d < refDay)) {
    year += 1;
  }

  var startDate = formatDateYMD(year, m - 1, d);
  var nextUtc = new Date(Date.UTC(year, m - 1, d + 1));
  var endDate = formatDateYMD(
    nextUtc.getUTCFullYear(),
    nextUtc.getUTCMonth(),
    nextUtc.getUTCDate()
  );

  var rawOriginYear = data.originYear !== undefined ? data.originYear : data.year;
  var yearCheck = validateQuickAddOriginYear(rawOriginYear, year);
  if (!yearCheck.ok) {
    return { ok: false, error: yearCheck.error };
  }
  var originYear = yearCheck.originYear;

  var occasionRaw = String(data.occasion || 'birthday')
    .trim()
    .toLowerCase();
  var celebrationType =
    occasionRaw === 'anniversary'
      ? 'anniversary'
      : occasionRaw === 'other'
        ? 'celebration'
        : 'birthday';
  var occasionCategory =
    occasionRaw === 'anniversary'
      ? 'anniversary'
      : occasionRaw === 'other'
        ? 'everyday'
        : 'birthday';
  var suffix =
    occasionRaw === 'anniversary'
      ? 'Anniversary'
      : occasionRaw === 'other'
        ? 'Celebration'
        : 'Birthday';
  var emoji = occasionRaw === 'anniversary' ? '💐' : occasionRaw === 'other' ? '🎉' : '🎂';
  var possessive = /s$/i.test(name) ? name + "'" : name + "'s";
  var summary = possessive + ' ' + suffix + ' ' + emoji;

  var resolvedCore = core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : _core);
  var originNoteLine =
    originYear !== null ? (celebrationType === 'birthday' ? 'Born: ' : 'Since: ') + originYear : '';
  var milestoneMeta = null;
  if (
    originYear !== null &&
    resolvedCore &&
    typeof resolvedCore.extractMilestoneMetadata === 'function' &&
    (celebrationType === 'birthday' || celebrationType === 'anniversary')
  ) {
    milestoneMeta = resolvedCore.extractMilestoneMetadata(
      summary,
      originNoteLine,
      celebrationType,
      startDate
    );
  }

  var description = '';
  if (resolvedCore && typeof resolvedCore.buildEnrichedEventDescription === 'function') {
    var descOptions = {
      recipientName: name,
      celebrationType: celebrationType,
      occasionCategory: occasionCategory,
      existingNotes: originNoteLine,
      reminders: reminderDays,
      affiliateId: affiliateId,
      surface: 'gas_cal_desc',
      deliveryDate: startDate,
      deliveryZip:
        (typeof data.deliveryZip === 'string' && data.deliveryZip.trim()) ||
        resolveGasRecipientDeliveryZip(
          name,
          reminderPrefs && reminderPrefs.userPropsMap ? reminderPrefs.userPropsMap : undefined
        ),
    };
    if (milestoneMeta && milestoneMeta.milestoneNumber) {
      descOptions.milestoneNumber = milestoneMeta.milestoneNumber;
    }
    description = resolvedCore.buildEnrichedEventDescription(descOptions);
  } else if (originNoteLine) {
    description = originNoteLine;
  }

  var resource = {
    summary: summary,
    start: { date: startDate },
    end: { date: endDate },
  };
  if (description) {
    resource.description = description;
  }
  if (data.repeatYearly !== false) {
    resource.recurrence = ['RRULE:FREQ=YEARLY'];
  }
  var remindersPayload = buildPopupRemindersPayload(resource, reminderDays, reminderPrefs);
  if (remindersPayload) {
    resource.reminders = remindersPayload;
  }

  return {
    ok: true,
    resource: resource,
    summary: summary,
    startDate: startDate,
  };
}

/**
 * Builds the homepage Quick Add Celebration CardService section and Google Contacts sync tip.
 * Uses zero PropertiesService calls so homepage RPC budgets stay intact.
 *
 * @param {{ collapsible?: boolean, numUncollapsibleWidgets?: number }} [options]
 * @return {CardService.CardSection}
 */
function createQuickAddCelebrationSection(options) {
  var opts = options && typeof options === 'object' ? options : {};
  var now = getLocalWallClockDate(new Date(), resolveUserTimeZone());
  var currentMonth = now.getMonth() + 1;
  var currentDay = now.getDate();
  var monthNames = [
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
  ];

  var quickAddSection = CardService.newCardSection().setHeader('Quick Add Celebration');

  quickAddSection.addWidget(
    CardService.newTextInput()
      .setFieldName('quickAddName')
      .setTitle('Recipient Name')
      .setHint('e.g., Sarah Chen')
  );

  var dropdownType =
    typeof CardService !== 'undefined' &&
    CardService.SelectionInputType &&
    CardService.SelectionInputType.DROPDOWN;
  var checkboxType =
    typeof CardService !== 'undefined' &&
    CardService.SelectionInputType &&
    CardService.SelectionInputType.CHECK_BOX;

  var occasionInput = CardService.newSelectionInput().setFieldName('quickAddOccasion');
  if (dropdownType && typeof occasionInput.setType === 'function') {
    occasionInput.setType(dropdownType);
  }
  if (typeof occasionInput.setTitle === 'function') {
    occasionInput.setTitle('Occasion');
  }
  occasionInput.addItem('Birthday', 'birthday', true);
  occasionInput.addItem('Anniversary', 'anniversary', false);
  occasionInput.addItem('Other', 'other', false);
  quickAddSection.addWidget(occasionInput);

  var monthInput = CardService.newSelectionInput().setFieldName('quickAddMonth');
  if (dropdownType && typeof monthInput.setType === 'function') {
    monthInput.setType(dropdownType);
  }
  if (typeof monthInput.setTitle === 'function') {
    monthInput.setTitle('Month');
  }
  for (var m = 1; m <= 12; m++) {
    monthInput.addItem(monthNames[m - 1], String(m), m === currentMonth);
  }
  quickAddSection.addWidget(monthInput);

  var dayInput = CardService.newSelectionInput().setFieldName('quickAddDay');
  if (dropdownType && typeof dayInput.setType === 'function') {
    dayInput.setType(dropdownType);
  }
  if (typeof dayInput.setTitle === 'function') {
    dayInput.setTitle('Day');
  }
  for (var d = 1; d <= 31; d++) {
    dayInput.addItem(String(d), String(d), d === currentDay);
  }
  quickAddSection.addWidget(dayInput);

  quickAddSection.addWidget(
    CardService.newTextInput()
      .setFieldName('quickAddYear')
      .setTitle('Year (optional)')
      .setHint('e.g., 1990 (saved in calendar notes for turning-age badges)')
  );

  var repeatInput = CardService.newSelectionInput().setFieldName('quickAddRepeatYearly');
  if (checkboxType && typeof repeatInput.setType === 'function') {
    repeatInput.setType(checkboxType);
  }
  if (typeof repeatInput.setTitle === 'function') {
    repeatInput.setTitle('Recurrence');
  }
  repeatInput.addItem('Repeat yearly with reminders', 'true', true);
  quickAddSection.addWidget(repeatInput);

  var addBtn = CardService.newTextButton()
    .setText('➕ Add Celebration')
    .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
    .setOnClickAction(CardService.newAction().setFunctionName('onQuickAddCelebration'));

  var bulkImportBtn = CardService.newTextButton()
    .setText('Bulk Import (CSV / ICS)')
    .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
    .setOnClickAction(CardService.newAction().setFunctionName('onOpenBulkImport'));

  var contactsHelpBtn = CardService.newTextButton()
    .setText('Contacts Sync Help')
    .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
    .setOpenLink(
      CardService.newOpenLink()
        .setUrl('https://support.google.com/calendar/answer/13748346')
        .setOpenAs(CardService.OpenAs.FULL_SIZE)
    );

  quickAddSection.addWidget(CardService.newButtonSet().addButton(addBtn).addButton(bulkImportBtn));
  quickAddSection.addWidget(CardService.newButtonSet().addButton(contactsHelpBtn));

  quickAddSection.addWidget(
    CardService.newDecoratedText()
      .setText('<b>Google Contacts Birthdays</b>')
      .setBottomLabel(
        'Have birthdays in Google Contacts? Enable Contacts sync in Google Calendar settings.'
      )
      .setWrapText(true)
  );

  if (opts.collapsible) {
    var uncollapsibleCount =
      typeof opts.numUncollapsibleWidgets === 'number' ? opts.numUncollapsibleWidgets : 0;
    configureCollapsibleSection(quickAddSection, uncollapsibleCount);
  }

  return quickAddSection;
}

function readSingleFormInputValue(e, fieldName) {
  var formInputs = (e && e.formInputs) || (e && e.formInput) || {};
  var raw = formInputs[fieldName];
  if (raw === undefined && e && e.commonEventObject && e.commonEventObject.formInputs) {
    var ceoField = e.commonEventObject.formInputs[fieldName];
    if (ceoField && ceoField.stringInputs && Array.isArray(ceoField.stringInputs.value)) {
      raw = ceoField.stringInputs.value;
    }
  }
  if (Array.isArray(raw)) {
    return raw.length > 0 ? raw[0] : '';
  }
  return raw !== undefined && raw !== null ? String(raw) : '';
}

/**
 * Action handler for the homepage Quick Add Celebration form.
 * Inserts a new all-day recurring celebration event into the user's primary calendar via Calendar API v3.
 *
 * @param {Object} e
 * @return {CardService.ActionResponse}
 */
function onQuickAddCelebration(e) {
  try {
    var recipientName = readSingleFormInputValue(e, 'quickAddName').trim();
    var occasion = readSingleFormInputValue(e, 'quickAddOccasion') || 'birthday';
    var month = readSingleFormInputValue(e, 'quickAddMonth');
    var day = readSingleFormInputValue(e, 'quickAddDay');
    var originYear = readSingleFormInputValue(e, 'quickAddYear').trim();
    var repeatRaw = readSingleFormInputValue(e, 'quickAddRepeatYearly');
    var repeatYearly = repeatRaw === 'true' || repeatRaw === '1';

    var userProps = readUserPropertiesBulk();
    var reminderPrefs = userProps
      ? parseUserReminderPreferencesFromMap(userProps)
      : getUserReminderPreferences();
    var reminderDays =
      reminderPrefs && Array.isArray(reminderPrefs.reminders)
        ? reminderPrefs.reminders
        : getUserReminderSettings();
    var quickAddCore = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
    var quickAddScriptProps = readScriptPropertiesBulk();
    hydratePartnerCredentialsFromScriptProperties(quickAddCore, quickAddScriptProps);
    var affiliateId = getConfiguredFloristAffiliateId(quickAddCore, userProps, quickAddScriptProps);

    var built = buildQuickAddEventResource(
      {
        recipientName: recipientName,
        occasion: occasion,
        month: month,
        day: day,
        originYear: originYear,
        repeatYearly: repeatYearly,
      },
      null,
      reminderDays,
      reminderPrefs,
      affiliateId,
      getLocalWallClockDate(new Date(), resolveUserTimeZone())
    );

    if (!built.ok) {
      return CardService.newActionResponseBuilder()
        .setNotification(CardService.newNotification().setText(built.error))
        .build();
    }

    if (
      typeof Calendar === 'undefined' ||
      !Calendar.Events ||
      typeof Calendar.Events.insert !== 'function'
    ) {
      return CardService.newActionResponseBuilder()
        .setNotification(
          CardService.newNotification().setText('Google Calendar API is unavailable right now.')
        )
        .build();
    }

    callCalendarApiWithRetry('Events.insert', function () {
      return Calendar.Events.insert(built.resource, 'primary');
    });

    var refreshedCard = onCalendarHomepage(e);
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText(
          'Added "' + built.summary + '" (' + built.startDate + ') to your primary calendar.'
        )
      )
      .setNavigation(CardService.newNavigation().updateCard(refreshedCard))
      .build();
  } catch (err) {
    if (isAuthorizationError(err)) {
      var reauthCard = handleAuthorizationError('Quick Add Celebration');
      return buildUpdateCardActionResponse(reauthCard);
    }
    logAddOnError(
      'AddOn:onQuickAddCelebration',
      '[Auto-Gifter] Quick Add celebration error: ' + err,
      {},
      err
    );
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText(
          'Could not add celebration: ' + formatAddonErrorMessage(err)
        )
      )
      .build();
  }
}

function readMultiFormInputValues(e, fieldName) {
  var formInputs = (e && e.formInputs) || (e && e.formInput) || {};
  var raw = formInputs[fieldName];
  if (raw === undefined && e && e.commonEventObject && e.commonEventObject.formInputs) {
    var ceoField = e.commonEventObject.formInputs[fieldName];
    if (ceoField && ceoField.stringInputs && Array.isArray(ceoField.stringInputs.value)) {
      raw = ceoField.stringInputs.value;
    }
  }
  if (raw === undefined || raw === null) {
    return null;
  }
  var list = Array.isArray(raw) ? raw : [raw];
  return list
    .map(function (v) {
      return v !== undefined && v !== null ? String(v).trim() : '';
    })
    .filter(function (v) {
      return v.length > 0;
    });
}

function onSaveAddonSettings(e) {
  var params = Object.assign(
    {},
    (e && e.commonEventObject && e.commonEventObject.parameters) || {},
    (e && e.parameters) || {}
  );

  var rawSelectedCalIds = readMultiFormInputValues(e, 'selectedCalendarIds');
  var isCardServiceV2Submission = Boolean(
    e && e.commonEventObject && e.commonEventObject.formInputs && !e.formInputs
  );
  var hasCalendarPickerSubmission = rawSelectedCalIds !== null || isCardServiceV2Submission;
  if (hasCalendarPickerSubmission) {
    var calIdsToSave = Array.isArray(rawSelectedCalIds) ? rawSelectedCalIds : [];
    if (calIdsToSave.length === 0) {
      return CardService.newActionResponseBuilder()
        .setNotification(
          CardService.newNotification().setText(
            'Please select at least one calendar to scan before saving.'
          )
        )
        .build();
    }
    saveSelectedCalendarIds(calIdsToSave);
  }

  var rawSelected = readMultiFormInputValues(e, 'reminders') || [];
  var numList = rawSelected
    .map(function (s) {
      return parseInt(s, 10);
    })
    .filter(function (n) {
      return !isNaN(n) && n >= 0;
    });

  var rawAlertHour = readSingleFormInputValue(e, 'alertHour');
  var hasAlertHourField = rawAlertHour !== '';
  var alertHour = hasAlertHourField
    ? normalizeAlertHour(rawAlertHour)
    : getUserReminderPreferences(numList).alertHour;

  var rawChannel = readSingleFormInputValue(e, 'reminderChannel');
  var hasChannelField = rawChannel !== '';
  var reminderChannel = hasChannelField
    ? normalizeReminderChannel(rawChannel)
    : getUserReminderPreferences(numList).reminderChannel;

  var rawEnable = readMultiFormInputValues(e, 'enableReminders');
  var rawMuted = readMultiFormInputValues(e, 'remindersMuted');
  var explicitlyDisabled = false;
  if (rawMuted !== null && rawMuted.indexOf('true') !== -1) {
    explicitlyDisabled = true;
  } else if (rawEnable !== null) {
    explicitlyDisabled = rawEnable.indexOf('true') === -1;
  } else if (hasAlertHourField || hasChannelField) {
    // CardService omits unchecked SWITCH fields when submitting the full settings form
    explicitlyDisabled = true;
  }

  var remindersMuted = explicitlyDisabled || numList.length === 0;
  var finalReminders = remindersMuted ? [] : numList;
  var wasCappedForBoth = false;
  if (!remindersMuted && reminderChannel === 'both' && finalReminders.length > 2) {
    finalReminders = finalReminders.slice(0, 2);
    wasCappedForBoth = true;
  }

  saveUserReminderPreferences({
    reminders: finalReminders,
    remindersMuted: remindersMuted,
    alertHour: alertHour,
    reminderChannel: reminderChannel,
  });

  var rawSyncWindow = readSingleFormInputValue(e, 'syncWindowDays');
  if (rawSyncWindow !== '') {
    saveUserSyncWindowDays(rawSyncWindow);
  }

  var rawRegion = readSingleFormInputValue(e, 'recipientRegion');
  if (rawRegion !== '') {
    saveUserRecipientRegion(rawRegion);
  }

  var rawWeekly = readMultiFormInputValues(e, 'weeklyAutoSync');
  var weeklyEnabled = Array.isArray(rawWeekly) && rawWeekly.indexOf('true') !== -1;
  saveWeeklyAutoSyncEnabled(weeklyEnabled);

  var rawAutoEnrich = readMultiFormInputValues(e, 'autoEnrichOnSync');
  var autoEnrichEnabled = Array.isArray(rawAutoEnrich) && rawAutoEnrich.indexOf('true') !== -1;
  saveAutoEnrichOnSyncEnabled(autoEnrichEnabled);

  var triggerRemovalResult = null;
  if (weeklyEnabled) {
    ensureWeeklyTriggerInstalled();
  } else {
    triggerRemovalResult = removeWeeklyTrigger();
  }

  var notificationText;
  if (remindersMuted) {
    notificationText =
      '✓ Settings saved: Reminders turned off (muted). Existing enriched events update when you re-sync.';
  } else if (wasCappedForBoth) {
    notificationText =
      '✓ Settings saved: Google Calendar allows max 5 reminders per event; kept ' +
      finalReminders.join(', ') +
      ' days (' +
      formatAlertHourLabel(alertHour) +
      ', Both). Existing enriched events update when you re-sync.';
  } else {
    notificationText =
      '✓ Settings saved: ' +
      finalReminders.join(', ') +
      ' days before at ' +
      formatAlertHourLabel(alertHour) +
      ' (' +
      reminderChannel +
      '). Existing enriched events update when you re-sync.';
  }

  if (triggerRemovalResult && triggerRemovalResult.skippedDueToLock) {
    notificationText +=
      ' Weekly auto-sync is currently running; trigger removal was deferred and will retry automatically (or save settings again shortly).';
  }

  var responseBuilder = CardService.newActionResponseBuilder().setNotification(
    CardService.newNotification().setText(notificationText)
  );
  if (typeof responseBuilder.setStateChanged === 'function') {
    responseBuilder.setStateChanged(true);
  }

  if (
    typeof CardService !== 'undefined' &&
    typeof CardService.newNavigation === 'function' &&
    typeof responseBuilder.setNavigation === 'function'
  ) {
    try {
      var reminderSaveState = {
        wasCappedForBoth: wasCappedForBoth,
        remindersMuted: remindersMuted,
        reminders: finalReminders,
        reminderChannel: reminderChannel,
      };
      var refreshedCard = rebuildActiveCardAfterSettingsAction(e, params, {
        hydrateProfile: true,
        reminders: finalReminders,
        reminderSaveState: reminderSaveState,
        includeLocaleFallback: true,
      });

      if (refreshedCard) {
        var nav = CardService.newNavigation();
        if (nav && typeof nav.updateCard === 'function') {
          nav.updateCard(refreshedCard);
          responseBuilder.setNavigation(nav);
        }
      }
    } catch (rebuildErr) {
      logAddOnWarn(
        'AddOn:onSaveAddonSettings',
        '[Auto-Gifter] Note rebuilding card after saving settings: ' + rebuildErr,
        {},
        rebuildErr
      );
    }
  }

  return responseBuilder.build();
}

/**
 * Rebuilds the active celebration or homepage card after a settings or calendar-refresh action.
 *
 * @param {Object} e
 * @param {Object} params
 * @param {Object} [options]
 * @return {CardService.Card|null}
 */
function rebuildActiveCardAfterSettingsAction(e, params, options) {
  var safeParams = params || {};
  var opts = options || {};
  var sourceCard = safeParams.sourceCard ? String(safeParams.sourceCard) : '';
  var calendarId =
    (safeParams.calendarId ? String(safeParams.calendarId) : '') ||
    (e && e.calendar && e.calendar.calendarId ? String(e.calendar.calendarId) : '');
  var eventId =
    (safeParams.eventId ? String(safeParams.eventId) : '') ||
    (e && e.calendar && (e.calendar.id || e.calendar.eventId)
      ? String(e.calendar.id || e.calendar.eventId)
      : '');

  var refreshedCard = null;
  if (sourceCard === 'celebration' && eventId) {
    var targetCalId = calendarId || 'primary';
    var celebrationEvent = findCalendarEvent(targetCalId, eventId);
    var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
    if (celebrationEvent && core) {
      var freshScriptProps = readScriptPropertiesBulk();
      hydratePartnerCredentialsFromScriptProperties(core, freshScriptProps);
      var freshUserProps = readUserPropertiesBulk();
      var isManualOverride = safeParams.isManualOverride === 'true';
      var classification;
      if (isManualOverride) {
        var rawSummary = (celebrationEvent.summary || '').trim();
        var fallbackRecipient =
          rawSummary.replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\s]+/u, '').trim() || 'Friend';
        classification = resolveActionCelebrationClassification(
          safeParams,
          celebrationEvent,
          core,
          {
            trimSummary: true,
            fallbackRecipient: fallbackRecipient,
            useParamMilestones: false,
            isManualOverride: true,
            defaultConfidence: 1.0,
          }
        );
      } else {
        classification = core.classifyEvent(
          celebrationEvent.summary || '',
          celebrationEvent.description || '',
          getEventStartDateForPolicy(celebrationEvent, resolveUserTimeZone())
        );
      }
      if (classification && classification.isCelebration) {
        var resolvedCalId = celebrationEvent._calendarId || targetCalId;
        var resolvedEvtId = celebrationEvent.id || eventId;
        var userLocale =
          (e && e.commonEventObject && e.commonEventObject.userLocale) ||
          safeParams.userLocale ||
          (opts.includeLocaleFallback ? safeParams.locale : '') ||
          '';
        var initialGreetingOptions = null;
        if (opts.hydrateProfile) {
          var hydratedProfile = classification.recipientName
            ? getGasRecipientProfile(classification.recipientName, freshUserProps)
            : null;
          initialGreetingOptions = hydratedProfile
            ? {
                tone: hydratedProfile.tone,
                relationship: hydratedProfile.relationship,
                notes: hydratedProfile.notes,
              }
            : null;
        }
        var cardReminders =
          opts.reminders !== undefined
            ? opts.reminders
            : parseUserReminderPreferencesFromMap(freshUserProps).reminders;
        var cardOptions = {
          userProps: freshUserProps,
          scriptProps: freshScriptProps,
          expandReminderSettings: true,
        };
        if (opts.reminderSaveState !== undefined) {
          cardOptions.reminderSaveState = opts.reminderSaveState;
        }
        refreshedCard = buildCelebrationCard(
          celebrationEvent,
          classification,
          core,
          resolvedCalId,
          resolvedEvtId,
          userLocale,
          initialGreetingOptions,
          isAlreadyEnriched(celebrationEvent.description || ''),
          cardReminders,
          cardOptions
        );
      }
    }
  }

  if (!refreshedCard) {
    var homepageOptions = { expandReminderSettings: true };
    if (opts.reminderSaveState !== undefined) {
      homepageOptions.reminderSaveState = opts.reminderSaveState;
    }
    refreshedCard = onCalendarHomepage(e, homepageOptions);
  }

  return refreshedCard;
}

/**
 * Refreshes the accessible calendar list from Google Calendar API, caches it in
 * UserCache and UserProperties, and re-renders the active card with settings expanded.
 *
 * @param {Object} e
 * @return {CardService.ActionResponse}
 */
function onRefreshCalendarList(e) {
  try {
    var entries = listAllCalendarListEntries();
    var normalized = normalizeAccessibleCalendars(entries);
    if (normalized.length > 0) {
      writeCachedAccessibleCalendars(normalized, true);
    }

    var params = Object.assign(
      {},
      (e && e.commonEventObject && e.commonEventObject.parameters) || {},
      (e && e.parameters) || {}
    );
    var refreshedCard = rebuildActiveCardAfterSettingsAction(e, params, {
      hydrateProfile: false,
      includeLocaleFallback: false,
    });

    var count = normalized.length;
    var msg =
      count > 0
        ? 'Loaded ' + count + ' accessible calendar' + (count === 1 ? '' : 's') + '.'
        : 'Could not load additional calendars right now.';
    var builder = CardService.newActionResponseBuilder().setNotification(
      CardService.newNotification().setText(msg)
    );
    if (refreshedCard && typeof CardService.newNavigation === 'function') {
      builder.setNavigation(CardService.newNavigation().updateCard(refreshedCard));
    }
    return builder.build();
  } catch (err) {
    if (isAuthorizationError(err)) {
      return buildUpdateCardActionResponse(handleAuthorizationError('Refresh Calendars'));
    }
    logAddOnError(
      'AddOn:onRefreshCalendarList',
      '[Auto-Gifter] Error refreshing calendar list: ' + err,
      {},
      err
    );
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText(
          'Could not refresh calendars: ' + formatAddonErrorMessage(err)
        )
      )
      .build();
  }
}

// ==========================================
// Bulk CSV / ICS Celebration Importer
// ==========================================

var GAS_IMPORT_MONTH_SHORT = [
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
];
var GAS_IMPORT_MONTH_LOOKUP = {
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
};
var BULK_IMPORT_FORMAT_HELP =
  'Expected CSV columns: Name, Date, optional Occasion (e.g., "Sarah Chen, 05-14, Birthday"), Google Contacts CSV, valid ICS text containing BEGIN:VEVENT with SUMMARY and DTSTART, or vCard (.vcf) text containing BEGIN:VCARD with FN and BDAY.';

function parseGasImportMonthToken(token) {
  if (token === null || token === undefined) return null;
  var trimmed = String(token).trim();
  if (!trimmed) return null;
  if (/^\d{1,2}$/.test(trimmed)) {
    var n = parseInt(trimmed, 10);
    return n >= 1 && n <= 12 ? n : null;
  }
  var clean = trimmed.toLowerCase().replace(/\.$/, '');
  return GAS_IMPORT_MONTH_LOOKUP[clean] || null;
}

function parseGasImportFlexibleDate(dateStr) {
  if (!dateStr) return null;
  var raw = String(dateStr).trim();
  if (!raw) return null;

  var isoMatch = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    return { month: parseInt(isoMatch[2], 10), day: parseInt(isoMatch[3], 10) };
  }

  var compactMatch = raw.match(/^(\d{4})(\d{2})(\d{2})(?:T|$)/);
  if (compactMatch) {
    return { month: parseInt(compactMatch[2], 10), day: parseInt(compactMatch[3], 10) };
  }

  var yearlessMatch = raw.match(/^--(\d{2})-?(\d{2})(?:T|$)/);
  if (yearlessMatch) {
    return { month: parseInt(yearlessMatch[1], 10), day: parseInt(yearlessMatch[2], 10) };
  }

  var slashMatch = raw.match(/^(\d{1,2})[-/](\d{1,2})(?:[-/]\d{2,4})?$/);
  if (slashMatch) {
    return { month: parseInt(slashMatch[1], 10), day: parseInt(slashMatch[2], 10) };
  }

  var monthFirstMatch = raw.match(
    /^([A-Za-z]{3,9}\.?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*\d{2,4})?$/
  );
  if (monthFirstMatch) {
    var m1 = parseGasImportMonthToken(monthFirstMatch[1]);
    if (m1) {
      return { month: m1, day: parseInt(monthFirstMatch[2], 10) };
    }
  }

  var dayFirstMatch = raw.match(
    /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9}\.?)(?:\s*,?\s*\d{2,4})?$/
  );
  if (dayFirstMatch) {
    var m2 = parseGasImportMonthToken(dayFirstMatch[2]);
    if (m2) {
      return { month: m2, day: parseInt(dayFirstMatch[1], 10) };
    }
  }

  return null;
}

function normalizeGasImportOccasion(rawValue, fallbackText) {
  var combined = (String(rawValue || '') + ' ' + String(fallbackText || '')).toLowerCase();
  var rawLower = String(rawValue || '')
    .trim()
    .toLowerCase();
  if (rawLower === 'anniversary' || /\banniv(?:ersary)?\b/.test(combined)) {
    return 'anniversary';
  }
  if (rawLower === 'birthday' || /\bbirthday\b|\bbday\b|\bb-day\b/.test(combined)) {
    return 'birthday';
  }
  if (rawLower === 'other' || rawLower === 'milestone' || rawLower === 'celebration') {
    return 'other';
  }
  return 'birthday';
}

function cleanGasImportRecipientName(summary) {
  var text = String(summary || '').trim();
  if (!text) return '';
  text = text.replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\s]+/gu, '');
  text = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\s]+$/gu, '');
  text = text.replace(/'s\s+(birthday|anniversary|celebration)$/i, '');
  text = text.replace(/s'\s+(birthday|anniversary|celebration)$/i, 's');
  text = text.replace(/\s+(birthday|anniversary|celebration)$/i, '');
  text = text.replace(/^(birthday|anniversary)\s*[:-]\s*/i, '');
  return text.trim();
}

function buildGasImportDuplicateKey(name, month, day) {
  var norm = String(name || '')
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/\b(birthday|anniversary|celebration)\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!norm || !month || !day) return '';
  return norm + '|' + Number(month) + '|' + Number(day);
}

function buildGasExistingEventsDuplicateSet(existingEvents) {
  var set = {};
  if (!Array.isArray(existingEvents)) return set;
  for (var i = 0; i < existingEvents.length; i++) {
    var ev = existingEvents[i];
    if (!ev) continue;
    var dateStr = (ev.start && (ev.start.date || ev.start.dateTime)) || ev.date || '';
    var parsed = parseGasImportFlexibleDate(dateStr);
    if (!parsed) continue;
    var summary = ev.summary || ev.rawTitle || ev.recipientName || '';
    var cleaned = cleanGasImportRecipientName(summary);
    var k1 = buildGasImportDuplicateKey(cleaned || summary, parsed.month, parsed.day);
    if (k1) set[k1] = true;
    var k2 = buildGasImportDuplicateKey(summary, parsed.month, parsed.day);
    if (k2) set[k2] = true;
  }
  return set;
}

function parseGasCsvRows(csvText) {
  var text = String(csvText || '').replace(/^\uFEFF/, '');
  var rows = [];
  var row = [];
  var field = '';
  var inQuotes = false;

  for (var i = 0; i < text.length; i++) {
    var ch = text[i];
    var next = i + 1 < text.length ? text[i + 1] : '';
    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }
  return rows.filter(function (r) {
    return r.some(function (cell) {
      return cell !== '';
    });
  });
}

function detectGasCsvColumnMap(firstRow) {
  var map = {
    name: -1,
    firstName: -1,
    middleName: -1,
    lastName: -1,
    occasion: -1,
    date: -1,
    month: -1,
    day: -1,
    repeat: -1,
    events: [],
  };
  var matched = 0;
  var eventMap = {};
  for (var i = 0; i < firstRow.length; i++) {
    var h = String(firstRow[i] || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    var eventMatch = h.match(/^event\s+(\d+)\s+(value|label|type)$/);
    if (eventMatch) {
      var evNum = eventMatch[1];
      var evPart = eventMatch[2];
      if (!eventMap[evNum]) {
        eventMap[evNum] = { num: parseInt(evNum, 10), label: -1, value: -1 };
      }
      if (evPart === 'value' && eventMap[evNum].value === -1) {
        eventMap[evNum].value = i;
        matched += 1;
      } else if ((evPart === 'label' || evPart === 'type') && eventMap[evNum].label === -1) {
        eventMap[evNum].label = i;
        matched += 1;
      }
    } else if (
      map.name === -1 &&
      (h === 'name' ||
        h === 'recipient' ||
        h === 'recipient name' ||
        h === 'person' ||
        h === 'full name' ||
        h === 'title' ||
        h === 'summary')
    ) {
      map.name = i;
      matched += 1;
    } else if (map.firstName === -1 && (h === 'first name' || h === 'given name')) {
      map.firstName = i;
      matched += 1;
    } else if (map.middleName === -1 && (h === 'middle name' || h === 'additional name')) {
      map.middleName = i;
      matched += 1;
    } else if (map.lastName === -1 && (h === 'last name' || h === 'family name')) {
      map.lastName = i;
      matched += 1;
    } else if (
      map.occasion === -1 &&
      (h === 'occasion' || h === 'type' || h === 'event' || h === 'event type' || h === 'category')
    ) {
      map.occasion = i;
      matched += 1;
    } else if (
      map.date === -1 &&
      (h === 'date' ||
        h === 'birthday' ||
        h === 'dob' ||
        h === 'celebration date' ||
        h === 'start date')
    ) {
      map.date = i;
      matched += 1;
    } else if (map.month === -1 && (h === 'month' || h === 'birth month')) {
      map.month = i;
      matched += 1;
    } else if (map.day === -1 && (h === 'day' || h === 'birth day')) {
      map.day = i;
      matched += 1;
    } else if (map.repeat === -1 && (h === 'repeat' || h === 'repeat yearly' || h === 'yearly')) {
      map.repeat = i;
      matched += 1;
    }
  }
  var evKeys = Object.keys(eventMap);
  for (var ek = 0; ek < evKeys.length; ek++) {
    var evEntry = eventMap[evKeys[ek]];
    if (evEntry.value >= 0) {
      map.events.push(evEntry);
    }
  }
  map.events.sort(function (a, b) {
    return a.num - b.num;
  });
  return {
    hasHeader: matched >= 2 || (matched === 1 && (firstRow.length <= 2 || firstRow.length >= 5)),
    map: map,
  };
}

function unescapeGasVcardText(value) {
  return String(value || '')
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function parseGasVcardStructuredName(nValue) {
  var raw = String(nValue || '');
  var parts = [];
  var current = '';
  for (var i = 0; i < raw.length; i++) {
    if (raw[i] === '\\' && i + 1 < raw.length) {
      current += raw[i] + raw[i + 1];
      i += 1;
    } else if (raw[i] === ';') {
      parts.push(unescapeGasVcardText(current));
      current = '';
    } else {
      current += raw[i];
    }
  }
  parts.push(unescapeGasVcardText(current));

  var family = parts[0] || '';
  var given = parts[1] || '';
  var additional = parts[2] || '';
  var ordered = [];
  if (given) ordered.push(given);
  if (additional) ordered.push(additional);
  if (family) ordered.push(family);
  return ordered.join(' ').trim();
}

function finalizeGasImportRows(rawRows, existingEvents, format, skippedNoDateCount) {
  var existingSet = buildGasExistingEventsDuplicateSet(existingEvents);
  var seenInInput = {};
  var rows = [];
  var readyCount = 0;
  var duplicateCount = 0;
  var invalidCount = 0;
  var skippedNoDate =
    typeof skippedNoDateCount === 'number' && skippedNoDateCount > 0 ? skippedNoDateCount : 0;

  for (var i = 0; i < rawRows.length; i++) {
    var item = rawRows[i];
    var name = String(item.recipientName || '').trim();
    var occasion = normalizeGasImportOccasion(item.occasion, item.rawSummary || '');
    var repeatYearly = item.repeatYearly !== false;
    var dateCheck = validateQuickAddDate(item.month, item.day);
    var error = null;

    if (!name) {
      error = 'Missing recipient name';
    } else if (!dateCheck.ok) {
      error = dateCheck.error;
    }

    var isValid = !error;
    var isDuplicate = false;
    var duplicateReason = null;

    if (isValid) {
      var dupKey = buildGasImportDuplicateKey(name, dateCheck.month, dateCheck.day);
      if (dupKey && existingSet[dupKey]) {
        isDuplicate = true;
        duplicateReason = 'Already in target calendar';
      } else if (dupKey && seenInInput[dupKey]) {
        isDuplicate = true;
        duplicateReason = 'Duplicate in pasted input';
      } else if (dupKey) {
        seenInInput[dupKey] = true;
      }
    }

    if (!isValid) {
      invalidCount += 1;
    } else if (isDuplicate) {
      duplicateCount += 1;
    } else {
      readyCount += 1;
    }

    rows.push({
      index: i,
      rowNumber: item.rowNumber || i + 1,
      recipientName: name,
      occasion: occasion,
      month: isValid ? dateCheck.month : item.month || null,
      day: isValid ? dateCheck.day : item.day || null,
      dateLabel: isValid
        ? GAS_IMPORT_MONTH_SHORT[dateCheck.month - 1] + ' ' + dateCheck.day
        : item.rawDate || 'Invalid date',
      repeatYearly: repeatYearly,
      valid: isValid,
      isDuplicate: isDuplicate,
      duplicateReason: duplicateReason,
      error: error,
    });
  }

  return {
    ok: true,
    format: format,
    rows: rows,
    readyCount: readyCount,
    duplicateCount: duplicateCount,
    invalidCount: invalidCount,
    skippedNoDateCount: skippedNoDate,
  };
}

/**
 * Parses pasted CSV, Google Contacts CSV, ICS, or vCard (.vcf) celebration text
 * and deduplicates against existing target calendar events.
 *
 * @param {string} rawText
 * @param {Array<Object>} [existingEvents]
 * @return {Object}
 */
function parseGasBulkImportText(rawText, existingEvents) {
  var text = String(rawText || '').trim();
  if (!text) {
    return {
      ok: false,
      error:
        'Please paste CSV, Google Contacts CSV, ICS, or vCard (.vcf) celebration text before previewing. ' +
        BULK_IMPORT_FORMAT_HELP,
    };
  }

  var isVcard = /BEGIN:VCARD/i.test(text);
  if (isVcard) {
    var unfoldedVcard = text
      .replace(/^\uFEFF/, '')
      .replace(/\r\n[ \t]/g, '')
      .replace(/\n[ \t]/g, '');
    var vcardLines = unfoldedVcard.split(/\r?\n/);
    var vcardRows = [];
    var vcardSkippedNoDate = 0;
    var inCard = false;
    var currentCard = null;
    var cardIdx = 0;

    for (var vi = 0; vi < vcardLines.length; vi++) {
      var vline = vcardLines[vi].trim();
      if (!vline) continue;
      var vUpper = vline.toUpperCase();
      if (vUpper === 'BEGIN:VCARD') {
        inCard = true;
        cardIdx += 1;
        currentCard = { rowNumber: cardIdx, fn: '', n: '', dates: [] };
        continue;
      }
      if (vUpper === 'END:VCARD') {
        if (inCard && currentCard) {
          var contactName = currentCard.fn || currentCard.n || '';
          if (currentCard.dates.length === 0) {
            if (contactName) {
              vcardSkippedNoDate += 1;
            }
          } else {
            for (var vdi = 0; vdi < currentCard.dates.length; vdi++) {
              var vDateEntry = currentCard.dates[vdi];
              var parsedVDate = parseGasImportFlexibleDate(vDateEntry.rawDate);
              vcardRows.push({
                rowNumber: currentCard.rowNumber,
                recipientName: contactName,
                rawSummary: contactName,
                occasion: vDateEntry.occasion,
                month: parsedVDate ? parsedVDate.month : null,
                day: parsedVDate ? parsedVDate.day : null,
                rawDate: vDateEntry.rawDate,
                repeatYearly: true,
              });
            }
          }
        }
        inCard = false;
        currentCard = null;
        continue;
      }
      if (!inCard || !currentCard) continue;
      var vColonIdx = vline.indexOf(':');
      if (vColonIdx === -1) continue;
      var vKeyAndParams = vline.slice(0, vColonIdx);
      var vRawKey = vKeyAndParams.split(';')[0].trim().toUpperCase();
      var vDotIdx = vRawKey.lastIndexOf('.');
      var vPropKey = vDotIdx !== -1 ? vRawKey.slice(vDotIdx + 1) : vRawKey;
      var vPropVal = vline.slice(vColonIdx + 1).trim();

      if (vPropKey === 'FN' && vPropVal) {
        currentCard.fn = unescapeGasVcardText(vPropVal);
      } else if (vPropKey === 'N' && vPropVal) {
        currentCard.n = parseGasVcardStructuredName(vPropVal);
      } else if (vPropKey === 'BDAY' && vPropVal) {
        currentCard.dates.push({ occasion: 'birthday', rawDate: vPropVal });
      } else if ((vPropKey === 'ANNIVERSARY' || vPropKey === 'X-ANNIVERSARY') && vPropVal) {
        currentCard.dates.push({ occasion: 'anniversary', rawDate: vPropVal });
      }
    }

    if (vcardRows.length === 0 && vcardSkippedNoDate === 0) {
      return {
        ok: false,
        error: 'No VCARD entries found in pasted vCard text. ' + BULK_IMPORT_FORMAT_HELP,
      };
    }
    return finalizeGasImportRows(vcardRows, existingEvents, 'vcard', vcardSkippedNoDate);
  }

  var isIcs = /BEGIN:VCALENDAR/i.test(text) || /BEGIN:VEVENT/i.test(text);
  if (isIcs) {
    var unfolded = text
      .replace(/^\uFEFF/, '')
      .replace(/\r\n[ \t]/g, '')
      .replace(/\n[ \t]/g, '');
    var lines = unfolded.split(/\r?\n/);
    var icsRows = [];
    var inEvent = false;
    var current = null;
    var eventIdx = 0;

    for (var li = 0; li < lines.length; li++) {
      var line = lines[li].trim();
      if (!line) continue;
      if (line.toUpperCase() === 'BEGIN:VEVENT') {
        inEvent = true;
        eventIdx += 1;
        current = { rowNumber: eventIdx, summary: '', dtstart: '', rrule: '', categories: '' };
        continue;
      }
      if (line.toUpperCase() === 'END:VEVENT') {
        if (inEvent && current) {
          var parsedDt = parseGasImportFlexibleDate(current.dtstart);
          var cleanedIcsName = cleanGasImportRecipientName(current.summary);
          var isYearly = current.rrule ? /FREQ=YEARLY/i.test(current.rrule) : true;
          icsRows.push({
            rowNumber: current.rowNumber,
            recipientName: cleanedIcsName || current.summary,
            rawSummary: current.summary,
            occasion: current.categories || '',
            month: parsedDt ? parsedDt.month : null,
            day: parsedDt ? parsedDt.day : null,
            rawDate: current.dtstart,
            repeatYearly: isYearly,
          });
        }
        inEvent = false;
        current = null;
        continue;
      }
      if (!inEvent || !current) continue;
      var colonIdx = line.indexOf(':');
      if (colonIdx === -1) continue;
      var propKey = line.slice(0, colonIdx).split(';')[0].toUpperCase();
      var propVal = line.slice(colonIdx + 1).trim();
      if (propKey === 'SUMMARY') {
        current.summary = propVal
          .replace(/\\,/g, ',')
          .replace(/\\;/g, ';')
          .replace(/\\n/gi, ' ')
          .replace(/\\\\/g, '\\');
      } else if (propKey === 'DTSTART') {
        current.dtstart = propVal;
      } else if (propKey === 'RRULE') {
        current.rrule = propVal;
      } else if (propKey === 'CATEGORIES') {
        current.categories = propVal;
      }
    }

    if (icsRows.length === 0) {
      return {
        ok: false,
        error: 'No VEVENT entries found in pasted ICS text. ' + BULK_IMPORT_FORMAT_HELP,
      };
    }
    return finalizeGasImportRows(icsRows, existingEvents, 'ics');
  }

  var matrix = parseGasCsvRows(text);
  if (matrix.length === 0) {
    return {
      ok: false,
      error: 'No CSV rows found. ' + BULK_IMPORT_FORMAT_HELP,
    };
  }

  var detected = detectGasCsvColumnMap(matrix[0]);
  var startIdx = detected.hasHeader ? 1 : 0;
  var map = detected.map;
  var hasSplitNameCols = map.firstName >= 0 || map.middleName >= 0 || map.lastName >= 0;
  var csvRows = [];
  var csvSkippedNoDate = 0;

  for (var r = startIdx; r < matrix.length; r++) {
    var cells = matrix[r];
    var name = '';
    var occasion = '';
    var month = null;
    var day = null;
    var rawDate = '';
    var repeatYearly = true;

    if (detected.hasHeader) {
      var splitNameParts = [];
      if (map.firstName >= 0 && String(cells[map.firstName] || '').trim()) {
        splitNameParts.push(String(cells[map.firstName]).trim());
      }
      if (map.middleName >= 0 && String(cells[map.middleName] || '').trim()) {
        splitNameParts.push(String(cells[map.middleName]).trim());
      }
      if (map.lastName >= 0 && String(cells[map.lastName] || '').trim()) {
        splitNameParts.push(String(cells[map.lastName]).trim());
      }
      var combinedSplitName = splitNameParts.join(' ');
      if (map.name >= 0 && String(cells[map.name] || '').trim()) {
        name = cells[map.name];
      } else if (combinedSplitName) {
        name = combinedSplitName;
      } else if (map.name === -1 && !hasSplitNameCols) {
        name = cells[0] || '';
      }

      occasion = map.occasion >= 0 ? cells[map.occasion] || '' : '';
      if (map.repeat >= 0 && cells[map.repeat] !== undefined) {
        var repLower = String(cells[map.repeat] || '')
          .trim()
          .toLowerCase();
        if (repLower === 'false' || repLower === '0' || repLower === 'no' || repLower === 'n') {
          repeatYearly = false;
        }
      }

      var hasPrimaryDate = false;
      if (map.month >= 0 && map.day >= 0) {
        var mVal = cells[map.month] || '';
        var dVal = cells[map.day] || '';
        rawDate = (mVal + ' ' + dVal).trim();
        if (rawDate) {
          hasPrimaryDate = true;
          month = parseGasImportMonthToken(mVal);
          day = /^\d{1,2}$/.test(String(dVal).trim()) ? parseInt(dVal, 10) : NaN;
        }
      } else if (map.date >= 0) {
        rawDate = String(cells[map.date] || '').trim();
        if (rawDate) {
          hasPrimaryDate = true;
          var parsedD = parseGasImportFlexibleDate(rawDate);
          if (parsedD) {
            month = parsedD.month;
            day = parsedD.day;
          }
        }
      }

      var contactEvents = [];
      if (Array.isArray(map.events) && map.events.length > 0) {
        for (var evi = 0; evi < map.events.length; evi++) {
          var evCol = map.events[evi];
          var evRawDate = String(cells[evCol.value] || '').trim();
          if (!evRawDate) continue;
          var evLabel = evCol.label >= 0 ? String(cells[evCol.label] || '').trim() : '';
          var parsedEv = parseGasImportFlexibleDate(evRawDate);
          contactEvents.push({
            occasion: evLabel || 'other',
            rawDate: evRawDate,
            month: parsedEv ? parsedEv.month : null,
            day: parsedEv ? parsedEv.day : null,
          });
        }
      }

      var cleanedHeaderName = cleanGasImportRecipientName(name) || String(name || '').trim();

      if (!hasPrimaryDate && contactEvents.length === 0) {
        if (cleanedHeaderName) {
          csvSkippedNoDate += 1;
        }
        continue;
      }

      if (hasPrimaryDate) {
        csvRows.push({
          rowNumber: r + 1,
          recipientName: cleanedHeaderName,
          rawSummary: name,
          occasion: occasion,
          month: month,
          day: day,
          rawDate: rawDate,
          repeatYearly: repeatYearly,
        });
      }

      for (var ce = 0; ce < contactEvents.length; ce++) {
        csvRows.push({
          rowNumber: r + 1,
          recipientName: cleanedHeaderName,
          rawSummary: name,
          occasion: contactEvents[ce].occasion,
          month: contactEvents[ce].month,
          day: contactEvents[ce].day,
          rawDate: contactEvents[ce].rawDate,
          repeatYearly: repeatYearly,
        });
      }
      continue;
    } else {
      name = cells[0] || '';
      if (cells.length >= 3) {
        var parsedCol1Date = parseGasImportFlexibleDate(cells[1]);
        var maybeMonth = parseGasImportMonthToken(cells[1]);
        if (parsedCol1Date) {
          rawDate = cells[1] || '';
          month = parsedCol1Date.month;
          day = parsedCol1Date.day;
          occasion = cells[2] || '';
        } else if (maybeMonth !== null && /^\d{1,2}$/.test(String(cells[2] || '').trim())) {
          month = maybeMonth;
          day = parseInt(cells[2], 10);
          rawDate = (cells[1] + ' ' + cells[2]).trim();
        } else {
          occasion = cells[1] || '';
          rawDate = cells[2] || '';
          var parsedCol2Date = parseGasImportFlexibleDate(rawDate);
          if (parsedCol2Date) {
            month = parsedCol2Date.month;
            day = parsedCol2Date.day;
          }
        }
      } else if (cells.length === 2) {
        rawDate = cells[1] || '';
        var parsed2 = parseGasImportFlexibleDate(rawDate);
        if (parsed2) {
          month = parsed2.month;
          day = parsed2.day;
        }
      }
    }

    csvRows.push({
      rowNumber: r + 1,
      recipientName: cleanGasImportRecipientName(name) || String(name || '').trim(),
      rawSummary: name,
      occasion: occasion,
      month: month,
      day: day,
      rawDate: rawDate,
      repeatYearly: repeatYearly,
    });
  }

  if (csvRows.length === 0 && csvSkippedNoDate === 0) {
    return {
      ok: false,
      error: 'No data rows found after CSV header. ' + BULK_IMPORT_FORMAT_HELP,
    };
  }

  return finalizeGasImportRows(csvRows, existingEvents, 'csv', csvSkippedNoDate);
}

/**
 * Returns writable calendars (owner or writer, non-hidden, non-deleted) for Bulk Import.
 *
 * @return {Array<Object>}
 */
function getWritableCalendarsForImport() {
  var all = normalizeAccessibleCalendars(listAllCalendarListEntries());
  var writable = all.filter(function (c) {
    return c.accessRole === 'owner' || c.accessRole === 'writer';
  });
  if (writable.length === 0 && all.length === 0) {
    return [
      {
        id: 'primary',
        summary: 'Primary Calendar',
        primary: true,
        accessRole: 'owner',
        isReadOnly: false,
        selected: true,
      },
    ];
  }
  return writable;
}

/**
 * Finds a writable calendar by ID (case-insensitive) and rejects read-only calendars.
 *
 * @param {string} calendarId
 * @return {{ ok: boolean, calendar?: Object, error?: string }}
 */
function validateWritableImportTargetCalendar(calendarId) {
  var targetId = String(calendarId || '').trim();
  if (!targetId) {
    return { ok: false, error: 'Please select a writable target calendar.' };
  }
  var all = normalizeAccessibleCalendars(listAllCalendarListEntries());
  if (all.length === 0) {
    if (targetId.toLowerCase() === 'primary') {
      return {
        ok: true,
        calendar: {
          id: 'primary',
          summary: 'Primary Calendar',
          primary: true,
          accessRole: 'owner',
          isReadOnly: false,
        },
      };
    }
    return { ok: false, error: 'Could not verify target calendar permissions.' };
  }

  var targetLower = targetId.toLowerCase();
  for (var i = 0; i < all.length; i++) {
    var cal = all[i];
    if (
      String(cal.id).toLowerCase() === targetLower ||
      (targetLower === 'primary' && cal.primary)
    ) {
      if (cal.accessRole === 'owner' || cal.accessRole === 'writer') {
        return { ok: true, calendar: cal };
      }
      return {
        ok: false,
        error:
          '"' +
          cal.summary +
          '" is read-only (' +
          cal.accessRole +
          '). Please choose a calendar where you have Owner or Writer access.',
      };
    }
  }
  return {
    ok: false,
    error: 'Selected calendar was not found or is not writable. Please choose another calendar.',
  };
}

/**
 * Builds the CardService Bulk Import (CSV / ICS) paste card.
 *
 * @param {Object} [options]
 * @return {CardService.Card}
 */
function buildBulkImportCard(options) {
  var opts = options && typeof options === 'object' ? options : {};
  var writableCalendars = Array.isArray(opts.writableCalendars)
    ? opts.writableCalendars.filter(function (c) {
        return c && (c.accessRole === 'owner' || c.accessRole === 'writer');
      })
    : getWritableCalendarsForImport();

  var selectedCalId = opts.selectedCalendarId ? String(opts.selectedCalendarId) : '';
  if (!selectedCalId && writableCalendars.length > 0) {
    var primaryCal = writableCalendars.find(function (c) {
      return c.primary;
    });
    selectedCalId = primaryCal ? primaryCal.id : writableCalendars[0].id;
  }

  var card = CardService.newCardBuilder().setHeader(
    buildCardHeader('Bulk Import (CSV / ICS / vCard)', 'Import celebrations into Google Calendar')
  );
  var section = CardService.newCardSection().setHeader('Bulk Import (CSV / ICS / vCard)');

  if (opts.noticeMessage) {
    section.addWidget(
      CardService.newDecoratedText()
        .setTopLabel(escapeCardHtml(opts.noticeTitle || 'Preview Expired'))
        .setText('<b>' + escapeCardHtml(opts.noticeMessage) + '</b>')
        .setWrapText(true)
    );
  }

  if (opts.errorMessage) {
    section.addWidget(
      CardService.newDecoratedText()
        .setTopLabel('Import Error')
        .setText('<b>' + escapeCardHtml(opts.errorMessage) + '</b>')
        .setWrapText(true)
    );
  }

  if (writableCalendars.length === 0) {
    section.addWidget(
      CardService.newTextParagraph().setText(
        'No writable calendars (Owner or Writer) are available for bulk import.'
      )
    );
    section.addWidget(
      CardService.newButtonSet().addButton(
        CardService.newTextButton()
          .setText('Back to Home')
          .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
          .setOnClickAction(CardService.newAction().setFunctionName('onBackToHome'))
      )
    );
    card.addSection(section);
    return card.build();
  }

  var dropdownType =
    typeof CardService !== 'undefined' &&
    CardService.SelectionInputType &&
    CardService.SelectionInputType.DROPDOWN;

  var calSelect = CardService.newSelectionInput().setFieldName('bulkImportCalendarId');
  if (dropdownType && typeof calSelect.setType === 'function') {
    calSelect.setType(dropdownType);
  }
  if (typeof calSelect.setTitle === 'function') {
    calSelect.setTitle('Target Calendar');
  }
  for (var i = 0; i < writableCalendars.length; i++) {
    var cal = writableCalendars[i];
    var isSelected = String(cal.id).toLowerCase() === String(selectedCalId).toLowerCase();
    calSelect.addItem(formatCalendarPickerLabel(cal, { forDropdown: true }), cal.id, isSelected);
  }
  section.addWidget(calSelect);

  var pasteInput = CardService.newTextInput()
    .setFieldName('bulkImportText')
    .setTitle('Paste CSV, Google Contacts CSV, ICS, or vCard (.vcf) text')
    .setHint('Sarah Chen, 05-14, Birthday\nMom & Dad, 09-22, Anniversary');
  if (typeof pasteInput.setMultiline === 'function') {
    pasteInput.setMultiline(true);
  }
  if (opts.rawText && typeof pasteInput.setValue === 'function') {
    pasteInput.setValue(String(opts.rawText));
  }
  section.addWidget(pasteInput);

  section.addWidget(
    CardService.newTextParagraph().setText(
      'Format: CSV (Name, MM-DD, Occasion), Google Contacts CSV, .ics calendar text (BEGIN:VEVENT with SUMMARY and DTSTART), or vCard (.vcf) text (BEGIN:VCARD with FN, BDAY, ANNIVERSARY). Up to ' +
        BULK_IMPORT_MAX_ROWS +
        ' rows per batch.'
    )
  );

  var previewBtn = CardService.newTextButton()
    .setText('Preview Import')
    .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
    .setOnClickAction(CardService.newAction().setFunctionName('onPreviewBulkImport'));

  var backBtn = CardService.newTextButton()
    .setText('Back to Home')
    .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
    .setOnClickAction(CardService.newAction().setFunctionName('onBackToHome'));

  section.addWidget(CardService.newButtonSet().addButton(previewBtn).addButton(backBtn));
  card.addSection(section);
  return card.build();
}

/**
 * Action handler for the Quick Add "Bulk Import (CSV / ICS)" button.
 * Pushes the Bulk Import CardService card.
 *
 * @param {Object} _e
 * @return {CardService.ActionResponse}
 */
function onOpenBulkImport(_e) {
  try {
    var writableCalendars = getWritableCalendarsForImport();
    var importCard = buildBulkImportCard({ writableCalendars: writableCalendars });
    var nav = CardService.newNavigation();
    if (typeof nav.pushCard === 'function') {
      nav.pushCard(importCard);
    } else {
      nav.updateCard(importCard);
    }
    return CardService.newActionResponseBuilder().setNavigation(nav).build();
  } catch (err) {
    if (isAuthorizationError(err)) {
      return buildUpdateCardActionResponse(handleAuthorizationError('Bulk Import (CSV / ICS)'));
    }
    logAddOnError(
      'AddOn:onOpenBulkImport',
      '[Auto-Gifter] Error opening Bulk Import card: ' + err,
      {},
      err
    );
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText(
          'Could not open Bulk Import: ' + formatAddonErrorMessage(err)
        )
      )
      .build();
  }
}

function storeBulkImportPreviewPayload(payload) {
  var token =
    'bi_' + Date.now().toString(36) + '_' + Math.floor(Math.random() * 1000000).toString(36);
  try {
    if (
      typeof CacheService !== 'undefined' &&
      CacheService &&
      typeof CacheService.getUserCache === 'function'
    ) {
      var userCache = CacheService.getUserCache();
      if (userCache && typeof userCache.put === 'function') {
        userCache.put(
          BULK_IMPORT_PREVIEW_CACHE_KEY_PREFIX + token,
          JSON.stringify(payload),
          BULK_IMPORT_PREVIEW_TTL_SECONDS
        );
      }
    }
  } catch (err) {
    logAddOnWarn(
      'AddOn:storeBulkImportPreviewPayload',
      '[Auto-Gifter] Note caching bulk import preview: ' + err,
      {},
      err
    );
  }
  return token;
}

function loadBulkImportPreviewPayload(token) {
  if (!token) return null;
  try {
    if (
      typeof CacheService !== 'undefined' &&
      CacheService &&
      typeof CacheService.getUserCache === 'function'
    ) {
      var userCache = CacheService.getUserCache();
      if (userCache && typeof userCache.get === 'function') {
        var raw = userCache.get(BULK_IMPORT_PREVIEW_CACHE_KEY_PREFIX + String(token));
        if (typeof raw === 'string' && raw.trim()) {
          return JSON.parse(raw);
        }
      }
    }
  } catch (_) {}
  return null;
}

/**
 * Builds the Bulk Import summary preview card before any events are written.
 *
 * @param {Object} preview
 * @return {CardService.Card}
 */
function buildBulkImportPreviewCard(preview) {
  var data = preview || {};
  var targetSummary = data.targetCalendarSummary || data.targetCalendarId || 'Primary Calendar';
  var readyRows = Array.isArray(data.readyRows) ? data.readyRows : [];
  var batchRows = readyRows.slice(0, BULK_IMPORT_MAX_ROWS);
  var cappedOverflow = Math.max(0, readyRows.length - batchRows.length);
  var duplicateCount = Number(data.duplicateCount) || 0;
  var invalidCount = Number(data.invalidCount) || 0;
  var skippedNoDateCount = Number(data.skippedNoDateCount) || 0;
  var formatLabel = String(data.format || 'csv').toUpperCase();

  var card = CardService.newCardBuilder().setHeader(
    buildCardHeader('Import Preview (' + formatLabel + ')', targetSummary)
  );
  var section = CardService.newCardSection().setHeader('Review Celebrations to Import');

  var summaryParts = [
    batchRows.length + ' ready to import',
    duplicateCount + ' duplicate' + (duplicateCount === 1 ? '' : 's'),
    invalidCount + ' skipped invalid',
  ];
  if (skippedNoDateCount > 0) {
    summaryParts.push(skippedNoDateCount + ' skipped (no birthday)');
  }
  section.addWidget(
    CardService.newDecoratedText()
      .setTopLabel('Target: ' + escapeCardHtml(targetSummary))
      .setText('<b>' + escapeCardHtml(summaryParts.join(' · ')) + '</b>')
      .setBottomLabel(
        cappedOverflow > 0
          ? 'Showing first ' +
              BULK_IMPORT_MAX_ROWS +
              ' ready rows (' +
              cappedOverflow +
              ' more exceed the per-batch limit of ' +
              BULK_IMPORT_MAX_ROWS +
              ').'
          : 'All selected rows will be created as yearly all-day celebrations with reminders.'
      )
      .setWrapText(true)
  );

  if (batchRows.length > 0) {
    var checkboxType =
      typeof CardService !== 'undefined' &&
      CardService.SelectionInputType &&
      CardService.SelectionInputType.CHECK_BOX;
    var rowSelect = CardService.newSelectionInput().setFieldName('bulkImportRowIndices');
    if (checkboxType && typeof rowSelect.setType === 'function') {
      rowSelect.setType(checkboxType);
    }
    if (typeof rowSelect.setTitle === 'function') {
      rowSelect.setTitle('Celebrations to Import (' + batchRows.length + ')');
    }
    for (var i = 0; i < batchRows.length; i++) {
      var r = batchRows[i];
      var occLabel =
        r.occasion === 'anniversary'
          ? 'Anniversary'
          : r.occasion === 'other'
            ? 'Celebration'
            : 'Birthday';
      rowSelect.addItem(
        r.recipientName + ' · ' + r.dateLabel + ' (' + occLabel + ')',
        String(i),
        true
      );
    }
    section.addWidget(rowSelect);
  } else {
    section.addWidget(
      CardService.newTextParagraph().setText(
        'No new celebrations are ready to import. All parsed rows were either duplicates already in the target calendar or invalid.'
      )
    );
  }

  var skippedSamples = Array.isArray(data.skippedSamples) ? data.skippedSamples : [];
  if (skippedSamples.length > 0) {
    var sampleLines = skippedSamples.slice(0, 5).map(function (s) {
      return '• Row ' + s.rowNumber + ': ' + escapeCardHtml(s.label);
    });
    section.addWidget(
      CardService.newTextParagraph().setText(
        '<b>Flagged / Skipped:</b><br>' + sampleLines.join('<br>')
      )
    );
  }

  var btnSet = CardService.newButtonSet();
  if (batchRows.length > 0) {
    btnSet.addButton(
      CardService.newTextButton()
        .setText('Import Selected')
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setOnClickAction(
          CardService.newAction()
            .setFunctionName('onConfirmBulkImport')
            .setParameters({
              previewToken: String(data.previewToken || ''),
              targetCalendarId: String(data.targetCalendarId || ''),
            })
        )
    );
  }

  btnSet.addButton(
    CardService.newTextButton()
      .setText('Edit Input')
      .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
      .setOnClickAction(
        CardService.newAction()
          .setFunctionName('onEditBulkImportInput')
          .setParameters({
            previewToken: String(data.previewToken || ''),
            targetCalendarId: String(data.targetCalendarId || ''),
          })
      )
  );

  section.addWidget(btnSet);
  card.addSection(section);
  return card.build();
}

/**
 * Formats an occasion slug into a human-readable bulk import label.
 *
 * @param {string} occasion
 * @return {string}
 */
function formatBulkImportOccasionLabel(occasion) {
  if (occasion === 'anniversary') return 'Anniversary';
  if (occasion === 'other') return 'Celebration';
  return 'Birthday';
}

/**
 * Formats a concise, user-friendly row-level failure reason for the Bulk Import Summary card.
 *
 * @param {*} err
 * @return {string}
 */
function formatBulkImportRowError(err) {
  if (!err) {
    return 'Temporary Calendar API error';
  }
  var name = err && err.name ? String(err.name) : '';
  var message = err && err.message ? String(err.message) : '';
  var combined = (name + ' ' + message + ' ' + String(err)).trim();
  var lower = combined.toLowerCase();

  if (
    /\b429\b/.test(lower) ||
    lower.indexOf('ratelimitexceeded') !== -1 ||
    lower.indexOf('userratelimitexceeded') !== -1 ||
    lower.indexOf('rate limit') !== -1 ||
    lower.indexOf('quota') !== -1 ||
    lower.indexOf('too many requests') !== -1 ||
    lower.indexOf('service invoked too many times') !== -1
  ) {
    return 'Rate limit exceeded — please retry';
  }

  if (
    /\b5\d{2}\b/.test(lower) ||
    lower.indexOf('backend error') !== -1 ||
    lower.indexOf('service unavailable') !== -1 ||
    lower.indexOf('internal error') !== -1 ||
    lower.indexOf('internal server error') !== -1 ||
    lower.indexOf('bad gateway') !== -1 ||
    lower.indexOf('gateway timeout') !== -1 ||
    lower.indexOf('temporarily unavailable') !== -1 ||
    lower.indexOf('timeout') !== -1 ||
    lower.indexOf('timed out') !== -1
  ) {
    return 'Temporary Calendar API error';
  }

  if (/\b404\b/.test(lower) || lower.indexOf('not found') !== -1) {
    return 'Target calendar not found';
  }

  return 'Calendar API error — please retry';
}

/**
 * Builds the Bulk Import Summary card displayed when one or more rows fail to insert.
 * Shows separate Imported, Failed, and Skipped counts, lists up to 10 failed rows with
 * concise error reasons, and provides Retry Failed (N), Edit Input, and Back to Home actions.
 *
 * @param {Object} result
 * @return {CardService.Card}
 */
function buildBulkImportResultCard(result) {
  var data = result || {};
  var targetSummary = data.targetCalendarSummary || data.targetCalendarId || 'Primary Calendar';
  var targetCalendarId = String(data.targetCalendarId || 'primary');
  var retryToken = String(data.retryToken || '');
  var createdCount = Number(data.createdCount) || 0;
  var skippedCount = Number(data.skippedCount) || 0;
  var failedRows = Array.isArray(data.failedRows) ? data.failedRows : [];
  var failedCount = failedRows.length;

  var card = CardService.newCardBuilder().setHeader(
    buildCardHeader('Bulk Import Summary', targetSummary)
  );

  var summarySection = CardService.newCardSection();
  var countSummary =
    createdCount + ' imported · ' + failedCount + ' failed · ' + skippedCount + ' skipped';
  var detailMessage =
    (createdCount > 0
      ? createdCount +
        ' celebration' +
        (createdCount === 1 ? ' was' : 's were') +
        ' added to ' +
        targetSummary +
        '. '
      : 'No celebrations were added to ' + targetSummary + '. ') +
    failedCount +
    ' failed due to temporary Calendar API errors and can be retried below.';

  summarySection.addWidget(
    CardService.newDecoratedText()
      .setTopLabel('Import Result')
      .setText('<b>' + escapeCardHtml(countSummary) + '</b>')
      .setBottomLabel(detailMessage)
      .setWrapText(true)
  );
  card.addSection(summarySection);

  if (failedCount > 0) {
    var failedSection = CardService.newCardSection().setHeader(
      'Failed Celebrations (' + failedCount + ')'
    );
    var visibleFailed = failedRows.slice(0, BULK_IMPORT_RESULT_MAX_FAILED_ITEMS);
    for (var fi = 0; fi < visibleFailed.length; fi++) {
      var entry = visibleFailed[fi] || {};
      var row = entry.row || entry;
      var recipientName = row.recipientName || 'Unnamed celebration';
      var dateLabel = row.dateLabel || '';
      var occLabel = formatBulkImportOccasionLabel(row.occasion);
      var rowTitle = recipientName + (dateLabel ? ' · ' + dateLabel : '') + ' (' + occLabel + ')';
      var errorReason = entry.error || 'Calendar API error — please retry';
      failedSection.addWidget(
        CardService.newDecoratedText()
          .setText(escapeCardHtml(rowTitle))
          .setBottomLabel(String(errorReason))
          .setWrapText(true)
      );
    }

    var remainingFailed = failedCount - visibleFailed.length;
    if (remainingFailed > 0) {
      failedSection.addWidget(
        CardService.newTextParagraph().setText(
          '…and ' +
            remainingFailed +
            ' more failed celebration' +
            (remainingFailed === 1 ? '' : 's') +
            '. Click Retry Failed to retry all ' +
            failedCount +
            '.'
        )
      );
    }
    card.addSection(failedSection);
  }

  var actionSection = CardService.newCardSection();
  var actionButtons = CardService.newButtonSet();
  if (failedCount > 0 && retryToken) {
    actionButtons.addButton(
      CardService.newTextButton()
        .setText('Retry Failed (' + failedCount + ')')
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setOnClickAction(
          CardService.newAction().setFunctionName('onConfirmBulkImport').setParameters({
            previewToken: retryToken,
            targetCalendarId: targetCalendarId,
          })
        )
    );
  }
  actionButtons.addButton(
    CardService.newTextButton()
      .setText('Edit Input')
      .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
      .setOnClickAction(
        CardService.newAction().setFunctionName('onEditBulkImportInput').setParameters({
          previewToken: retryToken,
          targetCalendarId: targetCalendarId,
        })
      )
  );
  actionButtons.addButton(
    CardService.newTextButton()
      .setText('Back to Home')
      .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
      .setOnClickAction(CardService.newAction().setFunctionName('onBackToHome'))
  );
  actionSection.addWidget(actionButtons);
  card.addSection(actionSection);

  return card.build();
}

/**
 * Action handler for "Preview Import". Parses CSV or ICS text, checks duplicates
 * against the target writable calendar, and displays the preview card or inline error.
 *
 * @param {Object} e
 * @return {CardService.ActionResponse}
 */
function onPreviewBulkImport(e) {
  try {
    var rawText = readSingleFormInputValue(e, 'bulkImportText');
    var targetCalendarId = readSingleFormInputValue(e, 'bulkImportCalendarId');

    var targetCheck = validateWritableImportTargetCalendar(targetCalendarId);
    if (!targetCheck.ok) {
      var errCard = buildBulkImportCard({
        selectedCalendarId: targetCalendarId,
        rawText: rawText,
        errorMessage: targetCheck.error,
      });
      return CardService.newActionResponseBuilder()
        .setNavigation(CardService.newNavigation().updateCard(errCard))
        .build();
    }

    var targetCal = targetCheck.calendar;
    if (!String(rawText || '').trim()) {
      var emptyCard = buildBulkImportCard({
        selectedCalendarId: targetCal.id,
        rawText: rawText,
        errorMessage:
          'Please paste CSV, Google Contacts CSV, ICS, or vCard (.vcf) text to preview. ' +
          BULK_IMPORT_FORMAT_HELP,
      });
      return CardService.newActionResponseBuilder()
        .setNavigation(CardService.newNavigation().updateCard(emptyCard))
        .build();
    }

    var now = new Date();
    var scanStart = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    var scanEnd = new Date(now.getTime() + 366 * 24 * 60 * 60 * 1000);
    var existingEvents = listEventsInRange(targetCal.id, scanStart, scanEnd);

    var parsed = parseGasBulkImportText(rawText, existingEvents);
    if (!parsed.ok) {
      var parseErrCard = buildBulkImportCard({
        selectedCalendarId: targetCal.id,
        rawText: rawText,
        errorMessage: parsed.error,
      });
      return CardService.newActionResponseBuilder()
        .setNavigation(CardService.newNavigation().updateCard(parseErrCard))
        .build();
    }

    if (
      parsed.readyCount === 0 &&
      parsed.duplicateCount === 0 &&
      parsed.invalidCount === 0 &&
      parsed.skippedNoDateCount > 0
    ) {
      var noDateCard = buildBulkImportCard({
        selectedCalendarId: targetCal.id,
        rawText: rawText,
        errorMessage:
          'Found ' +
          parsed.skippedNoDateCount +
          ' contact' +
          (parsed.skippedNoDateCount === 1 ? '' : 's') +
          ', but none had a birthday or anniversary date.',
      });
      return CardService.newActionResponseBuilder()
        .setNavigation(CardService.newNavigation().updateCard(noDateCard))
        .build();
    }

    if (parsed.readyCount === 0 && parsed.duplicateCount === 0 && parsed.invalidCount > 0) {
      var invalidCard = buildBulkImportCard({
        selectedCalendarId: targetCal.id,
        rawText: rawText,
        errorMessage:
          'Could not parse any valid rows (' +
          parsed.invalidCount +
          ' invalid). ' +
          BULK_IMPORT_FORMAT_HELP,
      });
      return CardService.newActionResponseBuilder()
        .setNavigation(CardService.newNavigation().updateCard(invalidCard))
        .build();
    }

    var readyRows = [];
    var skippedSamples = [];
    for (var i = 0; i < parsed.rows.length; i++) {
      var row = parsed.rows[i];
      if (row.valid && !row.isDuplicate) {
        readyRows.push({
          recipientName: row.recipientName,
          occasion: row.occasion,
          month: row.month,
          day: row.day,
          dateLabel: row.dateLabel,
          repeatYearly: row.repeatYearly,
        });
      } else if (row.isDuplicate) {
        skippedSamples.push({
          rowNumber: row.rowNumber,
          label: row.recipientName + ' (' + row.dateLabel + ') — ' + row.duplicateReason,
        });
      } else {
        skippedSamples.push({
          rowNumber: row.rowNumber,
          label: (row.recipientName || 'Row ' + row.rowNumber) + ' — ' + (row.error || 'Invalid'),
        });
      }
    }

    var batchRows = readyRows.slice(0, BULK_IMPORT_MAX_ROWS);
    var previewToken = storeBulkImportPreviewPayload({
      targetCalendarId: targetCal.id,
      targetCalendarSummary: targetCal.summary,
      format: parsed.format,
      rawText: String(rawText).slice(0, 12000),
      batchRows: batchRows,
      duplicateCount: parsed.duplicateCount,
      invalidCount: parsed.invalidCount,
      skippedNoDateCount: parsed.skippedNoDateCount || 0,
      cappedOverflow: Math.max(0, readyRows.length - batchRows.length),
    });

    var previewCard = buildBulkImportPreviewCard({
      previewToken: previewToken,
      targetCalendarId: targetCal.id,
      targetCalendarSummary: targetCal.summary,
      format: parsed.format,
      readyRows: readyRows,
      duplicateCount: parsed.duplicateCount,
      invalidCount: parsed.invalidCount,
      skippedNoDateCount: parsed.skippedNoDateCount || 0,
      skippedSamples: skippedSamples,
    });

    return CardService.newActionResponseBuilder()
      .setNavigation(CardService.newNavigation().updateCard(previewCard))
      .build();
  } catch (err) {
    if (isAuthorizationError(err)) {
      return buildUpdateCardActionResponse(handleAuthorizationError('Bulk Import Preview'));
    }
    logAddOnError(
      'AddOn:onPreviewBulkImport',
      '[Auto-Gifter] Bulk import preview error: ' + err,
      {},
      err
    );
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText(
          'Could not preview import: ' + formatAddonErrorMessage(err)
        )
      )
      .build();
  }
}

/**
 * Returns from the Bulk Import preview card back to the editable paste input card.
 *
 * @param {Object} e
 * @return {CardService.ActionResponse}
 */
function onEditBulkImportInput(e) {
  var params = (e && e.parameters) || {};
  var cached = loadBulkImportPreviewPayload(params.previewToken);
  var selectedCalendarId =
    (cached && cached.targetCalendarId) || params.targetCalendarId || 'primary';
  var cardOptions = {
    selectedCalendarId: selectedCalendarId,
    rawText: (cached && cached.rawText) || '',
  };
  if (!cached) {
    cardOptions.noticeTitle = 'Preview Expired';
    cardOptions.noticeMessage =
      'Your import preview expired. Paste your CSV or ICS text and click Preview Import to restart.';
  }
  var importCard = buildBulkImportCard(cardOptions);
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(importCard))
    .build();
}

/**
 * Action handler for "Import Selected" and "Retry Failed". Creates recurring celebration
 * events via buildQuickAddEventResource and Calendar.Events.insert wrapped in
 * callCalendarApiWithRetry with a 22-second safety budget (<= 50 rows).
 *
 * @param {Object} e
 * @return {CardService.ActionResponse}
 */
function onConfirmBulkImport(e) {
  try {
    var params = (e && e.parameters) || {};
    var previewToken = params.previewToken ? String(params.previewToken) : '';
    var cached = loadBulkImportPreviewPayload(previewToken);
    if (!cached || !Array.isArray(cached.batchRows)) {
      var expiredCalendarId = params.targetCalendarId ? String(params.targetCalendarId) : 'primary';
      var expiredCard = buildBulkImportCard({
        selectedCalendarId: expiredCalendarId,
        noticeTitle: 'Preview Expired',
        noticeMessage:
          'Your import preview expired. Paste your CSV or ICS text and click Preview Import to restart.',
      });
      return CardService.newActionResponseBuilder()
        .setNavigation(CardService.newNavigation().updateCard(expiredCard))
        .setNotification(
          CardService.newNotification().setText(
            'Import preview expired. Paste your list and click Preview Import again.'
          )
        )
        .build();
    }

    var targetCalendarId = cached.targetCalendarId || params.targetCalendarId || '';
    var targetCheck = validateWritableImportTargetCalendar(targetCalendarId);
    if (!targetCheck.ok) {
      return CardService.newActionResponseBuilder()
        .setNotification(CardService.newNotification().setText(targetCheck.error))
        .build();
    }
    var targetCal = targetCheck.calendar;

    var selectedIndices = readMultiFormInputValues(e, 'bulkImportRowIndices');
    var selectedSet = null;
    if (selectedIndices !== null) {
      selectedSet = {};
      for (var si = 0; si < selectedIndices.length; si++) {
        selectedSet[String(selectedIndices[si])] = true;
      }
    }

    var rowsToCreate = [];
    var unselectedCount = 0;
    for (
      var ri = 0;
      ri < cached.batchRows.length && rowsToCreate.length < BULK_IMPORT_MAX_ROWS;
      ri++
    ) {
      if (selectedSet !== null && !selectedSet[String(ri)]) {
        unselectedCount += 1;
        continue;
      }
      rowsToCreate.push(cached.batchRows[ri]);
    }

    if (rowsToCreate.length === 0) {
      return CardService.newActionResponseBuilder()
        .setNotification(
          CardService.newNotification().setText('No celebrations selected to import.')
        )
        .build();
    }

    if (
      typeof Calendar === 'undefined' ||
      !Calendar.Events ||
      typeof Calendar.Events.insert !== 'function'
    ) {
      return CardService.newActionResponseBuilder()
        .setNotification(
          CardService.newNotification().setText('Google Calendar API is unavailable right now.')
        )
        .build();
    }

    var userProps = readUserPropertiesBulk();
    var reminderPrefs = userProps
      ? parseUserReminderPreferencesFromMap(userProps)
      : getUserReminderPreferences();
    var reminderDays =
      reminderPrefs && Array.isArray(reminderPrefs.reminders)
        ? reminderPrefs.reminders
        : getUserReminderSettings();
    var importCore = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
    var scriptProps = readScriptPropertiesBulk();
    hydratePartnerCredentialsFromScriptProperties(importCore, scriptProps);
    var affiliateId = getConfiguredFloristAffiliateId(importCore, userProps, scriptProps);
    var refDate = getLocalWallClockDate(new Date(), resolveUserTimeZone());

    var createdCount = 0;
    var failedRows = [];
    var loopStartMs = Date.now();

    for (var ci = 0; ci < rowsToCreate.length; ci++) {
      if (Date.now() - loopStartMs >= BULK_IMPORT_EXECUTION_BUDGET_MS) {
        for (var remIdx = ci; remIdx < rowsToCreate.length; remIdx++) {
          failedRows.push({
            row: rowsToCreate[remIdx],
            error: 'Execution time budget reached — please retry',
          });
        }
        break;
      }

      var item = rowsToCreate[ci];
      var built = buildQuickAddEventResource(
        {
          recipientName: item.recipientName,
          occasion: item.occasion,
          month: item.month,
          day: item.day,
          repeatYearly: item.repeatYearly !== false,
        },
        importCore,
        reminderDays,
        reminderPrefs,
        affiliateId,
        refDate
      );
      if (!built.ok || !built.resource) {
        failedRows.push({
          row: item,
          error: built.error || 'Could not build calendar event',
        });
        continue;
      }
      try {
        callCalendarApiWithRetry('Calendar.Events.insert(bulkImport)', function () {
          return Calendar.Events.insert(built.resource, targetCal.id);
        });
        createdCount += 1;
      } catch (insertErr) {
        if (isAuthorizationError(insertErr)) {
          throw insertErr;
        }
        failedRows.push({
          row: item,
          error: formatBulkImportRowError(insertErr),
        });
        logAddOnWarn(
          'AddOn:onConfirmBulkImport',
          '[Auto-Gifter] Note inserting bulk imported event: ' + insertErr,
          {},
          insertErr
        );
      }
    }

    var skippedCount =
      (Number(cached.duplicateCount) || 0) + (Number(cached.invalidCount) || 0) + unselectedCount;

    if (failedRows.length > 0) {
      var retryBatchRows = failedRows.map(function (entry) {
        return entry.row;
      });
      var retryToken = storeBulkImportPreviewPayload({
        targetCalendarId: targetCal.id,
        targetCalendarSummary: targetCal.summary,
        format: cached.format || 'csv',
        rawText: cached.rawText || '',
        batchRows: retryBatchRows,
        duplicateCount: 0,
        invalidCount: 0,
      });

      if (previewToken && previewToken !== retryToken) {
        try {
          if (
            typeof CacheService !== 'undefined' &&
            CacheService &&
            typeof CacheService.getUserCache === 'function'
          ) {
            CacheService.getUserCache().remove(BULK_IMPORT_PREVIEW_CACHE_KEY_PREFIX + previewToken);
          }
        } catch (_) {}
      }

      var resultCard = buildBulkImportResultCard({
        targetCalendarId: targetCal.id,
        targetCalendarSummary: targetCal.summary,
        createdCount: createdCount,
        skippedCount: skippedCount,
        failedRows: failedRows,
        retryToken: retryToken,
      });

      var partialMsg =
        'Imported ' +
        createdCount +
        ' celebration' +
        (createdCount === 1 ? '' : 's') +
        '. ' +
        failedRows.length +
        ' failed — click Retry Failed to try again.';

      var partialResp = CardService.newActionResponseBuilder()
        .setNavigation(CardService.newNavigation().updateCard(resultCard))
        .setNotification(CardService.newNotification().setText(partialMsg));
      if (createdCount > 0 && typeof partialResp.setStateChanged === 'function') {
        partialResp.setStateChanged(true);
      }
      return partialResp.build();
    }

    try {
      if (
        typeof CacheService !== 'undefined' &&
        CacheService &&
        typeof CacheService.getUserCache === 'function'
      ) {
        CacheService.getUserCache().remove(BULK_IMPORT_PREVIEW_CACHE_KEY_PREFIX + previewToken);
      }
    } catch (_) {}

    var summaryMsg =
      'Imported ' +
      createdCount +
      ' celebration' +
      (createdCount === 1 ? '' : 's') +
      ' into ' +
      targetCal.summary +
      (skippedCount > 0 ? ' (' + skippedCount + ' skipped).' : '.');

    var refreshedHome = onCalendarHomepage(e);
    var nav = CardService.newNavigation();
    if (typeof nav.popToRoot === 'function') {
      nav.popToRoot();
    }
    if (typeof nav.updateCard === 'function') {
      nav.updateCard(refreshedHome);
    }

    var respBuilder = CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText(summaryMsg))
      .setNavigation(nav);
    if (typeof respBuilder.setStateChanged === 'function') {
      respBuilder.setStateChanged(true);
    }
    return respBuilder.build();
  } catch (err) {
    if (isAuthorizationError(err)) {
      return buildUpdateCardActionResponse(handleAuthorizationError('Bulk Import'));
    }
    logAddOnError(
      'AddOn:onConfirmBulkImport',
      '[Auto-Gifter] Bulk import confirm error: ' + err,
      {},
      err
    );
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText(
          'Could not complete bulk import: ' + formatAddonErrorMessage(err)
        )
      )
      .build();
  }
}

/**
 * Builds the celebration sidebar card when an event is detected.
 *
 * @param {Object} event Calendar event object
 * @param {Object} classification Classification result from AutoGifterCore
 * @param {Object} core AutoGifterCore instance
 * @param {string} [calendarId]
 * @param {string} [eventId]
 * @return {CardService.Card}
 */
function getEventStartDateForPolicy(event, timeZone) {
  if (!event) return null;
  if (event.start) {
    if (event.start.date && !event.start.dateTime) {
      return getV3EventStartDate(event);
    }
    if (event.start.dateTime) {
      var parsedTimed = new Date(event.start.dateTime);
      if (!isNaN(parsedTimed.getTime())) {
        var tz =
          typeof timeZone === 'string' && timeZone.trim() ? timeZone.trim() : resolveUserTimeZone();
        var localWall = getLocalWallClockDate(parsedTimed, tz);
        return new Date(
          localWall.getFullYear(),
          localWall.getMonth(),
          localWall.getDate(),
          12,
          0,
          0
        );
      }
    }
    if (event.start.date) {
      return getV3EventStartDate(event);
    }
  }
  return null;
}

/**
 * Formats a self-describing gift card button label with the dollar amount and
 * partner name, falling back safely to "Gift Card" if partner.name is missing.
 *
 * @param {Object|null} partner
 * @param {number|string} amount
 * @return {string}
 */
function formatGiftCardButtonLabel(partner, amount) {
  var rawName = partner && typeof partner.name === 'string' ? partner.name.trim() : '';
  return 'Send $' + amount + ' ' + (rawName || 'Gift Card');
}

function buildCelebrationCard(
  event,
  classification,
  core,
  calendarId,
  eventId,
  userLocale,
  greetingOptions,
  isEnriched,
  userReminders,
  propertyContext
) {
  var propCtx = propertyContext && typeof propertyContext === 'object' ? propertyContext : {};
  var hasPreloadedUserProps =
    Object.prototype.hasOwnProperty.call(propCtx, 'userProps') && propCtx.userProps !== undefined;
  var hasPreloadedScriptProps =
    Object.prototype.hasOwnProperty.call(propCtx, 'scriptProps') &&
    propCtx.scriptProps !== undefined;
  var userProps = hasPreloadedUserProps ? propCtx.userProps : readUserPropertiesBulk();
  var scriptProps = hasPreloadedScriptProps ? propCtx.scriptProps : readScriptPropertiesBulk();

  hydratePartnerCredentialsFromScriptProperties(core, scriptProps);
  var recipientName = classification.recipientName || 'Friend';
  var celebrationType = classification.celebrationType || 'birthday';
  var occasionCategory = classification.occasionCategory || celebrationType;
  var userTimeZone = resolveUserTimeZone();
  var localNow = getLocalWallClockDate(new Date(), userTimeZone);
  var eventStartDate = getEventStartDateForPolicy(event, userTimeZone);
  var milestoneNumber =
    typeof classification.milestoneNumber === 'number' ? classification.milestoneNumber : null;
  var milestoneLabel =
    typeof classification.milestoneLabel === 'string' && classification.milestoneLabel
      ? classification.milestoneLabel
      : null;
  var isMilestone = Boolean(classification.isMilestone);
  if (
    milestoneNumber === null &&
    !milestoneLabel &&
    core &&
    typeof core.extractMilestoneMetadata === 'function' &&
    event &&
    (event.summary || event.description)
  ) {
    var extractedMeta = core.extractMilestoneMetadata(
      event.summary || '',
      event.description || '',
      celebrationType,
      eventStartDate
    );
    if (extractedMeta) {
      milestoneNumber = extractedMeta.milestoneNumber;
      milestoneLabel = extractedMeta.milestoneLabel;
      isMilestone = Boolean(extractedMeta.isMilestone);
    }
  }
  var alreadyEnriched =
    typeof isEnriched === 'boolean'
      ? isEnriched
      : isAlreadyEnriched((event && event.description) || '');
  var resolvedUserReminders = Array.isArray(userReminders)
    ? userReminders
    : getUserReminderSettings(userProps);

  var resolvedRegion = resolveEffectiveGasRegion(
    core,
    userLocale,
    greetingOptions && greetingOptions.recipientRegion,
    userProps
  );
  var isGlobalManualMode = resolvedRegion === 'GLOBAL';

  var surfaceInfo =
    core && typeof core.getPartnersForSurface === 'function'
      ? core.getPartnersForSurface({ region: resolvedRegion, locale: userLocale })
      : {
          region: resolvedRegion || 'US',
          isNorthAmerica: !isGlobalManualMode,
          prioritizeDigitalGiftCards: isGlobalManualMode,
          digitalGiftCards: [],
          floralAvailableInRegion: !isGlobalManualMode,
          floralNotice: 'Hand-delivered across the US & Canada • Starting at $79.95',
        };

  var baseDeliveryPolicy =
    core && typeof core.evaluateDeliveryPolicy === 'function'
      ? core.evaluateDeliveryPolicy({
          eventDate: eventStartDate,
          region: resolvedRegion,
          locale: userLocale,
          now: localNow,
        })
      : {
          isNorthAmerica: surfaceInfo.isNorthAmerica,
          scopeAndFeeNotice: 'US & Canada local florist delivery · Service fee applies at checkout',
          eventDate: '',
          holidayName: null,
          isBlockedDate: false,
          suggestedDeliveryDate: '',
          alternativeDates: [],
          cutoffStatus: 'unknown',
          cutoffNotice:
            'Same-day delivery available Mon–Fri before 3:00 PM & Sat before 2:00 PM recipient time',
          minutesUntilCutoff: null,
          cutoffCountdownLabel: '',
          isPastCutoff: false,
          recommendDigitalGiftCard: !surfaceInfo.isNorthAmerica,
          digitalFallbackCta: 'Delivering outside US or Canada? Switch to digital gift cards',
        };
  var requestedDeliveryDate =
    greetingOptions &&
    typeof greetingOptions.deliveryDate === 'string' &&
    greetingOptions.deliveryDate.trim()
      ? core && typeof core.formatDeliveryDateIso === 'function'
        ? core.formatDeliveryDateIso(greetingOptions.deliveryDate)
        : greetingOptions.deliveryDate.trim()
      : '';
  var selectedDeliveryDate = requestedDeliveryDate
    ? requestedDeliveryDate
    : baseDeliveryPolicy &&
        baseDeliveryPolicy.isBlockedDate &&
        baseDeliveryPolicy.suggestedDeliveryDate
      ? baseDeliveryPolicy.suggestedDeliveryDate
      : baseDeliveryPolicy && baseDeliveryPolicy.eventDate
        ? baseDeliveryPolicy.eventDate
        : '';
  var deliveryPolicy =
    selectedDeliveryDate &&
    selectedDeliveryDate !== (baseDeliveryPolicy && baseDeliveryPolicy.eventDate) &&
    core &&
    typeof core.evaluateDeliveryPolicy === 'function'
      ? core.evaluateDeliveryPolicy({
          eventDate: selectedDeliveryDate,
          region: resolvedRegion,
          locale: userLocale,
          now: localNow,
        })
      : baseDeliveryPolicy;
  var shouldPrioritizeDigital = Boolean(
    isGlobalManualMode ||
    (surfaceInfo && surfaceInfo.prioritizeDigitalGiftCards) ||
    (deliveryPolicy && deliveryPolicy.recommendDigitalGiftCard) ||
    (baseDeliveryPolicy && baseDeliveryPolicy.recommendDigitalGiftCard && !requestedDeliveryDate)
  );
  var deliveryDateForUrls = selectedDeliveryDate || undefined;

  // Fetch unified catalog (flowers + budget-friendly gift cards) filtered by budget tier & floral facets
  var savedProfileForCatalog = getGasRecipientProfile(recipientName, userProps);
  var activeBudgetFilter =
    greetingOptions &&
    greetingOptions.budgetFilter !== undefined &&
    greetingOptions.budgetFilter !== ''
      ? String(greetingOptions.budgetFilter)
      : resolveGasBudgetFilterFromTargetBudget(
          savedProfileForCatalog && savedProfileForCatalog.targetBudget
        );
  var activeDeliveryZip =
    greetingOptions && greetingOptions.deliveryZip !== undefined
      ? sanitizeGasDeliveryZip(greetingOptions.deliveryZip)
      : savedProfileForCatalog && typeof savedProfileForCatalog.deliveryZip === 'string'
        ? savedProfileForCatalog.deliveryZip
        : '';
  var activeShippingAddress =
    greetingOptions && greetingOptions.shippingAddress !== undefined
      ? sanitizeGasShippingAddress(greetingOptions.shippingAddress)
      : sanitizeGasShippingAddress(
          savedProfileForCatalog && savedProfileForCatalog.shippingAddress
        );
  var activeRecipientPhone =
    greetingOptions && greetingOptions.recipientPhone !== undefined
      ? sanitizeGasRecipientPhone(greetingOptions.recipientPhone)
      : sanitizeGasRecipientPhone(savedProfileForCatalog && savedProfileForCatalog.recipientPhone);
  if (activeShippingAddress && activeShippingAddress.postalCode && !activeDeliveryZip) {
    activeDeliveryZip = activeShippingAddress.postalCode;
  }
  var formattedCheckoutAddress = formatGasShippingAddress(activeShippingAddress);
  var hasSavedShippingDetails = Boolean(formattedCheckoutAddress || activeRecipientPhone);
  var activeFloralPrefs =
    greetingOptions && greetingOptions.floralPreferences !== undefined
      ? sanitizeGasFloralPreferences(greetingOptions.floralPreferences)
      : sanitizeGasFloralPreferences(
          savedProfileForCatalog && savedProfileForCatalog.floralPreferences
        );
  var activeFloralCount =
    (activeFloralPrefs.floralCategory ? 1 : 0) +
    activeFloralPrefs.colors.length +
    activeFloralPrefs.stemTypes.length +
    (activeFloralPrefs.vaseIncluded ? 1 : 0) +
    (activeFloralPrefs.petSafe ? 1 : 0);
  var zipValidation =
    core && typeof core.validateDeliveryPostalCode === 'function'
      ? core.validateDeliveryPostalCode(activeDeliveryZip)
      : {
          isValid: false,
          isEmpty: !activeDeliveryZip,
          isSupported: false,
          normalized: activeDeliveryZip,
          status: activeDeliveryZip ? 'unsupported' : 'empty',
          message: activeDeliveryZip
            ? 'FloristOne delivers to US & Canada postal codes only. Try a global digital gift card instead.'
            : '',
        };
  var validDeliveryZip = zipValidation.isSupported ? zipValidation.normalized : undefined;
  var affiliateId = getConfiguredFloristAffiliateId(core, userProps, scriptProps);
  var hasGasFloralOrBudgetFilter = activeBudgetFilter !== 'all' || activeFloralCount > 0;
  var bestsellers = isGlobalManualMode
    ? []
    : hasGasFloralOrBudgetFilter && core && typeof core.queryUnifiedCatalog === 'function'
      ? core.queryUnifiedCatalog({
          occasion: occasionCategory,
          category: 'flowers',
          budget: activeBudgetFilter,
          region: resolvedRegion,
          locale: userLocale,
          surface: 'gas_addon',
          affiliateId: affiliateId,
          deliveryDate: deliveryDateForUrls,
          now: localNow,
          deliveryZip: validDeliveryZip,
          floralCategory: activeFloralPrefs.floralCategory,
          colors: activeFloralPrefs.colors,
          stemTypes: activeFloralPrefs.stemTypes,
          vaseIncluded: activeFloralPrefs.vaseIncluded,
          petSafe: activeFloralPrefs.petSafe,
          flowerLimit: 3,
        })
      : core && typeof core.getBestsellers === 'function'
        ? core.getBestsellers(occasionCategory, 3)
        : core && typeof core.queryUnifiedCatalog === 'function'
          ? core.queryUnifiedCatalog({
              occasion: occasionCategory,
              category: 'flowers',
              budget: activeBudgetFilter,
              region: resolvedRegion,
              locale: userLocale,
              surface: 'gas_addon',
              affiliateId: affiliateId,
              deliveryDate: deliveryDateForUrls,
              now: localNow,
              deliveryZip: validDeliveryZip,
              flowerLimit: 3,
            })
          : [];
  var floralFacetCounts =
    bestsellers && bestsellers.facetCounts
      ? bestsellers.facetCounts
      : core && typeof core.getCatalogFacetCounts === 'function'
        ? core.getCatalogFacetCounts(
            core.getBestsellers ? core.getBestsellers(occasionCategory, 100) : []
          )
        : null;
  var unifiedGiftCards =
    core && typeof core.queryUnifiedCatalog === 'function'
      ? core.queryUnifiedCatalog({
          occasion: occasionCategory,
          category: 'gift_card',
          budget: activeBudgetFilter,
          region: resolvedRegion,
          locale: userLocale,
          surface: 'gas_addon',
          recipientName: recipientName,
          amount: 25,
        })
      : (surfaceInfo.digitalGiftCards || []).map(function (p) {
          return {
            id: p.id,
            partnerId: p.id,
            name: p.name,
            subtitle: p.tagline || 'Digital Gift Card',
            logoEmoji: p.logoEmoji || '🎁',
            matchingAmounts:
              core && Array.isArray(core.STANDARD_AMOUNTS)
                ? core.STANDARD_AMOUNTS
                : [15, 25, 50, 100],
            isGlobal: Boolean(p.isGlobal),
            regionLabel: p.regionLabel || 'US & Canada',
            isVerifiedAffiliate: true,
          };
        });

  function buildGasGiftCardUrl(gcItem, amt) {
    if (!gcItem) return '';
    var pId = gcItem.partnerId || gcItem.id;
    var url = '';
    if (gcItem.isVerifiedAffiliate && core && typeof core.buildPartnerUrl === 'function') {
      url = core.buildPartnerUrl(pId, {
        amount: amt,
        surface: 'gas_addon',
        occasion: occasionCategory,
        recipientName: recipientName,
      });
    }
    if (!url && core && typeof core.buildGiftUrl === 'function') {
      url = core.buildGiftUrl(gcItem.id, amt, 'gas_addon__' + occasionCategory, recipientName);
    }
    return url || gcItem.checkoutUrl || '';
  }

  var cardSubtitle = milestoneLabel
    ? recipientName + "'s " + milestoneLabel + (isMilestone ? ' ✨' : '')
    : recipientName + "'s Celebration";
  var card = CardService.newCardBuilder().setHeader(buildCardHeader('Yearly 🎁', cardSubtitle));

  // --- SECTION 0: CALENDAR REMINDERS & GIFT LINKS STATUS (EXPLICIT OPT-IN) ---
  var targetCalId = calendarId || (event && event._calendarId) || 'primary';
  var targetEvtId = eventId || (event && event.id) || '';
  var eventIsReadOnly = isCalendarReadOnly(event && event._calendar, targetCalId);
  var obsForHistory = getObservability();
  var preloadedGiftHistory =
    userProps && typeof userProps === 'object'
      ? obsForHistory && typeof obsForHistory.getGiftHistory === 'function'
        ? obsForHistory.getGiftHistory(undefined, userProps)
        : parseGiftHistoryFromMap(userProps)
      : undefined;
  var sentRecord = getEventGiftSentRecord(event, classification, preloadedGiftHistory);
  var eventActionParams = {
    calendarId: String(targetCalId),
    eventId: String(targetEvtId),
    recipientName: String(recipientName),
    celebrationType: String(celebrationType),
    occasionCategory: String(occasionCategory),
    milestoneNumber: milestoneNumber !== null ? String(milestoneNumber) : '',
    milestoneLabel: String(milestoneLabel || ''),
    isMilestone: isMilestone ? 'true' : 'false',
    eventDate: String(eventStartDate || ''),
    userLocale: String(userLocale || ''),
  };

  var eventSnapshot = targetEvtId
    ? getEnrichmentSnapshot(targetCalId, targetEvtId, userProps)
    : null;
  var hasCompanionSnapshot = Boolean(eventSnapshot && eventSnapshot.companionEventId);

  var statusSection = CardService.newCardSection().setHeader('📅 Calendar Reminders & Gift Links');
  var dismissCelebrationButton = CardService.newTextButton()
    .setText('Not a celebration')
    .setTextButtonStyle(CardService.TextButtonStyle.BORDERLESS)
    .setOnClickAction(
      CardService.newAction()
        .setFunctionName('onDismissCelebration')
        .setParameters({
          calendarId: String(targetCalId),
          eventId: String(targetEvtId),
          title: String((event && event.summary) || recipientName || 'Event'),
          userLocale: String(userLocale || ''),
        })
    );
  var statusBtnSet = CardService.newButtonSet();

  if (eventIsReadOnly) {
    if (hasCompanionSnapshot) {
      statusSection.addWidget(
        CardService.newDecoratedText()
          .setText('<b>✅ Reminder Copy Active</b>')
          .setBottomLabel(
            'A personal editable copy was added to your primary calendar. Click Undo Enrichment to remove only that copy.'
          )
          .setWrapText(true)
      );

      statusBtnSet.addButton(
        CardService.newTextButton()
          .setText('Undo Enrichment')
          .setTextButtonStyle(CardService.TextButtonStyle.BORDERLESS)
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('onUndoEnrichCalendarEvent')
              .setParameters(eventActionParams)
          )
      );
      statusBtnSet.addButton(
        CardService.newTextButton()
          .setText('Edit Reminder Copy')
          .setTextButtonStyle(CardService.TextButtonStyle.BORDERLESS)
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('onOpenEditCelebration')
              .setParameters(
                Object.assign({}, eventActionParams, {
                  calendarId: String(eventSnapshot.companionCalendarId || 'primary'),
                  eventId: String(eventSnapshot.companionEventId),
                  isCompanionCopy: 'true',
                })
              )
          )
      );
    } else {
      statusSection.addWidget(
        CardService.newDecoratedText()
          .setText('<b>Read-only calendar event</b>')
          .setBottomLabel(
            'Direct edits are disabled on read-only calendars. Create an editable reminder copy below or edit the source in Google Contacts.'
          )
          .setWrapText(true)
      );

      statusBtnSet.addButton(
        CardService.newTextButton()
          .setText('Create Editable Reminder Copy')
          .setTextButtonStyle(CardService.TextButtonStyle.BORDERLESS)
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('onCreateEditableReminderCopy')
              .setParameters(eventActionParams)
          )
      );
      statusBtnSet.addButton(
        CardService.newTextButton()
          .setText('Open Google Contacts')
          .setTextButtonStyle(CardService.TextButtonStyle.BORDERLESS)
          .setOpenLink(CardService.newOpenLink().setUrl('https://contacts.google.com/'))
      );
    }
  } else if (alreadyEnriched) {
    var activeBadgeText =
      resolvedUserReminders.length > 0
        ? '<b>✅ Reminders Active</b>'
        : '<b>✅ Reminders Active (Alerts Off)</b>';
    var activeDetailText =
      resolvedUserReminders.length > 0
        ? 'Configured alerts: ' +
          resolvedUserReminders.join('d, ') +
          'd before • Original alarms kept.'
        : 'Yearly gift links are active on this event • Original alarms kept.';

    statusSection.addWidget(
      CardService.newDecoratedText()
        .setText(activeBadgeText)
        .setBottomLabel(activeDetailText)
        .setWrapText(true)
    );

    statusBtnSet.addButton(
      CardService.newTextButton()
        .setText('Undo Enrichment')
        .setTextButtonStyle(CardService.TextButtonStyle.BORDERLESS)
        .setOnClickAction(
          CardService.newAction()
            .setFunctionName('onUndoEnrichCalendarEvent')
            .setParameters(eventActionParams)
        )
    );
  } else {
    statusSection.addWidget(
      CardService.newDecoratedText()
        .setText('<b>Not yet added to this event</b>')
        .setBottomLabel(
          'Opening an event never edits your calendar. Your existing custom reminders stay untouched.'
        )
        .setWrapText(true)
    );

    statusBtnSet.addButton(
      CardService.newTextButton()
        .setText('Enrich Event')
        .setTextButtonStyle(CardService.TextButtonStyle.BORDERLESS)
        .setOnClickAction(
          CardService.newAction()
            .setFunctionName('onEnrichCalendarEvent')
            .setParameters(eventActionParams)
        )
    );
  }

  statusBtnSet.addButton(dismissCelebrationButton);

  if (!eventIsReadOnly && targetEvtId) {
    statusBtnSet.addButton(
      CardService.newTextButton()
        .setText('Edit Event')
        .setTextButtonStyle(CardService.TextButtonStyle.BORDERLESS)
        .setOnClickAction(
          CardService.newAction()
            .setFunctionName('onOpenEditCelebration')
            .setParameters(eventActionParams)
        )
    );
    statusBtnSet.addButton(
      CardService.newTextButton()
        .setText('Delete Event')
        .setTextButtonStyle(CardService.TextButtonStyle.BORDERLESS)
        .setOnClickAction(
          CardService.newAction()
            .setFunctionName('onDeleteCelebration')
            .setParameters(
              Object.assign({}, eventActionParams, {
                confirmed: 'false',
                title: String((event && event.summary) || recipientName || 'Event'),
              })
            )
        )
    );
  }

  if (sentRecord) {
    statusSection.addWidget(statusBtnSet);
    var sentYear =
      sentRecord.year ||
      (eventStartDate ? String(eventStartDate).slice(0, 4) : String(new Date().getFullYear()));
    var sentDetail = sentRecord.giftName || sentRecord.brand || '';
    var sentBottomLabel = sentDetail
      ? 'Reminders paused for ' + sentYear + ' • ' + sentDetail
      : 'Reminders paused for ' + sentYear + '. Undo anytime to restore reminders.';
    statusSection.addWidget(
      CardService.newDecoratedText()
        .setText('<b>✅ Gift Sent</b>')
        .setBottomLabel(escapeCardHtml(sentBottomLabel))
        .setWrapText(true)
    );
    statusSection.addWidget(
      CardService.newButtonSet().addButton(
        CardService.newTextButton()
          .setText('Undo Gift Sent')
          .setTextButtonStyle(CardService.TextButtonStyle.BORDERLESS)
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('onUndoMarkSent')
              .setParameters(eventActionParams)
          )
      )
    );
  } else {
    var markSentParams = Object.assign({}, eventActionParams);
    statusBtnSet.addButton(
      CardService.newTextButton()
        .setText('✓ Mark Gift as Sent')
        .setTextButtonStyle(CardService.TextButtonStyle.BORDERLESS)
        .setOnClickAction(
          CardService.newAction().setFunctionName('onManualMarkSent').setParameters(markSentParams)
        )
    );
    statusSection.addWidget(statusBtnSet);
  }

  card.addSection(statusSection);

  // --- SECTION 1: SUGGESTED GREETING + ONE-TAP SHARE (100% LOCAL) ---
  var digitalPartners = surfaceInfo.digitalGiftCards || [];
  var fallbackSavedProfile =
    !greetingOptions && recipientName ? getGasRecipientProfile(recipientName, userProps) : null;
  var selectedTone =
    (greetingOptions && greetingOptions.tone) ||
    (fallbackSavedProfile && fallbackSavedProfile.tone) ||
    'warm';
  var selectedRelationship =
    (greetingOptions && greetingOptions.relationship) ||
    (fallbackSavedProfile && fallbackSavedProfile.relationship) ||
    'friend';
  var selectedGiftNotes =
    greetingOptions && typeof greetingOptions.notes === 'string'
      ? greetingOptions.notes
      : greetingOptions && typeof greetingOptions.giftNotes === 'string'
        ? greetingOptions.giftNotes
        : fallbackSavedProfile && typeof fallbackSavedProfile.notes === 'string'
          ? fallbackSavedProfile.notes
          : '';
  selectedGiftNotes = String(selectedGiftNotes || '').slice(0, MAX_GAS_RECIPIENT_NOTE_LENGTH);
  var selectedInterestTags = sanitizeGasRecipientTags(
    greetingOptions && greetingOptions.tags !== undefined
      ? greetingOptions.tags
      : fallbackSavedProfile && fallbackSavedProfile.tags !== undefined
        ? fallbackSavedProfile.tags
        : []
  );
  var selectedClaimLink = sanitizeGasClaimLink(
    greetingOptions && typeof greetingOptions.claimLink === 'string'
      ? greetingOptions.claimLink
      : '',
    core
  );
  var includeGiftLink = !(
    greetingOptions &&
    (greetingOptions.includeGiftLink === false || greetingOptions.includeGiftLink === 'false')
  );
  var parsedVariantIndex =
    greetingOptions && greetingOptions.variantIndex !== undefined
      ? parseInt(greetingOptions.variantIndex, 10)
      : 0;
  var selectedVariantIndex =
    isNaN(parsedVariantIndex) || parsedVariantIndex < 0 ? 0 : parsedVariantIndex;
  var suggestedGreeting =
    (greetingOptions && greetingOptions.greeting) ||
    (core && typeof core.generateGreeting === 'function'
      ? core.generateGreeting({
          recipientName: recipientName,
          celebrationType: celebrationType,
          tone: selectedTone,
          relationship: selectedRelationship,
          variantIndex: selectedVariantIndex,
          milestoneNumber: milestoneNumber !== null ? milestoneNumber : undefined,
        })
      : 'Happy Celebration, ' + recipientName + '!');

  var defaultShareTab = surfaceInfo.isNorthAmerica ? 'flowers' : 'giftcards';
  var shareGiftCtx =
    core && typeof core.resolveShareGiftContext === 'function'
      ? core.resolveShareGiftContext({
          region: surfaceInfo.region,
          locale: userLocale,
          isNorthAmerica: surfaceInfo.isNorthAmerica,
          activeTab: defaultShareTab,
          includeGiftLink: includeGiftLink,
          digitalPartners: digitalPartners,
          selectedAmount: 25,
          selectedItem: bestsellers.length > 0 ? bestsellers[0] : null,
          surface: 'gas_addon',
          occasion: occasionCategory,
          recipientName: recipientName,
          affiliateId: affiliateId,
          slot: 'slot1',
        })
      : { giftLink: '', brandName: undefined, amount: undefined, source: 'none' };
  var defaultShareGiftUrl = (shareGiftCtx && shareGiftCtx.giftLink) || '';

  var emailSubject = buildGreetingEmailSubject(celebrationType, recipientName);
  var greetingSection = CardService.newCardSection().setHeader('💬 Suggested Greeting');

  var greetingActionParams = {
    recipientName: String(recipientName),
    celebrationType: String(celebrationType),
    occasionCategory: String(occasionCategory),
    milestoneNumber: milestoneNumber !== null ? String(milestoneNumber) : '',
    milestoneLabel: String(milestoneLabel || ''),
    isMilestone: isMilestone ? 'true' : 'false',
    calendarId: String(calendarId || 'primary'),
    eventId: String(eventId || (event && event.id) || ''),
    currentTone: String(selectedTone),
    relationship: String(selectedRelationship),
    variantIndex: String(selectedVariantIndex),
    giftLink: String(defaultShareGiftUrl || ''),
    giftBrandName: String((shareGiftCtx && shareGiftCtx.brandName) || ''),
    giftAmount:
      shareGiftCtx && shareGiftCtx.amount !== undefined ? String(shareGiftCtx.amount) : '',
    emailSubject: String(emailSubject),
    userLocale: String(userLocale || ''),
    includeGiftLink: includeGiftLink ? 'true' : 'false',
  };
  if (typeof CardService.newTextInput === 'function') {
    var greetingTextInput = CardService.newTextInput()
      .setFieldName('greetingText')
      .setTitle('Edit Greeting')
      .setMultiline(true)
      .setValue(suggestedGreeting);
    greetingSection.addWidget(greetingTextInput);
  }

  var greetingBtnSet = CardService.newButtonSet()
    .addButton(
      CardService.newTextButton()
        .setText('🔄 Regenerate')
        .setTextButtonStyle(CardService.TextButtonStyle.BORDERLESS)
        .setOnClickAction(
          CardService.newAction()
            .setFunctionName('onRegenerateGreeting')
            .setParameters(greetingActionParams)
        )
    )
    .addButton(
      CardService.newTextButton()
        .setText('💬 WhatsApp')
        .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
        .setOnClickOpenLinkAction(
          CardService.newAction()
            .setFunctionName('onShareGreetingWhatsApp')
            .setParameters(greetingActionParams)
        )
    )
    .addButton(
      CardService.newTextButton()
        .setText('✉️ Email')
        .setTextButtonStyle(CardService.TextButtonStyle.BORDERLESS)
        .setOnClickOpenLinkAction(
          CardService.newAction()
            .setFunctionName('onShareGreetingEmail')
            .setParameters(greetingActionParams)
        )
    );

  greetingSection.addWidget(greetingBtnSet);

  if (typeof CardService.newSelectionInput === 'function') {
    var shareToggleType =
      CardService.SelectionInputType && CardService.SelectionInputType.SWITCH
        ? CardService.SelectionInputType.SWITCH
        : CardService.SelectionInputType.CHECK_BOX;
    var shareLinkToggle = CardService.newSelectionInput()
      .setType(shareToggleType)
      .setFieldName('includeGiftLink')
      .setTitle(
        defaultShareGiftUrl ? 'Share Link (Gift link included)' : 'Share Link (Greeting only)'
      )
      .addItem('Include gift link', 'true', includeGiftLink);
    if (typeof shareLinkToggle.setOnChangeAction === 'function') {
      shareLinkToggle.setOnChangeAction(
        CardService.newAction()
          .setFunctionName('onToggleShareGiftLink')
          .setParameters(greetingActionParams)
      );
    }
    greetingSection.addWidget(shareLinkToggle);
  }

  if (typeof CardService.newSelectionInput === 'function') {
    var toneSelector = CardService.newSelectionInput()
      .setType(CardService.SelectionInputType.DROPDOWN)
      .setFieldName('greetingTone')
      .setTitle('Greeting Tone')
      .addItem('Warm', 'warm', selectedTone === 'warm')
      .addItem('Fun', 'fun', selectedTone === 'fun')
      .addItem('Formal', 'formal', selectedTone === 'formal');
    if (typeof toneSelector.setOnChangeAction === 'function') {
      toneSelector.setOnChangeAction(
        CardService.newAction()
          .setFunctionName('onSelectGreetingTone')
          .setParameters(greetingActionParams)
      );
    }
    greetingSection.addWidget(toneSelector);

    var relationshipSelector = CardService.newSelectionInput()
      .setType(CardService.SelectionInputType.DROPDOWN)
      .setFieldName('recipientRelationship')
      .setTitle('Relationship')
      .addItem('Friend', 'friend', selectedRelationship === 'friend')
      .addItem('Family', 'family', selectedRelationship === 'family')
      .addItem('Partner', 'partner', selectedRelationship === 'partner')
      .addItem('Colleague', 'colleague', selectedRelationship === 'colleague')
      .addItem('Client', 'client', selectedRelationship === 'client');
    if (typeof relationshipSelector.setOnChangeAction === 'function') {
      relationshipSelector.setOnChangeAction(
        CardService.newAction()
          .setFunctionName('onSelectRelationship')
          .setParameters(greetingActionParams)
      );
    }
    greetingSection.addWidget(relationshipSelector);
  }

  if (typeof CardService.newTextInput === 'function') {
    var interestTagsInput = CardService.newTextInput()
      .setFieldName('interestTags')
      .setTitle('Interest Tags')
      .setValue(selectedInterestTags.join(', '));
    if (typeof interestTagsInput.setHint === 'function') {
      interestTagsInput.setHint('Comma-separated (e.g., coffee, orchids, travel)');
    }
    greetingSection.addWidget(interestTagsInput);

    var giftNotesInput = CardService.newTextInput()
      .setFieldName('giftNotes')
      .setTitle('Gift Notes & Ideas')
      .setMultiline(true)
      .setValue(selectedGiftNotes);
    greetingSection.addWidget(giftNotesInput);

    var savedTargetBudget =
      savedProfileForCatalog && savedProfileForCatalog.targetBudget !== undefined
        ? savedProfileForCatalog.targetBudget
        : null;
    if (typeof CardService.newSelectionInput === 'function') {
      var targetBudgetTier = typeof savedTargetBudget === 'string' ? savedTargetBudget : '';
      var targetBudgetSelector = CardService.newSelectionInput()
        .setType(CardService.SelectionInputType.DROPDOWN)
        .setFieldName('targetBudget')
        .setTitle('Target Budget')
        .addItem('No Saved Budget', '', targetBudgetTier === '')
        .addItem('Under $30', 'under_30', targetBudgetTier === 'under_30')
        .addItem('Under $60', 'under_60', targetBudgetTier === 'under_60')
        .addItem('$80+', '80_plus', targetBudgetTier === '80_plus');
      greetingSection.addWidget(targetBudgetSelector);
    }

    var targetBudgetCustomInput = CardService.newTextInput()
      .setFieldName('targetBudgetCustom')
      .setTitle('Custom Target Budget ($)')
      .setValue(
        typeof savedTargetBudget === 'number' && isFinite(savedTargetBudget)
          ? String(savedTargetBudget)
          : ''
      );
    if (typeof targetBudgetCustomInput.setHint === 'function') {
      targetBudgetCustomInput.setHint('Optional custom dollar amount (e.g. 50)');
    }
    greetingSection.addWidget(targetBudgetCustomInput);

    var savedGiftIdeas =
      savedProfileForCatalog && Array.isArray(savedProfileForCatalog.giftIdeas)
        ? savedProfileForCatalog.giftIdeas
        : [];
    for (var gi = 0; gi < savedGiftIdeas.length; gi++) {
      var ideaItem = savedGiftIdeas[gi];
      var pricePart =
        typeof ideaItem.estimatedPrice === 'number' && isFinite(ideaItem.estimatedPrice)
          ? ' · $' +
            (Math.floor(ideaItem.estimatedPrice) === ideaItem.estimatedPrice
              ? String(ideaItem.estimatedPrice)
              : ideaItem.estimatedPrice.toFixed(2))
          : '';
      var statusLabel =
        ideaItem.status === 'ordered'
          ? 'Ordered'
          : ideaItem.status === 'planned'
            ? 'Planned'
            : 'Idea';
      var bottomParts = [statusLabel];
      if (ideaItem.url) {
        bottomParts.push(ideaItem.url.replace(/^https?:\/\//i, '').split('/')[0]);
      }
      if (ideaItem.note) {
        bottomParts.push(ideaItem.note);
      }
      if (typeof CardService.newDecoratedText === 'function') {
        var ideaRowWidget = CardService.newDecoratedText()
          .setText(ideaItem.name + pricePart)
          .setBottomLabel(bottomParts.join(' · '))
          .setWrapText(true);
        if (ideaItem.url && typeof CardService.newOpenLink === 'function') {
          var openLinkObj = CardService.newOpenLink().setUrl(ideaItem.url);
          if (typeof ideaRowWidget.setButton === 'function') {
            ideaRowWidget.setButton(
              CardService.newTextButton().setText('Open').setOpenLink(openLinkObj)
            );
          } else if (typeof ideaRowWidget.setOpenLink === 'function') {
            ideaRowWidget.setOpenLink(openLinkObj);
          }
        }
        greetingSection.addWidget(ideaRowWidget);
      }
      if (typeof CardService.newButtonSet === 'function') {
        var ideaParams = {};
        for (var ipk in greetingActionParams) {
          if (Object.prototype.hasOwnProperty.call(greetingActionParams, ipk)) {
            ideaParams[ipk] = greetingActionParams[ipk];
          }
        }
        ideaParams.ideaId = String(ideaItem.id);
        var ideaBtnSet = CardService.newButtonSet();
        if (ideaItem.status !== 'ordered') {
          ideaBtnSet.addButton(
            CardService.newTextButton()
              .setText(ideaItem.status === 'planned' ? 'Set Idea' : 'Set Planned')
              .setTextButtonStyle(CardService.TextButtonStyle.BORDERLESS)
              .setOnClickAction(
                CardService.newAction()
                  .setFunctionName('onToggleGasGiftIdeaStatus')
                  .setParameters(ideaParams)
              )
          );
          ideaBtnSet.addButton(
            CardService.newTextButton()
              .setText('Mark Ordered')
              .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
              .setOnClickAction(
                CardService.newAction()
                  .setFunctionName('onMarkGasGiftIdeaOrdered')
                  .setParameters(ideaParams)
              )
          );
        }
        ideaBtnSet.addButton(
          CardService.newTextButton()
            .setText('Delete')
            .setTextButtonStyle(CardService.TextButtonStyle.BORDERLESS)
            .setOnClickAction(
              CardService.newAction()
                .setFunctionName('onDeleteGasGiftIdea')
                .setParameters(ideaParams)
            )
        );
        greetingSection.addWidget(ideaBtnSet);
      }
    }

    if (savedGiftIdeas.length < MAX_GAS_RECIPIENT_GIFT_IDEAS) {
      var giftIdeaNameInput = CardService.newTextInput()
        .setFieldName('giftIdeaName')
        .setTitle('Add Gift Idea — Item Name')
        .setValue('');
      greetingSection.addWidget(giftIdeaNameInput);

      var giftIdeaUrlInput = CardService.newTextInput()
        .setFieldName('giftIdeaUrl')
        .setTitle('Product Link (https://..., optional)')
        .setValue('');
      greetingSection.addWidget(giftIdeaUrlInput);

      var giftIdeaPriceInput = CardService.newTextInput()
        .setFieldName('giftIdeaPrice')
        .setTitle('Estimated Price ($, optional)')
        .setValue('');
      greetingSection.addWidget(giftIdeaPriceInput);

      if (typeof CardService.newSelectionInput === 'function') {
        var giftIdeaStatusInput = CardService.newSelectionInput()
          .setType(CardService.SelectionInputType.DROPDOWN)
          .setFieldName('giftIdeaStatus')
          .setTitle('Gift Idea Status')
          .addItem('Planned', 'planned', true)
          .addItem('Idea', 'idea', false);
        greetingSection.addWidget(giftIdeaStatusInput);
      }

      if (typeof CardService.newButtonSet === 'function') {
        greetingSection.addWidget(
          CardService.newButtonSet().addButton(
            CardService.newTextButton()
              .setText('+ Add Gift Idea')
              .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
              .setOnClickAction(
                CardService.newAction()
                  .setFunctionName('onAddGasGiftIdea')
                  .setParameters(greetingActionParams)
              )
          )
        );
      }
    }

    var claimLinkInput = CardService.newTextInput()
      .setFieldName('claimLink')
      .setTitle('Claim Link (optional)')
      .setValue(selectedClaimLink);
    if (typeof claimLinkInput.setHint === 'function') {
      claimLinkInput.setHint('Attached when sharing your greeting');
    }
    greetingSection.addWidget(claimLinkInput);
  }

  if (typeof CardService.newSelectionInput === 'function') {
    var recipientLeadOverride = getRecipientReminderDays(recipientName, userProps);
    var recipientLeadType =
      CardService.SelectionInputType &&
      (CardService.SelectionInputType.CHECK_BOX || CardService.SelectionInputType.CHECKBOX);
    var recipientLeadInput = CardService.newSelectionInput().setFieldName('recipientReminderDays');
    if (recipientLeadType && typeof recipientLeadInput.setType === 'function') {
      recipientLeadInput.setType(recipientLeadType);
    }
    var effectiveLeadDays = resolveEffectiveReminderDays(
      recipientName,
      resolvedUserReminders,
      userProps
    );
    if (typeof recipientLeadInput.setTitle === 'function') {
      recipientLeadInput.setTitle(
        Array.isArray(recipientLeadOverride) && recipientLeadOverride.length > 0
          ? 'Custom Reminder Lead Times (Active: ' + recipientLeadOverride.join('d, ') + 'd)'
          : 'Custom Reminder Lead Times (Default: ' +
              (effectiveLeadDays.length > 0 ? effectiveLeadDays.join('d, ') + 'd' : 'muted') +
              ')'
      );
    }
    var leadDayChoices = [
      { label: '14 Days Before', value: 14 },
      { label: '7 Days Before', value: 7 },
      { label: '3 Days Before', value: 3 },
      { label: '1 Day Before', value: 1 },
      { label: 'Same Day', value: 0 },
    ];
    for (var ldi = 0; ldi < leadDayChoices.length; ldi++) {
      var ldChoice = leadDayChoices[ldi];
      var isLeadSelected = Boolean(
        Array.isArray(recipientLeadOverride) && recipientLeadOverride.indexOf(ldChoice.value) !== -1
      );
      recipientLeadInput.addItem(ldChoice.label, String(ldChoice.value), isLeadSelected);
    }
    greetingSection.addWidget(recipientLeadInput);
  }

  var saveProfileBtnSet = CardService.newButtonSet().addButton(
    CardService.newTextButton()
      .setText('Save Recipient Profile')
      .setTextButtonStyle(CardService.TextButtonStyle.BORDERLESS)
      .setOnClickAction(
        CardService.newAction()
          .setFunctionName('onSaveRecipientProfile')
          .setParameters(
            Object.assign({}, greetingActionParams, {
              hasRecipientReminderDaysControl: 'true',
            })
          )
      )
  );
  greetingSection.addWidget(saveProfileBtnSet);

  configureCollapsibleSection(greetingSection, 2);
  card.addSection(greetingSection);

  var filterActionParams = {
    calendarId: String(targetCalId),
    eventId: String(targetEvtId),
    recipientName: String(recipientName),
    celebrationType: String(celebrationType),
    occasionCategory: String(occasionCategory),
    milestoneNumber: milestoneNumber !== null ? String(milestoneNumber) : '',
    milestoneLabel: String(milestoneLabel || ''),
    isMilestone: isMilestone ? 'true' : 'false',
    userLocale: String(userLocale || ''),
    currentTone: String(selectedTone),
    relationship: String(selectedRelationship),
    deliveryDate: String(deliveryDateForUrls || ''),
    deliveryZip: String(activeDeliveryZip || ''),
    floralCategory: String(activeFloralPrefs.floralCategory || ''),
    floralColors: activeFloralPrefs.colors.join(','),
    floralStemTypes: activeFloralPrefs.stemTypes.join(','),
    vaseIncluded: activeFloralPrefs.vaseIncluded ? 'true' : 'false',
    petSafe: activeFloralPrefs.petSafe ? 'true' : 'false',
  };

  // Helper to build the CardService budget filter dropdown widget
  function buildBudgetFilterDropdownWidget() {
    if (typeof CardService.newSelectionInput !== 'function') return null;
    var budgetPresets =
      core && typeof core.getActiveBudgetPresets === 'function'
        ? core.getActiveBudgetPresets({
            region: surfaceInfo.region,
            activeBudget: activeBudgetFilter,
            surface: 'gas',
          })
        : [
            { value: 'all', label: 'All Budgets' },
            { value: 'under_90', label: 'Under $90' },
            { value: '90_to_110', label: '$90-$110' },
            { value: '110_plus', label: '$110+' },
          ];
    var budgetDropdown = CardService.newSelectionInput()
      .setType(CardService.SelectionInputType.DROPDOWN)
      .setTitle('Budget Filter')
      .setFieldName('budgetFilter');
    for (var bi = 0; bi < budgetPresets.length; bi++) {
      var bp = budgetPresets[bi];
      budgetDropdown.addItem(bp.label, bp.value, activeBudgetFilter === bp.value);
    }
    if (typeof budgetDropdown.setOnChangeAction === 'function') {
      budgetDropdown.setOnChangeAction(
        CardService.newAction()
          .setFunctionName('onSelectBudgetFilter')
          .setParameters(filterActionParams)
      );
    }
    return budgetDropdown;
  }

  var addresslessPartners =
    core && typeof core.getAddresslessPartners === 'function'
      ? core.getAddresslessPartners({ region: surfaceInfo.region })
      : [];
  var hasAddresslessSection =
    addresslessPartners.length > 0 && core && typeof core.buildAddresslessGiftUrl === 'function';
  var showFloristSection =
    !isGlobalManualMode &&
    (bestsellers.length > 0 || activeFloralCount > 0 || Boolean(activeDeliveryZip));
  var floralDemotedToBottom = Boolean(shouldPrioritizeDigital && unifiedGiftCards.length > 0);
  var primaryGiftCategory = 'none';
  if (!shouldPrioritizeDigital && !isGlobalManualMode && bestsellers.length > 0) {
    primaryGiftCategory = 'florist';
  } else if (unifiedGiftCards.length > 0) {
    primaryGiftCategory = 'gift_card';
  } else if (hasAddresslessSection) {
    primaryGiftCategory = 'addressless';
  }
  var budgetFilterTargetSection = 'empty';
  if (floralDemotedToBottom) {
    budgetFilterTargetSection = 'gift_card';
  } else if (showFloristSection) {
    budgetFilterTargetSection = 'florist';
  } else if (unifiedGiftCards.length > 0) {
    budgetFilterTargetSection = 'gift_card';
  }
  var budgetDropdownAdded = false;

  // --- SECTION 1: TOP FLORISTONE BOUQUETS ($79.95+, US & CANADA) ---
  var floristSection = null;
  if (showFloristSection) {
    var floristHeader = surfaceInfo.isNorthAmerica
      ? '🌸 Top 3 FloristOne Flower Bouquets'
      : '🌸 FloristOne Flower Bouquets (US & Canada Only)';
    floristSection = CardService.newCardSection().setHeader(floristHeader);
    var floristWidgetCount = 0;
    var visibleCountThroughBouquet1 = 0;
    var addFloristWidget = function (widget) {
      floristSection.addWidget(widget);
      floristWidgetCount += 1;
    };

    var bannerDeliveryPolicy =
      baseDeliveryPolicy &&
      baseDeliveryPolicy.isBlockedDate &&
      deliveryPolicy &&
      !deliveryPolicy.isBlockedDate
        ? baseDeliveryPolicy
        : deliveryPolicy;
    var policyTopLabel = !surfaceInfo.isNorthAmerica
      ? '⚠️ US & Canada Delivery Only'
      : bannerDeliveryPolicy.holidayName
        ? '⚠️ Holiday Closure (' + bannerDeliveryPolicy.holidayName + ')'
        : bannerDeliveryPolicy.cutoffStatus === 'sunday_closed' ||
            bannerDeliveryPolicy.cutoffStatus === 'scheduled_sunday'
          ? '⚠️ Sunday Florist Delivery Closed'
          : bannerDeliveryPolicy.cutoffStatus === 'past'
            ? '⚠️ Event Date Passed'
            : bannerDeliveryPolicy.recommendDigitalGiftCard
              ? '⚠️ Same-Day Cutoff Passed'
              : '🇺🇸🇨🇦 US & Canada Delivery Policy';

    if (!budgetDropdownAdded && budgetFilterTargetSection === 'florist') {
      var floristBudgetWidget = buildBudgetFilterDropdownWidget();
      if (floristBudgetWidget) {
        addFloristWidget(floristBudgetWidget);
        budgetDropdownAdded = true;
      }
    }

    var policyBottomText = bannerDeliveryPolicy.cutoffNotice || deliveryPolicy.cutoffNotice;
    if (deliveryPolicy.cutoffCountdownLabel) {
      policyBottomText = policyBottomText + ' • ' + deliveryPolicy.cutoffCountdownLabel;
    }

    addFloristWidget(
      CardService.newDecoratedText()
        .setTopLabel(policyTopLabel)
        .setText('<b>' + deliveryPolicy.scopeAndFeeNotice + '</b>')
        .setBottomLabel(policyBottomText)
        .setWrapText(true)
    );

    if (surfaceInfo.isNorthAmerica && typeof CardService.newDatePicker === 'function') {
      var gasDatePicker = CardService.newDatePicker()
        .setFieldName('deliveryDate')
        .setTitle('Delivery Date');
      if (selectedDeliveryDate && typeof gasDatePicker.setValueInMsSinceEpoch === 'function') {
        var isoParts = String(selectedDeliveryDate).match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (isoParts) {
          gasDatePicker.setValueInMsSinceEpoch(
            Date.UTC(
              parseInt(isoParts[1], 10),
              parseInt(isoParts[2], 10) - 1,
              parseInt(isoParts[3], 10)
            )
          );
        }
      }
      if (typeof gasDatePicker.setOnChangeAction === 'function') {
        gasDatePicker.setOnChangeAction(
          CardService.newAction()
            .setFunctionName('onSelectDeliveryDate')
            .setParameters(filterActionParams)
        );
      }
      addFloristWidget(gasDatePicker);
    }

    var gasShiftAlternatives =
      deliveryPolicy &&
      Array.isArray(deliveryPolicy.alternativeDates) &&
      deliveryPolicy.alternativeDates.length > 0
        ? deliveryPolicy.alternativeDates
        : baseDeliveryPolicy &&
            Array.isArray(baseDeliveryPolicy.alternativeDates) &&
            baseDeliveryPolicy.alternativeDates.length > 0
          ? baseDeliveryPolicy.alternativeDates
          : [];
    if (surfaceInfo.isNorthAmerica && gasShiftAlternatives.length > 0) {
      var shiftBtnSet = CardService.newButtonSet();
      gasShiftAlternatives.slice(0, 2).forEach(function (alt) {
        if (!alt || !alt.date) return;
        var shiftParams = {};
        var fpKeys = Object.keys(filterActionParams);
        for (var k = 0; k < fpKeys.length; k++) {
          shiftParams[fpKeys[k]] = filterActionParams[fpKeys[k]];
        }
        shiftParams.deliveryDate = alt.date;
        var isAltSelected = selectedDeliveryDate === alt.date;
        var shiftLabel =
          (isAltSelected ? '✓ ' : '') +
          (alt.kind === 'next_available'
            ? 'Next available (' + (alt.label || alt.date) + ')'
            : alt.label || alt.shortLabel || alt.date);
        shiftBtnSet.addButton(
          CardService.newTextButton()
            .setText(shiftLabel)
            .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
            .setOnClickAction(
              CardService.newAction()
                .setFunctionName('onShiftDeliveryDate')
                .setParameters(shiftParams)
            )
        );
      });
      addFloristWidget(shiftBtnSet);
    }

    if (bannerDeliveryPolicy.recommendDigitalGiftCard && bannerDeliveryPolicy.digitalFallbackCta) {
      var policyFallbackUrl = '';
      if (digitalPartners.length > 0 && core && typeof core.buildPartnerUrl === 'function') {
        policyFallbackUrl = core.buildPartnerUrl(digitalPartners[0].id, {
          amount: 25,
          surface: 'gas_addon',
          occasion: occasionCategory,
          recipientName: recipientName,
        });
      }
      if (!policyFallbackUrl && unifiedGiftCards.length > 0) {
        policyFallbackUrl = buildGasGiftCardUrl(unifiedGiftCards[0], 25);
      }
      if (policyFallbackUrl) {
        addFloristWidget(
          CardService.newButtonSet().addButton(
            CardService.newTextButton()
              .setText(bannerDeliveryPolicy.digitalFallbackCta)
              .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
              .setOpenLink(
                CardService.newOpenLink()
                  .setUrl(policyFallbackUrl)
                  .setOpenAs(CardService.OpenAs.FULL_SIZE)
              )
          )
        );
      }
    }

    if (bestsellers.length === 0) {
      addFloristWidget(
        CardService.newDecoratedText()
          .setText('<b>No bouquets match your active filters.</b>')
          .setBottomLabel('Reset floral or budget filters to see all curated bouquets.')
          .setWrapText(true)
      );
      addFloristWidget(
        CardService.newButtonSet().addButton(
          CardService.newTextButton()
            .setText('Clear all filters')
            .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
            .setOnClickAction(
              CardService.newAction()
                .setFunctionName('onClearFloralFilters')
                .setParameters(filterActionParams)
            )
        )
      );
    }

    if (hasSavedShippingDetails) {
      addFloristWidget(
        CardService.newDecoratedText()
          .setTopLabel('📋 Ready for FloristOne Checkout')
          .setText('<b>Checkout Copy Summary</b>')
          .setBottomLabel('Select & copy details below before opening FloristOne.')
          .setWrapText(true)
      );
      if (typeof CardService.newTextInput === 'function') {
        if (formattedCheckoutAddress) {
          addFloristWidget(
            CardService.newTextInput()
              .setFieldName('checkoutCopyAddress')
              .setTitle('Full Shipping Address (copy)')
              .setMultiline(true)
              .setValue(formattedCheckoutAddress)
          );
        }
        if (activeRecipientPhone) {
          addFloristWidget(
            CardService.newTextInput()
              .setFieldName('checkoutCopyPhone')
              .setTitle('Recipient Phone (copy)')
              .setValue(activeRecipientPhone)
          );
        }
        if (suggestedGreeting) {
          addFloristWidget(
            CardService.newTextInput()
              .setFieldName('checkoutCopyCardNote')
              .setTitle('Card Note (copy)')
              .setMultiline(true)
              .setValue(suggestedGreeting)
          );
        }
      }
    }

    bestsellers.slice(0, 3).forEach(function (item, index) {
      // 1. Bouquet Thumbnail Image
      if (typeof CardService.newImage === 'function' && (item.thumbnailImage || item.detailImage)) {
        try {
          addFloristWidget(
            CardService.newImage()
              .setImageUrl(item.thumbnailImage || item.detailImage)
              .setAltText(item.name || 'Bouquet')
          );
        } catch (_) {}
      }

      // 2. Compact Title, Single Price Label & Structured Attribute Tags
      var attrLabels = [];
      if (item.vaseIncluded) attrLabels.push('Vase Included');
      if (item.petSafe) attrLabels.push('Pet-Safe');
      var attrSuffix = attrLabels.length > 0 ? ' • ' + attrLabels.join(' • ') : '';
      var formattedPrice =
        typeof item.price === 'number' && isFinite(item.price)
          ? '$' + item.price.toFixed(2) + ' • US & Canada' + attrSuffix
          : 'US & Canada' + attrSuffix;
      var titleDecor = CardService.newDecoratedText()
        .setText('<b>' + (index + 1) + '. ' + (item.name || 'Bouquet') + '</b>')
        .setBottomLabel(formattedPrice)
        .setWrapText(true);
      addFloristWidget(titleDecor);

      // 3. 1-Click Order Button (HTTPS + gas_addon surface attribution, validated ZIP forwarded)
      var slot = 'slot' + (index + 1);
      var httpsCartUrl =
        core && typeof core.getFloristOneCartUrl === 'function'
          ? core.getFloristOneCartUrl(item.id, {
              affiliateId: affiliateId,
              surface: 'gas_addon',
              occasion: occasionCategory,
              slot: slot,
              deliveryDate: deliveryDateForUrls,
              now: localNow,
              region: resolvedRegion,
              deliveryZip: validDeliveryZip,
            })
          : core.buildGiftUrl(
              item.id,
              undefined,
              'gas_addon__' + occasionCategory + '__' + slot,
              undefined,
              affiliateId,
              undefined,
              deliveryDateForUrls
                ? { deliveryDate: deliveryDateForUrls, now: localNow, region: resolvedRegion }
                : undefined
            );
      var bouquetName = item && typeof item.name === 'string' ? item.name.trim() : '';
      var orderButtonLabel = bouquetName
        ? '🛒 Order on FloristOne: ' + bouquetName
        : '🛒 Order on FloristOne';
      var orderButtonStyle =
        primaryGiftCategory === 'florist' && index === 0
          ? CardService.TextButtonStyle.FILLED
          : CardService.TextButtonStyle.OUTLINED;
      var orderBtnSet = CardService.newButtonSet().addButton(
        CardService.newTextButton()
          .setText(orderButtonLabel)
          .setTextButtonStyle(orderButtonStyle)
          .setOpenLink(
            CardService.newOpenLink().setUrl(httpsCartUrl).setOpenAs(CardService.OpenAs.FULL_SIZE)
          )
      );

      addFloristWidget(orderBtnSet);
      if (index === 0) {
        visibleCountThroughBouquet1 = floristWidgetCount;
      }
    });

    var shouldExpandBouquet1AboveFold =
      surfaceInfo.isNorthAmerica && !floralDemotedToBottom && visibleCountThroughBouquet1 > 0;
    if (bestsellers.length > 1 || !surfaceInfo.isNorthAmerica || floralDemotedToBottom) {
      configureCollapsibleSection(
        floristSection,
        shouldExpandBouquet1AboveFold ? visibleCountThroughBouquet1 : 1
      );
    }
  }

  // --- SECTION 2: GIFT CARDS ($15-$100 TIERS, BUDGET-FILTERED) ---
  var giftCardSection = null;
  if (unifiedGiftCards.length > 0) {
    var gcHeader = surfaceInfo.isNorthAmerica
      ? '🎁 Digital Gift Cards ($15–$100)'
      : '🌍 Global Digital Gift Cards ($15–$100)';
    giftCardSection = CardService.newCardSection().setHeader(gcHeader);

    if (!budgetDropdownAdded && budgetFilterTargetSection === 'gift_card') {
      var gcBudgetWidget = buildBudgetFilterDropdownWidget();
      if (gcBudgetWidget) {
        giftCardSection.addWidget(gcBudgetWidget);
        budgetDropdownAdded = true;
      }
    }

    giftCardSection.addWidget(
      CardService.newDecoratedText()
        .setText(
          surfaceInfo.isNorthAmerica
            ? '<b>Instant email delivery • Budget-friendly options</b>'
            : '<b>Globally redeemable eGifts available for your region</b>'
        )
        .setBottomLabel(
          deliveryPolicy.recommendDigitalGiftCard && deliveryPolicy.digitalFallbackCta
            ? deliveryPolicy.digitalFallbackCta
            : 'Pick a $15, $25, $50, or $100 tier to open checkout in 1 click.'
        )
        .setWrapText(true)
    );

    var fallbackAmounts =
      core && Array.isArray(core.STANDARD_AMOUNTS) && core.STANDARD_AMOUNTS.length > 0
        ? core.STANDARD_AMOUNTS
        : [15, 25, 50, 100];
    unifiedGiftCards.forEach(function (gcItem, gcIndex) {
      giftCardSection.addWidget(
        CardService.newDecoratedText()
          .setText((gcItem.logoEmoji || '🎁') + ' <b>' + gcItem.name + '</b>')
          .setBottomLabel(
            (gcItem.isGlobal ? '🌍 ' : '🇺🇸 ') +
              (gcItem.regionLabel || 'US & Canada') +
              ' • ' +
              (gcItem.subtitle || gcItem.description || 'Instant digital delivery')
          )
          .setWrapText(true)
      );

      var itemAmounts =
        Array.isArray(gcItem.matchingAmounts) && gcItem.matchingAmounts.length > 0
          ? gcItem.matchingAmounts
          : fallbackAmounts;
      var gcPreferredAmt = gcItem.defaultAmount || 25;
      var gcPrimaryAmt =
        itemAmounts.indexOf(gcPreferredAmt) !== -1 ? gcPreferredAmt : itemAmounts[0];
      var tierBtnSet = CardService.newButtonSet();
      itemAmounts.forEach(function (amt) {
        var gcUrl = buildGasGiftCardUrl(gcItem, amt);
        if (gcUrl) {
          var gcBtnStyle =
            gcIndex === 0 && amt === gcPrimaryAmt
              ? primaryGiftCategory === 'gift_card'
                ? CardService.TextButtonStyle.FILLED
                : CardService.TextButtonStyle.OUTLINED
              : CardService.TextButtonStyle.BORDERLESS;
          var btn = CardService.newTextButton()
            .setText(formatGiftCardButtonLabel(gcItem, amt))
            .setTextButtonStyle(gcBtnStyle)
            .setOpenLink(
              CardService.newOpenLink().setUrl(gcUrl).setOpenAs(CardService.OpenAs.FULL_SIZE)
            );
          tierBtnSet.addButton(btn);
        }
      });
      giftCardSection.addWidget(tierBtnSet);
    });

    configureCollapsibleSection(giftCardSection, shouldPrioritizeDigital ? 5 : 3);
  }

  var addresslessSection = null;
  if (hasAddresslessSection) {
    var addrPartner = addresslessPartners[0];
    var addrAmounts =
      Array.isArray(addrPartner.supportedAmounts) && addrPartner.supportedAmounts.length > 0
        ? addrPartner.supportedAmounts
        : [25, 50, 75, 100];
    var addrDefaultAmt =
      addrAmounts.indexOf(addrPartner.defaultAmount) !== -1
        ? addrPartner.defaultAmount
        : addrAmounts[0];
    addresslessSection = CardService.newCardSection().setHeader('🎁 Send Without Address');
    addresslessSection.addWidget(
      CardService.newDecoratedText()
        .setText('<b>' + (addrPartner.name || 'No Address Needed Gift Link') + '</b>')
        .setBottomLabel(
          addrPartner.tagline || 'Recipient enters their own address and can swap their gift'
        )
        .setWrapText(true)
    );
    var addrBtnSet = CardService.newButtonSet();
    addrAmounts.forEach(function (amt) {
      var addrUrl = core.buildAddresslessGiftUrl(addrPartner.id, {
        amount: amt,
        surface: 'gas_addon',
        occasion: occasionCategory,
        slot: 'addressless',
      });
      if (addrUrl) {
        var addrBtnStyle =
          amt === addrDefaultAmt
            ? primaryGiftCategory === 'addressless'
              ? CardService.TextButtonStyle.FILLED
              : CardService.TextButtonStyle.OUTLINED
            : CardService.TextButtonStyle.BORDERLESS;
        addrBtnSet.addButton(
          CardService.newTextButton()
            .setText('Send $' + amt + ' Gift Link')
            .setTextButtonStyle(addrBtnStyle)
            .setOpenLink(
              CardService.newOpenLink().setUrl(addrUrl).setOpenAs(CardService.OpenAs.FULL_SIZE)
            )
        );
      }
    });
    addresslessSection.addWidget(addrBtnSet);
  }

  var emptyGiftsSection = null;
  if (!isGlobalManualMode && bestsellers.length === 0 && unifiedGiftCards.length === 0) {
    emptyGiftsSection = CardService.newCardSection().setHeader('🎁 Gift Recommendations');
    if (!budgetDropdownAdded) {
      var emptyBudgetWidget = buildBudgetFilterDropdownWidget();
      if (emptyBudgetWidget) {
        emptyGiftsSection.addWidget(emptyBudgetWidget);
        budgetDropdownAdded = true;
      }
    }
    var emptyBudgetLabels = {
      under_30: 'Under $30',
      under_60: 'Under $60',
      under_90: 'Under $90',
      '90_to_110': '$90-$110',
      '110_plus': '$110+',
      '75_plus': '$75+',
      '80_plus': '$80+',
    };
    var activeFilterLabel = emptyBudgetLabels[activeBudgetFilter] || 'this budget filter';
    emptyGiftsSection.addWidget(
      CardService.newDecoratedText()
        .setTopLabel('No Matching Gifts')
        .setText(
          'No gifts match <b>' +
            activeFilterLabel +
            '</b>. FloristOne flower bouquets start at $79.95.'
        )
        .setBottomLabel('Reset your budget filter to view all available flower bouquets.')
        .setWrapText(true)
    );
    emptyGiftsSection.addWidget(
      CardService.newButtonSet().addButton(
        CardService.newTextButton()
          .setText('Show All Budgets')
          .setTextButtonStyle(
            primaryGiftCategory === 'none'
              ? CardService.TextButtonStyle.FILLED
              : CardService.TextButtonStyle.OUTLINED
          )
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('onSelectBudgetFilter')
              .setParameters({
                calendarId: String(targetCalId),
                eventId: String(targetEvtId),
                recipientName: String(recipientName),
                celebrationType: String(celebrationType),
                occasionCategory: String(occasionCategory),
                milestoneNumber: milestoneNumber !== null ? String(milestoneNumber) : '',
                milestoneLabel: String(milestoneLabel || ''),
                isMilestone: isMilestone ? 'true' : 'false',
                userLocale: String(userLocale || ''),
                currentTone: String(selectedTone),
                relationship: String(selectedRelationship),
                budgetFilter: 'all',
              })
          )
      )
    );
  }

  if (isGlobalManualMode && !giftCardSection && !addresslessSection) {
    var intlEmptySection = CardService.newCardSection().setHeader('🌍 Global Digital Gifts');
    intlEmptySection.addWidget(
      CardService.newDecoratedText()
        .setText('<b>International mode active</b>')
        .setBottomLabel(
          'US & Canada floral delivery is hidden. Switch to US & Canada if your recipient is in North America.'
        )
        .setWrapText(true)
    );
    var switchToUsParams = Object.assign({}, eventActionParams, { recipientRegion: 'US' });
    intlEmptySection.addWidget(
      CardService.newButtonSet().addButton(
        CardService.newTextButton()
          .setText('Switch to US & Canada')
          .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('onSelectRecipientRegion')
              .setParameters(switchToUsParams)
          )
      )
    );
    card.addSection(intlEmptySection);
  } else if (shouldPrioritizeDigital && giftCardSection) {
    card.addSection(giftCardSection);
    if (addresslessSection) {
      card.addSection(addresslessSection);
    }
    if (floristSection) {
      card.addSection(floristSection);
    }
  } else {
    if (floristSection) {
      card.addSection(floristSection);
    }
    if (addresslessSection) {
      card.addSection(addresslessSection);
    }
    if (giftCardSection) {
      card.addSection(giftCardSection);
    }
  }
  if (emptyGiftsSection) {
    card.addSection(emptyGiftsSection);
  }

  // --- SECTION 3: BROWSE ALL GIFTS & BOUQUETS ---
  if (bestsellers.length > 0) {
    var browseUrl = getBrowseFlowersUrl(core, {
      surface: 'gas_addon',
      occasion: occasionCategory,
      slot: 'browse',
      affiliateId: affiliateId,
    });

    var moreOptionsSection = CardService.newCardSection().setHeader('🎁 More Gifts & Flowers');

    moreOptionsSection.addWidget(
      CardService.newTextParagraph().setText(
        'Want to explore other flower arrangements, plants, or specialty gifts (US & Canada)?'
      )
    );

    var moreBtnSet = CardService.newButtonSet().addButton(
      CardService.newTextButton()
        .setText('💐 Browse All Flowers on FloristOne')
        .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
        .setOpenLink(
          CardService.newOpenLink().setUrl(browseUrl).setOpenAs(CardService.OpenAs.FULL_SIZE)
        )
    );

    if (unifiedGiftCards.length > 0) {
      var gasFallbackUrl = buildGasGiftCardUrl(unifiedGiftCards[0], 25);
      if (gasFallbackUrl) {
        moreBtnSet.addButton(
          CardService.newTextButton()
            .setText('🎁 ' + formatGiftCardButtonLabel(unifiedGiftCards[0], 25))
            .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
            .setOpenLink(
              CardService.newOpenLink()
                .setUrl(gasFallbackUrl)
                .setOpenAs(CardService.OpenAs.FULL_SIZE)
            )
        );
      }
    }

    moreOptionsSection.addWidget(moreBtnSet);

    card.addSection(moreOptionsSection);
  }

  var allRecentSentGifts = Array.isArray(preloadedGiftHistory)
    ? preloadedGiftHistory
    : obsForHistory && typeof obsForHistory.getCelebrationHistory === 'function'
      ? obsForHistory.getCelebrationHistory()
      : obsForHistory && typeof obsForHistory.getGiftHistory === 'function'
        ? obsForHistory.getGiftHistory()
        : [];
  var recentSentGifts = Array.isArray(allRecentSentGifts) ? allRecentSentGifts.slice(0, 5) : [];
  if (recentSentGifts.length > 0) {
    var historySection = CardService.newCardSection().setHeader(
      '🎁 Recent Sent Gifts (' + allRecentSentGifts.length + ')'
    );
    recentSentGifts.forEach(function (entry) {
      var histLabel = entry.giftName || entry.brand || entry.celebrationType || 'Gift sent';
      var histSubParts = [];
      histSubParts.push(formatGasGiftStatusLabel(entry.status));
      if (entry.eventDate) histSubParts.push(entry.eventDate);
      if (entry.timestamp) histSubParts.push('Sent ' + String(entry.timestamp).slice(0, 10));
      historySection.addWidget(
        CardService.newDecoratedText()
          .setText(
            '<b>' +
              escapeCardHtml(entry.recipientName || 'Friend') +
              '</b> · ' +
              escapeCardHtml(histLabel)
          )
          .setBottomLabel(escapeCardHtml(histSubParts.join(' • ') || 'Gift Sent'))
          .setWrapText(true)
      );
    });
    historySection.addWidget(
      CardService.newButtonSet().addButton(
        CardService.newTextButton()
          .setText('🔎 Open Gift Tracker (' + allRecentSentGifts.length + ')')
          .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('onOpenGiftTracker')
              .setParameters({ source: 'event_detail' })
          )
      )
    );
    card.addSection(historySection);
  }

  var expandReminderSettings = propCtx.expandReminderSettings === true;
  var reminderSettingsSection = createReminderSettingsSection(resolvedUserReminders, {
    collapsible: !expandReminderSettings,
    numUncollapsibleWidgets: 0,
    recipientRegion: resolvedRegion,
    regionActionParams: eventActionParams,
    sourceCard: 'celebration',
    calendarId: String(targetCalId || ''),
    eventId: String(targetEvtId || ''),
    isManualOverride: Boolean(classification && classification.isManualOverride),
    recipientName: String(recipientName || ''),
    celebrationType: String(celebrationType || ''),
    userProps: userProps,
    reminderSaveState: propCtx.reminderSaveState || null,
    skipCalendarListFetch: true,
  });
  if (reminderSettingsSection) {
    card.addSection(reminderSettingsSection);
  }

  var disclosureSection = createAffiliateDisclosureSection(core, {
    isGlobalMode: isGlobalManualMode,
  });
  if (disclosureSection) {
    card.addSection(disclosureSection);
  }

  if (targetEvtId) {
    var activeSnoozedMap = getGasSnoozedEvents({ userProps: userProps, readOnly: true });
    var currentSnoozeKey = getGasSnoozeEventKey({
      calendarId: targetCalId,
      eventId: targetEvtId,
    });
    var activeSnoozeRec =
      activeSnoozedMap[currentSnoozeKey] || activeSnoozedMap[String(targetEvtId)] || null;
    var snoozeSection = CardService.newCardSection().setHeader(
      activeSnoozeRec && isGasEventSnoozed(activeSnoozeRec)
        ? '😴 Snoozed Reminder'
        : '😴 Snooze Reminder'
    );
    if (activeSnoozeRec && isGasEventSnoozed(activeSnoozeRec)) {
      var wakeLabel = formatGasSnoozeWakeLabel(activeSnoozeRec.wakeAt, userTimeZone);
      snoozeSection.addWidget(
        CardService.newDecoratedText()
          .setTopLabel('Reminder Snooze')
          .setText('<b>😴 Snoozed until ' + escapeCardHtml(wakeLabel) + '</b>')
          .setBottomLabel(
            'Hidden from Overdue, Today, and Upcoming views until the wake date arrives.'
          )
          .setWrapText(true)
      );
      snoozeSection.addWidget(
        CardService.newButtonSet().addButton(
          CardService.newTextButton()
            .setText('Unsnooze')
            .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
            .setOnClickAction(
              CardService.newAction()
                .setFunctionName('onUnsnoozeCelebration')
                .setParameters(
                  Object.assign({}, eventActionParams, {
                    sourceView: 'celebration',
                  })
                )
            )
        )
      );
    } else {
      var snoozePresetBtnSet = CardService.newButtonSet()
        .addButton(
          CardService.newTextButton()
            .setText('Tomorrow')
            .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
            .setOnClickAction(
              CardService.newAction()
                .setFunctionName('onSnoozeCelebration')
                .setParameters(
                  Object.assign({}, eventActionParams, {
                    preset: 'tomorrow',
                    sourceView: 'celebration',
                  })
                )
            )
        )
        .addButton(
          CardService.newTextButton()
            .setText('Next Week')
            .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
            .setOnClickAction(
              CardService.newAction()
                .setFunctionName('onSnoozeCelebration')
                .setParameters(
                  Object.assign({}, eventActionParams, {
                    preset: 'next_week',
                    sourceView: 'celebration',
                  })
                )
            )
        )
        .addButton(
          CardService.newTextButton()
            .setText('3 Days Before')
            .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
            .setOnClickAction(
              CardService.newAction()
                .setFunctionName('onSnoozeCelebration')
                .setParameters(
                  Object.assign({}, eventActionParams, {
                    preset: 'three_days_before',
                    sourceView: 'celebration',
                  })
                )
            )
        );
      snoozeSection.addWidget(snoozePresetBtnSet);
      if (typeof CardService.newDatePicker === 'function') {
        var customSnoozePicker = CardService.newDatePicker()
          .setFieldName('snoozeCustomDate')
          .setTitle('Snooze Until Custom Date');
        snoozeSection.addWidget(customSnoozePicker);
        snoozeSection.addWidget(
          CardService.newButtonSet().addButton(
            CardService.newTextButton()
              .setText('Snooze Until Date')
              .setTextButtonStyle(CardService.TextButtonStyle.BORDERLESS)
              .setOnClickAction(
                CardService.newAction()
                  .setFunctionName('onSnoozeCelebration')
                  .setParameters(
                    Object.assign({}, eventActionParams, {
                      preset: 'custom',
                      sourceView: 'celebration',
                    })
                  )
              )
          )
        );
      }
    }
    configureCollapsibleSection(snoozeSection, 0);
    card.addSection(snoozeSection);
  }

  // --- SECTION: DELIVERY ZIP & FLORAL FACET FILTERS (COLLAPSIBLE) ---
  if (!isGlobalManualMode) {
    var floralFilterSection = CardService.newCardSection().setHeader(
      '📍 Delivery ZIP & Floral Filters' +
        (activeFloralCount > 0 ? ' (' + activeFloralCount + ' active)' : '')
    );

    if (!zipValidation.isEmpty) {
      if (zipValidation.isSupported) {
        floralFilterSection.addWidget(
          CardService.newDecoratedText()
            .setTopLabel('📍 Delivery Destination')
            .setText('<b>✓ ' + escapeCardHtml(zipValidation.normalized) + '</b>')
            .setBottomLabel(zipValidation.message)
            .setWrapText(true)
        );
      } else {
        floralFilterSection.addWidget(
          CardService.newDecoratedText()
            .setTopLabel('⚠️ Unsupported Delivery Postal Code')
            .setText('<b>' + escapeCardHtml(zipValidation.normalized) + '</b>')
            .setBottomLabel(zipValidation.message)
            .setWrapText(true)
        );
        var zipFallbackUrl = '';
        if (digitalPartners.length > 0 && core && typeof core.buildPartnerUrl === 'function') {
          zipFallbackUrl = core.buildPartnerUrl(digitalPartners[0].id, {
            amount: 25,
            surface: 'gas_addon',
            occasion: occasionCategory,
            recipientName: recipientName,
          });
        }
        if (!zipFallbackUrl && unifiedGiftCards.length > 0) {
          zipFallbackUrl = buildGasGiftCardUrl(unifiedGiftCards[0], 25);
        }
        if (zipFallbackUrl) {
          floralFilterSection.addWidget(
            CardService.newButtonSet().addButton(
              CardService.newTextButton()
                .setText('🎁 Send a Global Digital Gift Card Instead')
                .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
                .setOpenLink(
                  CardService.newOpenLink()
                    .setUrl(zipFallbackUrl)
                    .setOpenAs(CardService.OpenAs.FULL_SIZE)
                )
            )
          );
        }
      }
    }

    if (typeof CardService.newTextInput === 'function') {
      floralFilterSection.addWidget(
        CardService.newDecoratedText()
          .setTopLabel('📦 Recipient Delivery Details')
          .setText(
            hasSavedShippingDetails
              ? '<b>Saved for FloristOne checkout</b>'
              : '<b>Save address & phone once for faster checkout</b>'
          )
          .setWrapText(true)
      );
      floralFilterSection.addWidget(
        CardService.newTextInput()
          .setFieldName('shippingStreet')
          .setTitle('Street Address')
          .setValue(activeShippingAddress ? activeShippingAddress.street : '')
      );
      floralFilterSection.addWidget(
        CardService.newTextInput()
          .setFieldName('shippingUnit')
          .setTitle('Apt / Unit (optional)')
          .setValue(activeShippingAddress ? activeShippingAddress.unit : '')
      );
      floralFilterSection.addWidget(
        CardService.newTextInput()
          .setFieldName('shippingCity')
          .setTitle('City')
          .setValue(activeShippingAddress ? activeShippingAddress.city : '')
      );
      floralFilterSection.addWidget(
        CardService.newTextInput()
          .setFieldName('shippingState')
          .setTitle('State / Province')
          .setValue(activeShippingAddress ? activeShippingAddress.state : '')
      );
      floralFilterSection.addWidget(
        CardService.newTextInput()
          .setFieldName('deliveryZip')
          .setTitle('Recipient ZIP / Postal Code (US & Canada)')
          .setValue(
            activeShippingAddress && activeShippingAddress.postalCode
              ? activeShippingAddress.postalCode
              : activeDeliveryZip
          )
      );
      floralFilterSection.addWidget(
        CardService.newTextInput()
          .setFieldName('recipientPhone')
          .setTitle('Recipient Phone')
          .setValue(activeRecipientPhone)
      );
      floralFilterSection.addWidget(
        CardService.newButtonSet().addButton(
          CardService.newTextButton()
            .setText('Save Delivery Details')
            .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
            .setOnClickAction(
              CardService.newAction()
                .setFunctionName('onSaveRecipientProfile')
                .setParameters(greetingActionParams)
            )
        )
      );
    }

    if (typeof CardService.newSelectionInput === 'function') {
      var orderedFacets =
        core && typeof core.getOrderedFloralFacetOptions === 'function'
          ? core.getOrderedFloralFacetOptions({
              facetCounts: floralFacetCounts,
              activePrefs: activeFloralPrefs,
            })
          : { categories: [], colors: [], stemTypes: [], attributes: [] };

      if (orderedFacets.categories.length > 0) {
        var catDropdown = CardService.newSelectionInput()
          .setType(CardService.SelectionInputType.DROPDOWN)
          .setTitle('Floral Category')
          .setFieldName('floralCategory')
          .addItem('All Categories', '', !activeFloralPrefs.floralCategory);
        orderedFacets.categories.forEach(function (catOpt) {
          catDropdown.addItem(
            catOpt.count > 0 ? catOpt.label + ' (' + catOpt.count + ')' : catOpt.label,
            catOpt.value,
            Boolean(catOpt.selected)
          );
        });
        floralFilterSection.addWidget(catDropdown);
      }

      if (orderedFacets.colors.length > 0) {
        var selectedColor = activeFloralPrefs.colors[0] || '';
        var colorDropdown = CardService.newSelectionInput()
          .setType(CardService.SelectionInputType.DROPDOWN)
          .setTitle('Color')
          .setFieldName('floralColor')
          .addItem('Any Color', '', !selectedColor);
        orderedFacets.colors.forEach(function (colOpt) {
          colorDropdown.addItem(
            colOpt.count > 0 ? colOpt.label + ' (' + colOpt.count + ')' : colOpt.label,
            colOpt.value,
            selectedColor === colOpt.value
          );
        });
        floralFilterSection.addWidget(colorDropdown);
      }

      if (orderedFacets.stemTypes.length > 0) {
        var selectedStem = activeFloralPrefs.stemTypes[0] || '';
        var stemDropdown = CardService.newSelectionInput()
          .setType(CardService.SelectionInputType.DROPDOWN)
          .setTitle('Stem Type')
          .setFieldName('floralStemType')
          .addItem('Any Stem', '', !selectedStem);
        orderedFacets.stemTypes.forEach(function (stemOpt) {
          stemDropdown.addItem(
            stemOpt.count > 0 ? stemOpt.label + ' (' + stemOpt.count + ')' : stemOpt.label,
            stemOpt.value,
            selectedStem === stemOpt.value
          );
        });
        floralFilterSection.addWidget(stemDropdown);
      }

      if (orderedFacets.attributes.length > 0) {
        var attrCheckbox = CardService.newSelectionInput()
          .setType(CardService.SelectionInputType.CHECK_BOX)
          .setTitle('Floral Attributes')
          .setFieldName('floralAttributes');
        orderedFacets.attributes.forEach(function (attrOpt) {
          attrCheckbox.addItem(
            attrOpt.count > 0 ? attrOpt.label + ' (' + attrOpt.count + ')' : attrOpt.label,
            attrOpt.value,
            Boolean(attrOpt.selected)
          );
        });
        floralFilterSection.addWidget(attrCheckbox);
      }

      var facetBtnSet = CardService.newButtonSet().addButton(
        CardService.newTextButton()
          .setText('Apply Floral Filters')
          .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('onApplyFloralFilters')
              .setParameters(filterActionParams)
          )
      );
      if (activeFloralCount > 0 || activeBudgetFilter !== 'all') {
        facetBtnSet.addButton(
          CardService.newTextButton()
            .setText('Clear all filters')
            .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
            .setOnClickAction(
              CardService.newAction()
                .setFunctionName('onClearFloralFilters')
                .setParameters(filterActionParams)
            )
        );
      }
      floralFilterSection.addWidget(facetBtnSet);
    }

    configureCollapsibleSection(
      floralFilterSection,
      !zipValidation.isEmpty && !zipValidation.isSupported ? 2 : 0
    );
    card.addSection(floralFilterSection);
  }
  return card.build();
}

/**
 * Parses common calendar action callback parameters and validates the target
 * event and Core Engine availability.
 *
 * @param {Object} e Apps Script action event
 * @return {Object} Either `{ errorResponse }` or `{ params, calendarId, eventId, userLocale, event, core }`
 */
function resolveCalendarActionContext(e) {
  var params = (e && e.parameters) || {};
  var calendarId = params.calendarId || 'primary';
  var eventId = params.eventId;
  var userLocale =
    params.userLocale || (e && e.commonEventObject && e.commonEventObject.userLocale) || '';

  if (!eventId) {
    return {
      errorResponse: CardService.newActionResponseBuilder()
        .setNotification(CardService.newNotification().setText('No event selected.'))
        .build(),
    };
  }

  var event = findCalendarEvent(calendarId, eventId);
  if (!event) {
    return {
      errorResponse: CardService.newActionResponseBuilder()
        .setNotification(CardService.newNotification().setText('Event not found.'))
        .build(),
    };
  }

  var core = typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : _core;
  if (!core) {
    return {
      errorResponse: CardService.newActionResponseBuilder()
        .setNotification(CardService.newNotification().setText('Core Engine not available.'))
        .build(),
    };
  }
  var scriptProps = readScriptPropertiesBulk();
  hydratePartnerCredentialsFromScriptProperties(core, scriptProps);
  var userProps = readUserPropertiesBulk();

  return {
    params: params,
    calendarId: calendarId,
    eventId: eventId,
    userLocale: userLocale,
    event: event,
    core: core,
    userProps: userProps,
    scriptProps: scriptProps,
  };
}

/**
 * Resolves normalized celebration classification metadata for calendar action callbacks.
 *
 * @param {Object} params Action event parameters
 * @param {Object} event Calendar API v3 event
 * @param {Object} core AutoGifterCore engine instance
 * @param {Object} [options] Optional classification options:
 *   `{ fallbackToEventSummary?, trimSummary?, allowNonCelebration?, preferDetected?,
 *      recipientNameOverride?, fallbackRecipient?, fallbackCelebrationType?,
 *      useParamMilestones?, isManualOverride?, defaultConfidence? }`
 * @return {Object|null} Normalized classification object (or raw detected result when `allowNonCelebration` is true)
 */
function resolveActionCelebrationClassification(params, event, core, options) {
  var safeParams = params || {};
  var opts = options || {};
  var summary = opts.trimSummary ? (event.summary || '').trim() : event.summary || '';
  var detected =
    core && typeof core.classifyEvent === 'function'
      ? core.classifyEvent(
          summary,
          event.description || '',
          getEventStartDateForPolicy(event, resolveUserTimeZone())
        )
      : null;

  if (opts.allowNonCelebration) {
    return detected;
  }

  if (opts.preferDetected) {
    if (detected && detected.isCelebration) {
      return detected;
    }
    var preferFallbackType =
      opts.fallbackCelebrationType || safeParams.celebrationType || 'birthday';
    return {
      isCelebration: true,
      recipientName: opts.fallbackRecipient || safeParams.recipientName || 'Friend',
      celebrationType: preferFallbackType,
      occasionCategory: safeParams.occasionCategory || preferFallbackType,
    };
  }

  var fallbackRecipient =
    opts.fallbackRecipient !== undefined
      ? opts.fallbackRecipient
      : (opts.fallbackToEventSummary ? event.summary : '') || 'Friend';
  var recipientName =
    opts.recipientNameOverride !== undefined
      ? opts.recipientNameOverride
      : safeParams.recipientName || (detected && detected.recipientName) || fallbackRecipient;
  var celebrationType =
    safeParams.celebrationType || (detected && detected.celebrationType) || 'birthday';
  var occasionCategory =
    safeParams.occasionCategory || (detected && detected.occasionCategory) || celebrationType;
  var useParamMilestones = opts.useParamMilestones !== false;
  var parsedMilestoneNum =
    useParamMilestones && safeParams.milestoneNumber
      ? parseInt(safeParams.milestoneNumber, 10)
      : NaN;
  var milestoneNumber = !isNaN(parsedMilestoneNum)
    ? parsedMilestoneNum
    : detected && typeof detected.milestoneNumber === 'number'
      ? detected.milestoneNumber
      : null;
  var milestoneLabel =
    (useParamMilestones && safeParams.milestoneLabel) ||
    (detected && detected.milestoneLabel) ||
    null;
  var isMilestone =
    useParamMilestones && safeParams.isMilestone === 'true'
      ? true
      : useParamMilestones && safeParams.isMilestone === 'false'
        ? false
        : Boolean(detected && detected.isMilestone);

  var result = {
    isCelebration: true,
    recipientName: recipientName,
    celebrationType: celebrationType,
    occasionCategory: occasionCategory,
    milestoneNumber: milestoneNumber,
    milestoneLabel: milestoneLabel,
    isMilestone: isMilestone,
  };
  if (opts.isManualOverride) {
    result.isManualOverride = true;
  }
  if (opts.defaultConfidence !== undefined) {
    result.confidence = (detected && detected.confidence) || opts.defaultConfidence;
  }
  return result;
}

/**
 * Builds a CardService ActionResponse with optional notification, optional stateChanged flag,
 * guarded CardService.newNavigation / setNavigation, and celebration, non-celebration,
 * dismissed, or homepage card navigation (`updateCard` or `pushCard` with `updateCard` fallback).
 *
 * @param {Object} options Response assembly configuration
 * @return {CardService.ActionResponse}
 */
function buildCalendarCardActionResponse(options) {
  var opts = options || {};
  var responseBuilder = CardService.newActionResponseBuilder();

  if (opts.notificationText && typeof responseBuilder.setNotification === 'function') {
    responseBuilder.setNotification(CardService.newNotification().setText(opts.notificationText));
  }
  if (opts.stateChanged === true && typeof responseBuilder.setStateChanged === 'function') {
    responseBuilder.setStateChanged(true);
  }

  if (
    opts.shouldNavigate !== false &&
    typeof CardService.newNavigation === 'function' &&
    typeof responseBuilder.setNavigation === 'function'
  ) {
    var nextCard = null;
    if (opts.allowHomepageRouting && opts.params && opts.params.source === 'homepage') {
      nextCard = onCalendarHomepage(opts.e);
    } else if (opts.event && opts.core) {
      var resolvedCalId = opts.calendarId || opts.event._calendarId || 'primary';
      var resolvedEventId = opts.eventId || opts.event.id || '';
      var resolvedPropertyContext = opts.propertyContext || null;
      var preloadedUserProps =
        resolvedPropertyContext && resolvedPropertyContext.userProps
          ? resolvedPropertyContext.userProps
          : null;
      var ignoredEventsMap = preloadedUserProps
        ? parseIgnoredEventsFromMap(preloadedUserProps)
        : undefined;
      if (
        opts.checkIgnored &&
        isEventIgnored(resolvedEventId, opts.event.summary || '', ignoredEventsMap)
      ) {
        nextCard = buildNonCelebrationCard(opts.event, {
          dismissed: true,
          calendarId: resolvedCalId,
          eventId: resolvedEventId,
          userLocale: opts.userLocale,
        });
      } else {
        var classification =
          opts.classification ||
          resolveActionCelebrationClassification(
            opts.params,
            opts.event,
            opts.core,
            opts.classificationOptions
          );
        if (opts.allowNonCelebrationCard && (!classification || !classification.isCelebration)) {
          nextCard = buildNonCelebrationCard(opts.event, resolvedCalId, resolvedEventId, opts.core);
        } else {
          var resolvedReminders =
            typeof opts.getUserReminders === 'function'
              ? opts.getUserReminders(preloadedUserProps)
              : opts.userReminders;
          nextCard = buildCelebrationCard(
            opts.event,
            classification,
            opts.core,
            resolvedCalId,
            resolvedEventId,
            opts.userLocale,
            null,
            opts.isEnriched,
            resolvedReminders,
            resolvedPropertyContext
          );
        }
      }
    }

    if (nextCard) {
      var nav = CardService.newNavigation();
      if (
        opts.navigationMode === 'popAndUpdateCard' &&
        typeof nav.popCard === 'function' &&
        typeof nav.updateCard === 'function'
      ) {
        nav.popCard().updateCard(nextCard);
      } else if (opts.navigationMode === 'pushCard' && typeof nav.pushCard === 'function') {
        nav.pushCard(nextCard);
      } else if (typeof nav.updateCard === 'function') {
        nav.updateCard(nextCard);
      }
      responseBuilder.setNavigation(nav);
    }
  }

  return responseBuilder.build();
}

/**
 * Action callback to explicitly enrich an editable calendar event with gift links and merged reminders.
 */
function onEnrichCalendarEvent(e) {
  var params = (e && e.parameters) || {};
  logAddOnInfo(
    '[Auto-Gifter] onEnrichCalendarEvent triggered: hasEventId=' +
      Boolean(params.eventId) +
      ', hasCalendarId=' +
      Boolean(params.calendarId) +
      ', hasRecipient=' +
      Boolean(params.recipientName) +
      ', celebrationType=' +
      (params.celebrationType || 'auto') +
      ', paramCount=' +
      Object.keys(params).length
  );

  var ctx = resolveCalendarActionContext(e);
  if (ctx.errorResponse) {
    return ctx.errorResponse;
  }

  var calendarId = ctx.calendarId;
  var eventId = ctx.eventId;
  var userLocale = ctx.userLocale;
  var event = ctx.event;
  var core = ctx.core;
  var classification = resolveActionCelebrationClassification(params, event, core, {
    fallbackToEventSummary: false,
  });
  var recipientName = classification.recipientName;

  var resolvedCalId = event._calendarId || calendarId;
  var resolvedCal = event._calendar || null;
  var existingNotes = event.description || '';
  var userReminders = getUserReminderSettings(ctx.userProps);
  var enrichReminderPrefs = ctx.userProps
    ? parseUserReminderPreferencesFromMap(ctx.userProps, userReminders)
    : undefined;
  var enrichGiftHistory = ctx.userProps ? parseGiftHistoryFromMap(ctx.userProps) : undefined;
  var enrichAffiliateId = getConfiguredFloristAffiliateId(core, ctx.userProps, ctx.scriptProps);
  var ok = enrichCalendarEvent(
    event,
    resolvedCal,
    resolvedCalId,
    event.id || eventId,
    classification,
    existingNotes,
    core,
    userReminders,
    userLocale,
    {
      allowReadOnlyBridge: false,
      affiliateId: enrichAffiliateId,
      giftHistory: enrichGiftHistory,
      reminderPrefs: enrichReminderPrefs,
      userProps: ctx.userProps,
    }
  );

  if (!ok) {
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText(
          'This event is read-only. Use "Create Editable Reminder Copy" to add a personal copy.'
        )
      )
      .build();
  }

  var remLabel =
    userReminders.length > 0
      ? ' & ' + userReminders.join('d/') + 'd reminders'
      : ' (reminders off)';

  return buildCalendarCardActionResponse({
    notificationText: '✨ Added gift links' + remLabel + ' to ' + recipientName + "'s event!",
    stateChanged: true,
    event: event,
    classification: classification,
    core: core,
    calendarId: resolvedCalId,
    eventId: event.id || eventId,
    userLocale: userLocale,
    isEnriched: true,
    userReminders: userReminders,
    propertyContext: { userProps: ctx.userProps, scriptProps: ctx.scriptProps },
  });
}

/**
 * Action callback to undo Yearly enrichment on a calendar event.
 * Restores exact pre-enrichment description & reminders from snapshot (or deletes ONLY the
 * Yearly-created companion event for read-only calendars), falling back to
 * CoreEngine.revertEnrichedEventDescription when no snapshot is stored.
 */
function onUndoEnrichCalendarEvent(e) {
  var params = (e && e.parameters) || {};
  var calendarId = params.calendarId || 'primary';
  var eventId = params.eventId;
  var recipientName = params.recipientName || 'Friend';
  var userLocale =
    params.userLocale || (e && e.commonEventObject && e.commonEventObject.userLocale) || '';

  if (!eventId) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('No event selected.'))
      .build();
  }

  var event = findCalendarEvent(calendarId, eventId);
  if (!event) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('Event not found.'))
      .build();
  }

  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  if (!core) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('Core Engine not available.'))
      .build();
  }

  var resolvedCalId = event._calendarId || calendarId;
  var resolvedCal = event._calendar || null;
  var targetEventId = event.id || eventId;
  var undoScriptProps = readScriptPropertiesBulk();
  var undoUserProps = readUserPropertiesBulk();
  var snapshot =
    getEnrichmentSnapshot(resolvedCalId, targetEventId, undoUserProps) ||
    getEnrichmentSnapshot(calendarId, eventId, undoUserProps);

  if (typeof Calendar === 'undefined' || !Calendar.Events) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('Calendar service unavailable.'))
      .build();
  }

  var notificationText = '';

  // Case 1: Read-only source event with a Yearly-created companion event on primary calendar
  if (snapshot && snapshot.companionEventId) {
    if (typeof Calendar.Events.remove !== 'function') {
      return CardService.newActionResponseBuilder()
        .setNotification(
          CardService.newNotification().setText('Could not remove companion reminder copy.')
        )
        .build();
    }
    try {
      callCalendarApiWithRetry('Events.remove', function () {
        return Calendar.Events.remove(
          snapshot.companionCalendarId || 'primary',
          snapshot.companionEventId
        );
      });
      removeEnrichmentSnapshot(
        snapshot.calendarId || resolvedCalId,
        snapshot.eventId || targetEventId
      );
      if (undoUserProps && typeof undoUserProps === 'object') {
        delete undoUserProps[
          SNAPSHOT_PROP_PREFIX +
            buildSnapshotKey(
              snapshot.calendarId || resolvedCalId,
              snapshot.eventId || targetEventId
            )
        ];
      }
      notificationText =
        '✓ Undid enrichment: removed Yearly reminder copy for ' + recipientName + '.';
    } catch (compErr) {
      logAddOnError(
        'AddOn:onUndoEnrichCalendarEvent',
        '[Auto-Gifter] Note removing companion event: ' + compErr,
        {},
        compErr
      );
      return CardService.newActionResponseBuilder()
        .setNotification(
          CardService.newNotification().setText('Could not remove companion reminder copy.')
        )
        .build();
    }
  } else {
    // Case 2: Editable event — restore from snapshot or fallback to revertEnrichedEventDescription
    if (
      isCalendarReadOnly(resolvedCal, resolvedCalId) ||
      typeof Calendar.Events.patch !== 'function'
    ) {
      return CardService.newActionResponseBuilder()
        .setNotification(
          CardService.newNotification().setText('Cannot undo enrichment on a read-only event.')
        )
        .build();
    }

    var revertFn =
      typeof core.revertEnrichedEventDescription === 'function'
        ? core.revertEnrichedEventDescription
        : core.cleanExistingNotes;
    var restoredDescription = snapshot
      ? snapshot.originalDescription
      : typeof revertFn === 'function'
        ? revertFn(event.description || '')
        : '';

    var patchBody = { description: restoredDescription };
    var restoredReminders = null;
    if (snapshot) {
      restoredReminders = snapshot.originalReminders
        ? snapshot.originalReminders
        : { useDefault: true };
      patchBody.reminders = restoredReminders;
    }

    try {
      callCalendarApiWithRetry('Events.patch', function () {
        return Calendar.Events.patch(patchBody, resolvedCalId, targetEventId);
      });
      event.description = restoredDescription;
      if (restoredReminders !== null) {
        event.reminders = restoredReminders;
      }

      var masterId =
        (snapshot && snapshot.recurringEventId) ||
        (event.recurringEventId && event.recurringEventId !== targetEventId
          ? event.recurringEventId
          : null);
      if (masterId && masterId !== targetEventId) {
        try {
          var masterPatch = {};
          if (snapshot && typeof snapshot.masterOriginalDescription === 'string') {
            masterPatch.description = snapshot.masterOriginalDescription;
          } else {
            var masterEvent =
              typeof Calendar.Events.get === 'function'
                ? callCalendarApiWithRetry('Events.get', function () {
                    return Calendar.Events.get(resolvedCalId, masterId, {
                      fields: 'description',
                    });
                  })
                : null;
            masterPatch.description =
              masterEvent && typeof revertFn === 'function'
                ? revertFn(masterEvent.description || '')
                : restoredDescription;
          }
          if (snapshot && snapshot.masterOriginalReminders !== undefined) {
            masterPatch.reminders = snapshot.masterOriginalReminders
              ? snapshot.masterOriginalReminders
              : { useDefault: true };
          }
          callCalendarApiWithRetry('Events.patch', function () {
            return Calendar.Events.patch(masterPatch, resolvedCalId, masterId);
          });
        } catch (masterErr) {
          logAddOnWarn(
            'AddOn:onUndoEnrichCalendarEvent',
            '[Auto-Gifter] Recurring series undo note: ' + masterErr,
            {},
            masterErr
          );
        }
      }

      if (snapshot) {
        removeEnrichmentSnapshot(
          snapshot.calendarId || resolvedCalId,
          snapshot.eventId || targetEventId
        );
        if (undoUserProps && typeof undoUserProps === 'object') {
          delete undoUserProps[
            SNAPSHOT_PROP_PREFIX +
              buildSnapshotKey(
                snapshot.calendarId || resolvedCalId,
                snapshot.eventId || targetEventId
              )
          ];
        }
      }
      notificationText = snapshot
        ? '✓ Undid enrichment for ' + recipientName + ' and restored original notes & reminders.'
        : '✓ Removed Yearly gift links from ' +
          recipientName +
          "'s event (your notes were preserved).";
    } catch (err) {
      logAddOnError(
        'AddOn:onUndoEnrichCalendarEvent',
        '[Auto-Gifter] Note undoing enrichment: ' + err,
        {},
        err
      );
      return CardService.newActionResponseBuilder()
        .setNotification(
          CardService.newNotification().setText('Could not undo enrichment on this event.')
        )
        .build();
    }
  }

  return buildCalendarCardActionResponse({
    notificationText: notificationText,
    stateChanged: true,
    params: params,
    event: event,
    core: core,
    calendarId: resolvedCalId,
    eventId: targetEventId,
    userLocale: userLocale,
    classificationOptions: {
      recipientNameOverride: recipientName,
      useParamMilestones: false,
    },
    isEnriched: false,
    getUserReminders: getUserReminderSettings,
    propertyContext: { userProps: undoUserProps, scriptProps: undoScriptProps },
  });
}

/**
 * Action callback to explicitly create (or update) an editable companion reminder copy
 * on the user's primary calendar for a read-only celebration event.
 */
function onCreateEditableReminderCopy(e) {
  var ctx = resolveCalendarActionContext(e);
  if (ctx.errorResponse) {
    return ctx.errorResponse;
  }

  var params = ctx.params;
  var calendarId = ctx.calendarId;
  var eventId = ctx.eventId;
  var userLocale = ctx.userLocale;
  var event = ctx.event;
  var core = ctx.core;
  var classification = resolveActionCelebrationClassification(params, event, core, {
    fallbackToEventSummary: true,
  });
  var recipientName = classification.recipientName;

  var resolvedCalId = event._calendarId || calendarId;
  var resolvedCal = event._calendar || null;
  var existingNotes = event.description || '';
  var userReminders = getUserReminderSettings(ctx.userProps);
  var copyReminderPrefs = ctx.userProps
    ? parseUserReminderPreferencesFromMap(ctx.userProps, userReminders)
    : undefined;
  var copyGiftHistory = ctx.userProps ? parseGiftHistoryFromMap(ctx.userProps) : undefined;
  var copyAffiliateId = getConfiguredFloristAffiliateId(core, ctx.userProps, ctx.scriptProps);
  var ok = enrichCalendarEvent(
    event,
    resolvedCal,
    resolvedCalId,
    event.id || eventId,
    classification,
    existingNotes,
    core,
    userReminders,
    userLocale,
    {
      allowReadOnlyBridge: true,
      affiliateId: copyAffiliateId,
      giftHistory: copyGiftHistory,
      reminderPrefs: copyReminderPrefs,
    }
  );

  return buildCalendarCardActionResponse({
    notificationText: ok
      ? '✨ Created editable reminder copy for ' + recipientName + ' on your primary calendar!'
      : 'Could not create editable reminder copy.',
    stateChanged: Boolean(ok),
    shouldNavigate: Boolean(ok),
    event: event,
    classification: classification,
    core: core,
    calendarId: resolvedCalId,
    eventId: event.id || eventId,
    userLocale: userLocale,
    isEnriched: false,
    userReminders: userReminders,
    propertyContext: ok
      ? { userProps: readUserPropertiesBulk(), scriptProps: ctx.scriptProps }
      : undefined,
  });
}

/**
 * Action callback to mark an event as "Not a celebration": records the event in
 * UserProperties so future syncs skip it, clears Yearly-managed links and popup
 * reminders on editable events (preserving user notes and non-Yearly reminders),
 * and updates the card to a dismissed state with a Restore button.
 */
function onDismissCelebration(e) {
  var params = (e && e.parameters) || {};
  var calendarId = params.calendarId || 'primary';
  var eventId = params.eventId || '';
  var title = params.title || 'Event';
  var userLocale =
    params.userLocale || (e && e.commonEventObject && e.commonEventObject.userLocale) || '';

  if (!eventId && !title) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('No event selected.'))
      .build();
  }

  var event = eventId ? findCalendarEvent(calendarId, eventId) : null;
  var resolvedCalId = (event && event._calendarId) || calendarId;
  var resolvedCal = (event && event._calendar) || null;
  var targetEventId = (event && event.id) || eventId;
  var eventTitle = (event && event.summary) || title;

  ignoreEvent(targetEventId, eventTitle);

  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  if (
    event &&
    !isCalendarReadOnly(resolvedCal, resolvedCalId) &&
    typeof Calendar !== 'undefined' &&
    Calendar.Events &&
    typeof Calendar.Events.patch === 'function'
  ) {
    var patchPayload = {};
    var hasPatch = false;

    if (core && typeof core.cleanExistingNotes === 'function') {
      var originalDesc = event.description || '';
      var cleanedDesc = core.cleanExistingNotes(originalDesc);
      if (cleanedDesc !== originalDesc) {
        patchPayload.description = cleanedDesc;
        hasPatch = true;
      }
    }

    var userReminders = getUserReminderSettings();
    var cleanedReminders = buildCleanedRemindersPayload(event, userReminders);
    if (cleanedReminders) {
      patchPayload.reminders = cleanedReminders;
      hasPatch = true;
    }

    if (hasPatch) {
      try {
        callCalendarApiWithRetry('Events.patch', function () {
          return Calendar.Events.patch(patchPayload, resolvedCalId, targetEventId);
        });
        if (typeof patchPayload.description === 'string') {
          event.description = patchPayload.description;
        }
        if (patchPayload.reminders) {
          event.reminders = patchPayload.reminders;
        }
      } catch (err) {
        logAddOnWarn(
          'AddOn:onDismissCelebration',
          '[Auto-Gifter] Note clearing Yearly data on dismiss: ' + err,
          {},
          err
        );
      }
    }
  }

  var responseBuilder = CardService.newActionResponseBuilder().setNotification(
    CardService.newNotification().setText('Dismissed "' + eventTitle + '" (not a celebration).')
  );

  if (
    typeof CardService.newNavigation === 'function' &&
    typeof responseBuilder.setNavigation === 'function'
  ) {
    var dismissedCard = buildNonCelebrationCard(
      event || { id: targetEventId, summary: eventTitle },
      {
        dismissed: true,
        calendarId: resolvedCalId,
        eventId: targetEventId,
        userLocale: userLocale,
      }
    );
    responseBuilder.setNavigation(CardService.newNavigation().updateCard(dismissedCard));
  }

  return responseBuilder.build();
}

var GAS_DELETE_UNDO_SNAPSHOT_KEY = 'AUTOGIFTER_DELETE_UNDO_SNAPSHOT';
var GAS_DELETE_UNDO_TTL_SECONDS = 600;
var GAS_DELETE_UNDO_TTL_MS = GAS_DELETE_UNDO_TTL_SECONDS * 1000;

function resolveGasMasterEventId(event, fallbackEventId) {
  if (event && event.recurringEventId && String(event.recurringEventId).trim()) {
    return String(event.recurringEventId).trim();
  }
  if (event && event.id && String(event.id).trim()) {
    return String(event.id).trim();
  }
  return String(fallbackEventId || '').trim();
}

function isGasRecurringEvent(event) {
  if (!event || typeof event !== 'object') return false;
  if (event.recurringEventId && String(event.recurringEventId).trim()) return true;
  if (Array.isArray(event.recurrence) && event.recurrence.length > 0) return true;
  return false;
}

/**
 * Fetches the authoritative master event via Calendar.Events.get(calendarId, targetMasterId)
 * so inline edits and delete undo snapshots read master start/end, recurrence, and metadata.
 *
 * @param {string} calendarId
 * @param {string} targetMasterId
 * @param {Object|null} fallbackEvent
 * @return {Object|null}
 */
function fetchGasMasterEvent(calendarId, targetMasterId, fallbackEvent) {
  if (
    targetMasterId &&
    typeof Calendar !== 'undefined' &&
    Calendar &&
    Calendar.Events &&
    typeof Calendar.Events.get === 'function'
  ) {
    try {
      var fetched = callCalendarApiWithRetry('Events.get', function () {
        return Calendar.Events.get(calendarId, targetMasterId, { fields: EVENT_GET_FIELDS });
      });
      if (fetched && typeof fetched === 'object') {
        return fetched;
      }
    } catch (err) {
      if (isAuthorizationError(err)) {
        throw err;
      }
      logAddOnWarn(
        'AddOn:fetchGasMasterEvent',
        'Could not fetch master event; falling back to loaded event: ' +
          ((err && err.name) || 'Error')
      );
    }
  }
  return fallbackEvent || null;
}

function parseGasUndoSnapshotRecord(raw) {
  if (!raw) return null;
  var parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object') return null;
  if (typeof parsed.expiresAt === 'number' && parsed.expiresAt < Date.now()) {
    clearGasDeleteUndoSnapshot();
    return null;
  }
  return parsed;
}

function saveGasDeleteUndoSnapshot(snapshot) {
  var now = Date.now();
  var record = Object.assign({}, snapshot, {
    createdAt: now,
    expiresAt: now + GAS_DELETE_UNDO_TTL_MS,
  });
  var serialized = '';
  try {
    serialized = JSON.stringify(record);
  } catch (serializeErr) {
    logAddOnWarn(
      'AddOn:saveGasDeleteUndoSnapshot',
      'Failed to serialize delete undo snapshot: ' +
        ((serializeErr && serializeErr.name) || 'Error')
    );
    return null;
  }

  if (
    typeof CacheService !== 'undefined' &&
    CacheService &&
    typeof CacheService.getUserCache === 'function'
  ) {
    try {
      var userCache = CacheService.getUserCache();
      if (userCache && typeof userCache.put === 'function') {
        userCache.put(GAS_DELETE_UNDO_SNAPSHOT_KEY, serialized, GAS_DELETE_UNDO_TTL_SECONDS);
        return record;
      }
    } catch (cacheErr) {
      logAddOnWarn(
        'AddOn:saveGasDeleteUndoSnapshot',
        'UserCache unavailable for delete undo snapshot; falling back to UserProperties: ' +
          ((cacheErr && cacheErr.name) || 'Error')
      );
    }
  }

  if (
    typeof PropertiesService !== 'undefined' &&
    PropertiesService &&
    typeof PropertiesService.getUserProperties === 'function'
  ) {
    try {
      var props = PropertiesService.getUserProperties();
      if (props && typeof props.setProperty === 'function') {
        props.setProperty(GAS_DELETE_UNDO_SNAPSHOT_KEY, serialized);
        return record;
      }
    } catch (propErr) {
      logAddOnWarn(
        'AddOn:saveGasDeleteUndoSnapshot',
        'Failed to store delete undo snapshot in UserProperties: ' +
          ((propErr && propErr.name) || 'Error')
      );
    }
  }

  return null;
}

function getGasDeleteUndoSnapshot() {
  if (
    typeof CacheService !== 'undefined' &&
    CacheService &&
    typeof CacheService.getUserCache === 'function'
  ) {
    try {
      var userCache = CacheService.getUserCache();
      if (userCache && typeof userCache.get === 'function') {
        var cachedRaw = userCache.get(GAS_DELETE_UNDO_SNAPSHOT_KEY);
        if (cachedRaw) {
          return parseGasUndoSnapshotRecord(cachedRaw);
        }
      }
    } catch (cacheErr) {
      logAddOnWarn(
        'AddOn:getGasDeleteUndoSnapshot',
        'Failed to read delete undo snapshot from UserCache: ' +
          ((cacheErr && cacheErr.name) || 'Error')
      );
    }
  }

  if (
    typeof PropertiesService !== 'undefined' &&
    PropertiesService &&
    typeof PropertiesService.getUserProperties === 'function'
  ) {
    try {
      var props = PropertiesService.getUserProperties();
      if (props && typeof props.getProperty === 'function') {
        var propRaw = props.getProperty(GAS_DELETE_UNDO_SNAPSHOT_KEY);
        if (propRaw) {
          return parseGasUndoSnapshotRecord(propRaw);
        }
      }
    } catch (propErr) {
      logAddOnWarn(
        'AddOn:getGasDeleteUndoSnapshot',
        'Failed to read delete undo snapshot from UserProperties: ' +
          ((propErr && propErr.name) || 'Error')
      );
    }
  }

  return null;
}

function clearGasDeleteUndoSnapshot() {
  try {
    if (
      typeof CacheService !== 'undefined' &&
      CacheService &&
      typeof CacheService.getUserCache === 'function'
    ) {
      var userCache = CacheService.getUserCache();
      if (userCache && typeof userCache.remove === 'function') {
        userCache.remove(GAS_DELETE_UNDO_SNAPSHOT_KEY);
      }
    }
  } catch (_) {}
  try {
    if (
      typeof PropertiesService !== 'undefined' &&
      PropertiesService &&
      typeof PropertiesService.getUserProperties === 'function'
    ) {
      var props = PropertiesService.getUserProperties();
      if (props && typeof props.deleteProperty === 'function') {
        props.deleteProperty(GAS_DELETE_UNDO_SNAPSHOT_KEY);
      }
    }
  } catch (_) {}
}

/**
 * CardService action callback that pops the top sub-card (e.g. Edit or Delete Cancel)
 * cleanly back to the underlying celebration card without leaving duplicates on the stack.
 *
 * @return {CardService.ActionResponse}
 */
function onPopCard() {
  var nav = CardService.newNavigation();
  if (typeof nav.popCard === 'function') {
    nav.popCard();
  }
  return CardService.newActionResponseBuilder().setNavigation(nav).build();
}

function isLeapYearForEdit(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function padTwoDigits(num) {
  return num < 10 ? '0' + num : String(num);
}

function padThreeDigits(num) {
  if (num < 10) return '00' + num;
  if (num < 100) return '0' + num;
  return String(num);
}

/**
 * Builds a minimal field-diff Calendar API v3 patch payload for inline celebration edits.
 * Preserves master start years, timed dateTime/duration/timeZone, all-day multi-day spans,
 * milestone titles, custom RRULEs, and unchanged descriptions.
 *
 * @param {Object|null} masterEvent Authoritative master event
 * @param {Object} input Edited form fields and initial baselines
 * @param {Object} [options] Optional helpers (`core`, `affiliateId`, `referenceDate`)
 * @return {Object} Calendar.Events.patch payload containing only modified fields
 */
function buildEditCelebrationPatchBody(masterEvent, input, options) {
  var opts = options || {};
  var data = input || {};
  var patchBody = {};
  var master = masterEvent && typeof masterEvent === 'object' ? masterEvent : {};
  var recipientName = String(data.recipientName || '').trim();
  var occasionRaw = String(data.occasion || 'birthday')
    .trim()
    .toLowerCase();

  var hasInitialSummary =
    data.initialRecipientName !== undefined || data.initialOccasion !== undefined;
  var summaryChanged = !hasInitialSummary
    ? true
    : recipientName !== String(data.initialRecipientName || '').trim() ||
      occasionRaw !==
        String(data.initialOccasion || 'birthday')
          .trim()
          .toLowerCase();

  if (summaryChanged) {
    var trimmedName =
      recipientName.length > 120 ? recipientName.slice(0, 120).trim() : recipientName;
    var suffix =
      occasionRaw === 'anniversary'
        ? 'Anniversary'
        : occasionRaw === 'other'
          ? 'Celebration'
          : 'Birthday';
    var emoji = occasionRaw === 'anniversary' ? '💐' : occasionRaw === 'other' ? '🎉' : '🎂';
    var possessive = /s$/i.test(trimmedName) ? trimmedName + "'" : trimmedName + "'s";
    patchBody.summary = possessive + ' ' + suffix + ' ' + emoji;
  }

  var month = Number(data.month);
  var day = Number(data.day);
  var masterStart = master.start && typeof master.start === 'object' ? master.start : null;
  var masterEnd = master.end && typeof master.end === 'object' ? master.end : null;
  var rawMasterStart = (masterStart && (masterStart.dateTime || masterStart.date)) || '';
  var masterStartYmdMatch = String(rawMasterStart).match(/^(\d{4})-(\d{2})-(\d{2})/);

  var hasInitialDate =
    data.initialMonth !== undefined &&
    data.initialMonth !== '' &&
    data.initialDay !== undefined &&
    data.initialDay !== '';
  var baseMonth = hasInitialDate
    ? parseInt(String(data.initialMonth), 10)
    : masterStartYmdMatch
      ? parseInt(masterStartYmdMatch[2], 10)
      : NaN;
  var baseDay = hasInitialDate
    ? parseInt(String(data.initialDay), 10)
    : masterStartYmdMatch
      ? parseInt(masterStartYmdMatch[3], 10)
      : NaN;
  var dateChanged = isNaN(baseMonth) || isNaN(baseDay) || month !== baseMonth || day !== baseDay;

  if (dateChanged && !isNaN(month) && !isNaN(day)) {
    var refDate =
      opts.referenceDate instanceof Date
        ? opts.referenceDate
        : getLocalWallClockDate(new Date(), resolveUserTimeZone());
    var targetYear = masterStartYmdMatch
      ? parseInt(masterStartYmdMatch[1], 10)
      : refDate.getFullYear();
    if (month === 2 && day === 29 && !isLeapYearForEdit(targetYear)) {
      while (!isLeapYearForEdit(targetYear)) {
        targetYear += 1;
      }
    }

    if (masterStart && typeof masterStart.dateTime === 'string' && masterStart.dateTime) {
      var dtRegex =
        /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})?$/;
      var startDtMatch = masterStart.dateTime.match(dtRegex);
      if (startDtMatch) {
        var startHour = parseInt(startDtMatch[4], 10);
        var startMin = parseInt(startDtMatch[5], 10);
        var startSec = parseInt(startDtMatch[6], 10);
        var startFrac = startDtMatch[7] || '';
        var startMs = startFrac ? parseInt(startFrac.slice(0, 3).padEnd(3, '0'), 10) : 0;
        var startOffset = startDtMatch[8] || '';

        var newStartDateStr = formatDateYMD(targetYear, month - 1, day);
        var startTimePart =
          startDtMatch[4] +
          ':' +
          startDtMatch[5] +
          ':' +
          startDtMatch[6] +
          (startFrac ? '.' + startFrac : '');
        var newStartObj = {
          dateTime: newStartDateStr + 'T' + startTimePart + startOffset,
        };
        if (masterStart.timeZone) {
          newStartObj.timeZone = masterStart.timeZone;
        }

        var durationMs = 60 * 60 * 1000;
        var endOffset = startOffset;
        var endHasFrac = Boolean(startFrac);
        var endDtStr =
          masterEnd && typeof masterEnd.dateTime === 'string' ? masterEnd.dateTime : '';
        var endDtMatch = endDtStr ? endDtStr.match(dtRegex) : null;
        if (endDtMatch) {
          if (endDtMatch[8]) {
            endOffset = endDtMatch[8];
          }
          endHasFrac = Boolean(endDtMatch[7]);
          if (startOffset && endDtMatch[8]) {
            var parsedDiff = Date.parse(endDtStr) - Date.parse(masterStart.dateTime);
            if (!isNaN(parsedDiff) && parsedDiff > 0) {
              durationMs = parsedDiff;
            }
          } else {
            var origStartWallMs = Date.UTC(
              parseInt(startDtMatch[1], 10),
              parseInt(startDtMatch[2], 10) - 1,
              parseInt(startDtMatch[3], 10),
              startHour,
              startMin,
              startSec,
              startMs
            );
            var endFracVal = endDtMatch[7]
              ? parseInt(endDtMatch[7].slice(0, 3).padEnd(3, '0'), 10)
              : 0;
            var origEndWallMs = Date.UTC(
              parseInt(endDtMatch[1], 10),
              parseInt(endDtMatch[2], 10) - 1,
              parseInt(endDtMatch[3], 10),
              parseInt(endDtMatch[4], 10),
              parseInt(endDtMatch[5], 10),
              parseInt(endDtMatch[6], 10),
              endFracVal
            );
            if (origEndWallMs > origStartWallMs) {
              durationMs = origEndWallMs - origStartWallMs;
            }
          }
        }

        var newStartWallMs = Date.UTC(
          targetYear,
          month - 1,
          day,
          startHour,
          startMin,
          startSec,
          startMs
        );
        var newEndUtc = new Date(newStartWallMs + durationMs);
        var newEndDateStr = formatDateYMD(
          newEndUtc.getUTCFullYear(),
          newEndUtc.getUTCMonth(),
          newEndUtc.getUTCDate()
        );
        var newEndMsVal = newEndUtc.getUTCMilliseconds();
        var newEndTimePart =
          padTwoDigits(newEndUtc.getUTCHours()) +
          ':' +
          padTwoDigits(newEndUtc.getUTCMinutes()) +
          ':' +
          padTwoDigits(newEndUtc.getUTCSeconds()) +
          (endHasFrac || newEndMsVal !== 0 ? '.' + padThreeDigits(newEndMsVal) : '');
        var newEndObj = {
          dateTime: newEndDateStr + 'T' + newEndTimePart + endOffset,
        };
        var resolvedEndTz = (masterEnd && masterEnd.timeZone) || masterStart.timeZone;
        if (resolvedEndTz) {
          newEndObj.timeZone = resolvedEndTz;
        }

        patchBody.start = newStartObj;
        patchBody.end = newEndObj;
      }
    }

    if (!patchBody.start) {
      var spanDays = 1;
      var masterEndYmdMatch =
        masterEnd && typeof masterEnd.date === 'string'
          ? masterEnd.date.match(/^(\d{4})-(\d{2})-(\d{2})/)
          : null;
      if (masterStartYmdMatch && masterEndYmdMatch) {
        var origStartDayUtc = Date.UTC(
          parseInt(masterStartYmdMatch[1], 10),
          parseInt(masterStartYmdMatch[2], 10) - 1,
          parseInt(masterStartYmdMatch[3], 10)
        );
        var origEndDayUtc = Date.UTC(
          parseInt(masterEndYmdMatch[1], 10),
          parseInt(masterEndYmdMatch[2], 10) - 1,
          parseInt(masterEndYmdMatch[3], 10)
        );
        var computedSpan = Math.round((origEndDayUtc - origStartDayUtc) / (24 * 60 * 60 * 1000));
        if (isFinite(computedSpan) && computedSpan >= 1) {
          spanDays = computedSpan;
        }
      }
      var allDayStart = formatDateYMD(targetYear, month - 1, day);
      var allDayEndUtc = new Date(Date.UTC(targetYear, month - 1, day + spanDays));
      var allDayEnd = formatDateYMD(
        allDayEndUtc.getUTCFullYear(),
        allDayEndUtc.getUTCMonth(),
        allDayEndUtc.getUTCDate()
      );
      patchBody.start = { date: allDayStart };
      patchBody.end = { date: allDayEnd };
    }
  }

  var repeatYearly = Boolean(data.repeatYearly);
  var initialRepeatYearly =
    data.initialRepeatYearly !== undefined && data.initialRepeatYearly !== ''
      ? data.initialRepeatYearly === true || data.initialRepeatYearly === 'true'
      : isGasRecurringEvent(master);
  if (repeatYearly !== initialRepeatYearly) {
    patchBody.recurrence = repeatYearly ? ['RRULE:FREQ=YEARLY'] : [];
  }

  var editedNotes = String(data.editedNotes || '').trim();
  var originalNotes = String(data.originalNotes || '').trim();
  var notesModified = editedNotes !== originalNotes;
  if (notesModified) {
    var existingDesc =
      (master && typeof master.description === 'string' && master.description) ||
      opts.fallbackDescription ||
      '';
    var wasEnriched = isAlreadyEnriched(existingDesc);
    var core = opts.core || null;
    if (wasEnriched && core && typeof core.buildEnrichedEventDescription === 'function') {
      patchBody.description = core.buildEnrichedEventDescription({
        recipientName: recipientName,
        celebrationType:
          occasionRaw === 'anniversary'
            ? 'anniversary'
            : occasionRaw === 'other'
              ? 'celebration'
              : 'birthday',
        occasionCategory:
          occasionRaw === 'anniversary'
            ? 'anniversary'
            : occasionRaw === 'other'
              ? 'everyday'
              : 'birthday',
        existingNotes: editedNotes,
        affiliateId: opts.affiliateId || '',
        surface: 'gas_cal_desc',
        deliveryDate: extractGasEventDateIso(patchBody) || extractGasEventDateIso(master),
        deliveryZip:
          (typeof data.deliveryZip === 'string' && data.deliveryZip.trim()) ||
          (typeof opts.deliveryZip === 'string' && opts.deliveryZip.trim()) ||
          resolveGasRecipientDeliveryZip(recipientName, opts.userProps),
      });
    } else {
      patchBody.description = editedNotes;
    }
  }

  return patchBody;
}

/**
 * Opens an inline Edit Celebration card for a writable Google Calendar event.
 */
function onOpenEditCelebration(e) {
  var params = (e && e.parameters) || {};
  var calendarId = params.calendarId || 'primary';
  var eventId = params.eventId || '';
  var userLocale =
    params.userLocale || (e && e.commonEventObject && e.commonEventObject.userLocale) || '';

  if (!eventId) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('No calendar event selected.'))
      .build();
  }

  var event = findCalendarEvent(calendarId, eventId);
  var resolvedCalId = (event && event._calendarId) || calendarId;
  var resolvedCal = (event && event._calendar) || null;
  if (isCalendarReadOnly(resolvedCal, resolvedCalId)) {
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText(
          'This calendar event is read-only. Create an editable reminder copy or edit it in Google Contacts.'
        )
      )
      .build();
  }

  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  var recipientName = params.recipientName || (event && event.summary) || 'Friend';
  var celebrationType = params.celebrationType || 'birthday';
  var selectedOccasion =
    celebrationType === 'anniversary'
      ? 'anniversary'
      : celebrationType === 'birthday'
        ? 'birthday'
        : 'other';

  var rawDate =
    params.eventDate || (event && event.start && (event.start.date || event.start.dateTime)) || '';
  var dateMatch = String(rawDate).match(/^(\d{4})-(\d{2})-(\d{2})/);
  var nowLocal = getLocalWallClockDate(new Date(), resolveUserTimeZone());
  var defaultMonth = dateMatch ? parseInt(dateMatch[2], 10) : nowLocal.getMonth() + 1;
  var defaultDay = dateMatch ? parseInt(dateMatch[3], 10) : nowLocal.getDate();

  var existingNotes =
    event && typeof event.description === 'string'
      ? core && typeof core.cleanExistingNotes === 'function'
        ? core.cleanExistingNotes(event.description)
        : event.description.trim()
      : '';
  var isRecurring = isGasRecurringEvent(event);

  var editCard = CardService.newCardBuilder().setHeader(
    buildCardHeader('Edit Celebration ✎', recipientName)
  );
  var section = CardService.newCardSection().setHeader('Celebration Details');

  section.addWidget(
    CardService.newTextInput()
      .setFieldName('editRecipientName')
      .setTitle('Recipient Name')
      .setValue(String(recipientName))
  );

  var occasionInput = CardService.newSelectionInput()
    .setType(CardService.SelectionInputType.DROPDOWN)
    .setTitle('Occasion')
    .setFieldName('editOccasion');
  occasionInput.addItem('Birthday', 'birthday', selectedOccasion === 'birthday');
  occasionInput.addItem('Anniversary', 'anniversary', selectedOccasion === 'anniversary');
  occasionInput.addItem('Other', 'other', selectedOccasion === 'other');
  section.addWidget(occasionInput);

  var monthNames = [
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
  ];
  var monthInput = CardService.newSelectionInput()
    .setType(CardService.SelectionInputType.DROPDOWN)
    .setTitle('Month')
    .setFieldName('editMonth');
  for (var m = 1; m <= 12; m++) {
    monthInput.addItem(monthNames[m - 1], String(m), m === defaultMonth);
  }
  section.addWidget(monthInput);

  var dayInput = CardService.newSelectionInput()
    .setType(CardService.SelectionInputType.DROPDOWN)
    .setTitle('Day')
    .setFieldName('editDay');
  for (var d = 1; d <= 31; d++) {
    dayInput.addItem(String(d), String(d), d === defaultDay);
  }
  section.addWidget(dayInput);

  var repeatInput = CardService.newSelectionInput()
    .setType(CardService.SelectionInputType.CHECK_BOX)
    .setFieldName('editRepeatYearly')
    .addItem('Repeat yearly', 'true', isRecurring);
  section.addWidget(repeatInput);

  section.addWidget(
    CardService.newTextInput()
      .setFieldName('editNotes')
      .setTitle('Personal Notes')
      .setValue(existingNotes)
      .setMultiline(true)
  );

  var saveParams = {
    calendarId: String(resolvedCalId),
    eventId: String((event && event.id) || eventId),
    initialRecipientName: String(recipientName || '').trim(),
    initialOccasion: String(selectedOccasion || 'birthday'),
    initialMonth: String(defaultMonth),
    initialDay: String(defaultDay),
    initialRepeatYearly: isRecurring ? 'true' : 'false',
    originalNotes: existingNotes,
    userLocale: String(userLocale || ''),
  };

  var btnSet = CardService.newButtonSet()
    .addButton(
      CardService.newTextButton()
        .setText('Save Changes')
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setOnClickAction(
          CardService.newAction().setFunctionName('onSaveEditCelebration').setParameters(saveParams)
        )
    )
    .addButton(
      CardService.newTextButton()
        .setText('Cancel')
        .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
        .setOnClickAction(CardService.newAction().setFunctionName('onPopCard'))
    );
  section.addWidget(btnSet);
  editCard.addSection(section);

  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(editCard.build()))
    .build();
}

/**
 * Saves inline celebration edits via Calendar.Events.patch (resolving recurring events
 * to their master event ID and preserving existing notes/gift links unless notes changed).
 */
function onSaveEditCelebration(e) {
  try {
    var params = (e && e.parameters) || {};
    var calendarId = params.calendarId || 'primary';
    var eventId = params.eventId || '';
    var userLocale =
      params.userLocale || (e && e.commonEventObject && e.commonEventObject.userLocale) || '';

    if (!eventId) {
      return CardService.newActionResponseBuilder()
        .setNotification(CardService.newNotification().setText('Missing calendar event ID.'))
        .build();
    }

    var event = findCalendarEvent(calendarId, eventId);
    var resolvedCalId = (event && event._calendarId) || calendarId;
    var resolvedCal = (event && event._calendar) || null;
    if (isCalendarReadOnly(resolvedCal, resolvedCalId)) {
      return CardService.newActionResponseBuilder()
        .setNotification(
          CardService.newNotification().setText(
            'Read-only calendar events cannot be edited directly.'
          )
        )
        .build();
    }

    var recipientName = readSingleFormInputValue(e, 'editRecipientName').trim();
    var occasion = readSingleFormInputValue(e, 'editOccasion') || 'birthday';
    var month = readSingleFormInputValue(e, 'editMonth');
    var day = readSingleFormInputValue(e, 'editDay');
    var repeatRaw = readSingleFormInputValue(e, 'editRepeatYearly');
    var repeatYearly = repeatRaw === 'true' || repeatRaw === '1';
    var editedNotes = readSingleFormInputValue(e, 'editNotes').trim();
    var originalNotes = String(params.originalNotes || '').trim();

    if (!recipientName) {
      return CardService.newActionResponseBuilder()
        .setNotification(CardService.newNotification().setText('Please enter a recipient name.'))
        .build();
    }

    var dateCheck = validateQuickAddDate(month, day);
    if (!dateCheck.ok) {
      return CardService.newActionResponseBuilder()
        .setNotification(CardService.newNotification().setText(dateCheck.error))
        .build();
    }

    if (
      typeof Calendar === 'undefined' ||
      !Calendar.Events ||
      typeof Calendar.Events.patch !== 'function'
    ) {
      return CardService.newActionResponseBuilder()
        .setNotification(
          CardService.newNotification().setText('Google Calendar API is unavailable right now.')
        )
        .build();
    }

    var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
    var userProps = readUserPropertiesBulk();
    var scriptProps = readScriptPropertiesBulk();
    hydratePartnerCredentialsFromScriptProperties(core, scriptProps);
    var affiliateId = getConfiguredFloristAffiliateId(core, userProps, scriptProps);
    var localNow = getLocalWallClockDate(new Date(), resolveUserTimeZone());
    var targetMasterId = resolveGasMasterEventId(event, params.masterEventId || eventId);
    var masterEvent = fetchGasMasterEvent(resolvedCalId, targetMasterId, event);

    var patchBody = buildEditCelebrationPatchBody(
      masterEvent,
      {
        recipientName: recipientName,
        occasion: occasion,
        month: dateCheck.month,
        day: dateCheck.day,
        repeatYearly: repeatYearly,
        editedNotes: editedNotes,
        originalNotes: originalNotes,
        initialRecipientName: params.initialRecipientName,
        initialOccasion: params.initialOccasion,
        initialMonth: params.initialMonth,
        initialDay: params.initialDay,
        initialRepeatYearly: params.initialRepeatYearly,
      },
      {
        core: core,
        affiliateId: affiliateId,
        referenceDate: localNow,
        fallbackDescription: (event && event.description) || '',
      }
    );

    var hasPatchFields = Object.keys(patchBody).length > 0;
    var patched = hasPatchFields
      ? callCalendarApiWithRetry('Events.patch', function () {
          return Calendar.Events.patch(patchBody, resolvedCalId, targetMasterId);
        })
      : null;

    var baseEvent = masterEvent || event || {};
    var updatedEvent = Object.assign({}, baseEvent, patched || {}, {
      id: (patched && patched.id) || targetMasterId,
      summary: (patched && patched.summary) || patchBody.summary || baseEvent.summary,
      start: (patched && patched.start) || patchBody.start || baseEvent.start,
      end: (patched && patched.end) || patchBody.end || baseEvent.end,
      _calendarId: resolvedCalId,
      _calendar: resolvedCal,
    });
    if (patched && patched.recurrence !== undefined) {
      updatedEvent.recurrence = patched.recurrence;
    } else if (patchBody.recurrence !== undefined) {
      updatedEvent.recurrence = patchBody.recurrence;
    } else if (baseEvent.recurrence !== undefined) {
      updatedEvent.recurrence = baseEvent.recurrence;
    }
    if (patchBody.description !== undefined) {
      updatedEvent.description =
        patched && patched.description !== undefined ? patched.description : patchBody.description;
    }

    return buildCalendarCardActionResponse({
      e: e,
      params: params,
      notificationText: hasPatchFields
        ? '✓ Updated "' + updatedEvent.summary + '".'
        : 'No changes to save.',
      stateChanged: hasPatchFields,
      event: updatedEvent,
      core: core,
      calendarId: resolvedCalId,
      eventId: updatedEvent.id,
      userLocale: userLocale,
      navigationMode: 'popAndUpdateCard',
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return buildUpdateCardActionResponse(handleAuthorizationError('Edit Celebration'));
    }
    logAddOnError('AddOn:onSaveEditCelebration', '[Auto-Gifter] Edit error: ' + err, {}, err);
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText(
          'Could not update celebration: ' + formatAddonErrorMessage(err)
        )
      )
      .build();
  }
}

/**
 * Two-step delete handler for writable calendar celebrations.
 * Step 1 (confirmed !== 'true'): pushes a confirmation card warning about permanent
 * deletion (and recurring series removal when applicable).
 * Step 2 (confirmed === 'true'): saves an undo snapshot, removes the event via
 * Calendar.Events.remove, and renders a Deleted card with an Undo Delete button.
 */
function onDeleteCelebration(e) {
  try {
    var params = (e && e.parameters) || {};
    var calendarId = params.calendarId || 'primary';
    var eventId = params.eventId || '';
    var confirmed = params.confirmed === 'true';
    var allowWithoutUndo = params.allowWithoutUndo === 'true';
    var userLocale =
      params.userLocale || (e && e.commonEventObject && e.commonEventObject.userLocale) || '';

    if (!eventId) {
      return CardService.newActionResponseBuilder()
        .setNotification(CardService.newNotification().setText('Missing calendar event ID.'))
        .build();
    }

    var event = findCalendarEvent(calendarId, eventId);
    var resolvedCalId = (event && event._calendarId) || calendarId;
    var resolvedCal = (event && event._calendar) || null;
    if (isCalendarReadOnly(resolvedCal, resolvedCalId)) {
      return CardService.newActionResponseBuilder()
        .setNotification(
          CardService.newNotification().setText(
            'Read-only calendar events cannot be deleted directly. Manage the source in Google Contacts or remove your reminder copy.'
          )
        )
        .build();
    }

    var eventTitle = (event && event.summary) || params.title || params.recipientName || 'Event';
    var isRecurring = isGasRecurringEvent(event);
    var targetMasterId = resolveGasMasterEventId(event, eventId);

    if (!confirmed) {
      var confirmCard = CardService.newCardBuilder().setHeader(
        buildCardHeader('Confirm Delete', eventTitle)
      );
      var confirmSection = CardService.newCardSection().setHeader('Permanent Calendar Deletion');
      confirmSection.addWidget(
        CardService.newDecoratedText()
          .setText('<b>Delete "' + escapeCardHtml(eventTitle) + '"?</b>')
          .setBottomLabel(
            isRecurring
              ? 'This will permanently delete the entire recurring yearly series from Google Calendar. You can undo immediately after deleting.'
              : 'This will permanently delete this event from Google Calendar. You can undo immediately after deleting.'
          )
          .setWrapText(true)
      );
      confirmSection.addWidget(
        CardService.newButtonSet()
          .addButton(
            CardService.newTextButton()
              .setText(isRecurring ? 'Delete Recurring Series' : 'Confirm Delete')
              .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
              .setOnClickAction(
                CardService.newAction()
                  .setFunctionName('onDeleteCelebration')
                  .setParameters({
                    calendarId: String(resolvedCalId),
                    eventId: String((event && event.id) || eventId),
                    title: String(eventTitle),
                    confirmed: 'true',
                    userLocale: String(userLocale || ''),
                  })
              )
          )
          .addButton(
            CardService.newTextButton()
              .setText('Cancel')
              .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
              .setOnClickAction(CardService.newAction().setFunctionName('onPopCard'))
          )
      );
      confirmCard.addSection(confirmSection);
      return CardService.newActionResponseBuilder()
        .setNavigation(CardService.newNavigation().pushCard(confirmCard.build()))
        .build();
    }

    if (
      typeof Calendar === 'undefined' ||
      !Calendar.Events ||
      typeof Calendar.Events.remove !== 'function'
    ) {
      return CardService.newActionResponseBuilder()
        .setNotification(
          CardService.newNotification().setText('Google Calendar API is unavailable right now.')
        )
        .build();
    }

    var masterEvent = fetchGasMasterEvent(resolvedCalId, targetMasterId, event);
    var snapshotSource = masterEvent || event || {};
    var masterTitle = snapshotSource.summary || eventTitle;
    var masterIsRecurring = isRecurring || isGasRecurringEvent(snapshotSource);

    var restoreResource = {
      summary: masterTitle,
      start: snapshotSource.start ? Object.assign({}, snapshotSource.start) : undefined,
      end: snapshotSource.end ? Object.assign({}, snapshotSource.end) : undefined,
    };
    if (typeof snapshotSource.description === 'string' && snapshotSource.description) {
      restoreResource.description = snapshotSource.description;
    }
    if (Array.isArray(snapshotSource.recurrence) && snapshotSource.recurrence.length > 0) {
      restoreResource.recurrence = snapshotSource.recurrence.slice();
    } else if (masterIsRecurring) {
      restoreResource.recurrence = ['RRULE:FREQ=YEARLY'];
    }
    if (snapshotSource.reminders) {
      restoreResource.reminders = snapshotSource.reminders;
    }
    if (typeof snapshotSource.location === 'string' && snapshotSource.location) {
      restoreResource.location = snapshotSource.location;
    }
    if (typeof snapshotSource.timeZone === 'string' && snapshotSource.timeZone) {
      restoreResource.timeZone = snapshotSource.timeZone;
    }

    var savedSnapshot = null;
    if (!allowWithoutUndo) {
      savedSnapshot = saveGasDeleteUndoSnapshot({
        calendarId: resolvedCalId,
        eventId: targetMasterId,
        title: masterTitle,
        isRecurring: masterIsRecurring,
        resource: restoreResource,
      });

      if (!savedSnapshot) {
        var warningCard = CardService.newCardBuilder().setHeader(
          buildCardHeader('Undo Unavailable', masterTitle)
        );
        var warningSection = CardService.newCardSection().setHeader('Permanent Deletion Warning');
        warningSection.addWidget(
          CardService.newDecoratedText()
            .setText(
              '<b>Unable to save an undo backup for "' + escapeCardHtml(masterTitle) + '"</b>'
            )
            .setBottomLabel(
              'Temporary undo storage is unavailable right now. If you continue, this event will be permanently deleted and cannot be restored with Undo.'
            )
            .setWrapText(true)
        );
        warningSection.addWidget(
          CardService.newButtonSet()
            .addButton(
              CardService.newTextButton()
                .setText('Delete Permanently Without Undo')
                .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
                .setOnClickAction(
                  CardService.newAction()
                    .setFunctionName('onDeleteCelebration')
                    .setParameters({
                      calendarId: String(resolvedCalId),
                      eventId: String((event && event.id) || eventId),
                      title: String(masterTitle),
                      confirmed: 'true',
                      allowWithoutUndo: 'true',
                      userLocale: String(userLocale || ''),
                    })
                )
            )
            .addButton(
              CardService.newTextButton()
                .setText('Cancel')
                .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
                .setOnClickAction(CardService.newAction().setFunctionName('onPopCard'))
            )
        );
        warningCard.addSection(warningSection);
        return CardService.newActionResponseBuilder()
          .setNotification(
            CardService.newNotification().setText(
              'Undo backup unavailable. Confirm permanent deletion or cancel.'
            )
          )
          .setNavigation(CardService.newNavigation().updateCard(warningCard.build()))
          .build();
      }
    }

    var undoAvailable = Boolean(savedSnapshot) && !allowWithoutUndo;

    callCalendarApiWithRetry('Events.remove', function () {
      return Calendar.Events.remove(resolvedCalId, targetMasterId);
    });
    removeEnrichmentSnapshot(resolvedCalId, (event && event.id) || targetMasterId);

    var deletedCard = CardService.newCardBuilder().setHeader(
      buildCardHeader('Event Deleted', masterTitle)
    );
    var deletedSection = CardService.newCardSection().setHeader('Celebration Removed');
    deletedSection.addWidget(
      CardService.newDecoratedText()
        .setText('<b>Deleted "' + escapeCardHtml(masterTitle) + '"</b>')
        .setBottomLabel(
          undoAvailable
            ? masterIsRecurring
              ? 'The recurring yearly series was removed from Google Calendar.'
              : 'The event was removed from Google Calendar.'
            : masterIsRecurring
              ? 'The recurring yearly series was permanently removed from Google Calendar without an undo backup.'
              : 'The event was permanently removed from Google Calendar without an undo backup.'
        )
        .setWrapText(true)
    );
    var deletedBtnSet = CardService.newButtonSet();
    if (undoAvailable) {
      deletedBtnSet.addButton(
        CardService.newTextButton()
          .setText('Undo Delete')
          .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('onUndoDeleteCelebration')
              .setParameters({ userLocale: String(userLocale || '') })
          )
      );
    }
    deletedBtnSet.addButton(
      CardService.newTextButton()
        .setText('Back to Home')
        .setTextButtonStyle(
          undoAvailable ? CardService.TextButtonStyle.OUTLINED : CardService.TextButtonStyle.FILLED
        )
        .setOnClickAction(CardService.newAction().setFunctionName('onBackToHome'))
    );
    deletedSection.addWidget(deletedBtnSet);
    deletedCard.addSection(deletedSection);

    var deletedNav = CardService.newNavigation();
    if (typeof deletedNav.popToRoot === 'function') {
      deletedNav.popToRoot();
    }
    if (typeof deletedNav.updateCard === 'function') {
      deletedNav.updateCard(deletedCard.build());
    }

    return CardService.newActionResponseBuilder()
      .setStateChanged(true)
      .setNotification(
        CardService.newNotification().setText(
          undoAvailable
            ? 'Deleted "' + masterTitle + '". Click Undo to restore.'
            : 'Permanently deleted "' + masterTitle + '".'
        )
      )
      .setNavigation(deletedNav)
      .build();
  } catch (err) {
    if (isAuthorizationError(err)) {
      return buildUpdateCardActionResponse(handleAuthorizationError('Delete Celebration'));
    }
    logAddOnError('AddOn:onDeleteCelebration', '[Auto-Gifter] Delete error: ' + err, {}, err);
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText(
          'Could not delete celebration: ' + formatAddonErrorMessage(err)
        )
      )
      .build();
  }
}

/**
 * Restores a recently deleted celebration event from UserProperties via Calendar.Events.insert.
 */
function onUndoDeleteCelebration(e) {
  try {
    var params = (e && e.parameters) || {};
    var userLocale =
      params.userLocale || (e && e.commonEventObject && e.commonEventObject.userLocale) || '';
    var snapshot = getGasDeleteUndoSnapshot();
    if (!snapshot || !snapshot.resource) {
      return CardService.newActionResponseBuilder()
        .setNotification(
          CardService.newNotification().setText(
            'No recently deleted celebration available to restore.'
          )
        )
        .build();
    }

    if (
      typeof Calendar === 'undefined' ||
      !Calendar.Events ||
      typeof Calendar.Events.insert !== 'function'
    ) {
      return CardService.newActionResponseBuilder()
        .setNotification(
          CardService.newNotification().setText('Google Calendar API is unavailable right now.')
        )
        .build();
    }

    var targetCalId = snapshot.calendarId || 'primary';
    var restored = callCalendarApiWithRetry('Events.insert', function () {
      return Calendar.Events.insert(snapshot.resource, targetCalId);
    });
    clearGasDeleteUndoSnapshot();

    var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
    var restoredEvent = Object.assign({}, snapshot.resource, restored || {}, {
      id: (restored && restored.id) || snapshot.eventId || 'restored_evt',
      _calendarId: targetCalId,
    });

    return buildCalendarCardActionResponse({
      e: e,
      params: params,
      notificationText:
        '✓ Restored "' + (restoredEvent.summary || snapshot.title || 'Event') + '".',
      stateChanged: true,
      event: restoredEvent,
      core: core,
      calendarId: targetCalId,
      eventId: restoredEvent.id,
      userLocale: userLocale,
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return buildUpdateCardActionResponse(handleAuthorizationError('Undo Delete Celebration'));
    }
    logAddOnError(
      'AddOn:onUndoDeleteCelebration',
      '[Auto-Gifter] Undo delete error: ' + err,
      {},
      err
    );
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText(
          'Could not restore celebration: ' + formatAddonErrorMessage(err)
        )
      )
      .build();
  }
}

/**
 * Action callback to restore a previously dismissed event from UserProperties
 * and return to its celebration card.
 */
function onRestoreCelebration(e) {
  var params = (e && e.parameters) || {};
  var calendarId = params.calendarId || 'primary';
  var eventId = params.eventId || '';
  var title = params.title || 'Event';
  var userLocale =
    params.userLocale || (e && e.commonEventObject && e.commonEventObject.userLocale) || '';

  restoreIgnoredEvent(eventId, title);

  var event = eventId ? findCalendarEvent(calendarId, eventId) : null;
  var resolvedCalId = (event && event._calendarId) || calendarId;
  var targetEventId = (event && event.id) || eventId;
  var eventTitle = (event && event.summary) || title;
  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);

  return buildCalendarCardActionResponse({
    e: e,
    params: params,
    notificationText: '✓ Restored "' + eventTitle + '" as a celebration.',
    allowHomepageRouting: true,
    event: event,
    core: core,
    calendarId: resolvedCalId,
    eventId: targetEventId,
    userLocale: userLocale,
    classificationOptions: { allowNonCelebration: true },
    allowNonCelebrationCard: true,
  });
}

/**
 * Builds non-celebration fallback card with recovery, navigation, and Help Center actions,
 * or a dismissed-event card with a Restore button when `{ dismissed: true }` is passed.
 *
 * @param {Object} event Calendar v3 event resource
 * @param {string|Object} [calendarIdOrOptions] Calendar ID or options `{ dismissed, calendarId, eventId, userLocale, core }`
 * @param {string} [eventId]
 * @param {Object|null} [core]
 * @return {CardService.Card}
 */
function buildNonCelebrationCard(event, calendarIdOrOptions, eventId, core) {
  var opts = null;
  if (calendarIdOrOptions && typeof calendarIdOrOptions === 'object') {
    if (
      Object.prototype.hasOwnProperty.call(calendarIdOrOptions, 'dismissed') ||
      Object.prototype.hasOwnProperty.call(calendarIdOrOptions, 'calendarId') ||
      Object.prototype.hasOwnProperty.call(calendarIdOrOptions, 'eventId') ||
      Object.prototype.hasOwnProperty.call(calendarIdOrOptions, 'core')
    ) {
      opts = calendarIdOrOptions;
    } else {
      var legacyCalendarId = arguments[2];
      var legacyEventId = arguments[3];
      var legacyCore = arguments[4];
      calendarIdOrOptions = legacyCalendarId;
      eventId = legacyEventId;
      core = legacyCore;
    }
  }
  var isDismissed = Boolean(opts && opts.dismissed);
  var title = event && event.summary ? event.summary : 'Event';
  var resolvedCalendarId =
    (opts ? opts.calendarId : calendarIdOrOptions) || (event && event._calendarId) || 'primary';
  var resolvedEventId = (opts ? opts.eventId : eventId) || (event && event.id) || '';
  var resolvedCore = (opts && opts.core) || core || null;

  var card = CardService.newCardBuilder().setHeader(
    buildCardHeader('Yearly 🎁', isDismissed ? 'Dismissed Event' : 'No Celebration Detected')
  );

  var section = CardService.newCardSection().setHeader('Event Details');
  section.addWidget(
    CardService.newDecoratedText()
      .setText(escapeCardHtml(title))
      .setBottomLabel(
        isDismissed
          ? 'This event was marked as not a celebration. Yearly will skip it during calendar syncs.'
          : 'This event was not identified as a birthday or anniversary celebration. Override it below to view curated bouquets and set reminders.'
      )
      .setWrapText(true)
  );

  if (isDismissed) {
    section.addWidget(
      CardService.newButtonSet().addButton(
        CardService.newTextButton()
          .setText(formatContextualActionLabel('Restore', title, 'Restore event'))
          .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('onRestoreCelebration')
              .setParameters({
                calendarId: String(resolvedCalendarId),
                eventId: String(resolvedEventId),
                title: String(title),
                userLocale: String((opts && opts.userLocale) || ''),
              })
          )
      )
    );
  } else {
    var btnSet = CardService.newButtonSet();

    if (resolvedEventId) {
      btnSet.addButton(
        CardService.newTextButton()
          .setText('🎉 Treat as Celebration')
          .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('onTreatAsCelebration')
              .setParameters({
                calendarId: String(resolvedCalendarId),
                eventId: String(resolvedEventId),
              })
          )
      );
    }

    btnSet.addButton(
      CardService.newTextButton()
        .setText('💐 Browse Flowers')
        .setOpenLink(
          CardService.newOpenLink()
            .setUrl(
              getBrowseFlowersUrl(resolvedCore, {
                surface: 'gas_addon',
                occasion: 'general',
                slot: 'browse',
              })
            )
            .setOpenAs(CardService.OpenAs.FULL_SIZE)
        )
    );

    btnSet.addButton(
      CardService.newTextButton()
        .setText('⚡ Sync Calendar')
        .setOnClickAction(CardService.newAction().setFunctionName('onSyncAllCelebrations'))
    );

    section.addWidget(btnSet);

    var helpBtnSet = CardService.newButtonSet().addButton(
      CardService.newTextButton()
        .setText('Support & FAQ')
        .setOpenLink(
          CardService.newOpenLink()
            .setUrl(YEARLY_SUPPORT_URL)
            .setOpenAs(CardService.OpenAs.FULL_SIZE)
        )
    );
    section.addWidget(helpBtnSet);
  }

  card.addSection(section);
  return card.build();
}

/**
 * Wraps a built CardService.Card in an ActionResponse that updates the active card,
 * optionally displaying a notification toast.
 *
 * @param {CardService.Card} card
 * @param {string} [notificationText]
 * @return {CardService.ActionResponse}
 */
function buildUpdateCardActionResponse(card, notificationText) {
  var responseBuilder = CardService.newActionResponseBuilder();
  if (notificationText && typeof responseBuilder.setNotification === 'function') {
    responseBuilder.setNotification(CardService.newNotification().setText(notificationText));
  }
  if (
    card &&
    typeof CardService.newNavigation === 'function' &&
    typeof responseBuilder.setNavigation === 'function'
  ) {
    var nav = CardService.newNavigation();
    if (typeof nav.updateCard === 'function') {
      nav.updateCard(card);
    }
    responseBuilder.setNavigation(nav);
  }
  return responseBuilder.build();
}

/**
 * Action handler allowing the user to manually treat a non-celebration event
 * as a celebration, enrich it with gift links & reminders, and update the sidebar
 * card to the full celebration view.
 *
 * @param {Object} e CardService event with parameters.calendarId and parameters.eventId
 * @return {CardService.ActionResponse}
 */
function onTreatAsCelebration(e) {
  var params = (e && e.parameters) || {};
  var calendarId = params.calendarId || 'primary';
  var eventId = params.eventId || '';
  var userLocale =
    params.userLocale || (e && e.commonEventObject && e.commonEventObject.userLocale) || '';

  try {
    if (!eventId) {
      var missingIdMsg = 'No calendar event selected.';
      return buildUpdateCardActionResponse(buildEmptyCard(missingIdMsg), missingIdMsg);
    }

    var event = findCalendarEvent(calendarId, eventId);
    if (!event) {
      var notFoundMsg = "We couldn't find this calendar event. It may have been moved or deleted.";
      return buildUpdateCardActionResponse(
        buildEmptyCard(notFoundMsg, { calendarId: calendarId, eventId: eventId }),
        notFoundMsg
      );
    }

    var core = typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : _core;
    if (!core) {
      logAddOnError('AddOn:onTreatAsCelebration', 'CoreEngine is not loaded.');
      var noCoreMsg = 'Yearly is still starting up. Please try again in a moment.';
      return buildUpdateCardActionResponse(
        buildEmptyCard(noCoreMsg, { calendarId: calendarId, eventId: eventId }),
        noCoreMsg
      );
    }
    var treatScriptProps = readScriptPropertiesBulk();
    hydratePartnerCredentialsFromScriptProperties(core, treatScriptProps);
    var treatUserProps = readUserPropertiesBulk();

    var resolvedCalId = event._calendarId || calendarId;
    var resolvedCal = event._calendar || null;
    var rawSummary = (event.summary || '').trim();
    var existingNotes = event.description || '';
    var fallbackRecipient =
      rawSummary.replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\s]+/u, '').trim() || 'Friend';
    var classification = resolveActionCelebrationClassification(params, event, core, {
      trimSummary: true,
      fallbackRecipient: fallbackRecipient,
      useParamMilestones: false,
      isManualOverride: true,
      defaultConfidence: 1.0,
    });
    var recipientName = classification.recipientName;

    var userReminders = getUserReminderSettings(treatUserProps);
    var treatReminderPrefs = treatUserProps
      ? parseUserReminderPreferencesFromMap(treatUserProps, userReminders)
      : undefined;
    var treatGiftHistory = treatUserProps ? parseGiftHistoryFromMap(treatUserProps) : undefined;
    var treatAffiliateId = getConfiguredFloristAffiliateId(core, treatUserProps, treatScriptProps);
    var enriched = enrichCalendarEvent(
      event,
      resolvedCal,
      resolvedCalId,
      event.id || eventId,
      classification,
      existingNotes,
      core,
      userReminders,
      userLocale,
      {
        allowReadOnlyBridge: false,
        affiliateId: treatAffiliateId,
        giftHistory: treatGiftHistory,
        reminderPrefs: treatReminderPrefs,
      }
    );

    var alreadyEnriched =
      Boolean(enriched) || isAlreadyEnriched(event.description || existingNotes);
    var notificationText = enriched
      ? '✨ Treating as celebration & added gift links for ' + recipientName + '!'
      : '✨ Treating as celebration for ' + recipientName + '!';

    return buildCalendarCardActionResponse({
      notificationText: notificationText,
      event: event,
      classification: classification,
      core: core,
      calendarId: resolvedCalId,
      eventId: event.id || eventId,
      userLocale: userLocale,
      isEnriched: alreadyEnriched,
      userReminders: userReminders,
      propertyContext: { userProps: treatUserProps, scriptProps: treatScriptProps },
    });
  } catch (err) {
    logAddOnError('AddOn:onTreatAsCelebration', (err && err.message) || String(err), {}, err);
    if (isAuthorizationError(err)) {
      var reauthCard = handleAuthorizationError('Calendar Event');
      return buildUpdateCardActionResponse(reauthCard);
    }
    var retryContext = eventId ? { calendarId: calendarId, eventId: eventId } : null;
    var friendlyErrMsg = formatAddonErrorMessage(err);
    return buildUpdateCardActionResponse(
      buildEmptyCard(friendlyErrMsg, retryContext),
      friendlyErrMsg
    );
  }
}

/**
 * CardService action callback to retry loading a calendar event from a fallback card.
 * Delegates to onCalendarEventOpen(e) and wraps the resulting Card in an ActionResponse.
 *
 * @param {Object} e CardService action event with parameters.calendarId and parameters.eventId
 * @return {CardService.ActionResponse}
 */
function onRetryCalendarEventOpen(e) {
  var card = onCalendarEventOpen(e);
  return buildUpdateCardActionResponse(card);
}

/**
 * Builds an informational/empty/error fallback card with recovery and Help Center actions.
 *
 * @param {string} message
 * @param {{ calendarId?: string, eventId?: string }|string|null} [retryContext]
 * @param {string} [eventId]
 * @return {CardService.Card}
 */
function buildEmptyCard(message, retryContext, eventId) {
  var resolvedCalendarId = 'primary';
  var resolvedEventId = '';
  if (retryContext && typeof retryContext === 'object') {
    resolvedCalendarId = retryContext.calendarId || 'primary';
    resolvedEventId = retryContext.eventId || '';
  } else {
    resolvedCalendarId = retryContext || 'primary';
    resolvedEventId = eventId || '';
  }
  var card = CardService.newCardBuilder().setHeader(buildCardHeader('Yearly 🎁', 'Assistant'));

  var section = CardService.newCardSection().setHeader('Event Status');
  section.addWidget(
    CardService.newDecoratedText()
      .setText(escapeCardHtml(message || 'No event data available.'))
      .setWrapText(true)
  );

  var btnSet = CardService.newButtonSet();

  if (resolvedEventId) {
    btnSet.addButton(
      CardService.newTextButton()
        .setText('🔄 Retry loading event')
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setOnClickAction(
          CardService.newAction()
            .setFunctionName('onRetryCalendarEventOpen')
            .setParameters({
              calendarId: String(resolvedCalendarId),
              eventId: String(resolvedEventId),
            })
        )
    );
  }

  btnSet.addButton(
    CardService.newTextButton()
      .setText('🏠 Back to Home')
      .setOnClickAction(CardService.newAction().setFunctionName('onBackToHome'))
  );

  section.addWidget(btnSet);

  var helpBtnSet = CardService.newButtonSet().addButton(
    CardService.newTextButton()
      .setText('Support & FAQ')
      .setOpenLink(
        CardService.newOpenLink().setUrl(YEARLY_SUPPORT_URL).setOpenAs(CardService.OpenAs.FULL_SIZE)
      )
  );
  section.addWidget(helpBtnSet);
  card.addSection(section);
  return card.build();
}

/**
 * Builds a celebration-appropriate email subject line for greeting share links.
 */
function buildGreetingEmailSubject(celebrationType, recipientName) {
  var name = recipientName || 'Friend';
  if (celebrationType === 'sympathy') {
    return 'Thinking of you, ' + name;
  }
  if (celebrationType === 'get_well') {
    return 'Get Well Soon, ' + name;
  }
  if (celebrationType === 'thank_you') {
    return 'Thank You, ' + name + '!';
  }
  if (celebrationType === 'memorial_day') {
    return 'Memorial Day Wishes, ' + name;
  }
  if (celebrationType === 'anniversary') {
    return 'Happy Anniversary, ' + name + '!';
  }
  return 'Happy Birthday, ' + name + '!';
}

var RECIPIENT_PROFILES_PROP_KEY = 'AUTOGIFTER_RECIPIENT_PROFILES';
var RECIPIENT_PROFILES_SHARD_PREFIX = 'AUTOGIFTER_RECIPIENT_PROFILES_SHARD_';
var RECIPIENT_PROFILES_SHARD_COUNT_KEY = 'AUTOGIFTER_RECIPIENT_PROFILES_SHARD_COUNT';
var MAX_GAS_RECIPIENT_PROFILE_SHARDS = 40;
var SNOOZED_EVENTS_PROP_KEY = 'AUTOGIFTER_SNOOZED_EVENTS';
var MAX_GAS_SNOOZED_EVENTS = 150;
var GAS_BACKUP_SCHEMA_VERSION = 1;
var MAX_GAS_BACKUP_JSON_BYTES = 200000;
var MAX_GAS_RECIPIENT_NOTE_LENGTH = 300;
var MAX_GAS_RECIPIENT_TAGS = 10;
var MAX_GAS_RECIPIENT_TAG_LENGTH = 40;
var MAX_GAS_RECIPIENT_GIFT_IDEAS = 5;
var MAX_GAS_GIFT_IDEA_NAME_LENGTH = 100;
var MAX_GAS_GIFT_IDEA_NOTE_LENGTH = 120;
var MAX_GAS_SHIPPING_STREET_LENGTH = 100;
var MAX_GAS_SHIPPING_UNIT_LENGTH = 30;
var MAX_GAS_SHIPPING_CITY_LENGTH = 60;
var MAX_GAS_SHIPPING_STATE_LENGTH = 30;
var MAX_GAS_SHIPPING_POSTAL_LENGTH = 16;
var MAX_GAS_RECIPIENT_PHONE_LENGTH = 30;
var MAX_GAS_RECIPIENT_PROFILES_BYTES = 7500;
var GAS_PROFILE_TONES = ['warm', 'fun', 'formal'];
var GAS_PROFILE_RELATIONSHIPS = ['friend', 'family', 'partner', 'colleague', 'client'];
var GAS_GIFT_IDEA_STATUSES = ['idea', 'planned', 'ordered'];
var GAS_TARGET_BUDGET_TIERS = ['under_30', 'under_60', '80_plus'];

function sanitizeGasRecipientTags(rawTags) {
  var list = [];
  if (Array.isArray(rawTags)) {
    list = rawTags;
  } else if (typeof rawTags === 'string') {
    list = rawTags.split(',');
  } else {
    return [];
  }
  var out = [];
  var seen = {};
  for (var i = 0; i < list.length && out.length < MAX_GAS_RECIPIENT_TAGS; i++) {
    var raw = list[i];
    if (typeof raw !== 'string' && typeof raw !== 'number') continue;
    var rawStr = String(raw);
    var stripped = '';
    for (var ci = 0; ci < rawStr.length; ci++) {
      var code = rawStr.charCodeAt(ci);
      stripped += code < 32 || code === 127 ? ' ' : rawStr.charAt(ci);
    }
    var cleaned = stripped
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_GAS_RECIPIENT_TAG_LENGTH)
      .trim();
    if (!cleaned) continue;
    var key = cleaned.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(seen, key)) continue;
    seen[key] = true;
    out.push(cleaned);
  }
  return out;
}

function sanitizeGasClaimLink(rawUrl, coreArg) {
  var s = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!s) return '';
  var core = coreArg || _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  if (core && typeof core.sanitizeClaimUrl === 'function') {
    return core.sanitizeClaimUrl(s);
  }
  return /^https:\/\/[^\s]+$/i.test(s) ? s : '';
}

function normalizeGasRecipientKey(recipientName) {
  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  if (core && typeof core.normalizeRecipientKey === 'function') {
    return core.normalizeRecipientKey(recipientName);
  }
  if (recipientName === null || recipientName === undefined) return '';
  var str = String(recipientName).replace(/[’`]/g, "'");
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

function sanitizeGasDeliveryZip(rawZip) {
  if (rawZip === null || rawZip === undefined) return '';
  var trimmed = String(rawZip).trim().slice(0, 16);
  if (!trimmed) return '';
  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  if (core && typeof core.validateDeliveryPostalCode === 'function') {
    var check = core.validateDeliveryPostalCode(trimmed);
    return check.isSupported && check.normalized ? check.normalized : trimmed;
  }
  return trimmed;
}

function sanitizeGasFloralPreferences(rawPrefs) {
  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  if (core && typeof core.sanitizeFloralPreferences === 'function') {
    return core.sanitizeFloralPreferences(rawPrefs);
  }
  var src = rawPrefs && typeof rawPrefs === 'object' ? rawPrefs : {};
  return {
    floralCategory: typeof src.floralCategory === 'string' ? src.floralCategory.trim() : '',
    colors: Array.isArray(src.colors) ? src.colors.slice() : [],
    stemTypes: Array.isArray(src.stemTypes) ? src.stemTypes.slice() : [],
    vaseIncluded: Boolean(src.vaseIncluded),
    petSafe: Boolean(src.petSafe),
  };
}

function sanitizeGasGiftIdea(raw, fallbackIndex) {
  if (!raw || typeof raw !== 'object') return null;
  var name =
    typeof raw.name === 'string'
      ? raw.name
          .replace(/[\r\n]+/g, ' ')
          .trim()
          .slice(0, MAX_GAS_GIFT_IDEA_NAME_LENGTH)
          .trim()
      : '';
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
      (typeof fallbackIndex === 'number' ? fallbackIndex : Math.random().toString(36).slice(2, 6));
  var rawStatus = typeof raw.status === 'string' ? raw.status.trim().toLowerCase() : '';
  var status = GAS_GIFT_IDEA_STATUSES.indexOf(rawStatus) !== -1 ? rawStatus : 'idea';
  var item = {
    id: id,
    name: name,
    status: status,
    updatedAt:
      typeof raw.updatedAt === 'number' && isFinite(raw.updatedAt) ? raw.updatedAt : Date.now(),
  };
  var cleanUrl = sanitizeGasHttpsUrl(raw.url, 200);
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
    if (isFinite(parsedPrice) && parsedPrice > 0 && parsedPrice <= 100000) {
      item.estimatedPrice = Math.round(parsedPrice * 100) / 100;
    }
  }
  if (typeof raw.note === 'string') {
    var cleanNote = raw.note
      .replace(/[\r\n]+/g, ' ')
      .trim()
      .slice(0, MAX_GAS_GIFT_IDEA_NOTE_LENGTH)
      .trim();
    if (cleanNote) {
      item.note = cleanNote;
    }
  }
  return item;
}

function sanitizeGasGiftIdeas(rawIdeas) {
  if (!Array.isArray(rawIdeas)) return [];
  var out = [];
  var seen = {};
  for (var i = 0; i < rawIdeas.length && out.length < MAX_GAS_RECIPIENT_GIFT_IDEAS; i++) {
    var item = sanitizeGasGiftIdea(rawIdeas[i], i);
    if (!item) continue;
    if (Object.prototype.hasOwnProperty.call(seen, item.id)) continue;
    seen[item.id] = true;
    out.push(item);
  }
  return out;
}

function sanitizeGasTargetBudget(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    if (!isFinite(raw) || raw <= 0 || raw > 100000) return null;
    return Math.round(raw * 100) / 100;
  }
  if (typeof raw === 'string') {
    var trimmed = raw.trim().toLowerCase();
    if (!trimmed || trimmed === 'all' || trimmed === 'none') return null;
    if (GAS_TARGET_BUDGET_TIERS.indexOf(trimmed) !== -1) return trimmed;
    if (trimmed === 'under $30' || trimmed === '<$30') return 'under_30';
    if (trimmed === 'under $60' || trimmed === '<$60') return 'under_60';
    if (trimmed === '$80+' || trimmed === '80+') return '80_plus';
    var numericStr = trimmed.replace(/[$,\s]/g, '');
    if (/^\d+(?:\.\d{1,2})?$/.test(numericStr)) {
      var num = Number(numericStr);
      if (isFinite(num) && num > 0 && num <= 100000) {
        return Math.round(num * 100) / 100;
      }
    }
  }
  return null;
}

function resolveGasBudgetFilterFromTargetBudget(targetBudget) {
  var sanitized = sanitizeGasTargetBudget(targetBudget);
  if (sanitized === null) return 'all';
  if (typeof sanitized === 'string') return sanitized;
  if (sanitized <= 30) return 'under_30';
  if (sanitized <= 60) return 'under_60';
  if (sanitized >= 80) return '80_plus';
  return 'all';
}

function sanitizeGasShippingField(value, maxLen) {
  if (value === null || value === undefined) return '';
  var raw = String(value);
  var out = '';
  for (var i = 0; i < raw.length; i++) {
    var code = raw.charCodeAt(i);
    out += code < 32 || code === 127 ? ' ' : raw.charAt(i);
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, maxLen).trim();
}

function sanitizeGasRecipientPhone(rawPhone) {
  return sanitizeGasShippingField(rawPhone, MAX_GAS_RECIPIENT_PHONE_LENGTH);
}

function sanitizeGasShippingAddress(rawAddress) {
  if (!rawAddress || typeof rawAddress !== 'object' || Array.isArray(rawAddress)) {
    return null;
  }
  var street = sanitizeGasShippingField(rawAddress.street, MAX_GAS_SHIPPING_STREET_LENGTH);
  var unit = sanitizeGasShippingField(rawAddress.unit, MAX_GAS_SHIPPING_UNIT_LENGTH);
  var city = sanitizeGasShippingField(rawAddress.city, MAX_GAS_SHIPPING_CITY_LENGTH);
  var state = sanitizeGasShippingField(rawAddress.state, MAX_GAS_SHIPPING_STATE_LENGTH);
  var postalCode = sanitizeGasDeliveryZip(
    sanitizeGasShippingField(rawAddress.postalCode, MAX_GAS_SHIPPING_POSTAL_LENGTH)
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

function formatGasShippingAddress(rawAddress) {
  var addr = sanitizeGasShippingAddress(rawAddress);
  if (!addr) return '';
  var line1 = addr.street && addr.unit ? addr.street + ', ' + addr.unit : addr.street || addr.unit;
  var cityState = addr.city && addr.state ? addr.city + ', ' + addr.state : addr.city || addr.state;
  var line2 =
    cityState && addr.postalCode ? cityState + ' ' + addr.postalCode : cityState || addr.postalCode;
  if (line1 && line2) return line1 + '\n' + line2;
  return line1 || line2 || '';
}

function sanitizeGasRecipientProfile(raw) {
  if (!raw || typeof raw !== 'object') return null;
  var rawTone = typeof raw.tone === 'string' ? raw.tone.trim().toLowerCase() : '';
  var tone = GAS_PROFILE_TONES.indexOf(rawTone) !== -1 ? rawTone : 'warm';
  var rawRel = typeof raw.relationship === 'string' ? raw.relationship.trim().toLowerCase() : '';
  var relationship = GAS_PROFILE_RELATIONSHIPS.indexOf(rawRel) !== -1 ? rawRel : 'friend';
  var notes =
    typeof raw.notes === 'string' ? raw.notes.trim().slice(0, MAX_GAS_RECIPIENT_NOTE_LENGTH) : '';
  var tags = sanitizeGasRecipientTags(raw.tags);
  var deliveryZip = sanitizeGasDeliveryZip(raw.deliveryZip);
  var shippingAddress = sanitizeGasShippingAddress(raw.shippingAddress);
  if (shippingAddress && shippingAddress.postalCode) {
    deliveryZip = shippingAddress.postalCode;
  } else if (shippingAddress && deliveryZip) {
    shippingAddress.postalCode = deliveryZip;
  }
  var recipientPhone = sanitizeGasRecipientPhone(raw.recipientPhone);
  var floralPreferences = sanitizeGasFloralPreferences(raw.floralPreferences);
  var giftIdeas = sanitizeGasGiftIdeas(raw.giftIdeas);
  var targetBudget = sanitizeGasTargetBudget(raw.targetBudget);
  var parsedUpdatedAt =
    typeof raw.updatedAt === 'number'
      ? raw.updatedAt
      : typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
        ? Date.parse(raw.updatedAt)
        : NaN;
  var updatedAt = isFinite(parsedUpdatedAt) && parsedUpdatedAt > 0 ? parsedUpdatedAt : Date.now();
  var profile = {
    tone: tone,
    relationship: relationship,
    notes: notes,
    tags: tags,
    deliveryZip: deliveryZip,
    floralPreferences: floralPreferences,
    updatedAt: updatedAt,
  };
  if (giftIdeas.length > 0) {
    profile.giftIdeas = giftIdeas;
  }
  if (targetBudget !== null) {
    profile.targetBudget = targetBudget;
  }
  if (shippingAddress) {
    profile.shippingAddress = shippingAddress;
  }
  if (recipientPhone) {
    profile.recipientPhone = recipientPhone;
  }
  return profile;
}

/**
 * Strictly read-only helper to load the bounded recipient profiles map from UserProperties,
 * or from an optional preloaded UserProperties map.
 *
 * @param {Object<string, string>|null} [preloadedUserProps]
 * @return {Object}
 */
function getGasRecipientProfilesMap(preloadedUserProps) {
  try {
    var propsSource = null;
    if (preloadedUserProps && typeof preloadedUserProps === 'object') {
      propsSource = preloadedUserProps;
    } else {
      if (typeof PropertiesService === 'undefined' || !PropertiesService.getUserProperties) {
        return {};
      }
      var userProps = PropertiesService.getUserProperties();
      propsSource = {};
      var singleRaw = userProps.getProperty(RECIPIENT_PROFILES_PROP_KEY);
      if (singleRaw) {
        propsSource[RECIPIENT_PROFILES_PROP_KEY] = singleRaw;
      }
      var countRaw = userProps.getProperty(RECIPIENT_PROFILES_SHARD_COUNT_KEY);
      var shardCount = parseInt(String(countRaw || '0'), 10) || 0;
      if (shardCount > 1) {
        for (var si = 1; si < shardCount; si++) {
          var sKey = RECIPIENT_PROFILES_SHARD_PREFIX + si;
          var sVal = userProps.getProperty(sKey);
          if (sVal) {
            propsSource[sKey] = sVal;
          }
        }
      } else if (!countRaw && typeof userProps.getProperties === 'function') {
        var allProps = userProps.getProperties() || {};
        var allKeys = Object.keys(allProps);
        for (var ak = 0; ak < allKeys.length; ak++) {
          if (allKeys[ak].indexOf(RECIPIENT_PROFILES_SHARD_PREFIX) === 0 && allProps[allKeys[ak]]) {
            propsSource[allKeys[ak]] = allProps[allKeys[ak]];
          }
        }
      }
    }

    var merged = {};
    var shardKeys = [];
    if (Object.prototype.hasOwnProperty.call(propsSource, RECIPIENT_PROFILES_PROP_KEY)) {
      shardKeys.push(RECIPIENT_PROFILES_PROP_KEY);
    }
    var allPropKeys = Object.keys(propsSource);
    var numberedShards = [];
    for (var k = 0; k < allPropKeys.length; k++) {
      var pk = allPropKeys[k];
      if (pk.indexOf(RECIPIENT_PROFILES_SHARD_PREFIX) === 0) {
        var idx = parseInt(pk.slice(RECIPIENT_PROFILES_SHARD_PREFIX.length), 10);
        if (!isNaN(idx) && idx >= 1) {
          numberedShards.push({ idx: idx, key: pk });
        }
      }
    }
    numberedShards.sort(function (a, b) {
      return a.idx - b.idx;
    });
    for (var ns = 0; ns < numberedShards.length; ns++) {
      shardKeys.push(numberedShards[ns].key);
    }

    for (var s = 0; s < shardKeys.length; s++) {
      var raw = propsSource[shardKeys[s]];
      if (!raw || typeof raw !== 'string') continue;
      try {
        var parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
        var entryKeys = Object.keys(parsed);
        for (var eIdx = 0; eIdx < entryKeys.length; eIdx++) {
          var rk = entryKeys[eIdx];
          var candidate = parsed[rk];
          if (!candidate || typeof candidate !== 'object') continue;
          var existing = merged[rk];
          var candTs = typeof candidate.updatedAt === 'number' ? candidate.updatedAt : 0;
          var existTs =
            existing && typeof existing.updatedAt === 'number' ? existing.updatedAt : -1;
          if (!existing || candTs >= existTs) {
            merged[rk] = candidate;
          }
        }
      } catch (parseErr) {
        logAddOnWarn(
          'AddOn:getGasRecipientProfilesMap',
          '[Auto-Gifter] Note loading recipient profiles map: ' +
            (parseErr && parseErr.message ? parseErr.message : parseErr),
          { shardKey: shardKeys[s] },
          parseErr
        );
      }
    }
    return merged;
  } catch (err) {
    logAddOnWarn(
      'AddOn:getGasRecipientProfilesMap',
      '[Auto-Gifter] Note loading recipient profiles map: ' +
        (err && err.message ? err.message : err),
      {},
      err
    );
    return {};
  }
}

/**
 * Persists a full map of recipient profiles across numbered UserProperties shards,
 * keeping every shard strictly <= MAX_GAS_RECIPIENT_PROFILES_BYTES (7,500 UTF-8 bytes)
 * while storing shard 0 at RECIPIENT_PROFILES_PROP_KEY for legacy compatibility.
 *
 * @param {Object} profilesMap
 * @param {Object<string, string>|null} [preloadedUserProps]
 * @return {{ shardCount: number, totalProfiles: number, evictedCount: number }}
 */
function saveGasRecipientProfilesMap(profilesMap, preloadedUserProps) {
  var src = profilesMap && typeof profilesMap === 'object' ? profilesMap : {};
  var keys = Object.keys(src);
  // Sort newest updatedAt first so if total shards ever exceed MAX_GAS_RECIPIENT_PROFILE_SHARDS,
  // only the oldest profiles beyond ~300 KB are evicted.
  keys.sort(function (a, b) {
    var ta = src[a] && typeof src[a].updatedAt === 'number' ? src[a].updatedAt : 0;
    var tb = src[b] && typeof src[b].updatedAt === 'number' ? src[b].updatedAt : 0;
    return tb - ta;
  });

  var shards = [];
  var currentShard = {};
  var currentSerialized = '{}';
  var evictedCount = 0;

  for (var i = 0; i < keys.length; i++) {
    var rk = keys[i];
    var entry = sanitizeGasRecipientProfile(src[rk]);
    // Ensure single profile fits within one shard
    var singleObj = {};
    singleObj[rk] = entry;
    var singleSerialized = JSON.stringify(singleObj);
    while (
      getUtf8ByteLength(singleSerialized) > MAX_GAS_RECIPIENT_PROFILES_BYTES &&
      Array.isArray(entry.giftIdeas) &&
      entry.giftIdeas.length > 0
    ) {
      entry.giftIdeas.pop();
      if (entry.giftIdeas.length === 0) {
        delete entry.giftIdeas;
      }
      singleObj[rk] = entry;
      singleSerialized = JSON.stringify(singleObj);
    }
    if (getUtf8ByteLength(singleSerialized) > MAX_GAS_RECIPIENT_PROFILES_BYTES) {
      evictedCount++;
      continue;
    }

    var trialShard = Object.assign({}, currentShard);
    trialShard[rk] = entry;
    var trialSerialized = JSON.stringify(trialShard);
    if (
      getUtf8ByteLength(trialSerialized) <= MAX_GAS_RECIPIENT_PROFILES_BYTES ||
      Object.keys(currentShard).length === 0
    ) {
      currentShard = trialShard;
      currentSerialized = trialSerialized;
    } else {
      if (shards.length + 1 >= MAX_GAS_RECIPIENT_PROFILE_SHARDS) {
        evictedCount++;
        continue;
      }
      shards.push(currentSerialized);
      currentShard = singleObj;
      currentSerialized = singleSerialized;
    }
  }
  shards.push(currentSerialized);

  var propsToWrite = {};
  propsToWrite[RECIPIENT_PROFILES_PROP_KEY] = shards[0] || '{}';
  for (var s = 1; s < shards.length; s++) {
    propsToWrite[RECIPIENT_PROFILES_SHARD_PREFIX + s] = shards[s];
  }
  propsToWrite[RECIPIENT_PROFILES_SHARD_COUNT_KEY] = String(shards.length);

  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      var userProps = PropertiesService.getUserProperties();
      var prevCountRaw =
        preloadedUserProps && typeof preloadedUserProps === 'object'
          ? preloadedUserProps[RECIPIENT_PROFILES_SHARD_COUNT_KEY]
          : userProps.getProperty(RECIPIENT_PROFILES_SHARD_COUNT_KEY);
      var prevCount = parseInt(String(prevCountRaw || '0'), 10) || 0;

      if (typeof userProps.setProperties === 'function') {
        userProps.setProperties(propsToWrite, false);
      } else {
        var writeKeys = Object.keys(propsToWrite);
        for (var wk = 0; wk < writeKeys.length; wk++) {
          userProps.setProperty(writeKeys[wk], propsToWrite[writeKeys[wk]]);
        }
      }

      // Clean up any stale trailing shards beyond the new shard count
      for (var staleIdx = shards.length; staleIdx < prevCount; staleIdx++) {
        var staleKey = RECIPIENT_PROFILES_SHARD_PREFIX + staleIdx;
        if (typeof userProps.deleteProperty === 'function') {
          userProps.deleteProperty(staleKey);
        }
        if (preloadedUserProps && typeof preloadedUserProps === 'object') {
          delete preloadedUserProps[staleKey];
        }
      }
    }
    if (preloadedUserProps && typeof preloadedUserProps === 'object') {
      var pKeys = Object.keys(propsToWrite);
      for (var pk = 0; pk < pKeys.length; pk++) {
        preloadedUserProps[pKeys[pk]] = propsToWrite[pKeys[pk]];
      }
    }
  } catch (err) {
    logAddOnWarn(
      'AddOn:saveGasRecipientProfilesMap',
      '[Auto-Gifter] Note saving sharded recipient profiles: ' +
        (err && err.message ? err.message : err),
      {},
      err
    );
  }

  return {
    shardCount: shards.length,
    totalProfiles: keys.length - evictedCount,
    evictedCount: evictedCount,
  };
}

/**
 * Strictly read-only helper to fetch a saved recipient profile from UserProperties,
 * or from an optional preloaded UserProperties map.
 *
 * @param {string} recipientName
 * @param {Object<string, string>|null} [preloadedUserProps]
 * @return {Object|null}
 */
function getGasRecipientProfile(recipientName, preloadedUserProps, profilesMap) {
  var key = normalizeGasRecipientKey(recipientName);
  if (!key) return null;
  var map =
    profilesMap && typeof profilesMap === 'object' && !Array.isArray(profilesMap)
      ? profilesMap
      : getGasRecipientProfilesMap(preloadedUserProps);
  if (!Object.prototype.hasOwnProperty.call(map, key)) return null;
  return sanitizeGasRecipientProfile(map[key]);
}

/**
 * Persists a recipient profile to sharded UserProperties keys so older profiles are
 * preserved across numbered shards (each strictly <= 7,500 UTF-8 bytes).
 *
 * @param {string} recipientName
 * @param {Object} patch
 * @param {Object<string, string>|null} [preloadedUserProps]
 * @return {Object|null}
 */
function saveGasRecipientProfile(recipientName, patch, preloadedUserProps) {
  var key = normalizeGasRecipientKey(recipientName);
  if (!key) return null;
  var map = getGasRecipientProfilesMap(preloadedUserProps);
  var existing = Object.prototype.hasOwnProperty.call(map, key)
    ? sanitizeGasRecipientProfile(map[key])
    : null;
  var input = patch && typeof patch === 'object' ? patch : {};
  var nextShippingAddress =
    input.shippingAddress !== undefined
      ? sanitizeGasShippingAddress(input.shippingAddress)
      : existing
        ? sanitizeGasShippingAddress(existing.shippingAddress)
        : null;
  var nextDeliveryZip =
    input.deliveryZip !== undefined
      ? sanitizeGasDeliveryZip(input.deliveryZip)
      : existing
        ? existing.deliveryZip
        : '';
  if (input.shippingAddress !== undefined && input.deliveryZip === undefined) {
    nextDeliveryZip = nextShippingAddress ? nextShippingAddress.postalCode : '';
  } else if (input.deliveryZip !== undefined && input.shippingAddress === undefined) {
    if (nextShippingAddress) {
      nextShippingAddress.postalCode = nextDeliveryZip;
      nextShippingAddress = sanitizeGasShippingAddress(nextShippingAddress);
    }
  }
  var nextRecipientPhone =
    input.recipientPhone !== undefined
      ? sanitizeGasRecipientPhone(input.recipientPhone)
      : existing
        ? sanitizeGasRecipientPhone(existing.recipientPhone)
        : '';
  var merged = sanitizeGasRecipientProfile({
    tone: input.tone !== undefined ? input.tone : existing ? existing.tone : 'warm',
    relationship:
      input.relationship !== undefined
        ? input.relationship
        : existing
          ? existing.relationship
          : 'friend',
    notes: input.notes !== undefined ? input.notes : existing ? existing.notes : '',
    tags: input.tags !== undefined ? input.tags : existing ? existing.tags : [],
    deliveryZip: nextDeliveryZip,
    shippingAddress: nextShippingAddress,
    recipientPhone: nextRecipientPhone,
    floralPreferences:
      input.floralPreferences !== undefined
        ? input.floralPreferences
        : existing
          ? existing.floralPreferences
          : undefined,
    giftIdeas:
      input.giftIdeas !== undefined ? input.giftIdeas : existing ? existing.giftIdeas : undefined,
    targetBudget:
      input.targetBudget !== undefined
        ? input.targetBudget
        : existing
          ? existing.targetBudget
          : undefined,
    updatedAt:
      typeof input.updatedAt === 'number' && isFinite(input.updatedAt) && input.updatedAt > 0
        ? input.updatedAt
        : Date.now(),
  });
  map[key] = merged;

  saveGasRecipientProfilesMap(map, preloadedUserProps);
  return merged;
}

// ==========================================
// PER-EVENT SNOOZE STORAGE & ACTIONS
// ==========================================

function getGasSnoozeEventKey(eventOrId) {
  if (!eventOrId) return '';
  if (typeof eventOrId === 'string') return eventOrId.trim();
  if (typeof eventOrId === 'object') {
    if (typeof eventOrId.eventKey === 'string' && eventOrId.eventKey.trim()) {
      return eventOrId.eventKey.trim();
    }
    var evtId = String(eventOrId.eventId || eventOrId.id || '').trim();
    var calId = String(eventOrId.calendarId || eventOrId._calendarId || '').trim();
    if (evtId) {
      return calId && calId !== 'primary' ? calId + '::' + evtId : evtId;
    }
  }
  return '';
}

function sanitizeGasSnoozeRecord(raw, fallbackKey) {
  if (!raw || typeof raw !== 'object') return null;
  var eventKey = String(raw.eventKey || raw.eventId || fallbackKey || '').trim();
  var wakeAt =
    typeof raw.wakeAt === 'string' && isNaN(Number(raw.wakeAt))
      ? Date.parse(raw.wakeAt)
      : Number(raw.wakeAt);
  if (!eventKey || !isFinite(wakeAt) || wakeAt <= 0) return null;
  var snoozedAt =
    typeof raw.snoozedAt === 'number' && isFinite(raw.snoozedAt) ? raw.snoozedAt : Date.now();
  var preset =
    raw.preset === 'tomorrow' ||
    raw.preset === 'next_week' ||
    raw.preset === 'three_days_before' ||
    raw.preset === 'tonight' ||
    raw.preset === 'custom'
      ? raw.preset
      : 'custom';
  return {
    eventKey: eventKey,
    eventId: String(raw.eventId || eventKey),
    calendarId: typeof raw.calendarId === 'string' && raw.calendarId ? raw.calendarId : 'primary',
    recipientName: typeof raw.recipientName === 'string' ? raw.recipientName : '',
    date: typeof raw.date === 'string' ? raw.date : '',
    preset: preset,
    snoozedAt: snoozedAt,
    wakeAt: wakeAt,
  };
}

function normalizeGasSnoozedEventsMap(rawMap) {
  var out = {};
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return out;
  var keys = Object.keys(rawMap);
  for (var i = 0; i < keys.length; i++) {
    var rec = sanitizeGasSnoozeRecord(rawMap[keys[i]], keys[i]);
    if (!rec) continue;
    out[rec.eventKey] = rec;
  }
  var allKeys = Object.keys(out);
  if (allKeys.length > MAX_GAS_SNOOZED_EVENTS) {
    allKeys.sort(function (a, b) {
      return (out[b].snoozedAt || 0) - (out[a].snoozedAt || 0);
    });
    var trimmed = {};
    for (var j = 0; j < MAX_GAS_SNOOZED_EVENTS; j++) {
      trimmed[allKeys[j]] = out[allKeys[j]];
    }
    return trimmed;
  }
  return out;
}

function isGasEventSnoozed(record, nowMs) {
  if (!record || typeof record !== 'object' || typeof record.wakeAt !== 'number') return false;
  var ts = typeof nowMs === 'number' && isFinite(nowMs) ? nowMs : Date.now();
  return record.wakeAt > ts;
}

function persistGasSnoozedEventsMap(map, preloadedUserProps) {
  var normalized = normalizeGasSnoozedEventsMap(map);
  var serialized = JSON.stringify(normalized);
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      PropertiesService.getUserProperties().setProperty(SNOOZED_EVENTS_PROP_KEY, serialized);
    }
    if (preloadedUserProps && typeof preloadedUserProps === 'object') {
      preloadedUserProps[SNOOZED_EVENTS_PROP_KEY] = serialized;
    }
  } catch (err) {
    logAddOnWarn(
      'AddOn:persistGasSnoozedEventsMap',
      '[Auto-Gifter] Note saving snoozed events: ' + (err && err.message ? err.message : err),
      {},
      err
    );
  }
  return normalized;
}

function getGasSnoozedEvents(options) {
  var opts = options && typeof options === 'object' ? options : {};
  var includeExpired = opts.includeExpired === true;
  var readOnly = opts.readOnly === true;
  var nowMs = typeof opts.nowMs === 'number' && isFinite(opts.nowMs) ? opts.nowMs : Date.now();
  var preloadedUserProps =
    opts.userProps && typeof opts.userProps === 'object' ? opts.userProps : null;

  var raw = null;
  try {
    if (preloadedUserProps) {
      raw = preloadedUserProps[SNOOZED_EVENTS_PROP_KEY];
    } else if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      raw = PropertiesService.getUserProperties().getProperty(SNOOZED_EVENTS_PROP_KEY);
    }
  } catch (_) {}

  var parsedMap = {};
  if (raw && typeof raw === 'string') {
    try {
      parsedMap = normalizeGasSnoozedEventsMap(JSON.parse(raw));
    } catch (_) {
      parsedMap = {};
    }
  }

  if (includeExpired) {
    return parsedMap;
  }

  var activeMap = {};
  var expiredFound = false;
  var keys = Object.keys(parsedMap);
  for (var i = 0; i < keys.length; i++) {
    var rec = parsedMap[keys[i]];
    if (isGasEventSnoozed(rec, nowMs)) {
      activeMap[keys[i]] = rec;
    } else {
      expiredFound = true;
    }
  }

  if (expiredFound && !readOnly) {
    persistGasSnoozedEventsMap(activeMap, preloadedUserProps);
  }
  return activeMap;
}

function computeGasSnoozeWakeTime(preset, options) {
  var opts = options && typeof options === 'object' ? options : {};
  var now =
    opts.now instanceof Date && !isNaN(opts.now.getTime())
      ? new Date(opts.now.getTime())
      : typeof opts.now === 'number' && isFinite(opts.now)
        ? new Date(opts.now)
        : new Date();
  var alertHour =
    typeof opts.alertHour === 'number' && isFinite(opts.alertHour)
      ? Math.max(0, Math.min(23, Math.floor(opts.alertHour)))
      : 9;

  if (preset === 'tomorrow') {
    var tmrw = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, alertHour, 0, 0, 0);
    return tmrw.getTime();
  }

  if (preset === 'next_week') {
    var nw = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7, alertHour, 0, 0, 0);
    return nw.getTime();
  }

  if (preset === 'three_days_before') {
    var rawEventDate = typeof opts.eventDate === 'string' ? opts.eventDate.trim() : '';
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(rawEventDate);
    if (m) {
      var target = new Date(
        parseInt(m[1], 10),
        parseInt(m[2], 10) - 1,
        parseInt(m[3], 10) - 3,
        alertHour,
        0,
        0,
        0
      );
      if (target.getTime() > now.getTime()) {
        return target.getTime();
      }
    }
    var fallbackTmrw = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
      alertHour,
      0,
      0,
      0
    );
    return fallbackTmrw.getTime();
  }

  if (preset === 'custom') {
    if (typeof opts.customMs === 'number' && isFinite(opts.customMs) && opts.customMs > 0) {
      var picked = new Date(opts.customMs);
      var customTarget = new Date(
        picked.getUTCFullYear(),
        picked.getUTCMonth(),
        picked.getUTCDate(),
        alertHour,
        0,
        0,
        0
      );
      if (customTarget.getTime() <= now.getTime()) {
        return now.getTime() + 60 * 1000;
      }
      return customTarget.getTime();
    }
    var customDateStr = typeof opts.customDate === 'string' ? opts.customDate.trim() : '';
    var cm = /^(\d{4})-(\d{2})-(\d{2})/.exec(customDateStr);
    if (cm) {
      var dt = new Date(
        parseInt(cm[1], 10),
        parseInt(cm[2], 10) - 1,
        parseInt(cm[3], 10),
        alertHour,
        0,
        0,
        0
      );
      if (dt.getTime() <= now.getTime()) {
        return now.getTime() + 60 * 1000;
      }
      return dt.getTime();
    }
  }

  return null;
}

function formatGasSnoozeWakeLabel(wakeAtMs, timeZone) {
  if (typeof wakeAtMs !== 'number' || !isFinite(wakeAtMs)) return 'later';
  var d = new Date(wakeAtMs);
  if (isNaN(d.getTime())) return 'later';
  try {
    if (typeof Utilities !== 'undefined' && typeof Utilities.formatDate === 'function') {
      return Utilities.formatDate(d, timeZone || 'Etc/UTC', 'MMM d, yyyy');
    }
  } catch (_) {}
  var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return months[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
}

function snoozeGasEvent(eventItem, preset, options) {
  var eventKey = getGasSnoozeEventKey(eventItem);
  if (!eventKey) return null;
  var opts = options && typeof options === 'object' ? Object.assign({}, options) : {};
  var preloadedUserProps =
    opts.userProps && typeof opts.userProps === 'object' ? opts.userProps : null;

  if (opts.alertHour === undefined) {
    var prefs = preloadedUserProps
      ? parseUserReminderPreferencesFromMap(preloadedUserProps)
      : getUserReminderPreferences();
    opts.alertHour = prefs && typeof prefs.alertHour === 'number' ? prefs.alertHour : 9;
  }
  if (!opts.eventDate && eventItem && typeof eventItem === 'object') {
    opts.eventDate = eventItem.date || eventItem.eventDate || '';
  }

  var wakeAt =
    typeof opts.wakeAt === 'number' && isFinite(opts.wakeAt) && opts.wakeAt > 0
      ? opts.wakeAt
      : computeGasSnoozeWakeTime(preset || 'tomorrow', opts);
  if (!wakeAt) return null;

  var nowMs =
    opts.now instanceof Date && !isNaN(opts.now.getTime())
      ? opts.now.getTime()
      : typeof opts.now === 'number' && isFinite(opts.now)
        ? opts.now
        : Date.now();

  var record = sanitizeGasSnoozeRecord({
    eventKey: eventKey,
    eventId:
      eventItem && typeof eventItem === 'object'
        ? String(eventItem.eventId || eventItem.id || eventKey)
        : eventKey,
    calendarId:
      eventItem && typeof eventItem === 'object' && eventItem.calendarId
        ? String(eventItem.calendarId)
        : 'primary',
    recipientName:
      eventItem && typeof eventItem === 'object'
        ? String(eventItem.recipientName || eventItem.recipient || '')
        : '',
    date:
      eventItem && typeof eventItem === 'object'
        ? String(eventItem.date || eventItem.eventDate || '')
        : '',
    preset: preset || 'custom',
    snoozedAt: nowMs,
    wakeAt: wakeAt,
  });
  if (!record) return null;

  var map = getGasSnoozedEvents({ userProps: preloadedUserProps, nowMs: nowMs });
  map[eventKey] = record;
  persistGasSnoozedEventsMap(map, preloadedUserProps);
  return Object.assign({}, record);
}

function unsnoozeGasEvent(eventOrId, options) {
  var opts = options && typeof options === 'object' ? options : {};
  var preloadedUserProps =
    opts.userProps && typeof opts.userProps === 'object' ? opts.userProps : null;
  var eventKey = getGasSnoozeEventKey(eventOrId);
  var rawEventId =
    eventOrId && typeof eventOrId === 'object'
      ? String(eventOrId.eventId || eventOrId.id || '').trim()
      : String(eventOrId || '').trim();
  var map = getGasSnoozedEvents({ userProps: preloadedUserProps, includeExpired: true });
  var changed = false;
  if (eventKey && Object.prototype.hasOwnProperty.call(map, eventKey)) {
    delete map[eventKey];
    changed = true;
  }
  if (rawEventId && Object.prototype.hasOwnProperty.call(map, rawEventId)) {
    delete map[rawEventId];
    changed = true;
  }
  if (changed) {
    persistGasSnoozedEventsMap(map, preloadedUserProps);
  }
  return map;
}

function extractCardDatePickerMs(e, fieldName) {
  if (!e || typeof e !== 'object') return null;
  var sources = [e.commonEventObject && e.commonEventObject.formInputs, e.formInputs];
  for (var i = 0; i < sources.length; i++) {
    var src = sources[i];
    if (!src || !Object.prototype.hasOwnProperty.call(src, fieldName)) continue;
    var entry = src[fieldName];
    if (!entry || typeof entry !== 'object') continue;
    if (entry.dateInput && typeof entry.dateInput.msSinceEpoch === 'number') {
      return entry.dateInput.msSinceEpoch;
    }
    if (entry.dateTimeInput && typeof entry.dateTimeInput.msSinceEpoch === 'number') {
      return entry.dateTimeInput.msSinceEpoch;
    }
    if (
      entry.stringInputs &&
      Array.isArray(entry.stringInputs.value) &&
      entry.stringInputs.value[0]
    ) {
      var parsedMs = Number(entry.stringInputs.value[0]);
      if (isFinite(parsedMs) && parsedMs > 100000000000) return parsedMs;
    }
  }
  if (e.formInput && Object.prototype.hasOwnProperty.call(e.formInput, fieldName)) {
    var val = e.formInput[fieldName];
    if (val && typeof val === 'object' && typeof val.msSinceEpoch === 'number') {
      return val.msSinceEpoch;
    }
    if (typeof val === 'number' && isFinite(val)) return val;
  }
  return null;
}

/**
 * CardService action callback to snooze a celebration from either the Celebration card
 * or inline in Sync Results.
 */
function onSnoozeCelebration(e) {
  var params =
    (e && ((e.commonEventObject && e.commonEventObject.parameters) || e.parameters)) || {};
  var calendarId = params.calendarId || 'primary';
  var eventId = params.eventId || '';
  var recipientName = params.recipientName || 'Friend';
  var eventDate = params.eventDate || params.date || '';
  var preset = params.preset || 'tomorrow';
  var sourceView = params.sourceView || 'celebration';
  var userProps = readUserPropertiesBulk();

  var snoozeOpts = { userProps: userProps, eventDate: eventDate };
  if (preset === 'custom') {
    var pickedMs = extractCardDatePickerMs(e, 'snoozeCustomDate');
    var customDateStr =
      extractCardFormStringInput(e, 'snoozeCustomDate') || params.customDate || '';
    if (pickedMs) {
      snoozeOpts.customMs = pickedMs;
    } else if (customDateStr) {
      snoozeOpts.customDate = customDateStr;
    } else {
      return CardService.newActionResponseBuilder()
        .setNotification(
          CardService.newNotification().setText(
            'Pick a custom date before clicking Snooze Until Date.'
          )
        )
        .build();
    }
  }

  var record = snoozeGasEvent(
    {
      calendarId: calendarId,
      eventId: eventId,
      recipientName: recipientName,
      date: eventDate,
    },
    preset,
    snoozeOpts
  );

  if (!record) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('Could not snooze this celebration.'))
      .build();
  }

  var wakeLabel = formatGasSnoozeWakeLabel(record.wakeAt, resolveUserTimeZone());
  var notice = '😴 Snoozed ' + recipientName + ' until ' + wakeLabel + '.';

  if (sourceView === 'sync') {
    var cached = readSyncResultsCache();
    if (cached) {
      var filterState = {
        searchQuery: params.syncSearchQuery || '',
        statusFilter: params.syncStatusFilter || 'all',
        occasionFilter: params.syncOccasionFilter || 'all',
        relationshipFilter: params.celebrationRelationshipFilter || 'all',
        tagFilter: params.celebrationTagFilter || '',
        pageOffset: parseInt(String(params.pageOffset || '0'), 10) || 0,
      };
      var syncCard = buildSyncResultsCard(cached, filterState, { userProps: userProps });
      return CardService.newActionResponseBuilder()
        .setNotification(CardService.newNotification().setText(notice))
        .setNavigation(CardService.newNavigation().updateCard(syncCard))
        .build();
    }
  }

  var event = eventId ? findCalendarEvent(calendarId, eventId) : null;
  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  if (event && core) {
    return buildCalendarCardActionResponse({
      e: e,
      params: params,
      notificationText: notice,
      stateChanged: false,
      event: event,
      core: core,
      calendarId: event._calendarId || calendarId,
      eventId: event.id || eventId,
      userLocale: params.userLocale || '',
      userProps: userProps,
    });
  }

  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText(notice))
    .build();
}

/**
 * CardService action callback to unsnooze a celebration from either the Celebration card
 * or Sync Results.
 */
function onUnsnoozeCelebration(e) {
  var params =
    (e && ((e.commonEventObject && e.commonEventObject.parameters) || e.parameters)) || {};
  var calendarId = params.calendarId || 'primary';
  var eventId = params.eventId || '';
  var recipientName = params.recipientName || 'Friend';
  var sourceView = params.sourceView || 'celebration';
  var userProps = readUserPropertiesBulk();

  unsnoozeGasEvent({ calendarId: calendarId, eventId: eventId }, { userProps: userProps });
  var notice = '🔔 Unsnoozed ' + recipientName + '.';

  if (sourceView === 'sync') {
    var cached = readSyncResultsCache();
    if (cached) {
      var filterState = {
        searchQuery: params.syncSearchQuery || '',
        statusFilter: params.syncStatusFilter || 'all',
        occasionFilter: params.syncOccasionFilter || 'all',
        relationshipFilter: params.celebrationRelationshipFilter || 'all',
        tagFilter: params.celebrationTagFilter || '',
        pageOffset: parseInt(String(params.pageOffset || '0'), 10) || 0,
      };
      var syncCard = buildSyncResultsCard(cached, filterState, { userProps: userProps });
      return CardService.newActionResponseBuilder()
        .setNotification(CardService.newNotification().setText(notice))
        .setNavigation(CardService.newNavigation().updateCard(syncCard))
        .build();
    }
  }

  var event = eventId ? findCalendarEvent(calendarId, eventId) : null;
  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  if (event && core) {
    return buildCalendarCardActionResponse({
      e: e,
      params: params,
      notificationText: notice,
      stateChanged: false,
      event: event,
      core: core,
      calendarId: event._calendarId || calendarId,
      eventId: event.id || eventId,
      userLocale: params.userLocale || '',
      userProps: userProps,
    });
  }

  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText(notice))
    .build();
}

// ==========================================
// DATA & BACKUP (JSON) EXPORT & MERGE-RESTORE
// ==========================================

function pickNonSecretGasSettingsForBackup(preloadedUserProps) {
  var reminderPrefs = preloadedUserProps
    ? parseUserReminderPreferencesFromMap(preloadedUserProps)
    : getUserReminderPreferences();
  var syncWindowDays = preloadedUserProps
    ? parseUserSyncWindowDaysFromMap(preloadedUserProps)
    : getUserSyncWindowDays();
  var recipientRegion = getUserRecipientRegion(preloadedUserProps);
  var weeklyAutoSync = preloadedUserProps
    ? parseWeeklyAutoSyncEnabledFromMap(preloadedUserProps)
    : getWeeklyAutoSyncEnabled();
  var autoEnrichOnSync = preloadedUserProps
    ? parseAutoEnrichOnSyncEnabledFromMap(preloadedUserProps)
    : getAutoEnrichOnSyncEnabled();

  return {
    reminders: Array.isArray(reminderPrefs.reminders) ? reminderPrefs.reminders.slice() : [7, 1],
    remindersMuted: reminderPrefs.remindersMuted === true,
    alertHour: normalizeAlertHour(reminderPrefs.alertHour),
    reminderChannel: normalizeReminderChannel(reminderPrefs.reminderChannel),
    syncWindowDays: syncWindowDays,
    recipientRegion: recipientRegion || 'US',
    weeklyAutoSync: Boolean(weeklyAutoSync),
    autoEnrichOnSync: Boolean(autoEnrichOnSync),
  };
}

/**
 * Exports all non-secret Add-on data in a JSON schema compatible with
 * Yearly's Chrome Extension `exportFullBackupJson` format.
 *
 * @param {Object<string, string>|null} [preloadedUserProps]
 * @return {Object}
 */
function exportGasBackupJson(preloadedUserProps) {
  var propsMap =
    preloadedUserProps && typeof preloadedUserProps === 'object'
      ? preloadedUserProps
      : readUserPropertiesBulk();
  var recipientProfiles = getGasRecipientProfilesMap(propsMap);
  var reminderOverrides = getUserRecipientReminderOverrides(propsMap);
  var snoozedEvents = getGasSnoozedEvents({ userProps: propsMap, readOnly: true });
  var obs = getObservability();
  var giftHistory =
    obs && typeof obs.getGiftHistory === 'function'
      ? obs.getGiftHistory(undefined, propsMap)
      : parseGiftHistoryFromMap(propsMap);
  var ignoredEvents = parseIgnoredEventsFromMap(propsMap);
  var nonSecretSettings = pickNonSecretGasSettingsForBackup(propsMap);

  // Also embed per-recipient reminderDays on matching profiles for extension compatibility
  var enrichedProfiles = {};
  var pKeys = Object.keys(recipientProfiles);
  for (var i = 0; i < pKeys.length; i++) {
    var pk = pKeys[i];
    var copy = Object.assign({}, sanitizeGasRecipientProfile(recipientProfiles[pk]));
    if (Array.isArray(reminderOverrides[pk]) && reminderOverrides[pk].length > 0) {
      copy.reminderDays = reminderOverrides[pk].slice();
    }
    enrichedProfiles[pk] = copy;
  }

  return {
    schemaVersion: GAS_BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    app: 'yearly-gas-addon',
    data: {
      celebrations: [],
      recipientProfiles: enrichedProfiles,
      recipientReminderOverrides: reminderOverrides,
      snoozedEvents: snoozedEvents,
      giftHistory: Array.isArray(giftHistory) ? giftHistory : [],
      ignoredEvents: Array.isArray(ignoredEvents) ? ignoredEvents : [],
      settings: nonSecretSettings,
    },
  };
}

function parseAndValidateGasBackupJson(rawInput) {
  var parsed = null;
  if (typeof rawInput === 'string') {
    var trimmed = rawInput.trim();
    if (!trimmed) {
      return { ok: false, error: 'Paste a Yearly JSON backup before clicking Restore.' };
    }
    if (getUtf8ByteLength(trimmed) > MAX_GAS_BACKUP_JSON_BYTES) {
      return { ok: false, error: 'Backup JSON exceeds the maximum allowed size (200 KB).' };
    }
    try {
      parsed = JSON.parse(trimmed);
    } catch (_) {
      return {
        ok: false,
        error: 'Invalid JSON format. Please check your backup text and try again.',
      };
    }
  } else if (rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)) {
    parsed = rawInput;
  } else {
    return { ok: false, error: 'Backup must be a valid JSON object.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Backup must be a valid JSON object.' };
  }

  if (
    parsed.schemaVersion !== undefined &&
    (typeof parsed.schemaVersion !== 'number' || parsed.schemaVersion > GAS_BACKUP_SCHEMA_VERSION)
  ) {
    return {
      ok: false,
      error: 'Unsupported backup schema version (' + String(parsed.schemaVersion) + ').',
    };
  }

  var data =
    parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)
      ? parsed.data
      : null;
  if (!data) {
    return { ok: false, error: 'Backup JSON is missing the required "data" section.' };
  }

  var normalizedProfiles = {};
  var normalizedReminderOverrides = {};
  if (
    data.recipientProfiles &&
    typeof data.recipientProfiles === 'object' &&
    !Array.isArray(data.recipientProfiles)
  ) {
    var rpKeys = Object.keys(data.recipientProfiles);
    for (var i = 0; i < rpKeys.length; i++) {
      var normKey = normalizeGasRecipientKey(rpKeys[i]);
      var rawProfile = data.recipientProfiles[rpKeys[i]];
      if (!normKey || !rawProfile || typeof rawProfile !== 'object') continue;
      normalizedProfiles[normKey] = sanitizeGasRecipientProfile(rawProfile);
      if (Array.isArray(rawProfile.reminderDays)) {
        var sanitizedProfDays = sanitizeRecipientReminderDays(rawProfile.reminderDays);
        if (sanitizedProfDays) {
          normalizedReminderOverrides[normKey] = sanitizedProfDays;
        }
      }
    }
  }

  if (
    data.recipientReminderOverrides &&
    typeof data.recipientReminderOverrides === 'object' &&
    !Array.isArray(data.recipientReminderOverrides)
  ) {
    var roKeys = Object.keys(data.recipientReminderOverrides);
    for (var r = 0; r < roKeys.length; r++) {
      var roNorm = normalizeRecipientReminderKey(roKeys[r]);
      var roDays = sanitizeRecipientReminderDays(data.recipientReminderOverrides[roKeys[r]]);
      if (roNorm && roDays) {
        normalizedReminderOverrides[roNorm] = roDays;
      }
    }
  }

  var normalizedSnoozed = normalizeGasSnoozedEventsMap(data.snoozedEvents || {});
  var normalizedIgnored = Array.isArray(data.ignoredEvents) ? data.ignoredEvents.slice() : [];
  var normalizedGiftHistory = Array.isArray(data.giftHistory) ? data.giftHistory.slice() : [];

  // Allowlist strictly non-secret settings (never import API keys, tokens, or credentials)
  var rawSettings =
    data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings)
      ? data.settings
      : {};
  var safeSettings = {};
  if (Array.isArray(rawSettings.reminders)) {
    safeSettings.reminders = rawSettings.reminders
      .map(function (n) {
        return parseInt(String(n), 10);
      })
      .filter(function (n) {
        return !isNaN(n) && n >= 0 && n <= 30;
      });
  }
  if (typeof rawSettings.remindersMuted === 'boolean') {
    safeSettings.remindersMuted = rawSettings.remindersMuted;
  }
  if (typeof rawSettings.alertHour === 'number' && isFinite(rawSettings.alertHour)) {
    safeSettings.alertHour = normalizeAlertHour(rawSettings.alertHour);
  }
  if (typeof rawSettings.reminderChannel === 'string') {
    safeSettings.reminderChannel = normalizeReminderChannel(rawSettings.reminderChannel);
  }
  if (typeof rawSettings.syncWindowDays === 'number' && isFinite(rawSettings.syncWindowDays)) {
    var sw = Math.floor(rawSettings.syncWindowDays);
    if (sw === 30 || sw === 90 || sw === 365) {
      safeSettings.syncWindowDays = sw;
    }
  }
  if (typeof rawSettings.recipientRegion === 'string') {
    var normReg = normalizeGasRecipientRegion(rawSettings.recipientRegion);
    if (normReg) {
      safeSettings.recipientRegion = normReg;
    }
  }
  if (typeof rawSettings.weeklyAutoSync === 'boolean') {
    safeSettings.weeklyAutoSync = rawSettings.weeklyAutoSync;
  }
  if (typeof rawSettings.autoEnrichOnSync === 'boolean') {
    safeSettings.autoEnrichOnSync = rawSettings.autoEnrichOnSync;
  }

  return {
    ok: true,
    normalizedData: {
      recipientProfiles: normalizedProfiles,
      recipientReminderOverrides: normalizedReminderOverrides,
      snoozedEvents: normalizedSnoozed,
      giftHistory: normalizedGiftHistory,
      ignoredEvents: normalizedIgnored,
      settings: safeSettings,
    },
  };
}

/**
 * Validates and merge-restores a Yearly JSON backup into UserProperties.
 * Never overwrites newer recipient profiles and strictly excludes secrets.
 *
 * @param {string|Object} rawInput
 * @param {Object<string, string>|null} [preloadedUserProps]
 * @return {{ ok: boolean, error?: string, counts?: Object }}
 */
function restoreGasBackupJson(rawInput, preloadedUserProps) {
  var validation = parseAndValidateGasBackupJson(rawInput);
  if (!validation.ok) {
    return { ok: false, error: validation.error };
  }

  var data = validation.normalizedData;
  var propsMap =
    preloadedUserProps && typeof preloadedUserProps === 'object'
      ? preloadedUserProps
      : readUserPropertiesBulk();

  // 1. Merge recipient profiles by newest updatedAt (never overwrite newer local profile)
  var existingProfiles = getGasRecipientProfilesMap(propsMap);
  var mergedProfiles = Object.assign({}, existingProfiles);
  var incomingProfileKeys = Object.keys(data.recipientProfiles);
  var profilesMergedCount = 0;
  for (var i = 0; i < incomingProfileKeys.length; i++) {
    var pk = incomingProfileKeys[i];
    var incoming = data.recipientProfiles[pk];
    var current = mergedProfiles[pk] ? sanitizeGasRecipientProfile(mergedProfiles[pk]) : null;
    var currentTs = current && typeof current.updatedAt === 'number' ? current.updatedAt : 0;
    var incomingTs = incoming && typeof incoming.updatedAt === 'number' ? incoming.updatedAt : 0;
    if (!current || incomingTs > currentTs) {
      mergedProfiles[pk] = incoming;
      profilesMergedCount++;
    }
  }
  saveGasRecipientProfilesMap(mergedProfiles, propsMap);

  // 2. Merge per-recipient reminder overrides
  var existingOverrides = getUserRecipientReminderOverrides(propsMap);
  var mergedOverrides = Object.assign({}, existingOverrides);
  var roKeys = Object.keys(data.recipientReminderOverrides);
  for (var r = 0; r < roKeys.length; r++) {
    mergedOverrides[roKeys[r]] = data.recipientReminderOverrides[roKeys[r]].slice();
  }
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      var serializedRo = JSON.stringify(mergedOverrides);
      PropertiesService.getUserProperties().setProperty(RECIPIENT_REMINDERS_PROP_KEY, serializedRo);
      propsMap[RECIPIENT_REMINDERS_PROP_KEY] = serializedRo;
    }
  } catch (_) {}

  // 3. Merge active snoozed events (discarding already-expired entries)
  var nowMs = Date.now();
  var existingSnoozed = getGasSnoozedEvents({ userProps: propsMap, nowMs: nowMs });
  var mergedSnoozed = Object.assign({}, existingSnoozed);
  var snKeys = Object.keys(data.snoozedEvents);
  for (var s = 0; s < snKeys.length; s++) {
    var snRec = data.snoozedEvents[snKeys[s]];
    if (isGasEventSnoozed(snRec, nowMs)) {
      var curSn = mergedSnoozed[snKeys[s]];
      if (!curSn || (snRec.snoozedAt || 0) >= (curSn.snoozedAt || 0)) {
        mergedSnoozed[snKeys[s]] = snRec;
      }
    }
  }
  persistGasSnoozedEventsMap(mergedSnoozed, propsMap);

  // 4. Restore allowlisted non-secret settings if present
  var safeSettings = data.settings || {};
  if (
    safeSettings.reminders !== undefined ||
    safeSettings.remindersMuted !== undefined ||
    safeSettings.alertHour !== undefined ||
    safeSettings.reminderChannel !== undefined
  ) {
    var curPrefs = parseUserReminderPreferencesFromMap(propsMap);
    saveUserReminderPreferences({
      reminders: safeSettings.reminders !== undefined ? safeSettings.reminders : curPrefs.reminders,
      remindersMuted:
        safeSettings.remindersMuted !== undefined
          ? safeSettings.remindersMuted
          : curPrefs.remindersMuted,
      alertHour: safeSettings.alertHour !== undefined ? safeSettings.alertHour : curPrefs.alertHour,
      reminderChannel:
        safeSettings.reminderChannel !== undefined
          ? safeSettings.reminderChannel
          : curPrefs.reminderChannel,
    });
  }
  if (safeSettings.syncWindowDays !== undefined) {
    saveUserSyncWindowDays(safeSettings.syncWindowDays);
  }
  if (safeSettings.recipientRegion !== undefined) {
    saveUserRecipientRegion(safeSettings.recipientRegion);
  }
  if (safeSettings.weeklyAutoSync !== undefined) {
    saveWeeklyAutoSyncEnabled(safeSettings.weeklyAutoSync);
  }
  if (safeSettings.autoEnrichOnSync !== undefined) {
    saveAutoEnrichOnSyncEnabled(safeSettings.autoEnrichOnSync);
  }

  return {
    ok: true,
    counts: {
      profilesTotal: Object.keys(mergedProfiles).length,
      profilesUpdated: profilesMergedCount,
      reminderOverrides: Object.keys(mergedOverrides).length,
      snoozedEvents: Object.keys(mergedSnoozed).length,
    },
  };
}

function buildDataBackupCard(options) {
  var opts = options && typeof options === 'object' ? options : {};
  var userProps =
    opts.userProps && typeof opts.userProps === 'object'
      ? opts.userProps
      : readUserPropertiesBulk();
  var backupPayload = exportGasBackupJson(userProps);
  var exportJsonStr = JSON.stringify(backupPayload, null, 2);
  var profileCount = Object.keys(backupPayload.data.recipientProfiles || {}).length;
  var overrideCount = Object.keys(backupPayload.data.recipientReminderOverrides || {}).length;
  var snoozeCount = Object.keys(backupPayload.data.snoozedEvents || {}).length;

  var card = CardService.newCardBuilder().setHeader(
    buildCardHeader('Yearly', 'Data & Backup (JSON)')
  );

  var exportSection = CardService.newCardSection().setHeader('Export Backup (JSON)');
  exportSection.addWidget(
    CardService.newDecoratedText()
      .setText('<b>Copy Your Yearly Backup</b>')
      .setBottomLabel(
        profileCount +
          ' recipient profiles • ' +
          overrideCount +
          ' custom lead times • ' +
          snoozeCount +
          ' snoozed reminders. Compatible with Yearly Chrome Extension. Excludes secrets.'
      )
      .setWrapText(true)
  );
  var exportInput = CardService.newTextInput()
    .setFieldName('backupExportJson')
    .setTitle('JSON Backup (Select All & Copy)')
    .setValue(exportJsonStr);
  if (typeof exportInput.setMultiline === 'function') {
    exportInput.setMultiline(true);
  }
  exportSection.addWidget(exportInput);
  card.addSection(exportSection);

  var restoreSection = CardService.newCardSection().setHeader('Restore Backup (Merge)');
  restoreSection.addWidget(
    CardService.newTextParagraph().setText(
      'Paste a Yearly JSON backup below to merge recipient profiles, custom lead times, snoozed reminders, and non-secret settings. Newer local profiles are never overwritten.'
    )
  );
  var restoreInput = CardService.newTextInput()
    .setFieldName('backupRestoreJson')
    .setTitle('Paste Backup JSON')
    .setValue('');
  if (typeof restoreInput.setMultiline === 'function') {
    restoreInput.setMultiline(true);
  }
  if (typeof restoreInput.setHint === 'function') {
    restoreInput.setHint('{"schemaVersion":1,"data":{...}}');
  }
  restoreSection.addWidget(restoreInput);

  var btnSet = CardService.newButtonSet()
    .addButton(
      CardService.newTextButton()
        .setText('Restore Backup (Merge)')
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setOnClickAction(CardService.newAction().setFunctionName('onRestoreGasBackupJson'))
    )
    .addButton(
      CardService.newTextButton()
        .setText('Back to Home')
        .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
        .setOnClickAction(CardService.newAction().setFunctionName('onBackToHome'))
    );
  restoreSection.addWidget(btnSet);
  card.addSection(restoreSection);

  return card.build();
}

function onOpenDataBackupCard() {
  var card = buildDataBackupCard();
  var nav = CardService.newNavigation();
  if (typeof nav.pushCard === 'function') {
    nav.pushCard(card);
  } else {
    nav.updateCard(card);
  }
  return CardService.newActionResponseBuilder().setNavigation(nav).build();
}

function onRestoreGasBackupJson(e) {
  var rawJson = extractCardFormStringInput(e, 'backupRestoreJson');
  var result = restoreGasBackupJson(rawJson);
  if (!result.ok) {
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText(result.error || 'Could not restore backup JSON.')
      )
      .build();
  }

  var counts = result.counts || {};
  var msg =
    '✓ Restored backup (' +
    (counts.profilesTotal || 0) +
    ' profiles, ' +
    (counts.reminderOverrides || 0) +
    ' lead-time overrides, ' +
    (counts.snoozedEvents || 0) +
    ' snoozes).';
  var refreshedCard = buildDataBackupCard();
  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText(msg))
    .setNavigation(CardService.newNavigation().updateCard(refreshedCard))
    .build();
}

/**
 * Resolves a validated greeting tone from form input or action parameters.
 */
function resolveActiveGreetingTone(e, params) {
  var rawTone =
    extractCardFormStringInput(e, 'greetingTone') || (params && params.currentTone) || 'warm';
  return GAS_PROFILE_TONES.indexOf(rawTone) !== -1 ? rawTone : 'warm';
}

/**
 * Resolves a validated relationship type from form input or action parameters.
 */
function resolveActiveRelationship(e, params) {
  var rawRel =
    extractCardFormStringInput(e, 'recipientRelationship') ||
    (params && params.relationship) ||
    'friend';
  return GAS_PROFILE_RELATIONSHIPS.indexOf(rawRel) !== -1 ? rawRel : 'friend';
}

function resolveLiveGiftNotes(e, recipientName, preloadedUserProps) {
  var fromForm = extractCardFormStringInput(e, 'giftNotes');
  if (
    e &&
    ((e.commonEventObject &&
      e.commonEventObject.formInputs &&
      Object.prototype.hasOwnProperty.call(e.commonEventObject.formInputs, 'giftNotes')) ||
      (e.formInput && Object.prototype.hasOwnProperty.call(e.formInput, 'giftNotes')))
  ) {
    return fromForm.trim().slice(0, MAX_GAS_RECIPIENT_NOTE_LENGTH);
  }
  var saved = getGasRecipientProfile(recipientName, preloadedUserProps);
  return saved && typeof saved.notes === 'string' ? saved.notes : '';
}

/**
 * CardService action callback to regenerate greeting using another template in the active tone.
 */
function onRegenerateGreeting(e) {
  var params = (e && e.parameters) || {};
  var recipientName = params.recipientName || 'Friend';
  var celebrationType = params.celebrationType || 'birthday';
  var userProps = readUserPropertiesBulk();
  var relationship = resolveActiveRelationship(e, params);
  var activeTone = resolveActiveGreetingTone(e, params);
  var giftNotes = resolveLiveGiftNotes(e, recipientName, userProps);
  var parsedVariant = parseInt(params.variantIndex || '0', 10);
  var nextVariantIndex = (isNaN(parsedVariant) || parsedVariant < 0 ? 0 : parsedVariant) + 1;
  var parsedMilestone = params.milestoneNumber ? parseInt(params.milestoneNumber, 10) : NaN;
  var milestoneNumber = !isNaN(parsedMilestone) ? parsedMilestone : undefined;

  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  var greeting = core
    ? core.generateGreeting({
        recipientName: recipientName,
        celebrationType: celebrationType,
        tone: activeTone,
        relationship: relationship,
        variantIndex: nextVariantIndex,
        milestoneNumber: milestoneNumber,
      })
    : 'Happy Celebration!';

  return buildUpdatedGreetingResponse(
    params,
    activeTone,
    relationship,
    greeting,
    'Generated another ' + activeTone + ' greeting!',
    nextVariantIndex,
    undefined,
    giftNotes,
    { userProps: userProps }
  );
}

/**
 * Helper to extract a single string value from Google Workspace Add-on form inputs.
 */
function extractCardFormStringInput(e, fieldName) {
  if (!e || !fieldName) return '';
  if (
    e.commonEventObject &&
    e.commonEventObject.formInputs &&
    e.commonEventObject.formInputs[fieldName] &&
    e.commonEventObject.formInputs[fieldName].stringInputs &&
    Array.isArray(e.commonEventObject.formInputs[fieldName].stringInputs.value) &&
    e.commonEventObject.formInputs[fieldName].stringInputs.value.length > 0
  ) {
    return String(e.commonEventObject.formInputs[fieldName].stringInputs.value[0]);
  }
  if (e.formInput && e.formInput[fieldName] !== undefined && e.formInput[fieldName] !== null) {
    return String(e.formInput[fieldName]);
  }
  return '';
}

/**
 * Shared helper to rebuild the celebration card and return an updateCard navigation response.
 */
function buildUpdatedGreetingResponse(
  params,
  nextTone,
  relationship,
  greeting,
  notificationText,
  variantIndex,
  includeGiftLinkOverride,
  giftNotesOverride,
  propertyContext
) {
  var propCtx = propertyContext && typeof propertyContext === 'object' ? propertyContext : {};
  var hasPreloadedUserProps =
    Object.prototype.hasOwnProperty.call(propCtx, 'userProps') && propCtx.userProps !== undefined;
  var hasPreloadedScriptProps =
    Object.prototype.hasOwnProperty.call(propCtx, 'scriptProps') &&
    propCtx.scriptProps !== undefined;
  var userProps = hasPreloadedUserProps ? propCtx.userProps : readUserPropertiesBulk();
  var scriptProps = hasPreloadedScriptProps ? propCtx.scriptProps : readScriptPropertiesBulk();

  var recipientName = params.recipientName || 'Friend';
  var celebrationType = params.celebrationType || 'birthday';
  var occasionCategory = params.occasionCategory || celebrationType;
  var calendarId = params.calendarId || 'primary';
  var eventId = params.eventId || '';
  var userLocale = params.userLocale || undefined;
  var includeGiftLink =
    typeof includeGiftLinkOverride === 'boolean'
      ? includeGiftLinkOverride
      : params.includeGiftLink !== 'false';
  var parsedVariant = variantIndex !== undefined ? parseInt(variantIndex, 10) : 0;
  var safeVariantIndex = isNaN(parsedVariant) || parsedVariant < 0 ? 0 : parsedVariant;
  var savedProfileForGreeting = getGasRecipientProfile(recipientName, userProps);
  var resolvedNotes =
    typeof giftNotesOverride === 'string'
      ? giftNotesOverride
      : savedProfileForGreeting && typeof savedProfileForGreeting.notes === 'string'
        ? savedProfileForGreeting.notes
        : '';
  var resolvedTags =
    params && params.interestTags !== undefined
      ? sanitizeGasRecipientTags(params.interestTags)
      : savedProfileForGreeting && Array.isArray(savedProfileForGreeting.tags)
        ? savedProfileForGreeting.tags
        : [];
  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  var resolvedClaimLink =
    params && typeof params.claimLink === 'string'
      ? sanitizeGasClaimLink(params.claimLink, core)
      : '';

  var responseBuilder = CardService.newActionResponseBuilder().setNotification(
    CardService.newNotification().setText(notificationText)
  );

  if (core && typeof CardService.newNavigation === 'function') {
    var event = (eventId ? findCalendarEvent(calendarId, eventId) : null) || {
      id: eventId || 'evt_regen',
      summary: recipientName + "'s Celebration",
    };
    var parsedMilestone = params.milestoneNumber ? parseInt(params.milestoneNumber, 10) : NaN;
    var classification = {
      isCelebration: true,
      recipientName: recipientName,
      celebrationType: celebrationType,
      occasionCategory: occasionCategory,
      milestoneNumber: !isNaN(parsedMilestone) ? parsedMilestone : null,
      milestoneLabel: params.milestoneLabel || null,
      isMilestone: params.isMilestone === 'true',
    };
    var greetingOptsPayload = {
      tone: nextTone,
      relationship: relationship,
      notes: resolvedNotes,
      tags: resolvedTags,
      claimLink: resolvedClaimLink,
      greeting: greeting,
      budgetFilter: params.budgetFilter || 'all',
      recipientRegion: params.recipientRegion || undefined,
      variantIndex: safeVariantIndex,
      includeGiftLink: includeGiftLink,
    };
    if (params.deliveryDate !== undefined && String(params.deliveryDate).trim()) {
      greetingOptsPayload.deliveryDate = String(params.deliveryDate).trim();
    }
    if (params.deliveryZip !== undefined) {
      greetingOptsPayload.deliveryZip = params.deliveryZip;
    }
    if (
      params.floralCategory !== undefined ||
      params.floralColors !== undefined ||
      params.floralStemTypes !== undefined ||
      params.vaseIncluded !== undefined ||
      params.petSafe !== undefined
    ) {
      greetingOptsPayload.floralPreferences = sanitizeGasFloralPreferences({
        floralCategory: params.floralCategory || '',
        colors: params.floralColors ? String(params.floralColors).split(',') : [],
        stemTypes: params.floralStemTypes ? String(params.floralStemTypes).split(',') : [],
        vaseIncluded: params.vaseIncluded === 'true',
        petSafe: params.petSafe === 'true',
      });
    }
    var updatedCard = buildCelebrationCard(
      event,
      classification,
      core,
      calendarId,
      eventId || event.id,
      userLocale,
      greetingOptsPayload,
      undefined,
      undefined,
      { userProps: userProps, scriptProps: scriptProps }
    );
    if (typeof responseBuilder.setNavigation === 'function') {
      responseBuilder.setNavigation(CardService.newNavigation().updateCard(updatedCard));
    }
  }

  return responseBuilder.build();
}

/**
 * Persists the active recipient greeting profile selection, regenerates the greeting,
 * and returns the updated CardService action response.
 *
 * @param {Object} e
 * @param {Function} buildToastText
 * @return {CardService.ActionResponse}
 */
function applyGreetingProfileSelection(e, buildToastText) {
  var params = (e && e.parameters) || {};
  var recipientName = params.recipientName || 'Friend';
  var celebrationType = params.celebrationType || 'birthday';
  var userProps = readUserPropertiesBulk();
  var relationship = resolveActiveRelationship(e, params);
  var selectedTone = resolveActiveGreetingTone(e, params);
  var giftNotes = resolveLiveGiftNotes(e, recipientName, userProps);

  saveGasRecipientProfile(
    recipientName,
    {
      tone: selectedTone,
      relationship: relationship,
      notes: giftNotes,
    },
    userProps
  );

  var parsedMilestone = params.milestoneNumber ? parseInt(params.milestoneNumber, 10) : NaN;
  var milestoneNumber = !isNaN(parsedMilestone) ? parsedMilestone : undefined;

  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  var greeting = core
    ? core.generateGreeting({
        recipientName: recipientName,
        celebrationType: celebrationType,
        tone: selectedTone,
        relationship: relationship,
        variantIndex: 0,
        milestoneNumber: milestoneNumber,
      })
    : 'Happy Celebration!';

  return buildUpdatedGreetingResponse(
    params,
    selectedTone,
    relationship,
    greeting,
    buildToastText(selectedTone, relationship),
    0,
    undefined,
    giftNotes,
    { userProps: userProps }
  );
}

/**
 * CardService action callback when the user selects a specific greeting tone from the dropdown.
 */
function onSelectGreetingTone(e) {
  return applyGreetingProfileSelection(e, function (selectedTone) {
    return 'Updated greeting tone to ' + selectedTone + '!';
  });
}

/**
 * CardService action callback when the user selects a recipient relationship from the dropdown.
 */
function onSelectRelationship(e) {
  return applyGreetingProfileSelection(e, function (_selectedTone, selectedRelationship) {
    return 'Saved relationship (' + selectedRelationship + ')!';
  });
}

function extractCardFormStringList(e, fieldName) {
  if (!e || !fieldName) return [];
  if (
    e.commonEventObject &&
    e.commonEventObject.formInputs &&
    e.commonEventObject.formInputs[fieldName] &&
    e.commonEventObject.formInputs[fieldName].stringInputs &&
    Array.isArray(e.commonEventObject.formInputs[fieldName].stringInputs.value)
  ) {
    return e.commonEventObject.formInputs[fieldName].stringInputs.value.slice();
  }
  if (e.formInputs && Array.isArray(e.formInputs[fieldName])) {
    return e.formInputs[fieldName].slice();
  }
  if (e.formInput && e.formInput[fieldName]) {
    return Array.isArray(e.formInput[fieldName])
      ? e.formInput[fieldName].slice()
      : [String(e.formInput[fieldName])];
  }
  return [];
}

function extractFloralPrefsFromCardEvent(e, params) {
  var p = params || {};
  var rawCat = extractCardFormStringInput(e, 'floralCategory');
  var hasCatField = Boolean(
    e &&
    ((e.commonEventObject &&
      e.commonEventObject.formInputs &&
      Object.prototype.hasOwnProperty.call(e.commonEventObject.formInputs, 'floralCategory')) ||
      (e.formInputs && Object.prototype.hasOwnProperty.call(e.formInputs, 'floralCategory')) ||
      (e.formInput && Object.prototype.hasOwnProperty.call(e.formInput, 'floralCategory')))
  );
  var rawColor = extractCardFormStringInput(e, 'floralColor');
  var hasColorField = Boolean(
    e &&
    ((e.commonEventObject &&
      e.commonEventObject.formInputs &&
      Object.prototype.hasOwnProperty.call(e.commonEventObject.formInputs, 'floralColor')) ||
      (e.formInputs && Object.prototype.hasOwnProperty.call(e.formInputs, 'floralColor')) ||
      (e.formInput && Object.prototype.hasOwnProperty.call(e.formInput, 'floralColor')))
  );
  var rawStem = extractCardFormStringInput(e, 'floralStemType');
  var hasStemField = Boolean(
    e &&
    ((e.commonEventObject &&
      e.commonEventObject.formInputs &&
      Object.prototype.hasOwnProperty.call(e.commonEventObject.formInputs, 'floralStemType')) ||
      (e.formInputs && Object.prototype.hasOwnProperty.call(e.formInputs, 'floralStemType')) ||
      (e.formInput && Object.prototype.hasOwnProperty.call(e.formInput, 'floralStemType')))
  );
  var attrList = extractCardFormStringList(e, 'floralAttributes');
  var hasAttrField = Boolean(
    e &&
    ((e.commonEventObject &&
      e.commonEventObject.formInputs &&
      Object.prototype.hasOwnProperty.call(e.commonEventObject.formInputs, 'floralAttributes')) ||
      (e.formInputs && Object.prototype.hasOwnProperty.call(e.formInputs, 'floralAttributes')) ||
      (e.formInput && Object.prototype.hasOwnProperty.call(e.formInput, 'floralAttributes')))
  );

  return sanitizeGasFloralPreferences({
    floralCategory: hasCatField ? rawCat : p.floralCategory || '',
    colors: hasColorField
      ? rawColor
        ? [rawColor]
        : []
      : p.floralColors
        ? String(p.floralColors).split(',')
        : [],
    stemTypes: hasStemField
      ? rawStem
        ? [rawStem]
        : []
      : p.floralStemTypes
        ? String(p.floralStemTypes).split(',')
        : [],
    vaseIncluded: hasAttrField
      ? attrList.indexOf('vaseIncluded') !== -1
      : p.vaseIncluded === 'true',
    petSafe: hasAttrField ? attrList.indexOf('petSafe') !== -1 : p.petSafe === 'true',
  });
}

/**
 * CardService action callback to persist recipient profile, gift notes, delivery ZIP & floral preferences to UserProperties.
 */
function onSaveRecipientProfile(e) {
  var params =
    (e && ((e.commonEventObject && e.commonEventObject.parameters) || e.parameters)) || {};
  var recipientName = params.recipientName || 'Friend';
  var userProps = readUserPropertiesBulk();
  var selectedTone = resolveActiveGreetingTone(e, params);
  var selectedRelationship = resolveActiveRelationship(e, params);
  var giftNotes = resolveLiveGiftNotes(e, recipientName, userProps);
  var rawInterestTags = extractCardFormStringInput(e, 'interestTags');
  var hasInterestTagsField = Boolean(
    e &&
    ((e.commonEventObject &&
      e.commonEventObject.formInputs &&
      Object.prototype.hasOwnProperty.call(e.commonEventObject.formInputs, 'interestTags')) ||
      (e.formInputs && Object.prototype.hasOwnProperty.call(e.formInputs, 'interestTags')) ||
      (e.formInput && Object.prototype.hasOwnProperty.call(e.formInput, 'interestTags')))
  );
  var rawClaimLink = extractCardFormStringInput(e, 'claimLink');
  var rawZip = extractCardFormStringInput(e, 'deliveryZip');
  var hasZipField = Boolean(
    e &&
    ((e.commonEventObject &&
      e.commonEventObject.formInputs &&
      Object.prototype.hasOwnProperty.call(e.commonEventObject.formInputs, 'deliveryZip')) ||
      (e.formInputs && Object.prototype.hasOwnProperty.call(e.formInputs, 'deliveryZip')) ||
      (e.formInput && Object.prototype.hasOwnProperty.call(e.formInput, 'deliveryZip')))
  );
  var existingProfile = getGasRecipientProfile(recipientName, userProps);
  var deliveryZip = hasZipField
    ? sanitizeGasDeliveryZip(rawZip)
    : existingProfile && typeof existingProfile.deliveryZip === 'string'
      ? existingProfile.deliveryZip
      : '';
  var floralPrefs = extractFloralPrefsFromCardEvent(e, params);
  var hasAnyFloralFormField = Boolean(
    e &&
    ((e.commonEventObject &&
      e.commonEventObject.formInputs &&
      (Object.prototype.hasOwnProperty.call(e.commonEventObject.formInputs, 'floralCategory') ||
        Object.prototype.hasOwnProperty.call(e.commonEventObject.formInputs, 'floralColor') ||
        Object.prototype.hasOwnProperty.call(e.commonEventObject.formInputs, 'floralStemType') ||
        Object.prototype.hasOwnProperty.call(
          e.commonEventObject.formInputs,
          'floralAttributes'
        ))) ||
      (e.formInputs &&
        (Object.prototype.hasOwnProperty.call(e.formInputs, 'floralCategory') ||
          Object.prototype.hasOwnProperty.call(e.formInputs, 'floralColor') ||
          Object.prototype.hasOwnProperty.call(e.formInputs, 'floralStemType') ||
          Object.prototype.hasOwnProperty.call(e.formInputs, 'floralAttributes'))) ||
      (e.formInput &&
        (Object.prototype.hasOwnProperty.call(e.formInput, 'floralCategory') ||
          Object.prototype.hasOwnProperty.call(e.formInput, 'floralColor') ||
          Object.prototype.hasOwnProperty.call(e.formInput, 'floralStemType') ||
          Object.prototype.hasOwnProperty.call(e.formInput, 'floralAttributes'))))
  );
  var rawTargetBudget = extractCardFormStringInput(e, 'targetBudget');
  var rawTargetBudgetCustom = extractCardFormStringInput(e, 'targetBudgetCustom');
  var hasCardFormField = function (fieldName) {
    return Boolean(
      e &&
      ((e.commonEventObject &&
        e.commonEventObject.formInputs &&
        Object.prototype.hasOwnProperty.call(e.commonEventObject.formInputs, fieldName)) ||
        (e.formInputs && Object.prototype.hasOwnProperty.call(e.formInputs, fieldName)) ||
        (e.formInput && Object.prototype.hasOwnProperty.call(e.formInput, fieldName)))
    );
  };
  var hasTargetBudgetField =
    hasCardFormField('targetBudget') || hasCardFormField('targetBudgetCustom');
  var nextTargetBudget = hasTargetBudgetField
    ? sanitizeGasTargetBudget(rawTargetBudgetCustom || rawTargetBudget)
    : existingProfile && existingProfile.targetBudget !== undefined
      ? existingProfile.targetBudget
      : null;

  var hasShippingFields =
    hasCardFormField('shippingStreet') ||
    hasCardFormField('shippingUnit') ||
    hasCardFormField('shippingCity') ||
    hasCardFormField('shippingState') ||
    hasCardFormField('shippingPostalCode');
  var hasPhoneField = hasCardFormField('recipientPhone');
  var existingShipping =
    existingProfile && existingProfile.shippingAddress ? existingProfile.shippingAddress : null;
  var nextShippingAddress = hasShippingFields
    ? sanitizeGasShippingAddress({
        street: hasCardFormField('shippingStreet')
          ? extractCardFormStringInput(e, 'shippingStreet')
          : existingShipping
            ? existingShipping.street
            : '',
        unit: hasCardFormField('shippingUnit')
          ? extractCardFormStringInput(e, 'shippingUnit')
          : existingShipping
            ? existingShipping.unit
            : '',
        city: hasCardFormField('shippingCity')
          ? extractCardFormStringInput(e, 'shippingCity')
          : existingShipping
            ? existingShipping.city
            : '',
        state: hasCardFormField('shippingState')
          ? extractCardFormStringInput(e, 'shippingState')
          : existingShipping
            ? existingShipping.state
            : '',
        postalCode: hasCardFormField('shippingPostalCode')
          ? extractCardFormStringInput(e, 'shippingPostalCode')
          : existingShipping
            ? existingShipping.postalCode
            : deliveryZip,
      })
    : existingShipping;
  if (hasCardFormField('shippingPostalCode')) {
    var postalFromShipping = sanitizeGasDeliveryZip(
      extractCardFormStringInput(e, 'shippingPostalCode')
    );
    if (postalFromShipping || !hasZipField) {
      deliveryZip = postalFromShipping;
    }
  }
  var nextRecipientPhone = hasPhoneField
    ? sanitizeGasRecipientPhone(extractCardFormStringInput(e, 'recipientPhone'))
    : existingProfile
      ? sanitizeGasRecipientPhone(existingProfile.recipientPhone)
      : '';
  var saved = saveGasRecipientProfile(
    recipientName,
    {
      tone: selectedTone,
      relationship: selectedRelationship,
      notes: giftNotes,
      tags: hasInterestTagsField
        ? sanitizeGasRecipientTags(rawInterestTags)
        : existingProfile && Array.isArray(existingProfile.tags)
          ? existingProfile.tags
          : [],
      deliveryZip: deliveryZip,
      shippingAddress: nextShippingAddress,
      recipientPhone: nextRecipientPhone,
      floralPreferences: hasAnyFloralFormField
        ? floralPrefs
        : existingProfile
          ? existingProfile.floralPreferences
          : undefined,
      targetBudget: nextTargetBudget,
      giftIdeas:
        existingProfile && Array.isArray(existingProfile.giftIdeas)
          ? existingProfile.giftIdeas
          : [],
    },
    userProps
  );

  var hasReminderDaysField =
    hasCardFormField('recipientReminderDays') ||
    String(params.hasRecipientReminderDaysControl) === 'true';
  if (hasReminderDaysField) {
    var rawLeadDayStrings = extractCardFormStringList(e, 'recipientReminderDays');
    var parsedLeadDays = rawLeadDayStrings
      .map(function (v) {
        return parseInt(String(v), 10);
      })
      .filter(function (n) {
        return !isNaN(n) && n >= 0 && n <= 30;
      });
    saveRecipientReminderDays(recipientName, parsedLeadDays.length > 0 ? parsedLeadDays : null);
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      var refreshedRo = PropertiesService.getUserProperties().getProperty(
        RECIPIENT_REMINDERS_PROP_KEY
      );
      if (refreshedRo !== null && refreshedRo !== undefined) {
        userProps[RECIPIENT_REMINDERS_PROP_KEY] = refreshedRo;
      }
    }
  }

  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  var liveGreeting = resolveLiveGreetingForShare(e, params, core);
  var nextParams = {};
  for (var pk in params) {
    if (Object.prototype.hasOwnProperty.call(params, pk)) {
      nextParams[pk] = params[pk];
    }
  }
  nextParams.deliveryZip = saved ? saved.deliveryZip : deliveryZip;
  nextParams.interestTags = saved && Array.isArray(saved.tags) ? saved.tags.join(', ') : '';
  if (rawClaimLink) {
    nextParams.claimLink = sanitizeGasClaimLink(rawClaimLink, core);
  }

  return buildUpdatedGreetingResponse(
    nextParams,
    saved ? saved.tone : selectedTone,
    saved ? saved.relationship : selectedRelationship,
    liveGreeting,
    'Saved gift notes for ' + recipientName + '!',
    parseInt(params.variantIndex || '0', 10) || 0,
    undefined,
    saved ? saved.notes : giftNotes,
    { userProps: userProps }
  );
}

/**
 * CardService action callback to add a structured gift idea to a recipient's wishlist.
 */
function onAddGasGiftIdea(e) {
  var params = (e && e.parameters) || {};
  var recipientName = params.recipientName || 'Friend';
  var userProps = readUserPropertiesBulk();
  var existing = getGasRecipientProfile(recipientName, userProps);
  var ideas = existing && Array.isArray(existing.giftIdeas) ? existing.giftIdeas.slice() : [];
  var tone = params.currentTone || (existing ? existing.tone : 'warm');
  var relationship = params.relationship || (existing ? existing.relationship : 'friend');
  var variantIdx = parseInt(params.variantIndex || '0', 10) || 0;

  var rawName = extractCardFormStringInput(e, 'giftIdeaName') || params.giftIdeaName || '';
  var cleanName = String(rawName || '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, MAX_GAS_GIFT_IDEA_NAME_LENGTH)
    .trim();
  if (!cleanName) {
    return buildUpdatedGreetingResponse(
      params,
      tone,
      relationship,
      undefined,
      'Enter an item name to add a gift idea.',
      variantIdx,
      undefined,
      existing ? existing.notes : '',
      { userProps: userProps }
    );
  }

  var rawUrl = extractCardFormStringInput(e, 'giftIdeaUrl') || params.giftIdeaUrl || '';
  var cleanUrl = '';
  if (String(rawUrl || '').trim()) {
    cleanUrl = sanitizeGasHttpsUrl(rawUrl, 200);
    if (!cleanUrl) {
      return buildUpdatedGreetingResponse(
        params,
        tone,
        relationship,
        undefined,
        'Product link must be a valid https:// URL.',
        variantIdx,
        undefined,
        existing ? existing.notes : '',
        { userProps: userProps }
      );
    }
  }

  var rawPrice = extractCardFormStringInput(e, 'giftIdeaPrice') || params.giftIdeaPrice || '';
  var rawStatus =
    extractCardFormStringInput(e, 'giftIdeaStatus') || params.giftIdeaStatus || 'planned';
  var rawNote = extractCardFormStringInput(e, 'giftIdeaNote') || params.giftIdeaNote || '';

  if (ideas.length >= MAX_GAS_RECIPIENT_GIFT_IDEAS) {
    return buildUpdatedGreetingResponse(
      params,
      tone,
      relationship,
      undefined,
      'Up to ' + MAX_GAS_RECIPIENT_GIFT_IDEAS + ' gift ideas can be saved per recipient.',
      variantIdx,
      undefined,
      existing ? existing.notes : '',
      { userProps: userProps }
    );
  }

  var newIdea = sanitizeGasGiftIdea(
    {
      id: 'idea-' + Date.now().toString(36) + '-' + ideas.length,
      name: cleanName,
      url: cleanUrl || undefined,
      estimatedPrice: rawPrice || undefined,
      status: rawStatus === 'idea' ? 'idea' : 'planned',
      note: rawNote || undefined,
      updatedAt: Date.now(),
    },
    ideas.length
  );
  if (newIdea) {
    ideas.push(newIdea);
    saveGasRecipientProfile(recipientName, { giftIdeas: ideas }, userProps);
  }

  return buildUpdatedGreetingResponse(
    params,
    tone,
    relationship,
    undefined,
    'Added "' + cleanName + '" to ' + recipientName + "'s wishlist.",
    variantIdx,
    undefined,
    existing ? existing.notes : '',
    { userProps: userProps }
  );
}

/**
 * CardService action callback to toggle a wishlist item between Idea and Planned.
 */
function onToggleGasGiftIdeaStatus(e) {
  var params = (e && e.parameters) || {};
  var recipientName = params.recipientName || 'Friend';
  var ideaId = String(params.ideaId || '').trim();
  var userProps = readUserPropertiesBulk();
  var existing = getGasRecipientProfile(recipientName, userProps);
  var ideas = existing && Array.isArray(existing.giftIdeas) ? existing.giftIdeas.slice() : [];
  var nextStatusLabel = '';
  var updated = ideas.map(function (item) {
    if (!item || item.id !== ideaId || item.status === 'ordered') return item;
    var nextStatus = item.status === 'planned' ? 'idea' : 'planned';
    nextStatusLabel = nextStatus === 'planned' ? 'Planned' : 'Idea';
    return {
      id: item.id,
      name: item.name,
      url: item.url,
      estimatedPrice: item.estimatedPrice,
      status: nextStatus,
      note: item.note,
      updatedAt: Date.now(),
    };
  });
  saveGasRecipientProfile(recipientName, { giftIdeas: updated }, userProps);
  return buildUpdatedGreetingResponse(
    params,
    params.currentTone || (existing ? existing.tone : 'warm'),
    params.relationship || (existing ? existing.relationship : 'friend'),
    undefined,
    nextStatusLabel ? 'Updated gift idea status to ' + nextStatusLabel : 'Updated gift idea.',
    parseInt(params.variantIndex || '0', 10) || 0,
    undefined,
    existing ? existing.notes : '',
    { userProps: userProps }
  );
}

/**
 * CardService action callback to delete a wishlist item from a recipient profile.
 */
function onDeleteGasGiftIdea(e) {
  var params = (e && e.parameters) || {};
  var recipientName = params.recipientName || 'Friend';
  var ideaId = String(params.ideaId || '').trim();
  var userProps = readUserPropertiesBulk();
  var existing = getGasRecipientProfile(recipientName, userProps);
  var ideas = existing && Array.isArray(existing.giftIdeas) ? existing.giftIdeas.slice() : [];
  var remaining = ideas.filter(function (item) {
    return item && item.id !== ideaId;
  });
  saveGasRecipientProfile(recipientName, { giftIdeas: remaining }, userProps);
  return buildUpdatedGreetingResponse(
    params,
    params.currentTone || (existing ? existing.tone : 'warm'),
    params.relationship || (existing ? existing.relationship : 'friend'),
    undefined,
    'Removed gift idea from wishlist.',
    parseInt(params.variantIndex || '0', 10) || 0,
    undefined,
    existing ? existing.notes : '',
    { userProps: userProps }
  );
}

/**
 * CardService action callback to mark a wishlist item as ordered and log a Gift Tracker record.
 */
function onMarkGasGiftIdeaOrdered(e) {
  var params = (e && e.parameters) || {};
  var recipientName = params.recipientName || 'Friend';
  var ideaId = String(params.ideaId || '').trim();
  var userProps = readUserPropertiesBulk();
  var existing = getGasRecipientProfile(recipientName, userProps);
  var ideas = existing && Array.isArray(existing.giftIdeas) ? existing.giftIdeas.slice() : [];
  var orderedItem = null;
  var updated = ideas.map(function (item) {
    if (!item || item.id !== ideaId) return item;
    orderedItem = {
      id: item.id,
      name: item.name,
      url: item.url,
      estimatedPrice: item.estimatedPrice,
      status: 'ordered',
      note: item.note,
      updatedAt: Date.now(),
    };
    return orderedItem;
  });

  if (orderedItem) {
    saveGasRecipientProfile(recipientName, { giftIdeas: updated }, userProps);
    var now = new Date();
    var historyRecord = {
      timestamp: now.toISOString(),
      eventId: String(params.eventId || ''),
      calendarId: String(params.calendarId || 'primary'),
      recipientName: recipientName,
      celebrationType: String(params.celebrationType || 'birthday'),
      eventDate: String(params.eventDate || ''),
      year: now.getFullYear(),
      status: 'ordered',
      giftName: orderedItem.name,
      brand: orderedItem.url
        ? orderedItem.url.replace(/^https?:\/\//i, '').split('/')[0]
        : 'Wishlist',
    };
    if (orderedItem.url) {
      historyRecord.reorderUrl = orderedItem.url;
    }
    try {
      var obs = getObservability();
      if (obs && typeof obs.recordGiftHistory === 'function') {
        obs.recordGiftHistory(historyRecord);
      } else if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
        var props = PropertiesService.getUserProperties();
        var raw = props.getProperty('AUTOGIFTER_GIFT_HISTORY');
        var list = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(list)) list = [];
        list.push(historyRecord);
        if (list.length > 30) list = list.slice(-30);
        props.setProperty('AUTOGIFTER_GIFT_HISTORY', JSON.stringify(list));
      }
    } catch (_) {}
  }

  return buildUpdatedGreetingResponse(
    params,
    params.currentTone || (existing ? existing.tone : 'warm'),
    params.relationship || (existing ? existing.relationship : 'friend'),
    undefined,
    orderedItem
      ? 'Logged "' + orderedItem.name + '" as Ordered in Gift Tracker!'
      : 'Gift idea not found.',
    parseInt(params.variantIndex || '0', 10) || 0,
    undefined,
    existing ? existing.notes : '',
    { userProps: userProps }
  );
}

/**
 * Resolves live edited greeting text from form input, falling back to a generated greeting if empty.
 */
function resolveLiveGreetingForShare(e, params, core) {
  var editedGreeting = extractCardFormStringInput(e, 'greetingText').trim();
  if (editedGreeting) {
    return editedGreeting;
  }
  var recipientName = (params && params.recipientName) || 'Friend';
  var celebrationType = (params && params.celebrationType) || 'birthday';
  var relationship = (params && params.relationship) || 'friend';
  var activeTone = resolveActiveGreetingTone(e, params);
  var parsedVariant = parseInt((params && params.variantIndex) || '0', 10);
  var variantIndex = isNaN(parsedVariant) || parsedVariant < 0 ? 0 : parsedVariant;
  var parsedMilestone =
    params && params.milestoneNumber ? parseInt(params.milestoneNumber, 10) : NaN;
  var milestoneNumber = !isNaN(parsedMilestone) ? parsedMilestone : undefined;

  if (core && typeof core.generateGreeting === 'function') {
    return core.generateGreeting({
      recipientName: recipientName,
      celebrationType: celebrationType,
      tone: activeTone,
      relationship: relationship,
      variantIndex: variantIndex,
      milestoneNumber: milestoneNumber,
    });
  }
  return 'Happy Celebration, ' + recipientName + '!';
}

/**
 * Shared builder for greeting share actions (WhatsApp and Gmail compose).
 *
 * @param {Object} e
 * @param {string} coreMethodName
 * @param {Function} [buildExtraPayload]
 * @return {CardService.ActionResponse}
 */
function buildGreetingShareActionResponse(e, coreMethodName, buildExtraPayload) {
  var params = (e && e.parameters) || {};
  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  if (!core || typeof core[coreMethodName] !== 'function') {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('Core Engine not available.'))
      .build();
  }

  var greeting = resolveLiveGreetingForShare(e, params, core);
  var rawClaimLink = extractCardFormStringInput(e, 'claimLink').trim();
  if (!rawClaimLink && params.claimLink) {
    rawClaimLink = String(params.claimLink).trim();
  }
  var validClaimLink = sanitizeGasClaimLink(rawClaimLink, core);
  if (rawClaimLink && !validClaimLink) {
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText('Claim link must be a valid https:// URL.')
      )
      .build();
  }

  var giftLink = validClaimLink || params.giftLink || '';
  var payload = {
    greeting: greeting,
    giftLink: giftLink,
    brandName: validClaimLink ? undefined : params.giftBrandName || undefined,
    amount: validClaimLink ? undefined : params.giftAmount ? Number(params.giftAmount) : undefined,
  };
  if (typeof buildExtraPayload === 'function') {
    var extra = buildExtraPayload(params);
    if (extra) {
      var extraKeys = Object.keys(extra);
      for (var i = 0; i < extraKeys.length; i++) {
        payload[extraKeys[i]] = extra[extraKeys[i]];
      }
    }
  }
  var shareUrl = core[coreMethodName](payload);

  return CardService.newActionResponseBuilder()
    .setOpenLink(CardService.newOpenLink().setUrl(shareUrl).setOpenAs(CardService.OpenAs.FULL_SIZE))
    .build();
}

/**
 * CardService action callback to open WhatsApp with the live edited greeting text.
 */
function onShareGreetingWhatsApp(e) {
  return buildGreetingShareActionResponse(e, 'buildWhatsAppShareUrl');
}

/**
 * CardService action callback to open HTTPS Gmail compose with the live edited greeting text.
 */
function onShareGreetingEmail(e) {
  return buildGreetingShareActionResponse(e, 'buildGmailComposeUrl', function (params) {
    var recipientName = params.recipientName || 'Friend';
    var celebrationType = params.celebrationType || 'birthday';
    return {
      subject: params.emailSubject || buildGreetingEmailSubject(celebrationType, recipientName),
    };
  });
}

/**
 * CardService action callback when the user toggles the "Include gift link" switch/checkbox,
 * rebuilding the celebration card with updated WhatsApp and Email share URLs.
 */
function onToggleShareGiftLink(e) {
  var params = (e && e.parameters) || {};
  var currentTone = params.currentTone || 'warm';
  var relationship = params.relationship || 'friend';
  var editedGreeting = extractCardFormStringInput(e, 'greetingText');
  var rawToggle = extractCardFormStringInput(e, 'includeGiftLink');
  var includeGiftLink = rawToggle === 'true';

  return buildUpdatedGreetingResponse(
    params,
    currentTone,
    relationship,
    editedGreeting || undefined,
    includeGiftLink ? 'Gift link included in share links!' : 'Switched to greeting-only sharing!',
    params.variantIndex,
    includeGiftLink
  );
}

/**
 * CardService action callback to manually acknowledge a gift as sent.
 * Persists a bounded gift history entry in PropertiesService.getUserProperties(),
 * clears pending popup reminders on the Google Calendar event, and refreshes the card.
 */
function onManualMarkSent(e) {
  var params = (e && e.parameters) || {};
  var recipientName = params.recipientName || 'Friend';
  var calendarId = params.calendarId || 'primary';
  var eventId = params.eventId || '';
  var celebrationType = params.celebrationType || 'birthday';
  var eventDate = params.eventDate || '';
  var giftName = params.giftName ? String(params.giftName).trim() : '';
  var brand = params.brand ? String(params.brand).trim() : '';
  if (!giftName && !brand) {
    giftName = 'Gift sent';
  }
  var userLocale =
    params.userLocale || (e && e.commonEventObject && e.commonEventObject.userLocale) || '';
  var event = eventId ? findCalendarEvent(calendarId, eventId) : null;
  var resolvedCalId = (event && event._calendarId) || calendarId;
  if (!eventDate && event) {
    eventDate = getEventStartDateForPolicy(event) || '';
  }
  var yearMatch = eventDate ? String(eventDate).match(/^(\d{4})-/) : null;
  var year = yearMatch
    ? parseInt(yearMatch[1], 10)
    : getLocalWallClockDate(new Date(), resolveUserTimeZone()).getFullYear();

  try {
    var historyRecord = {
      timestamp: new Date().toISOString(),
      eventId: eventId,
      calendarId: resolvedCalId,
      recipientName: recipientName,
      celebrationType: celebrationType,
      eventDate: eventDate,
      year: year,
      status: normalizeGasGiftStatus(params.status || 'ordered'),
    };
    if (giftName) {
      historyRecord.giftName = giftName;
    }
    if (brand) {
      historyRecord.brand = brand;
    }
    if (params.giftCode) {
      historyRecord.giftCode = String(params.giftCode).trim().slice(0, 32);
    }
    var safeReorderParam = sanitizeGasHttpsUrl(params.reorderUrl, 200);
    if (safeReorderParam) {
      historyRecord.reorderUrl = safeReorderParam;
    }
    var safeTrackingParam = sanitizeGasHttpsUrl(params.trackingUrl, 200);
    if (safeTrackingParam) {
      historyRecord.trackingUrl = safeTrackingParam;
    }
    if (params.thankYouNote) {
      historyRecord.thankYouNote = String(params.thankYouNote).trim().slice(0, 140);
    }
    var obs = getObservability();
    if (obs && typeof obs.recordGiftHistory === 'function') {
      obs.recordGiftHistory(historyRecord);
    } else if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      var userProps = PropertiesService.getUserProperties();
      var raw = userProps.getProperty('AUTOGIFTER_GIFT_HISTORY');
      var list = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(list)) list = [];
      list.push(historyRecord);
      if (list.length > 30) list = list.slice(-30);
      userProps.setProperty('AUTOGIFTER_GIFT_HISTORY', JSON.stringify(list));
    }
  } catch (err) {
    console.error(
      '[Auto-Gifter] Failed to persist gift history to UserProperties: ' +
        (err && err.message ? err.message : String(err))
    );
  }

  if (event && !isCalendarReadOnly(event._calendar, resolvedCalId)) {
    clearEventPopupReminders(event, resolvedCalId);
  }

  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  return buildCalendarCardActionResponse({
    params: params,
    notificationText: 'Marked gift for ' + recipientName + ' as sent! Reminders paused.',
    event: event,
    core: core,
    calendarId: resolvedCalId,
    eventId: (event && event.id) || eventId,
    userLocale: userLocale,
    classificationOptions: {
      preferDetected: true,
      fallbackRecipient: recipientName,
      fallbackCelebrationType: celebrationType,
    },
  });
}

/**
 * CardService action callback to undo a "Gift Sent" mark and restore configured popup reminders.
 */
function onUndoMarkSent(e) {
  var params = (e && e.parameters) || {};
  var recipientName = params.recipientName || 'Friend';
  var calendarId = params.calendarId || 'primary';
  var eventId = params.eventId || '';
  var celebrationType = params.celebrationType || 'birthday';
  var eventDate = params.eventDate || '';
  var userLocale =
    params.userLocale || (e && e.commonEventObject && e.commonEventObject.userLocale) || '';
  var event = eventId ? findCalendarEvent(calendarId, eventId) : null;
  if (!eventDate && event) {
    eventDate = getEventStartDateForPolicy(event) || '';
  }
  var yearMatch = eventDate ? String(eventDate).match(/^(\d{4})-/) : null;
  var year = yearMatch
    ? parseInt(yearMatch[1], 10)
    : getLocalWallClockDate(new Date(), resolveUserTimeZone()).getFullYear();

  try {
    var obs = getObservability();
    if (obs && typeof obs.removeGiftHistory === 'function') {
      obs.removeGiftHistory({
        eventId: eventId,
        recipientName: recipientName,
        eventDate: eventDate,
        year: year,
      });
    } else if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      var userProps = PropertiesService.getUserProperties();
      var raw = userProps.getProperty('AUTOGIFTER_GIFT_HISTORY');
      var list = raw ? JSON.parse(raw) : [];
      if (Array.isArray(list)) {
        var next = list.filter(function (rec) {
          if (!rec) return false;
          if (eventId && rec.eventId && String(rec.eventId) === String(eventId)) return false;
          return true;
        });
        userProps.setProperty('AUTOGIFTER_GIFT_HISTORY', JSON.stringify(next));
      }
    }
  } catch (err) {
    console.error(
      '[Auto-Gifter] Failed to undo gift history in UserProperties: ' +
        (err && err.message ? err.message : String(err))
    );
  }

  var resolvedCalId = (event && event._calendarId) || calendarId;
  var undoSentUserProps = readUserPropertiesBulk();
  var undoSentScriptProps = readScriptPropertiesBulk();
  if (event && !isCalendarReadOnly(event._calendar, resolvedCalId)) {
    applyPopupReminders(event, getUserReminderSettings(undoSentUserProps), resolvedCalId);
  }

  if (params.source === 'gift_tracker') {
    var refreshedTrackerCard = buildGiftTrackerCard({
      query: params.query || '',
      statusFilter: params.statusFilter || 'all',
      userProps: undoSentUserProps,
      scriptProps: undoSentScriptProps,
    });
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText('Removed gift record for ' + recipientName + '.')
      )
      .setNavigation(CardService.newNavigation().updateCard(refreshedTrackerCard))
      .build();
  }

  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  return buildCalendarCardActionResponse({
    e: e,
    params: params,
    notificationText: 'Restored pending status for ' + recipientName + '.',
    allowHomepageRouting: true,
    event: event,
    core: core,
    calendarId: resolvedCalId,
    eventId: (event && event.id) || eventId,
    userLocale: userLocale,
    classificationOptions: {
      preferDetected: true,
      fallbackRecipient: recipientName,
      fallbackCelebrationType: celebrationType,
    },
    propertyContext: { userProps: undoSentUserProps, scriptProps: undoSentScriptProps },
  });
}

var GAS_GIFT_STATUS_ORDER = ['ordered', 'shipped', 'delivered', 'thanked'];
var GAS_GIFT_STATUS_LABELS = {
  ordered: 'Ordered',
  shipped: 'Shipped',
  delivered: 'Delivered',
  thanked: 'Thanked',
};

function formatGasGiftStatusLabel(status) {
  var norm = normalizeGasGiftStatus(status);
  return GAS_GIFT_STATUS_LABELS[norm] || 'Ordered';
}

function getNextGasGiftStatus(status) {
  var norm = normalizeGasGiftStatus(status);
  var idx = GAS_GIFT_STATUS_ORDER.indexOf(norm);
  if (idx === -1) return 'shipped';
  return GAS_GIFT_STATUS_ORDER[(idx + 1) % GAS_GIFT_STATUS_ORDER.length];
}

function buildGasGiftReorderUrl(entry, core, options) {
  var opts = options && typeof options === 'object' ? options : {};
  var resolvedCore =
    core || _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  var affiliateId =
    typeof opts.affiliateId === 'string' && opts.affiliateId.trim()
      ? opts.affiliateId.trim()
      : getConfiguredFloristAffiliateId(resolvedCore, opts.userProps, opts.scriptProps);
  var occasion =
    String((entry && entry.celebrationType) || 'general')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_') || 'general';

  var reorderDeliveryDate =
    (typeof opts.deliveryDate === 'string' && opts.deliveryDate.trim()) ||
    resolveUpcomingGasReorderDeliveryDate(entry, resolvedCore, opts.now);
  var reorderDeliveryZip =
    (typeof opts.deliveryZip === 'string' && opts.deliveryZip.trim()) ||
    (entry && typeof entry.deliveryZip === 'string' && entry.deliveryZip.trim()) ||
    resolveGasRecipientDeliveryZip(entry && entry.recipientName, opts.userProps);

  var safeStoredReorder = sanitizeGasHttpsUrl(entry && entry.reorderUrl, 200);
  if (safeStoredReorder) {
    if (
      /floristone\.com/i.test(safeStoredReorder) &&
      resolvedCore &&
      typeof resolvedCore.buildFloristCartUrl === 'function'
    ) {
      var attributed = sanitizeGasHttpsUrl(
        resolvedCore.buildFloristCartUrl(safeStoredReorder, {
          affiliateId: affiliateId,
          surface: 'gas_addon',
          occasion: occasion,
          slot: 'reorder',
          deliveryDate: reorderDeliveryDate || undefined,
          deliveryZip: reorderDeliveryZip || undefined,
          now: opts.now,
          region: opts.region,
        }),
        512
      );
      if (attributed && isAllowlistedOpenLinkUrl(attributed)) {
        return normalizeOpenLinkUrl(attributed);
      }
    }
    if (isAllowlistedOpenLinkUrl(safeStoredReorder)) {
      return normalizeOpenLinkUrl(safeStoredReorder);
    }
  }

  var giftCode = entry && entry.giftCode ? String(entry.giftCode).trim() : '';
  if (giftCode && resolvedCore && typeof resolvedCore.getFloristOneCartUrl === 'function') {
    var cartUrl = sanitizeGasHttpsUrl(
      resolvedCore.getFloristOneCartUrl(giftCode, {
        affiliateId: affiliateId,
        surface: 'gas_addon',
        occasion: occasion,
        slot: 'reorder',
        deliveryDate: reorderDeliveryDate || undefined,
        deliveryZip: reorderDeliveryZip || undefined,
        now: opts.now,
        region: opts.region,
      }),
      512
    );
    if (cartUrl) return cartUrl;
  }

  return getBrowseFlowersUrl(resolvedCore, {
    surface: 'gas_addon',
    occasion: occasion,
    slot: 'reorder',
    affiliateId: affiliateId,
  });
}

function readAllGasGiftHistory(preloadedUserProps) {
  if (preloadedUserProps && typeof preloadedUserProps === 'object') {
    return parseGiftHistoryFromMap(preloadedUserProps);
  }
  var obs = getObservability();
  if (obs && typeof obs.getGiftHistory === 'function') {
    return obs.getGiftHistory();
  }
  var userProps = readUserPropertiesBulk();
  return userProps ? parseGiftHistoryFromMap(userProps) : [];
}

/**
 * Builds the dedicated searchable & filterable Gift Tracker Card for Google Workspace Add-on.
 * Displays all stored sent gifts beyond the 5-row homepage/event preview.
 *
 * @param {Object} [options]
 * @return {CardService.Card}
 */
function buildGiftTrackerCard(options) {
  var opts = options || {};
  var query = String(opts.query || '').trim();
  var statusFilter = String(opts.statusFilter || 'all')
    .trim()
    .toLowerCase();
  if (statusFilter !== 'all' && GAS_GIFT_STATUS_ORDER.indexOf(statusFilter) === -1) {
    statusFilter = 'all';
  }

  var userProps =
    opts.userProps && typeof opts.userProps === 'object'
      ? opts.userProps
      : readUserPropertiesBulk();
  var allItems = readAllGasGiftHistory(userProps);
  var counts = {
    all: allItems.length,
    ordered: 0,
    shipped: 0,
    delivered: 0,
    thanked: 0,
  };
  allItems.forEach(function (entry) {
    var st = normalizeGasGiftStatus(entry && entry.status);
    if (typeof counts[st] === 'number') {
      counts[st] += 1;
    }
  });

  var qLower = query.toLowerCase();
  var filtered = allItems.filter(function (entry) {
    if (!entry) return false;
    var st = normalizeGasGiftStatus(entry.status);
    if (statusFilter !== 'all' && st !== statusFilter) {
      return false;
    }
    if (qLower) {
      var haystack = [
        entry.recipientName || '',
        entry.giftName || '',
        entry.brand || '',
        entry.thankYouNote || '',
      ]
        .join(' ')
        .toLowerCase();
      if (haystack.indexOf(qLower) === -1) {
        return false;
      }
    }
    return true;
  });

  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  var card = CardService.newCardBuilder().setHeader(
    buildCardHeader('Yearly 🎁', 'Gift Tracker (' + allItems.length + ')')
  );

  var filterSection = CardService.newCardSection().setHeader('Search & Filter');
  if (typeof CardService.newTextInput === 'function') {
    filterSection.addWidget(
      CardService.newTextInput()
        .setFieldName('giftTrackerQuery')
        .setTitle('Search recipient, gift, or thank-you note')
        .setValue(query)
    );
  }
  if (typeof CardService.newSelectionInput === 'function') {
    var statusSelect = CardService.newSelectionInput()
      .setType(CardService.SelectionInputType.DROPDOWN)
      .setTitle('Status')
      .setFieldName('giftTrackerStatus')
      .addItem('All (' + counts.all + ')', 'all', statusFilter === 'all')
      .addItem('Ordered (' + counts.ordered + ')', 'ordered', statusFilter === 'ordered')
      .addItem('Shipped (' + counts.shipped + ')', 'shipped', statusFilter === 'shipped')
      .addItem('Delivered (' + counts.delivered + ')', 'delivered', statusFilter === 'delivered')
      .addItem('Thanked (' + counts.thanked + ')', 'thanked', statusFilter === 'thanked');
    filterSection.addWidget(statusSelect);
  }
  filterSection.addWidget(
    CardService.newButtonSet()
      .addButton(
        CardService.newTextButton()
          .setText('Apply Filter')
          .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
          .setOnClickAction(CardService.newAction().setFunctionName('onFilterGiftTracker'))
      )
      .addButton(
        CardService.newTextButton()
          .setText('← Back to Home')
          .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
          .setOnClickAction(CardService.newAction().setFunctionName('onBackToHome'))
      )
  );
  card.addSection(filterSection);

  var listSection = CardService.newCardSection().setHeader(
    'Tracked Gifts (' + filtered.length + ' of ' + allItems.length + ')'
  );

  if (filtered.length === 0) {
    listSection.addWidget(
      CardService.newDecoratedText()
        .setText(
          allItems.length === 0
            ? 'No sent gifts logged yet.'
            : 'No sent gifts match your search or status filter.'
        )
        .setWrapText(true)
    );
  } else {
    var affiliateId = getConfiguredFloristAffiliateId(core, userProps, opts.scriptProps);
    filtered.forEach(function (entry) {
      var recipientLabel = entry.recipientName || 'Friend';
      var giftDetail = entry.giftName || entry.brand || entry.celebrationType || 'Gift sent';
      var statusNorm = normalizeGasGiftStatus(entry.status);
      var statusLabel = formatGasGiftStatusLabel(statusNorm);
      var nextStatus = getNextGasGiftStatus(statusNorm);
      var nextStatusLabel = formatGasGiftStatusLabel(nextStatus);
      var validTrackingUrl = sanitizeGasHttpsUrl(entry.trackingUrl, 200);
      var allowlistedTrackingUrl =
        validTrackingUrl && isAllowlistedOpenLinkUrl(validTrackingUrl)
          ? normalizeOpenLinkUrl(validTrackingUrl)
          : '';
      var noteText = String(entry.thankYouNote || '').trim();
      var reorderUrl = buildGasGiftReorderUrl(entry, core, {
        affiliateId: affiliateId,
        userProps: userProps,
      });

      var subParts = [];
      subParts.push('Status: ' + statusLabel);
      if (entry.eventDate) subParts.push(entry.eventDate);
      if (entry.timestamp) subParts.push('Sent ' + String(entry.timestamp).slice(0, 10));

      var bodyHtml =
        '<b>' + escapeCardHtml(recipientLabel) + '</b> · ' + escapeCardHtml(giftDetail);
      if (noteText) {
        bodyHtml += '<br><i>“' + escapeCardHtml(noteText) + '”</i>';
      }
      if (validTrackingUrl && !allowlistedTrackingUrl) {
        bodyHtml += '<br>Tracking: ' + escapeCardHtml(validTrackingUrl);
      }

      listSection.addWidget(
        CardService.newDecoratedText()
          .setText(bodyHtml)
          .setBottomLabel(escapeCardHtml(subParts.join(' • ')))
          .setWrapText(true)
      );

      var itemParams = {
        eventId: String(entry.eventId || ''),
        calendarId: String(entry.calendarId || 'primary'),
        recipientName: String(recipientLabel),
        eventDate: String(entry.eventDate || ''),
        timestamp: String(entry.timestamp || ''),
        query: query,
        statusFilter: statusFilter,
        source: 'gift_tracker',
      };

      var noteTrackingPrefix =
        noteText || validTrackingUrl ? 'Edit Note / Tracking for' : '+ Note / Tracking for';

      var primaryButtons = CardService.newButtonSet()
        .addButton(
          CardService.newTextButton()
            .setText(
              formatContextualActionLabel(
                'Mark ' + nextStatusLabel + ' for',
                recipientLabel,
                'Mark ' + nextStatusLabel + ' for Friend'
              )
            )
            .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
            .setOnClickAction(
              CardService.newAction()
                .setFunctionName('onCycleGiftTrackerStatus')
                .setParameters(Object.assign({}, itemParams, { nextStatus: nextStatus }))
            )
        )
        .addButton(
          CardService.newTextButton()
            .setText(
              formatContextualActionLabel('Send Again to', recipientLabel, 'Send Again to Friend')
            )
            .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
            .setOpenLink(CardService.newOpenLink().setUrl(reorderUrl))
        );
      listSection.addWidget(primaryButtons);

      var secondaryButtons = CardService.newButtonSet().addButton(
        CardService.newTextButton()
          .setText(
            formatContextualActionLabel(
              noteTrackingPrefix,
              recipientLabel,
              noteTrackingPrefix + ' Friend'
            )
          )
          .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('onOpenGiftTrackerEditor')
              .setParameters(itemParams)
          )
      );
      if (allowlistedTrackingUrl) {
        secondaryButtons.addButton(
          CardService.newTextButton()
            .setText(
              formatContextualActionLabel(
                'Track Order for',
                recipientLabel,
                'Track Order for Friend'
              ) + ' ↗'
            )
            .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
            .setOpenLink(CardService.newOpenLink().setUrl(allowlistedTrackingUrl))
        );
      }
      secondaryButtons.addButton(
        CardService.newTextButton()
          .setText(
            formatContextualActionLabel('Undo Sent for', recipientLabel, 'Undo Sent for Friend')
          )
          .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
          .setOnClickAction(
            CardService.newAction().setFunctionName('onUndoMarkSent').setParameters(itemParams)
          )
      );
      listSection.addWidget(secondaryButtons);
    });
  }

  card.addSection(listSection);
  return card.build();
}

/**
 * Builds the inline Gift Tracker edit card for updating status, https:// tracking URL,
 * and thank-you note (<= 140 chars) on a tracked gift entry.
 *
 * @param {Object} entry
 * @param {Object} [navState]
 * @return {CardService.Card}
 */
function buildGiftTrackerEditCard(entry, navState) {
  var item = entry || {};
  var state = navState || {};
  var statusNorm = normalizeGasGiftStatus(item.status);
  var card = CardService.newCardBuilder().setHeader(
    buildCardHeader('Yearly 🎁', 'Edit Gift: ' + (item.recipientName || 'Friend'))
  );

  var formSection = CardService.newCardSection().setHeader(
    escapeCardHtml(item.giftName || item.brand || 'Gift Details')
  );

  if (typeof CardService.newSelectionInput === 'function') {
    formSection.addWidget(
      CardService.newSelectionInput()
        .setType(CardService.SelectionInputType.DROPDOWN)
        .setTitle('Delivery Status')
        .setFieldName('giftEditStatus')
        .addItem('Ordered', 'ordered', statusNorm === 'ordered')
        .addItem('Shipped', 'shipped', statusNorm === 'shipped')
        .addItem('Delivered', 'delivered', statusNorm === 'delivered')
        .addItem('Thanked', 'thanked', statusNorm === 'thanked')
    );
  }
  if (typeof CardService.newTextInput === 'function') {
    formSection.addWidget(
      CardService.newTextInput()
        .setFieldName('giftEditTrackingUrl')
        .setTitle('Tracking Link (https:// only, max 200 chars)')
        .setValue(sanitizeGasHttpsUrl(item.trackingUrl, 200))
    );
    formSection.addWidget(
      CardService.newTextInput()
        .setFieldName('giftEditThankYouNote')
        .setTitle('Thank-You Note (max 140 chars)')
        .setValue(String(item.thankYouNote || '').slice(0, 140))
    );
  }

  var saveParams = {
    eventId: String(item.eventId || ''),
    recipientName: String(item.recipientName || 'Friend'),
    eventDate: String(item.eventDate || ''),
    timestamp: String(item.timestamp || ''),
    query: String(state.query || ''),
    statusFilter: String(state.statusFilter || 'all'),
  };

  formSection.addWidget(
    CardService.newButtonSet()
      .addButton(
        CardService.newTextButton()
          .setText('Save Changes')
          .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('onSaveGiftTrackerDetails')
              .setParameters(saveParams)
          )
      )
      .addButton(
        CardService.newTextButton()
          .setText('Cancel')
          .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('onOpenGiftTracker')
              .setParameters({
                query: String(state.query || ''),
                statusFilter: String(state.statusFilter || 'all'),
                replaceCard: 'true',
              })
          )
      )
  );

  card.addSection(formSection);
  return card.build();
}

function onOpenGiftTracker(e) {
  var params = (e && e.parameters) || {};
  var replaceCard = String(params.replaceCard) === 'true';
  var trackerCard = buildGiftTrackerCard({
    query: params.query || '',
    statusFilter: params.statusFilter || 'all',
  });
  var nav = CardService.newNavigation();
  if (replaceCard) {
    if (typeof nav.updateCard === 'function') {
      nav.updateCard(trackerCard);
    } else if (typeof nav.pushCard === 'function') {
      nav.pushCard(trackerCard);
    }
  } else if (typeof nav.pushCard === 'function') {
    nav.pushCard(trackerCard);
  } else if (typeof nav.updateCard === 'function') {
    nav.updateCard(trackerCard);
  }
  return CardService.newActionResponseBuilder().setNavigation(nav).build();
}

function onFilterGiftTracker(e) {
  var formInputs =
    (e && e.formInputs) || (e && e.commonEventObject && e.commonEventObject.formInputs) || {};
  var rawQuery = formInputs.giftTrackerQuery;
  var query = Array.isArray(rawQuery)
    ? String(rawQuery[0] || '')
    : rawQuery && rawQuery.stringInputs && Array.isArray(rawQuery.stringInputs.value)
      ? String(rawQuery.stringInputs.value[0] || '')
      : String(rawQuery || '');
  var rawStatus = formInputs.giftTrackerStatus;
  var statusFilter = Array.isArray(rawStatus)
    ? String(rawStatus[0] || 'all')
    : rawStatus && rawStatus.stringInputs && Array.isArray(rawStatus.stringInputs.value)
      ? String(rawStatus.stringInputs.value[0] || 'all')
      : String(rawStatus || 'all');

  var trackerCard = buildGiftTrackerCard({
    query: query,
    statusFilter: statusFilter,
  });
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(trackerCard))
    .build();
}

function onCycleGiftTrackerStatus(e) {
  var params = (e && e.parameters) || {};
  var nextStatus = normalizeGasGiftStatus(params.nextStatus || 'shipped');
  var obs = getObservability();
  var updateRes = { ok: false, error: 'Gift tracker storage unavailable.' };
  if (obs && typeof obs.updateGiftHistory === 'function') {
    updateRes = obs.updateGiftHistory(
      {
        eventId: params.eventId || '',
        recipientName: params.recipientName || '',
        eventDate: params.eventDate || '',
        timestamp: params.timestamp || '',
      },
      { status: nextStatus }
    );
  }
  var trackerCard = buildGiftTrackerCard({
    query: params.query || '',
    statusFilter: params.statusFilter || 'all',
  });
  return CardService.newActionResponseBuilder()
    .setNotification(
      CardService.newNotification().setText(
        updateRes && updateRes.ok
          ? 'Updated status to ' + formatGasGiftStatusLabel(nextStatus) + '.'
          : (updateRes && updateRes.error) || 'Could not update status.'
      )
    )
    .setNavigation(CardService.newNavigation().updateCard(trackerCard))
    .build();
}

function onOpenGiftTrackerEditor(e) {
  var params = (e && e.parameters) || {};
  var allItems = readAllGasGiftHistory();
  var match = null;
  for (var i = 0; i < allItems.length; i++) {
    var rec = allItems[i];
    if (!rec) continue;
    if (
      (params.timestamp && rec.timestamp && String(rec.timestamp) === String(params.timestamp)) ||
      (params.eventId && rec.eventId && String(rec.eventId) === String(params.eventId))
    ) {
      match = rec;
      break;
    }
  }
  if (!match) {
    match = {
      eventId: params.eventId || '',
      recipientName: params.recipientName || 'Friend',
      eventDate: params.eventDate || '',
      timestamp: params.timestamp || '',
      status: 'ordered',
    };
  }
  var editCard = buildGiftTrackerEditCard(match, {
    query: params.query || '',
    statusFilter: params.statusFilter || 'all',
  });
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(editCard))
    .build();
}

function onSaveGiftTrackerDetails(e) {
  var params = (e && e.parameters) || {};
  var formInputs =
    (e && e.formInputs) || (e && e.commonEventObject && e.commonEventObject.formInputs) || {};
  function readInputVal(name) {
    var raw = formInputs[name];
    if (Array.isArray(raw)) return String(raw[0] || '');
    if (raw && raw.stringInputs && Array.isArray(raw.stringInputs.value)) {
      return String(raw.stringInputs.value[0] || '');
    }
    return raw !== undefined && raw !== null ? String(raw) : '';
  }

  var statusVal = normalizeGasGiftStatus(readInputVal('giftEditStatus') || 'ordered');
  var trackingVal = readInputVal('giftEditTrackingUrl').trim();
  var noteVal = readInputVal('giftEditThankYouNote').trim().slice(0, 140);

  if (trackingVal && !sanitizeGasHttpsUrl(trackingVal, 200)) {
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText('Tracking URL must be a valid https:// URL.')
      )
      .build();
  }

  var obs = getObservability();
  var updateRes = { ok: false, error: 'Gift tracker storage unavailable.' };
  if (obs && typeof obs.updateGiftHistory === 'function') {
    updateRes = obs.updateGiftHistory(
      {
        eventId: params.eventId || '',
        recipientName: params.recipientName || '',
        eventDate: params.eventDate || '',
        timestamp: params.timestamp || '',
      },
      {
        status: statusVal,
        trackingUrl: trackingVal,
        thankYouNote: noteVal,
      }
    );
  }

  var trackerCard = buildGiftTrackerCard({
    query: params.query || '',
    statusFilter: params.statusFilter || 'all',
  });
  return CardService.newActionResponseBuilder()
    .setNotification(
      CardService.newNotification().setText(
        updateRes && updateRes.ok
          ? 'Gift tracker details saved!'
          : (updateRes && updateRes.error) || 'Could not save gift tracker details.'
      )
    )
    .setNavigation(CardService.newNavigation().updateCard(trackerCard))
    .build();
}

var ALLOWED_BUDGET_FILTERS = [
  'all',
  'under_30',
  'under_60',
  'under_90',
  '90_to_110',
  '110_plus',
  '75_plus',
  '80_plus',
];

/**
 * Normalizes a raw budget filter string against ALLOWED_BUDGET_FILTERS.
 *
 * @param {string} rawBudget
 * @return {string}
 */
function normalizeAllowedBudgetFilter(rawBudget) {
  return ALLOWED_BUDGET_FILTERS.indexOf(rawBudget) !== -1 ? rawBudget : 'all';
}

/**
 * Builds the shared base parameters map for celebration filter callbacks with optional overrides.
 *
 * @param {Object} params
 * @param {Object} [overrides]
 * @return {Object}
 */
function buildCelebrationFilterBaseParams(params, overrides) {
  var safeParams = params || {};
  var nextParams = {
    calendarId: safeParams.calendarId || 'primary',
    eventId: safeParams.eventId || '',
    recipientName: safeParams.recipientName || 'Friend',
    celebrationType: safeParams.celebrationType || 'birthday',
    occasionCategory: safeParams.occasionCategory || safeParams.celebrationType || 'birthday',
    milestoneNumber: safeParams.milestoneNumber || '',
    milestoneLabel: safeParams.milestoneLabel || '',
    isMilestone: safeParams.isMilestone || 'false',
    userLocale: safeParams.userLocale || '',
    includeGiftLink: safeParams.includeGiftLink !== 'false' ? 'true' : 'false',
    deliveryDate: safeParams.deliveryDate || '',
  };
  if (overrides) {
    var keys = Object.keys(overrides);
    for (var i = 0; i < keys.length; i++) {
      nextParams[keys[i]] = overrides[keys[i]];
    }
  }
  return nextParams;
}

/**
 * Extracts a YYYY-MM-DD delivery date string from a CardService DatePicker event payload.
 * Supports Google Workspace Add-on `commonEventObject.formInputs[field].dateInput.msSinceEpoch`,
 * legacy `formInputs[field].msSinceEpoch`, and plain ISO string values.
 */
function extractCardDatePickerIso(e, fieldName, fallbackIso) {
  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  function msToIso(ms) {
    var num = Number(ms);
    if (!isFinite(num)) return '';
    var d = new Date(num);
    if (isNaN(d.getTime())) return '';
    var y = d.getUTCFullYear();
    var m = d.getUTCMonth() + 1;
    var day = d.getUTCDate();
    return y + '-' + (m < 10 ? '0' + m : String(m)) + '-' + (day < 10 ? '0' + day : String(day));
  }

  var commonField =
    e && e.commonEventObject && e.commonEventObject.formInputs
      ? e.commonEventObject.formInputs[fieldName]
      : null;
  if (commonField && commonField.dateInput && commonField.dateInput.msSinceEpoch !== undefined) {
    var fromCommon = msToIso(commonField.dateInput.msSinceEpoch);
    if (fromCommon) return fromCommon;
  }

  var formField = e && e.formInputs ? e.formInputs[fieldName] : null;
  if (formField && typeof formField === 'object' && !Array.isArray(formField)) {
    if (formField.msSinceEpoch !== undefined) {
      var fromObj = msToIso(formField.msSinceEpoch);
      if (fromObj) return fromObj;
    }
    if (formField.dateInput && formField.dateInput.msSinceEpoch !== undefined) {
      var fromNested = msToIso(formField.dateInput.msSinceEpoch);
      if (fromNested) return fromNested;
    }
  }

  var rawStr = extractCardFormStringInput(e, fieldName) || fallbackIso || '';
  if (rawStr && core && typeof core.formatDeliveryDateIso === 'function') {
    return core.formatDeliveryDateIso(rawStr);
  }
  return String(rawStr || '').trim();
}

/**
 * CardService action callback when the user picks a delivery date in the florist DatePicker.
 */
function onSelectDeliveryDate(e) {
  var params = (e && e.parameters) || {};
  var selectedDate = extractCardDatePickerIso(e, 'deliveryDate', params.deliveryDate || '');
  var nextParams = buildCelebrationFilterBaseParams(params, {
    budgetFilter: params.budgetFilter || 'all',
    deliveryDate: selectedDate,
    deliveryZip: params.deliveryZip !== undefined ? params.deliveryZip : undefined,
    floralCategory: params.floralCategory !== undefined ? params.floralCategory : undefined,
    floralColors: params.floralColors !== undefined ? params.floralColors : undefined,
    floralStemTypes: params.floralStemTypes !== undefined ? params.floralStemTypes : undefined,
    vaseIncluded: params.vaseIncluded !== undefined ? params.vaseIncluded : undefined,
    petSafe: params.petSafe !== undefined ? params.petSafe : undefined,
  });

  return buildUpdatedGreetingResponse(
    nextParams,
    params.currentTone || 'warm',
    params.relationship || 'friend',
    undefined,
    selectedDate ? 'Delivery date updated to ' + selectedDate : 'Updated delivery date'
  );
}

/**
 * CardService action callback when the user clicks a quick-shift delivery date button.
 */
function onShiftDeliveryDate(e) {
  var params = (e && e.parameters) || {};
  var shiftedDate = String(params.deliveryDate || '').trim();
  var nextParams = buildCelebrationFilterBaseParams(params, {
    budgetFilter: params.budgetFilter || 'all',
    deliveryDate: shiftedDate,
    deliveryZip: params.deliveryZip !== undefined ? params.deliveryZip : undefined,
    floralCategory: params.floralCategory !== undefined ? params.floralCategory : undefined,
    floralColors: params.floralColors !== undefined ? params.floralColors : undefined,
    floralStemTypes: params.floralStemTypes !== undefined ? params.floralStemTypes : undefined,
    vaseIncluded: params.vaseIncluded !== undefined ? params.vaseIncluded : undefined,
    petSafe: params.petSafe !== undefined ? params.petSafe : undefined,
  });

  return buildUpdatedGreetingResponse(
    nextParams,
    params.currentTone || 'warm',
    params.relationship || 'friend',
    undefined,
    shiftedDate ? 'Delivery shifted to ' + shiftedDate : 'Shifted delivery date'
  );
}

/**
 * CardService action callback when the user selects a budget filter tier from the dropdown,
 * re-rendering the celebration card with matching gift cards and/or FloristOne bouquets.
 */
function onSelectBudgetFilter(e) {
  var params = (e && e.parameters) || {};
  var rawBudget = params.budgetFilter || extractCardFormStringInput(e, 'budgetFilter') || 'all';
  var selectedBudget = normalizeAllowedBudgetFilter(rawBudget);
  var budgetLabels = {
    all: 'All Budgets',
    under_30: 'Under $30',
    under_60: 'Under $60',
    under_90: 'Under $90',
    '90_to_110': '$90-$110',
    '110_plus': '$110+',
    '75_plus': '$75+',
    '80_plus': '$80+',
  };

  var nextParams = buildCelebrationFilterBaseParams(params, {
    budgetFilter: selectedBudget,
    deliveryZip: params.deliveryZip !== undefined ? params.deliveryZip : undefined,
    floralCategory: params.floralCategory !== undefined ? params.floralCategory : undefined,
    floralColors: params.floralColors !== undefined ? params.floralColors : undefined,
    floralStemTypes: params.floralStemTypes !== undefined ? params.floralStemTypes : undefined,
    vaseIncluded: params.vaseIncluded !== undefined ? params.vaseIncluded : undefined,
    petSafe: params.petSafe !== undefined ? params.petSafe : undefined,
  });

  return buildUpdatedGreetingResponse(
    nextParams,
    params.currentTone || 'warm',
    params.relationship || 'friend',
    undefined,
    'Filtered gifts: ' + (budgetLabels[selectedBudget] || 'All Budgets')
  );
}

/**
 * CardService action callback when the user applies floral facet filters & destination ZIP.
 */
function onApplyFloralFilters(e) {
  var params = (e && e.parameters) || {};
  var rawBudget = extractCardFormStringInput(e, 'budgetFilter') || params.budgetFilter || 'all';
  var selectedBudget = normalizeAllowedBudgetFilter(rawBudget);
  var floralPrefs = extractFloralPrefsFromCardEvent(e, params);
  var rawZip = extractCardFormStringInput(e, 'deliveryZip');
  var deliveryZip = rawZip ? sanitizeGasDeliveryZip(rawZip) : params.deliveryZip || '';

  var nextParams = buildCelebrationFilterBaseParams(params, {
    budgetFilter: selectedBudget,
    deliveryZip: deliveryZip,
    floralCategory: floralPrefs.floralCategory,
    floralColors: floralPrefs.colors.join(','),
    floralStemTypes: floralPrefs.stemTypes.join(','),
    vaseIncluded: floralPrefs.vaseIncluded ? 'true' : 'false',
    petSafe: floralPrefs.petSafe ? 'true' : 'false',
  });

  return buildUpdatedGreetingResponse(
    nextParams,
    params.currentTone || 'warm',
    params.relationship || 'friend',
    undefined,
    'Applied floral filters'
  );
}

/**
 * CardService action callback to reset all active floral & budget filters.
 */
function onClearFloralFilters(e) {
  var params = (e && e.parameters) || {};
  var nextParams = buildCelebrationFilterBaseParams(params, {
    budgetFilter: 'all',
    deliveryZip: params.deliveryZip || '',
    floralCategory: '',
    floralColors: '',
    floralStemTypes: '',
    vaseIncluded: 'false',
    petSafe: 'false',
  });

  return buildUpdatedGreetingResponse(
    nextParams,
    params.currentTone || 'warm',
    params.relationship || 'friend',
    undefined,
    'Cleared all floral & budget filters'
  );
}

/**
 * CardService action callback when the user switches Recipient Region ('US' or 'GLOBAL'),
 * persisting the preference in UserProperties and re-rendering the active card.
 */
function onSelectRecipientRegion(e) {
  var params = (e && e.parameters) || {};
  var rawRegion =
    extractCardFormStringInput(e, 'recipientRegion') || params.recipientRegion || 'US';
  var selectedRegion = saveUserRecipientRegion(rawRegion);
  var regionLabel = selectedRegion === 'GLOBAL' ? 'International' : 'US & Canada';

  if (params.eventId) {
    var nextParams = buildCelebrationFilterBaseParams(params, {
      recipientRegion: selectedRegion,
    });
    return buildUpdatedGreetingResponse(
      nextParams,
      params.currentTone || 'warm',
      params.relationship || 'friend',
      undefined,
      'Recipient region set to ' + regionLabel
    );
  }

  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(onCalendarHomepage(e)))
    .setNotification(
      CardService.newNotification().setText('Recipient region set to ' + regionLabel)
    )
    .build();
}

/**
 * Retrieves all relevant calendars to scan (primary, owned, contacts birthdays, holiday / observance calendars)
 * using Calendar.CalendarList.
 *
 * @return {Array<Object>} CalendarListEntry objects
 */
function getCalendarsToScan(userProps) {
  var cals = [];
  var seenIds = {};
  if (typeof Calendar === 'undefined' || !Calendar.Events) return cals;

  var all = listAllCalendarListEntries();
  var savedIds = getSavedSelectedCalendarIds(userProps);

  if (Array.isArray(savedIds) && savedIds.length > 0) {
    var savedSet = {};
    for (var s = 0; s < savedIds.length; s++) {
      savedSet[String(savedIds[s]).toLowerCase()] = true;
    }

    for (var j = 0; j < all.length; j++) {
      var cal = all[j];
      if (!cal || !cal.id) continue;
      if (cal.hidden === true || cal.deleted === true) continue;
      var calRole = String(cal.accessRole || 'owner').toLowerCase();
      if (calRole !== 'owner' && calRole !== 'writer' && calRole !== 'reader') continue;

      var calIdLower = String(cal.id).toLowerCase();
      if (seenIds[calIdLower]) continue;

      var isPrimaryMatch = (cal.primary === true || cal.id === 'primary') && savedSet['primary'];
      if (savedSet[calIdLower] || isPrimaryMatch) {
        cals.push(cal);
        seenIds[calIdLower] = true;
        if (cal.primary || cal.id === 'primary') {
          seenIds['primary'] = true;
        }
      }
    }

    if (cals.length > 0) {
      return cals;
    }
    if (savedSet['primary']) {
      return [{ id: 'primary', summary: 'Primary Calendar', primary: true, accessRole: 'owner' }];
    }
  }

  var primaryAdded = false;

  for (var p = 0; p < all.length; p++) {
    if (
      all[p] &&
      all[p].hidden !== true &&
      all[p].deleted !== true &&
      (all[p].primary || all[p].id === 'primary')
    ) {
      cals.push(all[p]);
      seenIds['primary'] = true;
      if (all[p].id) seenIds[String(all[p].id).toLowerCase()] = true;
      primaryAdded = true;
      break;
    }
  }

  if (!primaryAdded) {
    cals.push({ id: 'primary', summary: 'Primary Calendar', primary: true, accessRole: 'owner' });
    seenIds['primary'] = true;
  }

  for (var k = 0; k < all.length; k++) {
    var aCal = all[k];
    if (!aCal || !aCal.id) continue;
    if (aCal.hidden === true || aCal.deleted === true) continue;
    var aId = String(aCal.id).toLowerCase();
    if (seenIds[aId]) continue;

    if (isDefaultScannedCalendar(aCal)) {
      cals.push(aCal);
      seenIds[aId] = true;
    }
  }

  return cals;
}

/**
 * CardService action callback to open a celebration detail card from a sync summary row.
 *
 * @param {Object} e CardService event with parameters.calendarId and parameters.eventId
 * @return {CardService.ActionResponse}
 */
function onOpenCelebrationFromSync(e) {
  var params = (e && e.parameters) || {};
  var calendarId = params.calendarId || 'primary';
  var eventId = params.eventId || '';
  var userLocale =
    params.userLocale || (e && e.commonEventObject && e.commonEventObject.userLocale) || '';

  if (!eventId) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('No calendar event selected.'))
      .build();
  }

  var event = findCalendarEvent(calendarId, eventId);
  if (!event) {
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText('Calendar event could not be found or loaded.')
      )
      .build();
  }

  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  if (!core) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('Yearly Core Engine is not loaded.'))
      .build();
  }

  var resolvedCalId = event._calendarId || calendarId;
  var resolvedEventId = event.id || eventId;
  var syncDetailScriptProps = readScriptPropertiesBulk();
  var syncDetailUserProps = readUserPropertiesBulk();
  return buildCalendarCardActionResponse({
    params: params,
    event: event,
    core: core,
    calendarId: resolvedCalId,
    eventId: resolvedEventId,
    userLocale: userLocale,
    classificationOptions: { allowNonCelebration: true },
    checkIgnored: true,
    allowNonCelebrationCard: true,
    navigationMode: 'pushCard',
    propertyContext: { userProps: syncDetailUserProps, scriptProps: syncDetailScriptProps },
  });
}

/**
 * CardService action callback to return to the Add-on homepage card.
 * Pops to root and updates the root card with onCalendarHomepage(e) so users
 * never return to a contextual event card after launching sync from event settings.
 *
 * @param {Object} e CardService event
 * @return {CardService.ActionResponse}
 */
function onBackToHome(e) {
  var homeCard = onCalendarHomepage(e);
  var nav = CardService.newNavigation();
  if (typeof nav.popToRoot === 'function') {
    nav.popToRoot();
  }
  if (typeof nav.updateCard === 'function') {
    nav.updateCard(homeCard);
  }
  return CardService.newActionResponseBuilder().setNavigation(nav).build();
}

/**
 * Reads the persisted batch sync continuation cursor from UserProperties.
 *
 * @return {Object|null}
 */
function readSavedSyncCursor() {
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      var raw = PropertiesService.getUserProperties().getProperty(SYNC_CURSOR_PROP_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    }
  } catch (err) {
    logAddOnWarn(
      'AddOn:syncCursor',
      '[Auto-Gifter] Note reading saved sync cursor: ' + err,
      {},
      err
    );
  }
  return null;
}

/**
 * Persists the batch sync continuation cursor in UserProperties.
 *
 * @param {Object} cursor
 */
function saveSyncCursor(cursor) {
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      PropertiesService.getUserProperties().setProperty(
        SYNC_CURSOR_PROP_KEY,
        JSON.stringify(cursor)
      );
    }
  } catch (err) {
    logAddOnWarn('AddOn:syncCursor', '[Auto-Gifter] Note saving sync cursor: ' + err, {}, err);
  }
}

/**
 * Clears the persisted batch sync continuation cursor from UserProperties.
 */
function clearSavedSyncCursor() {
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      var props = PropertiesService.getUserProperties();
      if (typeof props.deleteProperty === 'function') {
        props.deleteProperty(SYNC_CURSOR_PROP_KEY);
      } else if (typeof props.setProperty === 'function') {
        props.setProperty(SYNC_CURSOR_PROP_KEY, '');
      }
    }
  } catch (err) {
    logAddOnWarn(
      'AddOn:syncCursor',
      '[Auto-Gifter] Note clearing saved sync cursor: ' + err,
      {},
      err
    );
  }
}

/**
 * Scans calendars from getCalendarsToScan() over a lookahead window (from yesterday
 * through windowDays in the future), deduplicates events by ID, builds the primary
 * calendar YYYY-MM-DD index, and classifies celebration events.
 *
 * Callers can either consume the returned matchedItems array (manual sync) or pass
 * an onMatch callback to process celebrations inline (weekly background sync).
 *
 * @param {Object} core AutoGifterCore engine instance
 * @param {Object} [options]
 * @param {Array<Object>} [options.calendars] Pre-fetched calendars array (defaults to getCalendarsToScan())
 * @param {number} [options.windowDays] Lookahead window in days (defaults to getUserSyncWindowDays())
 * @param {string} [options.defaultTimeZone] Fallback timezone for event date formatting
 * @param {boolean} [options.includeDateMeta] Whether to compute startTime and dateStr on matches
 * @param {number} [options.startCalendarIndex] Calendar index to resume scanning from (default 0)
 * @param {number} [options.startEventOffset] Event offset within startCalendarIndex to resume from (default 0)
 * @param {function(Object, number): (boolean|void)} [options.onBeforeCalendar] Return false to stop scanning
 * @param {function(Object, Object, number): (boolean|void)} [options.onBeforeEvent] Return false to stop scanning
 * @param {function(Object, *, number, string): void} [options.onFetchError] Called when listEventsInRange throws
 * @param {function(Object): (boolean|void)} [options.onMatch] Called per matched celebration; return false to stop scanning
 * @return {{
 *   calendars: Array<Object>,
 *   scannedCount: number,
 *   matchedItems: Array<Object>,
 *   primaryEventsByDate: Object<string, Array<Object>>,
 *   primaryIndexBuilt: boolean,
 *   startDate: Date,
 *   future: Date,
 *   stoppedEarly: boolean
 * }}
 */
function scanCelebrationsInWindow(core, options) {
  var opts = options && typeof options === 'object' ? options : {};
  var windowDays =
    typeof opts.windowDays === 'number' && !isNaN(opts.windowDays) && opts.windowDays > 0
      ? opts.windowDays
      : getUserSyncWindowDays();
  var defaultTimeZone = opts.defaultTimeZone || '';
  var includeDateMeta = Boolean(opts.includeDateMeta);
  var startCalIndex =
    typeof opts.startCalendarIndex === 'number' &&
    !isNaN(opts.startCalendarIndex) &&
    opts.startCalendarIndex > 0
      ? Math.floor(opts.startCalendarIndex)
      : 0;
  var startEventOffset =
    typeof opts.startEventOffset === 'number' &&
    !isNaN(opts.startEventOffset) &&
    opts.startEventOffset > 0
      ? Math.floor(opts.startEventOffset)
      : 0;
  var onBeforeCalendar = typeof opts.onBeforeCalendar === 'function' ? opts.onBeforeCalendar : null;
  var onBeforeEvent = typeof opts.onBeforeEvent === 'function' ? opts.onBeforeEvent : null;
  var onFetchError = typeof opts.onFetchError === 'function' ? opts.onFetchError : null;
  var onMatch = typeof opts.onMatch === 'function' ? opts.onMatch : null;

  var cals = Array.isArray(opts.calendars) ? opts.calendars : getCalendarsToScan();
  if (!Array.isArray(cals)) {
    cals = [];
  }
  var ignoredEvents =
    opts.ignoredEvents &&
    (Array.isArray(opts.ignoredEvents) || opts.ignoredEvents.isIgnoredIndex === true)
      ? opts.ignoredEvents
      : getIgnoredEvents();
  var ignoredEventsIndex = buildIgnoredEventsIndex(ignoredEvents);

  var now = new Date();
  var startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7);
  var future = new Date(now.getTime() + windowDays * 24 * 60 * 60 * 1000);

  var scannedCount = 0;
  var matchedItems = [];
  var processedIds = {};
  var primaryEventsByDate = {};
  var primaryIndexBuilt = false;
  var stoppedEarly = false;

  for (var c = startCalIndex; c < cals.length; c++) {
    if (onBeforeCalendar && onBeforeCalendar(cals[c], c) === false) {
      stoppedEarly = true;
      break;
    }

    var cal = cals[c];
    if (!cal) continue;

    var calId = cal.primary ? 'primary' : cal.id || 'primary';
    var calName = cal.summary || 'Primary Calendar';
    var calTimeZone = (cal.timeZone && String(cal.timeZone).trim()) || defaultTimeZone;
    var calIsReadOnly = isCalendarReadOnly(cal, calId);

    var events = [];
    try {
      events = listEventsInRange(calId, startDate, future);
    } catch (err) {
      if (onFetchError) {
        onFetchError(cal, err, c, calName);
      }
      continue;
    }
    if (!Array.isArray(events)) {
      events = [];
    }

    if (
      calId === 'primary' &&
      _batchSyncHelper &&
      typeof _batchSyncHelper.buildPrimaryEventsDateIndex === 'function'
    ) {
      primaryEventsByDate = _batchSyncHelper.buildPrimaryEventsDateIndex(events);
      primaryIndexBuilt = true;
    }

    var eventLoopStart = c === startCalIndex ? startEventOffset : 0;
    if (eventLoopStart < 0) eventLoopStart = 0;
    if (eventLoopStart > events.length) eventLoopStart = events.length;

    scannedCount += events.length - eventLoopStart;

    for (var i = eventLoopStart; i < events.length; i++) {
      var event = events[i];
      if (onBeforeEvent && onBeforeEvent(event, cal, i) === false) {
        stoppedEarly = true;
        break;
      }
      if (!event) continue;

      var eventId = event.id || 'evt_' + c + '_' + i;
      if (processedIds[eventId]) continue;
      processedIds[eventId] = true;

      var title = event.summary || '';
      var notes = event.description || '';

      if (isEventIgnored(eventId, title, ignoredEventsIndex)) continue;

      var classification = core.classifyEvent(
        title,
        notes,
        getEventStartDateForPolicy(event, calTimeZone)
      );
      if (classification && classification.isCelebration) {
        var matchItem = {
          event: event,
          cal: cal,
          calId: calId,
          calName: calName,
          calTimeZone: calTimeZone,
          calIsReadOnly: calIsReadOnly,
          calIndex: c,
          eventIndex: i,
          eventId: eventId,
          classification: classification,
          notes: notes,
          title: title,
          isAlreadyEnriched: isAlreadyEnriched(notes),
          primaryEventsByDate: primaryEventsByDate,
        };
        if (includeDateMeta) {
          matchItem.startTime = getV3EventStartDate(event);
          matchItem.dateStr = getV3EventDateString(event, calTimeZone);
        }

        if (onMatch) {
          if (onMatch(matchItem) === false) {
            stoppedEarly = true;
            break;
          }
        } else {
          matchedItems.push(matchItem);
        }
      }
    }

    if (stoppedEarly) break;
  }

  return {
    calendars: cals,
    scannedCount: scannedCount,
    matchedItems: matchedItems,
    primaryEventsByDate: primaryEventsByDate,
    primaryIndexBuilt: primaryIndexBuilt,
    startDate: startDate,
    future: future,
    stoppedEarly: stoppedEarly,
  };
}

var SYNC_RESULTS_CACHE_KEY = 'AUTOGIFTER_SYNC_RESULTS_CACHE_V1';
var SYNC_RESULTS_CACHE_TTL_SECONDS = 1800;
var SYNC_RESULTS_SNAPSHOT_CACHE_KEY_PREFIX = 'autogifter_sync_results_snap_';
var SYNC_RESULTS_SNAPSHOT_TTL_SECONDS = 900;
var SYNC_RESULTS_SNAPSHOT_CHUNK_BYTES = 80000;
var SYNC_RESULTS_SNAPSHOT_MAX_CHUNKS = 20;
var SYNC_RESULTS_CACHE_EPOCH_KEY = 'autogifter_sync_results_epoch';

function invalidateSyncResultsCache() {
  try {
    if (
      typeof CacheService === 'undefined' ||
      !CacheService ||
      typeof CacheService.getUserCache !== 'function'
    ) {
      return;
    }
    var userCache = CacheService.getUserCache();
    if (!userCache) return;
    if (typeof userCache.remove === 'function') {
      userCache.remove(SYNC_RESULTS_CACHE_KEY);
    }
    if (typeof userCache.put === 'function') {
      var nextEpoch =
        Date.now().toString(36) + '_' + Math.floor(Math.random() * 1000000).toString(36);
      userCache.put(SYNC_RESULTS_CACHE_EPOCH_KEY, nextEpoch, 21600);
    }
  } catch (_) {}
}

function sanitizeSyncResultsSnapshot(snapshot) {
  var src = snapshot && typeof snapshot === 'object' ? snapshot : {};
  var rawItems = Array.isArray(src.items)
    ? src.items
    : Array.isArray(src.enrichedDetails)
      ? src.enrichedDetails
      : [];
  var compactItems = [];
  for (var i = 0; i < rawItems.length; i++) {
    var entry = rawItems[i];
    if (!entry || typeof entry !== 'object') continue;
    compactItems.push({
      title: String(entry.title || ''),
      recipient: String(entry.recipient || 'Friend'),
      type: String(entry.type || 'birthday'),
      occasionCategory: String(entry.occasionCategory || entry.type || 'birthday'),
      isMilestone: Boolean(entry.isMilestone),
      date: String(entry.date || 'Upcoming'),
      dateIso: String(entry.dateIso || ''),
      status: String(entry.status || ''),
      calendarId: String(entry.calendarId || 'primary'),
      eventId: String(entry.eventId || ''),
      isReadOnly: Boolean(entry.isReadOnly),
    });
  }
  return {
    windowDays: Number(src.windowDays) || 365,
    defaultTimeZone: String(src.defaultTimeZone || ''),
    autoEnrichEnabled: Boolean(src.autoEnrichEnabled),
    pendingCount: Number(src.pendingCount) || 0,
    newlyEnrichedCount: Number(src.newlyEnrichedCount) || 0,
    alreadyActiveCount: Number(src.alreadyActiveCount) || 0,
    readOnlyCount: Number(src.readOnlyCount) || 0,
    failedCount: Number(src.failedCount) || 0,
    scannedCount: Number(src.scannedCount) || 0,
    calendarCount: Number(src.calendarCount) || 1,
    weeklyAutoSyncEnabled: Boolean(src.weeklyAutoSyncEnabled),
    buttonCursorCalIndex: Number(src.buttonCursorCalIndex) || 0,
    buttonCursorEventOffset: Number(src.buttonCursorEventOffset) || 0,
    items: compactItems,
  };
}

function storeSyncResultsSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return '';
  var token =
    'sr_' + Date.now().toString(36) + '_' + Math.floor(Math.random() * 1000000).toString(36);
  try {
    if (
      typeof CacheService === 'undefined' ||
      !CacheService ||
      typeof CacheService.getUserCache !== 'function'
    ) {
      return '';
    }
    var userCache = CacheService.getUserCache();
    if (
      !userCache ||
      (typeof userCache.put !== 'function' && typeof userCache.putAll !== 'function')
    ) {
      return '';
    }
    var currentEpoch =
      typeof userCache.get === 'function'
        ? String(userCache.get(SYNC_RESULTS_CACHE_EPOCH_KEY) || '')
        : '';
    var sanitized = sanitizeSyncResultsSnapshot(snapshot);
    sanitized.cacheEpoch = currentEpoch;
    var baseKey = SYNC_RESULTS_SNAPSHOT_CACHE_KEY_PREFIX + token;
    var serialized = JSON.stringify(sanitized);

    if (getUtf8ByteLength(serialized) <= SYNC_RESULTS_SNAPSHOT_CHUNK_BYTES) {
      if (typeof userCache.put === 'function') {
        userCache.put(baseKey, serialized, SYNC_RESULTS_SNAPSHOT_TTL_SECONDS);
      } else {
        var singleEntry = {};
        singleEntry[baseKey] = serialized;
        userCache.putAll(singleEntry, SYNC_RESULTS_SNAPSHOT_TTL_SECONDS);
      }
      return token;
    }

    // Split oversized items arrays across bounded <=80 KB chunk keys
    var items = sanitized.items;
    var chunks = [];
    var currentChunk = [];
    var currentBytes = 2; // '[]'
    for (var i = 0; i < items.length; i++) {
      var itemJson = JSON.stringify(items[i]);
      var itemBytes = getUtf8ByteLength(itemJson) + (currentChunk.length > 0 ? 1 : 0);
      if (itemBytes + 2 > SYNC_RESULTS_SNAPSHOT_CHUNK_BYTES) {
        return '';
      }
      if (currentChunk.length > 0 && currentBytes + itemBytes > SYNC_RESULTS_SNAPSHOT_CHUNK_BYTES) {
        chunks.push(JSON.stringify(currentChunk));
        if (chunks.length >= SYNC_RESULTS_SNAPSHOT_MAX_CHUNKS) {
          return '';
        }
        currentChunk = [items[i]];
        currentBytes = 2 + getUtf8ByteLength(itemJson);
      } else {
        currentChunk.push(items[i]);
        currentBytes += itemBytes;
      }
    }
    if (currentChunk.length > 0) {
      chunks.push(JSON.stringify(currentChunk));
    }
    if (chunks.length > SYNC_RESULTS_SNAPSHOT_MAX_CHUNKS) {
      return '';
    }

    var meta = Object.assign({}, sanitized);
    delete meta.items;
    var manifestJson = JSON.stringify({
      __chunked: true,
      chunkCount: chunks.length,
      meta: meta,
    });
    if (getUtf8ByteLength(manifestJson) > SYNC_RESULTS_SNAPSHOT_CHUNK_BYTES) {
      return '';
    }

    var entries = {};
    entries[baseKey] = manifestJson;
    for (var c = 0; c < chunks.length; c++) {
      entries[baseKey + '_c_' + c] = chunks[c];
    }

    if (typeof userCache.putAll === 'function') {
      userCache.putAll(entries, SYNC_RESULTS_SNAPSHOT_TTL_SECONDS);
    } else {
      var entryKeys = Object.keys(entries);
      for (var k = 0; k < entryKeys.length; k++) {
        userCache.put(entryKeys[k], entries[entryKeys[k]], SYNC_RESULTS_SNAPSHOT_TTL_SECONDS);
      }
    }
    return token;
  } catch (_) {
    return '';
  }
}

function loadSyncResultsSnapshot(token) {
  if (!token || typeof token !== 'string') return null;
  try {
    if (
      typeof CacheService === 'undefined' ||
      !CacheService ||
      typeof CacheService.getUserCache !== 'function'
    ) {
      return null;
    }
    var userCache = CacheService.getUserCache();
    if (!userCache || typeof userCache.get !== 'function') return null;
    var baseKey = SYNC_RESULTS_SNAPSHOT_CACHE_KEY_PREFIX + token;
    var raw = userCache.get(baseKey);
    if (!raw || typeof raw !== 'string') return null;
    var parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;

    var currentEpoch = String(userCache.get(SYNC_RESULTS_CACHE_EPOCH_KEY) || '');

    if (parsed.__chunked === true) {
      var chunkCount = parseInt(String(parsed.chunkCount || '0'), 10);
      if (isNaN(chunkCount) || chunkCount <= 0 || chunkCount > SYNC_RESULTS_SNAPSHOT_MAX_CHUNKS) {
        return null;
      }
      var meta = parsed.meta && typeof parsed.meta === 'object' ? parsed.meta : null;
      if (!meta || String(meta.cacheEpoch || '') !== currentEpoch) {
        return null;
      }
      var chunkKeys = [];
      for (var c = 0; c < chunkCount; c++) {
        chunkKeys.push(baseKey + '_c_' + c);
      }
      var chunkMap =
        typeof userCache.getAll === 'function' ? userCache.getAll(chunkKeys) || {} : null;
      var combinedItems = [];
      for (var ci = 0; ci < chunkKeys.length; ci++) {
        var chunkRaw = chunkMap ? chunkMap[chunkKeys[ci]] : userCache.get(chunkKeys[ci]);
        if (!chunkRaw || typeof chunkRaw !== 'string') {
          return null;
        }
        var chunkArr = JSON.parse(chunkRaw);
        if (!Array.isArray(chunkArr)) {
          return null;
        }
        for (var j = 0; j < chunkArr.length; j++) {
          combinedItems.push(chunkArr[j]);
        }
      }
      return Object.assign({}, meta, {
        items: combinedItems,
        resultsToken: token,
      });
    }

    if (!Array.isArray(parsed.items)) return null;
    if (String(parsed.cacheEpoch || '') !== currentEpoch) return null;
    return Object.assign({}, parsed, { resultsToken: token });
  } catch (_) {
    return null;
  }
}

function saveSyncResultsCache(payload) {
  if (!payload || typeof payload !== 'object') return false;
  try {
    if (
      typeof CacheService === 'undefined' ||
      !CacheService ||
      typeof CacheService.getUserCache !== 'function'
    ) {
      return false;
    }
    var userCache = CacheService.getUserCache();
    if (!userCache || typeof userCache.put !== 'function') return false;
    var serialized = JSON.stringify(payload);
    // Keep safely below the 100 KB per-entry Apps Script CacheService limit
    if (getUtf8ByteLength(serialized) > 90000 && Array.isArray(payload.items)) {
      var trimmedPayload = Object.assign({}, payload, {
        items: payload.items.slice(0, 200),
      });
      serialized = JSON.stringify(trimmedPayload);
    }
    if (getUtf8ByteLength(serialized) <= 95000) {
      userCache.put(SYNC_RESULTS_CACHE_KEY, serialized, SYNC_RESULTS_CACHE_TTL_SECONDS);
      return true;
    }
  } catch (_) {}
  return false;
}

function readSyncResultsCache() {
  try {
    if (
      typeof CacheService === 'undefined' ||
      !CacheService ||
      typeof CacheService.getUserCache !== 'function'
    ) {
      return null;
    }
    var userCache = CacheService.getUserCache();
    if (!userCache || typeof userCache.get !== 'function') return null;
    var raw = userCache.get(SYNC_RESULTS_CACHE_KEY);
    if (!raw || typeof raw !== 'string') return null;
    var parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.items)) return null;
    return parsed;
  } catch (_) {
    return null;
  }
}

function getLocalIsoDateString(dateObj, timeZone) {
  var d = dateObj instanceof Date && !isNaN(dateObj.getTime()) ? dateObj : new Date();
  try {
    if (typeof Utilities !== 'undefined' && typeof Utilities.formatDate === 'function') {
      return Utilities.formatDate(d, timeZone || resolveUserTimeZone() || 'Etc/UTC', 'yyyy-MM-dd');
    }
  } catch (_) {}
  var y = d.getFullYear();
  var m = String(d.getMonth() + 1);
  var day = String(d.getDate());
  return y + '-' + (m.length < 2 ? '0' + m : m) + '-' + (day.length < 2 ? '0' + day : day);
}

function diffIsoDays(targetIso, todayIso) {
  var tm = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(targetIso || ''));
  var nm = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(todayIso || ''));
  if (!tm || !nm) return 1;
  var targetUtc = Date.UTC(parseInt(tm[1], 10), parseInt(tm[2], 10) - 1, parseInt(tm[3], 10));
  var todayUtc = Date.UTC(parseInt(nm[1], 10), parseInt(nm[2], 10) - 1, parseInt(nm[3], 10));
  return Math.round((targetUtc - todayUtc) / (24 * 60 * 60 * 1000));
}

function classifySyncItemBucket(item, todayIso, snoozedMap, nowMs) {
  var key = getGasSnoozeEventKey({
    calendarId: item && item.calendarId ? item.calendarId : 'primary',
    eventId: item && item.eventId ? item.eventId : '',
  });
  var snoozeRec =
    (snoozedMap && key && snoozedMap[key]) ||
    (snoozedMap && item && item.eventId && snoozedMap[String(item.eventId)]) ||
    null;
  var daysDelta = diffIsoDays(item && item.dateIso, todayIso);
  if (snoozeRec && isGasEventSnoozed(snoozeRec, nowMs)) {
    return {
      bucket: 'snoozed',
      daysDelta: daysDelta,
      snoozeRecord: snoozeRec,
    };
  }
  if (daysDelta < 0 && daysDelta >= -7) {
    return {
      bucket: 'overdue',
      daysDelta: daysDelta,
      snoozeRecord: null,
    };
  }
  if (daysDelta === 0) {
    return {
      bucket: 'today',
      daysDelta: 0,
      snoozeRecord: null,
    };
  }
  return {
    bucket: 'upcoming',
    daysDelta: daysDelta,
    snoozeRecord: null,
  };
}

function matchesSyncOccasionFilter(item, occasionFilter) {
  var occ = String(occasionFilter || 'all')
    .toLowerCase()
    .trim();
  if (!occ || occ === 'all') return true;
  var type = String((item && item.type) || '').toLowerCase();
  var cat = String((item && item.occasionCategory) || type).toLowerCase();
  if (occ === 'birthday') {
    return type === 'birthday' || cat === 'birthday';
  }
  if (occ === 'anniversary') {
    return type === 'anniversary' || cat === 'anniversary';
  }
  if (occ === 'milestone') {
    return (
      Boolean(item && item.isMilestone) ||
      type === 'milestone' ||
      cat === 'milestone' ||
      type === 'graduation' ||
      type === 'retirement' ||
      type === 'new_baby' ||
      type === 'wedding'
    );
  }
  if (occ === 'holiday') {
    return (
      cat === 'holiday' ||
      type === 'holiday' ||
      type === 'mothers_day' ||
      type === 'fathers_day' ||
      type === 'valentines' ||
      type === 'christmas' ||
      type === 'memorial_day' ||
      type === 'thanksgiving' ||
      type === 'new_year' ||
      type === 'sympathy'
    );
  }
  return type === occ || cat === occ;
}

function matchesSyncFilters(item, bucket, filters, profilesMap) {
  var f = filters && typeof filters === 'object' ? filters : {};
  var query = String(f.searchQuery || '')
    .trim()
    .toLowerCase();
  if (query) {
    var profile = null;
    if (profilesMap && typeof profilesMap === 'object' && !Array.isArray(profilesMap)) {
      var profKey = normalizeGasRecipientKey((item && (item.recipient || item.title)) || '');
      if (profKey && Object.prototype.hasOwnProperty.call(profilesMap, profKey)) {
        profile = sanitizeGasRecipientProfile(profilesMap[profKey]);
      }
    }
    var profileTags =
      profile && Array.isArray(profile.tags)
        ? profile.tags
            .map(function (t) {
              return String(t || '')
                .trim()
                .replace(/^#+/, '')
                .toLowerCase();
            })
            .filter(Boolean)
        : [];
    var haystackParts = [
      item && item.title ? String(item.title) : '',
      item && item.recipient ? String(item.recipient) : '',
      item && item.type ? String(item.type) : '',
      item && item.date ? String(item.date) : '',
    ];
    if (profile) {
      if (profile.relationship) haystackParts.push(String(profile.relationship));
      if (profile.notes) haystackParts.push(String(profile.notes));
      for (var ti = 0; ti < profileTags.length; ti++) {
        haystackParts.push(profileTags[ti]);
        haystackParts.push('#' + profileTags[ti]);
      }
    }
    var haystack = haystackParts.join(' ').toLowerCase();
    var tokens = query.split(/\s+/).filter(Boolean);
    var hashTokens = [];
    var textTokens = [];
    for (var qi = 0; qi < tokens.length; qi++) {
      if (tokens[qi].charAt(0) === '#' && tokens[qi].length > 1) {
        hashTokens.push(tokens[qi].replace(/^#+/, ''));
      } else {
        textTokens.push(tokens[qi]);
      }
    }
    for (var hi = 0; hi < hashTokens.length; hi++) {
      if (profileTags.indexOf(hashTokens[hi]) === -1) {
        return false;
      }
    }
    for (var wi = 0; wi < textTokens.length; wi++) {
      if (haystack.indexOf(textTokens[wi]) === -1) {
        return false;
      }
    }
  }

  var statusFilter = String(f.statusFilter || 'all')
    .toLowerCase()
    .trim();
  if (statusFilter === 'overdue' && bucket !== 'overdue') return false;
  if (statusFilter === 'today' && bucket !== 'today') return false;
  if (statusFilter === 'upcoming' && bucket !== 'upcoming') return false;
  if (statusFilter === 'snoozed' && bucket !== 'snoozed') return false;

  if (!matchesSyncOccasionFilter(item, f.occasionFilter)) {
    return false;
  }
  return true;
}

function buildSyncItemRowWidget(it, meta, filterState, core, options) {
  var opts = options && typeof options === 'object' ? options : {};
  var emoji =
    core && typeof core.getCelebrationEmoji === 'function'
      ? core.getCelebrationEmoji(it.type)
      : '🎂';
  var typeName = it.type.charAt(0).toUpperCase() + it.type.slice(1).replace(/_/g, ' ');
  var statusBadge =
    it.status === 'Enriched'
      ? '✨ Enriched'
      : it.status === 'Active'
        ? '✅ Active'
        : it.status === 'Ready'
          ? '🔍 Ready to Enrich'
          : it.status === 'ReadOnly'
            ? '🔒 Read-only calendar'
            : it.status === 'Failed'
              ? '⚠️ Failed'
              : '⏳ Pending';

  var labelParts = [];
  if (meta.bucket === 'overdue') {
    var daysLate = Math.abs(meta.daysDelta || 1);
    labelParts.push('📅 ' + escapeCardHtml(it.date));
    labelParts.push(escapeCardHtml(typeName));
    labelParts.push('Belated (' + daysLate + 'd)');
    labelParts.push(statusBadge);
  } else if (meta.bucket === 'today') {
    labelParts.push('Today');
    labelParts.push(escapeCardHtml(typeName));
    labelParts.push(statusBadge);
  } else if (meta.bucket === 'snoozed') {
    var wakeStr = formatGasSnoozeWakeLabel(
      meta.snoozeRecord && meta.snoozeRecord.wakeAt,
      opts.timeZone
    );
    labelParts.push('📅 ' + escapeCardHtml(it.date));
    labelParts.push(escapeCardHtml(typeName));
    labelParts.push('😴 Snoozed until ' + escapeCardHtml(wakeStr));
  } else {
    labelParts.push('📅 ' + escapeCardHtml(it.date));
    labelParts.push(escapeCardHtml(typeName));
    labelParts.push(statusBadge);
  }

  if (opts.reminderOverrides) {
    var normRecip = normalizeRecipientReminderKey(it.recipient);
    if (
      normRecip &&
      Array.isArray(opts.reminderOverrides[normRecip]) &&
      opts.reminderOverrides[normRecip].length > 0
    ) {
      labelParts.push('Custom ' + opts.reminderOverrides[normRecip].join('d, ') + 'd lead time');
    }
  }

  var rowWidget = CardService.newDecoratedText()
    .setText('<b>' + emoji + ' ' + escapeCardHtml(it.title) + '</b>')
    .setBottomLabel(labelParts.join(' • '))
    .setWrapText(true)
    .setOnClickAction(
      CardService.newAction()
        .setFunctionName('onOpenCelebrationFromSync')
        .setParameters({
          calendarId: String(it.calendarId || 'primary'),
          eventId: String(it.eventId || ''),
        })
    );

  if (typeof rowWidget.setButton === 'function') {
    var inlineParams = {
      calendarId: String(it.calendarId || 'primary'),
      eventId: String(it.eventId || ''),
      recipientName: String(it.recipient || 'Friend'),
      eventDate: String(it.dateIso || it.date || ''),
      sourceView: 'sync',
      syncSearchQuery: String((filterState && filterState.searchQuery) || ''),
      syncStatusFilter: String((filterState && filterState.statusFilter) || 'all'),
      syncOccasionFilter: String((filterState && filterState.occasionFilter) || 'all'),
      celebrationRelationshipFilter: String(
        (filterState && filterState.relationshipFilter) || 'all'
      ),
      celebrationTagFilter: String((filterState && filterState.tagFilter) || 'all'),
      pageOffset: String((filterState && filterState.pageOffset) || 0),
    };
    if (meta.bucket === 'snoozed') {
      rowWidget.setButton(
        CardService.newTextButton()
          .setText('Unsnooze')
          .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('onUnsnoozeCelebration')
              .setParameters(inlineParams)
          )
      );
    } else {
      rowWidget.setButton(
        CardService.newTextButton()
          .setText('Snooze')
          .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('onSnoozeCelebration')
              .setParameters(Object.assign({}, inlineParams, { preset: 'tomorrow' }))
          )
      );
    }
  }

  return rowWidget;
}

function buildSyncResultsCard(syncState, filterState, options) {
  var opts = options && typeof options === 'object' ? options : {};
  var core = opts.core || _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  var userProps =
    opts.userProps && typeof opts.userProps === 'object'
      ? opts.userProps
      : readUserPropertiesBulk();
  var nowMs = typeof opts.nowMs === 'number' && isFinite(opts.nowMs) ? opts.nowMs : Date.now();
  var timeZone = syncState.defaultTimeZone || resolveUserTimeZone() || 'Etc/UTC';
  var todayIso = getLocalIsoDateString(new Date(nowMs), timeZone);
  var snoozedMap = getGasSnoozedEvents({ userProps: userProps, nowMs: nowMs });
  var reminderOverrides = getUserRecipientReminderOverrides(userProps);

  var fState = filterState && typeof filterState === 'object' ? filterState : {};
  var searchQuery = String(fState.searchQuery || '').trim();
  var statusFilter =
    String(fState.statusFilter || 'all')
      .toLowerCase()
      .trim() || 'all';
  var occasionFilter =
    String(fState.occasionFilter || 'all')
      .toLowerCase()
      .trim() || 'all';
  var rawRelFilter = String(fState.relationshipFilter || 'all')
    .trim()
    .toLowerCase();
  var relationshipFilter =
    GAS_PROFILE_RELATIONSHIPS.indexOf(rawRelFilter) !== -1 ? rawRelFilter : 'all';
  var rawTagFilter = String(fState.tagFilter || '')
    .trim()
    .replace(/^#+/, '')
    .toLowerCase();
  var tagFilter = rawTagFilter && rawTagFilter !== 'all' ? rawTagFilter : '';
  var pageOffset = parseInt(String(fState.pageOffset || '0'), 10);
  if (isNaN(pageOffset) || pageOffset < 0) pageOffset = 0;
  var isPagination = Boolean(fState.isPagination);
  var syncProfilesMap = getGasRecipientProfilesMap(userProps);
  var availableProfileTags = collectGasAvailableProfileTags(syncProfilesMap);

  var windowDays = syncState.windowDays || 365;
  var autoEnrichEnabled = Boolean(syncState.autoEnrichEnabled);
  var pendingCount = syncState.pendingCount || 0;
  var newlyEnrichedCount = syncState.newlyEnrichedCount || 0;
  var alreadyActiveCount = syncState.alreadyActiveCount || 0;
  var totalActiveCount = alreadyActiveCount + newlyEnrichedCount;
  var readOnlyCount = syncState.readOnlyCount || 0;
  var failedCount = syncState.failedCount || 0;
  var scannedCount = syncState.scannedCount || 0;
  var calendarCount = syncState.calendarCount || 1;
  var weeklyAutoSyncEnabled = Boolean(syncState.weeklyAutoSyncEnabled);
  var buttonCursorCalIndex = syncState.buttonCursorCalIndex || 0;
  var buttonCursorEventOffset = syncState.buttonCursorEventOffset || 0;
  var resultsToken = String(
    (opts && opts.resultsToken) || (syncState && syncState.resultsToken) || ''
  );
  var allItems = Array.isArray(syncState.items) ? syncState.items : [];

  var card = CardService.newCardBuilder().setHeader(
    buildCardHeader(
      'Yearly 🌸',
      !autoEnrichEnabled
        ? 'Read-Only Scan Complete'
        : pendingCount > 0
          ? 'Calendar Sync Summary'
          : 'Calendar Sync Complete'
    )
  );

  var section = CardService.newCardSection().setHeader(
    (!autoEnrichEnabled ? 'Scan Results' : 'Sync Results') + ' (Next ' + windowDays + ' Days)'
  );

  var summaryParts = !autoEnrichEnabled
    ? [
        'Found: ' + allItems.length,
        'Already enriched: ' + alreadyActiveCount,
        'Read-only scan (0 edits)',
      ]
    : isPagination
      ? ['Active: ' + totalActiveCount, 'Found: ' + allItems.length]
      : ['Newly enriched: ' + newlyEnrichedCount, 'Already active: ' + alreadyActiveCount];
  if (pendingCount > 0) {
    summaryParts.push('Pending: ' + pendingCount);
  }
  if (readOnlyCount > 0) {
    summaryParts.push('Read-only: ' + readOnlyCount);
  }
  if (failedCount > 0) {
    summaryParts.push('Failed: ' + failedCount);
  }

  var calendarCountLabel = calendarCount === 1 ? '1 calendar' : calendarCount + ' calendars';
  section.addWidget(
    CardService.newDecoratedText()
      .setText(
        !autoEnrichEnabled
          ? '<b>' + allItems.length + ' Celebrations Found (Read-Only)</b>'
          : isPagination
            ? '<b>' + totalActiveCount + ' Active Celebrations</b>'
            : '<b>' + newlyEnrichedCount + ' Celebrations Enriched</b>'
      )
      .setBottomLabel(
        summaryParts.join(' • ') +
          ' (scanned ' +
          scannedCount +
          ' events across ' +
          calendarCountLabel +
          ' for the next ' +
          windowDays +
          ' days).' +
          (!autoEnrichEnabled
            ? ' Open any celebration to click Enrich Event, or enable Auto-Enrich During Sync in Settings.'
            : '')
      )
      .setWrapText(true)
  );

  if (pendingCount > 0) {
    section.addWidget(
      CardService.newDecoratedText()
        .setTopLabel('Remaining Celebrations')
        .setText(pendingCount + ' pending due to sync limits')
        .setBottomLabel(
          'Manual sync enriches up to ' +
            MANUAL_SYNC_MAX_ENRICH +
            ' celebrations within the 3.5s limit. Click Sync Next Batch to continue.'
        )
        .setWrapText(true)
    );
  }

  var navBtnSet = CardService.newButtonSet();
  if (pendingCount > 0) {
    navBtnSet.addButton(
      CardService.newTextButton()
        .setText('Sync Next Batch (' + pendingCount + ' left)')
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setOnClickAction(
          CardService.newAction()
            .setFunctionName('onSyncAllCelebrations')
            .setParameters({
              isContinuation: 'true',
              syncWindowDays: String(windowDays),
              cursorCalendarIndex: String(buttonCursorCalIndex),
              cursorEventOffset: String(buttonCursorEventOffset),
            })
        )
    );
  }
  navBtnSet.addButton(
    CardService.newTextButton()
      .setText('Back to Home')
      .setOnClickAction(CardService.newAction().setFunctionName('onBackToHome'))
  );
  navBtnSet.addButton(
    CardService.newTextButton()
      .setText('Data & Backup (JSON)')
      .setTextButtonStyle(CardService.TextButtonStyle.BORDERLESS)
      .setOnClickAction(CardService.newAction().setFunctionName('onOpenDataBackupCard'))
  );
  section.addWidget(navBtnSet);

  section.addWidget(
    CardService.newDecoratedText()
      .setTopLabel('Automatic Background Sync')
      .setText(weeklyAutoSyncEnabled ? '🟢 Active (Opt-in)' : '⚪ Off (Manual sync only)')
      .setBottomLabel(
        weeklyAutoSyncEnabled
          ? 'Yearly refreshes your opted-in reminders weekly on Mondays at 2:00 AM.'
          : 'Weekly background sync is off. Enable it in Reminder & Sync Settings if you want automatic weekly updates.'
      )
      .setWrapText(true)
  );

  // Search & Filter Toolbar (operates on cached scan payload without re-scanning Google Calendar)
  var searchInput = CardService.newTextInput()
    .setFieldName('syncSearchQuery')
    .setTitle('Search celebrations or names')
    .setValue(searchQuery);
  if (typeof searchInput.setHint === 'function') {
    searchInput.setHint('e.g. Sarah, Birthday...');
  }
  section.addWidget(searchInput);

  if (typeof CardService.newSelectionInput === 'function') {
    var dropdownType =
      CardService.SelectionInputType &&
      (CardService.SelectionInputType.DROPDOWN || CardService.SelectionInputType.RADIO_BUTTON);
    var statusDropdown = CardService.newSelectionInput().setFieldName('syncStatusFilter');
    if (dropdownType && typeof statusDropdown.setType === 'function') {
      statusDropdown.setType(dropdownType);
    }
    if (typeof statusDropdown.setTitle === 'function') {
      statusDropdown.setTitle('Status');
    }
    statusDropdown.addItem('All', 'all', statusFilter === 'all');
    statusDropdown.addItem('Overdue', 'overdue', statusFilter === 'overdue');
    statusDropdown.addItem('Today', 'today', statusFilter === 'today');
    statusDropdown.addItem('Upcoming', 'upcoming', statusFilter === 'upcoming');
    statusDropdown.addItem('Snoozed', 'snoozed', statusFilter === 'snoozed');
    section.addWidget(statusDropdown);

    var occasionDropdown = CardService.newSelectionInput().setFieldName('syncOccasionFilter');
    if (dropdownType && typeof occasionDropdown.setType === 'function') {
      occasionDropdown.setType(dropdownType);
    }
    if (typeof occasionDropdown.setTitle === 'function') {
      occasionDropdown.setTitle('Occasion');
    }
    occasionDropdown.addItem('All', 'all', occasionFilter === 'all');
    occasionDropdown.addItem('Birthday', 'birthday', occasionFilter === 'birthday');
    occasionDropdown.addItem('Anniversary', 'anniversary', occasionFilter === 'anniversary');
    occasionDropdown.addItem('Milestone', 'milestone', occasionFilter === 'milestone');
    occasionDropdown.addItem('Holiday', 'holiday', occasionFilter === 'holiday');
    section.addWidget(occasionDropdown);

    var relDropdown = CardService.newSelectionInput().setFieldName('celebrationRelationshipFilter');
    if (dropdownType && typeof relDropdown.setType === 'function') {
      relDropdown.setType(dropdownType);
    }
    if (typeof relDropdown.setTitle === 'function') {
      relDropdown.setTitle('Relationship');
    }
    relDropdown.addItem('All Relationships', 'all', relationshipFilter === 'all');
    relDropdown.addItem('Friend', 'friend', relationshipFilter === 'friend');
    relDropdown.addItem('Family', 'family', relationshipFilter === 'family');
    relDropdown.addItem('Partner', 'partner', relationshipFilter === 'partner');
    relDropdown.addItem('Colleague', 'colleague', relationshipFilter === 'colleague');
    relDropdown.addItem('Client', 'client', relationshipFilter === 'client');
    section.addWidget(relDropdown);

    if (availableProfileTags.length > 0 || tagFilter) {
      var tagDropdown = CardService.newSelectionInput().setFieldName('celebrationTagFilter');
      if (dropdownType && typeof tagDropdown.setType === 'function') {
        tagDropdown.setType(dropdownType);
      }
      if (typeof tagDropdown.setTitle === 'function') {
        tagDropdown.setTitle('Interest Tag');
      }
      tagDropdown.addItem('All Tags', 'all', !tagFilter);
      var renderedTags = availableProfileTags.slice();
      if (tagFilter && renderedTags.indexOf(tagFilter) === -1) {
        renderedTags.push(tagFilter);
        renderedTags.sort();
      }
      for (var ti = 0; ti < renderedTags.length; ti++) {
        var tagOption = renderedTags[ti];
        tagDropdown.addItem('#' + tagOption, tagOption, tagFilter === tagOption);
      }
      section.addWidget(tagDropdown);
    }
  }

  var filterBtnSet = CardService.newButtonSet()
    .addButton(
      CardService.newTextButton()
        .setText('Apply Filters')
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setOnClickAction(
          CardService.newAction()
            .setFunctionName('onFilterSyncResults')
            .setParameters({
              syncWindowDays: String(windowDays),
              pageOffset: '0',
            })
        )
    )
    .addButton(
      CardService.newTextButton()
        .setText('Reset')
        .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
        .setOnClickAction(
          CardService.newAction()
            .setFunctionName('onResetSyncFilters')
            .setParameters({
              syncWindowDays: String(windowDays),
            })
        )
    );
  section.addWidget(filterBtnSet);

  card.addSection(section);

  // Bucket all cached items into Overdue, Today, Upcoming, Snoozed
  var profileFilteredItems = filterGasCelebrationDetails(allItems, syncProfilesMap, {
    relationshipFilter: relationshipFilter,
    tagFilter: tagFilter,
  });
  var overdueItems = [];
  var todayItems = [];
  var upcomingItems = [];
  var snoozedItems = [];
  var queryAndOccasionFilter = {
    searchQuery: searchQuery,
    statusFilter: 'all',
    occasionFilter: occasionFilter,
  };

  for (var i = 0; i < profileFilteredItems.length; i++) {
    var item = profileFilteredItems[i];
    var bucketMeta = classifySyncItemBucket(item, todayIso, snoozedMap, nowMs);
    if (!matchesSyncFilters(item, bucketMeta.bucket, queryAndOccasionFilter, syncProfilesMap)) {
      continue;
    }
    var wrapped = { item: item, meta: bucketMeta };
    if (bucketMeta.bucket === 'overdue') {
      overdueItems.push(wrapped);
    } else if (bucketMeta.bucket === 'today') {
      todayItems.push(wrapped);
    } else if (bucketMeta.bucket === 'snoozed') {
      snoozedItems.push(wrapped);
    } else {
      upcomingItems.push(wrapped);
    }
  }

  var rowOpts = { timeZone: timeZone, reminderOverrides: reminderOverrides };
  var currentFilterSnapshot = {
    searchQuery: searchQuery,
    statusFilter: statusFilter,
    occasionFilter: occasionFilter,
    relationshipFilter: relationshipFilter,
    tagFilter: tagFilter,
    pageOffset: pageOffset,
  };

  // 1. Pinned Overdue (Past 7 Days) section first when overdue items exist
  if ((statusFilter === 'all' || statusFilter === 'overdue') && overdueItems.length > 0) {
    var overdueSection = CardService.newCardSection().setHeader(
      '⚠️ Overdue (Past 7 Days) (' + overdueItems.length + ')'
    );
    var overdueSlice = overdueItems.slice(0, MANUAL_SYNC_PAGE_SIZE);
    for (var oi = 0; oi < overdueSlice.length; oi++) {
      overdueSection.addWidget(
        buildSyncItemRowWidget(
          overdueSlice[oi].item,
          overdueSlice[oi].meta,
          currentFilterSnapshot,
          core,
          rowOpts
        )
      );
    }
    card.addSection(overdueSection);
  }

  // 2. Primary list section (Today & Upcoming in 'all' mode, or single selected bucket)
  var primaryItems = [];
  var primaryHeaderBase = '📋 Celebrations Found';
  if (statusFilter === 'today') {
    primaryItems = todayItems;
    primaryHeaderBase = '🎉 Today';
  } else if (statusFilter === 'upcoming') {
    primaryItems = upcomingItems;
    primaryHeaderBase = '📅 Upcoming';
  } else if (statusFilter === 'snoozed') {
    primaryItems = snoozedItems;
    primaryHeaderBase = '😴 Snoozed';
  } else if (statusFilter === 'overdue') {
    primaryItems = [];
  } else {
    // 'all': Today items pinned above Upcoming items
    primaryItems = todayItems.concat(upcomingItems);
  }

  if (primaryItems.length > 0) {
    var totalItems = primaryItems.length;
    var totalPages = Math.max(1, Math.ceil(totalItems / MANUAL_SYNC_PAGE_SIZE));
    var maxValidOffset = (totalPages - 1) * MANUAL_SYNC_PAGE_SIZE;
    if (pageOffset > maxValidOffset) {
      pageOffset = maxValidOffset;
    }
    var pageItems = primaryItems.slice(pageOffset, pageOffset + MANUAL_SYNC_PAGE_SIZE);
    var rangeStart = pageOffset + 1;
    var rangeEnd = pageOffset + pageItems.length;
    var currentPage = Math.floor(pageOffset / MANUAL_SYNC_PAGE_SIZE) + 1;

    var listSection = CardService.newCardSection().setHeader(
      primaryHeaderBase + ' (' + rangeStart + '–' + rangeEnd + ' of ' + totalItems + ')'
    );

    for (var j = 0; j < pageItems.length; j++) {
      listSection.addWidget(
        buildSyncItemRowWidget(
          pageItems[j].item,
          pageItems[j].meta,
          Object.assign({}, currentFilterSnapshot, { pageOffset: pageOffset }),
          core,
          rowOpts
        )
      );
    }

    if (totalPages > 1) {
      listSection.addWidget(
        CardService.newTextParagraph().setText('Page ' + currentPage + ' of ' + totalPages)
      );
      var pageBtnSet = CardService.newButtonSet();
      if (pageOffset > 0) {
        var prevParams = {
          isContinuation: 'true',
          isPagination: 'true',
          syncWindowDays: String(windowDays),
          pageOffset: String(Math.max(0, pageOffset - MANUAL_SYNC_PAGE_SIZE)),
          syncSearchQuery: searchQuery,
          syncStatusFilter: statusFilter,
          syncOccasionFilter: occasionFilter,
          celebrationRelationshipFilter: relationshipFilter,
          celebrationTagFilter: tagFilter || 'all',
        };
        if (resultsToken) {
          prevParams.resultsToken = resultsToken;
        }
        pageBtnSet.addButton(
          CardService.newTextButton()
            .setText('Previous')
            .setOnClickAction(
              CardService.newAction()
                .setFunctionName('onSyncAllCelebrations')
                .setParameters(prevParams)
            )
        );
      }
      if (pageOffset + MANUAL_SYNC_PAGE_SIZE < totalItems) {
        var nextParams = {
          isContinuation: 'true',
          isPagination: 'true',
          syncWindowDays: String(windowDays),
          pageOffset: String(pageOffset + MANUAL_SYNC_PAGE_SIZE),
          syncSearchQuery: searchQuery,
          syncStatusFilter: statusFilter,
          syncOccasionFilter: occasionFilter,
          celebrationRelationshipFilter: relationshipFilter,
          celebrationTagFilter: tagFilter || 'all',
        };
        if (resultsToken) {
          nextParams.resultsToken = resultsToken;
        }
        pageBtnSet.addButton(
          CardService.newTextButton()
            .setText('Next')
            .setOnClickAction(
              CardService.newAction()
                .setFunctionName('onSyncAllCelebrations')
                .setParameters(nextParams)
            )
        );
      }
      listSection.addWidget(pageBtnSet);
    }

    card.addSection(listSection);
  } else if (
    (statusFilter === 'overdue' && overdueItems.length === 0) ||
    statusFilter === 'today' ||
    statusFilter === 'upcoming' ||
    statusFilter === 'snoozed' ||
    ((searchQuery || occasionFilter !== 'all' || relationshipFilter !== 'all' || tagFilter) &&
      overdueItems.length === 0)
  ) {
    var emptyFilterSec = CardService.newCardSection().setHeader('No Matching Celebrations');
    emptyFilterSec.addWidget(
      CardService.newTextParagraph().setText(
        'No celebrations match your current filter. Click Reset to view all synced celebrations.'
      )
    );
    card.addSection(emptyFilterSec);
  }

  // 3. Collapsible Snoozed footer section (when not already filtered to 'snoozed')
  if (statusFilter !== 'snoozed' && snoozedItems.length > 0) {
    var snoozedFooterSec = CardService.newCardSection().setHeader(
      '😴 Snoozed (' + snoozedItems.length + ')'
    );
    var snoozedSlice = snoozedItems.slice(0, 10);
    for (var si = 0; si < snoozedSlice.length; si++) {
      snoozedFooterSec.addWidget(
        buildSyncItemRowWidget(
          snoozedSlice[si].item,
          snoozedSlice[si].meta,
          currentFilterSnapshot,
          core,
          rowOpts
        )
      );
    }
    configureCollapsibleSection(snoozedFooterSec, 0);
    card.addSection(snoozedFooterSec);
  }

  return card.build();
}

function buildSyncResultsCardResponse(snapshot, pageOffset, options) {
  var opts = options && typeof options === 'object' ? options : {};
  var parsedOffset = parseInt(String(pageOffset !== undefined ? pageOffset : '0'), 10);
  var safePageOffset = isNaN(parsedOffset) || parsedOffset < 0 ? 0 : parsedOffset;
  var filterState = Object.assign({}, opts.filterState || {}, {
    pageOffset: safePageOffset,
    isPagination: Boolean(opts.isPagination),
  });
  var builtCard = buildSyncResultsCard(snapshot, filterState, {
    core: opts.core,
    userProps: opts.userProps,
    nowMs: opts.nowMs,
    resultsToken: opts.resultsToken || (snapshot && snapshot.resultsToken) || '',
  });
  var nav = CardService.newNavigation();
  if (opts.isContinuation || opts.isPagination) {
    nav.updateCard(builtCard);
  } else if (typeof nav.pushCard === 'function') {
    nav.pushCard(builtCard);
  } else {
    nav.updateCard(builtCard);
  }
  var actionRespBuilder = CardService.newActionResponseBuilder().setNavigation(nav);
  if (opts.notificationText) {
    actionRespBuilder.setNotification(
      CardService.newNotification().setText(String(opts.notificationText))
    );
  }
  return actionRespBuilder.build();
}

/**
 * CardService action callback to filter cached Sync Results without repeating Calendar API calls.
 */
function onFilterSyncResults(e) {
  var params =
    (e && ((e.commonEventObject && e.commonEventObject.parameters) || e.parameters)) || {};
  var cached = readSyncResultsCache();
  if (!cached) {
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText(
          'Cached scan results expired. Click Scan Calendar to refresh.'
        )
      )
      .build();
  }

  var searchQuery =
    extractCardFormStringInput(e, 'syncSearchQuery') || String(params.syncSearchQuery || '');
  var statusFilter =
    extractCardFormStringInput(e, 'syncStatusFilter') || String(params.syncStatusFilter || 'all');
  var occasionFilter =
    extractCardFormStringInput(e, 'syncOccasionFilter') ||
    String(params.syncOccasionFilter || 'all');
  var relationshipFilter =
    extractCardFormStringInput(e, 'celebrationRelationshipFilter') ||
    String(params.celebrationRelationshipFilter || 'all');
  var tagFilter =
    extractCardFormStringInput(e, 'celebrationTagFilter') ||
    String(params.celebrationTagFilter || '');
  var pageOffset = parseInt(String(params.pageOffset || '0'), 10) || 0;

  var builtCard = buildSyncResultsCard(cached, {
    searchQuery: searchQuery,
    statusFilter: statusFilter,
    occasionFilter: occasionFilter,
    relationshipFilter: relationshipFilter,
    tagFilter: tagFilter,
    pageOffset: pageOffset,
  });

  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(builtCard))
    .build();
}

/**
 * CardService action callback to reset Sync Results filters from cache.
 */
function onResetSyncFilters() {
  var cached = readSyncResultsCache();
  if (!cached) {
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText(
          'Cached scan results expired. Click Scan Calendar to refresh.'
        )
      )
      .build();
  }

  var builtCard = buildSyncResultsCard(cached, {
    searchQuery: '',
    statusFilter: 'all',
    occasionFilter: 'all',
    relationshipFilter: 'all',
    tagFilter: '',
    pageOffset: 0,
  });

  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(builtCard))
    .build();
}

/**
 * CardService action callback to scan and enrich upcoming celebration events in the user's calendar.
 * Supports paginated continuation via Sync Next Batch, persisted cursors, 25-item list pagination,
 * UserCache-backed search/status/occasion filtering, overdue bucketing, and snooze controls.
 *
 * @param {Object} e CardService event
 * @return {CardService.ActionResponse}
 */
/**
 * Collects sorted unique normalized interest tags across all saved recipient profiles.
 *
 * @param {Object} profilesMap
 * @return {string[]}
 */
function collectGasAvailableProfileTags(profilesMap) {
  var seen = {};
  var tags = [];
  if (!profilesMap || typeof profilesMap !== 'object' || Array.isArray(profilesMap)) {
    return tags;
  }
  var keys = Object.keys(profilesMap);
  for (var i = 0; i < keys.length; i++) {
    var profile = sanitizeGasRecipientProfile(profilesMap[keys[i]]);
    if (!profile || !Array.isArray(profile.tags)) continue;
    for (var j = 0; j < profile.tags.length; j++) {
      var normalized = String(profile.tags[j] || '')
        .trim()
        .replace(/^#+/, '')
        .toLowerCase();
      if (normalized && !seen[normalized]) {
        seen[normalized] = true;
        tags.push(normalized);
      }
    }
  }
  tags.sort();
  return tags;
}

/**
 * Filters GAS celebration detail records by saved recipient profile relationship and/or interest tag.
 *
 * @param {Array<Object>} details
 * @param {Object} profilesMap
 * @param {{ relationshipFilter?: string, tagFilter?: string }} [options]
 * @return {Array<Object>}
 */
function filterGasCelebrationDetails(details, profilesMap, options) {
  var source = Array.isArray(details) ? details : [];
  var opts = options && typeof options === 'object' ? options : {};
  var rawRel = String(opts.relationshipFilter || 'all')
    .trim()
    .toLowerCase();
  var relationshipFilter = GAS_PROFILE_RELATIONSHIPS.indexOf(rawRel) !== -1 ? rawRel : 'all';
  var rawTag = String(opts.tagFilter || '')
    .trim()
    .replace(/^#+/, '')
    .toLowerCase();
  var tagFilter = rawTag && rawTag !== 'all' ? rawTag : '';

  if (relationshipFilter === 'all' && !tagFilter) {
    return source.slice();
  }

  var map =
    profilesMap && typeof profilesMap === 'object' && !Array.isArray(profilesMap)
      ? profilesMap
      : {};

  return source.filter(function (entry) {
    if (!entry) return false;
    var key = normalizeGasRecipientKey(entry.recipient || entry.title || '');
    if (!key || !Object.prototype.hasOwnProperty.call(map, key)) {
      return false;
    }
    var profile = sanitizeGasRecipientProfile(map[key]);
    if (!profile) return false;
    if (relationshipFilter !== 'all' && profile.relationship !== relationshipFilter) {
      return false;
    }
    if (tagFilter) {
      var tags = Array.isArray(profile.tags) ? profile.tags : [];
      var matched = false;
      for (var i = 0; i < tags.length; i++) {
        var normTag = String(tags[i] || '')
          .trim()
          .replace(/^#+/, '')
          .toLowerCase();
        if (normTag === tagFilter) {
          matched = true;
          break;
        }
      }
      if (!matched) return false;
    }
    return true;
  });
}

function onSyncAllCelebrations(e) {
  logAddOnInfo('[Auto-Gifter] === onSyncAllCelebrations initiated ===');
  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  if (!core) {
    logAddOnInfo('[Auto-Gifter] Core engine missing in onSyncAllCelebrations.');
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('Core engine not loaded.'))
      .build();
  }

  if (typeof Calendar === 'undefined' || !Calendar.Events) {
    logAddOnInfo('[Auto-Gifter] Calendar Advanced Service not available.');
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('Calendar service unavailable.'))
      .build();
  }

  var paramsEarly =
    (e && ((e.commonEventObject && e.commonEventObject.parameters) || e.parameters)) || {};
  if (String(paramsEarly.isPagination) === 'true') {
    var reqToken = paramsEarly.resultsToken ? String(paramsEarly.resultsToken) : '';
    var cachedForPage = reqToken ? loadSyncResultsSnapshot(reqToken) : readSyncResultsCache();
    var rawReqWindow = parseInt(String(paramsEarly.syncWindowDays || ''), 10);
    var hasExplicitReqWindow = rawReqWindow === 30 || rawReqWindow === 90 || rawReqWindow === 365;
    if (
      cachedForPage &&
      (!hasExplicitReqWindow ||
        !cachedForPage.windowDays ||
        cachedForPage.windowDays === rawReqWindow)
    ) {
      var cachedPageOffset = parseInt(String(paramsEarly.pageOffset || '0'), 10);
      if (isNaN(cachedPageOffset) || cachedPageOffset < 0) cachedPageOffset = 0;
      var clearEarlyFilters = String(paramsEarly.clearCelebrationFilters) === 'true';
      return buildSyncResultsCardResponse(cachedForPage, cachedPageOffset, {
        core: core,
        isPagination: true,
        isContinuation: true,
        resultsToken: reqToken || cachedForPage.resultsToken || '',
        filterState: {
          searchQuery: clearEarlyFilters ? '' : String(paramsEarly.syncSearchQuery || ''),
          statusFilter: clearEarlyFilters ? 'all' : String(paramsEarly.syncStatusFilter || 'all'),
          occasionFilter: clearEarlyFilters
            ? 'all'
            : String(paramsEarly.syncOccasionFilter || 'all'),
          relationshipFilter: clearEarlyFilters
            ? 'all'
            : extractCardFormStringInput(e, 'celebrationRelationshipFilter') ||
              String(paramsEarly.celebrationRelationshipFilter || 'all'),
          tagFilter: clearEarlyFilters
            ? ''
            : extractCardFormStringInput(e, 'celebrationTagFilter') ||
              String(paramsEarly.celebrationTagFilter || ''),
        },
      });
    }
  }

  var syncLease = acquireSyncLease('manual', { waitMs: 1000 });
  if (syncLease === false) {
    logAddOnInfo('[Auto-Gifter] onSyncAllCelebrations skipped: another sync holds the sync lease.');
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText(
          'A calendar sync is already in progress. Please try again in a moment.'
        )
      )
      .build();
  }

  try {
    var syncScriptProps = readScriptPropertiesBulk();
    hydratePartnerCredentialsFromScriptProperties(core, syncScriptProps);
    var params =
      (e && ((e.commonEventObject && e.commonEventObject.parameters) || e.parameters)) || {};
    var windowDays = parseSyncWindowDays(e);
    var isContinuation = String(params.isContinuation) === 'true';
    var isPagination = String(params.isPagination) === 'true';
    var rawPageOffset =
      params.pageOffset !== undefined ? parseInt(String(params.pageOffset), 10) : 0;
    var pageOffset = isNaN(rawPageOffset) || rawPageOffset < 0 ? 0 : rawPageOffset;

    var syncUserProps = readUserPropertiesBulk();
    // Retrieve primary and relevant celebration / observance calendars
    var cals = getCalendarsToScan(syncUserProps);
    if (!Array.isArray(cals)) {
      cals = [];
    }
    var currentCalIds = [];
    for (var ci = 0; ci < cals.length; ci++) {
      currentCalIds.push(
        cals[ci] && cals[ci].primary ? 'primary' : (cals[ci] && cals[ci].id) || 'primary'
      );
    }
    var defaultTimeZone = extractPrimaryTimeZone(cals) || resolveUserTimeZone();
    var syncIgnoredEvents = syncUserProps
      ? parseIgnoredEventsFromMap(syncUserProps)
      : getIgnoredEvents();

    var startCalIndex = 0;
    var startEventOffset = 0;
    var carriedActiveCount = 0;
    var cursorResetNotice = '';
    var savedCursor = readSavedSyncCursor();

    if (!isContinuation && !isPagination) {
      clearSavedSyncCursor();
      savedCursor = null;
    } else if (isContinuation && !isPagination) {
      var hasParamCal = params.cursorCalendarIndex !== undefined;
      var hasParamOff = params.cursorEventOffset !== undefined;
      var parsedCal = hasParamCal
        ? parseInt(String(params.cursorCalendarIndex), 10)
        : savedCursor && typeof savedCursor.cursorCalendarIndex === 'number'
          ? savedCursor.cursorCalendarIndex
          : 0;
      var parsedOff = hasParamOff
        ? parseInt(String(params.cursorEventOffset), 10)
        : savedCursor && typeof savedCursor.cursorEventOffset === 'number'
          ? savedCursor.cursorEventOffset
          : 0;

      if (isNaN(parsedCal)) parsedCal = 0;
      if (isNaN(parsedOff) || parsedOff < 0) parsedOff = 0;

      var cursorInvalidated = false;
      if (parsedCal < 0 || (cals.length > 0 && parsedCal >= cals.length)) {
        cursorInvalidated = true;
      } else if (
        savedCursor &&
        Array.isArray(savedCursor.calendarIds) &&
        (hasParamCal || savedCursor.cursorCalendarIndex > 0 || savedCursor.cursorEventOffset > 0)
      ) {
        if (
          savedCursor.calendarIds.length !== currentCalIds.length ||
          savedCursor.calendarIds[parsedCal] !== currentCalIds[parsedCal]
        ) {
          cursorInvalidated = true;
        }
      }

      if (cursorInvalidated) {
        startCalIndex = 0;
        startEventOffset = 0;
        carriedActiveCount = 0;
        clearSavedSyncCursor();
        savedCursor = null;
        cursorResetNotice =
          'Your calendar list changed since the last batch, so sync restarted from the beginning.';
      } else {
        startCalIndex = parsedCal;
        startEventOffset = parsedOff;
        if (
          savedCursor &&
          typeof savedCursor.carriedActiveCount === 'number' &&
          savedCursor.carriedActiveCount > 0 &&
          (startCalIndex > 0 || startEventOffset > 0)
        ) {
          carriedActiveCount = savedCursor.carriedActiveCount;
        }
      }
    }

    var scanResult = scanCelebrationsInWindow(core, {
      calendars: cals,
      windowDays: windowDays,
      defaultTimeZone: defaultTimeZone,
      ignoredEvents: syncIgnoredEvents,
      includeDateMeta: true,
      startCalendarIndex: startCalIndex,
      startEventOffset: startEventOffset,
      onFetchError: function (_cal, err, calIndex) {
        if (isAuthorizationError(err)) {
          throw err;
        }
        logAddOnWarn(
          'AddOn:onSyncAllCelebrations',
          '[Auto-Gifter] Error fetching events from calendar #' + calIndex + ': ' + err,
          { calendarIndex: calIndex },
          err
        );
      },
    });
    var startDate = scanResult.startDate;
    var future = scanResult.future;
    var scannedCount = scanResult.scannedCount;
    var matchedItems = scanResult.matchedItems;
    var primaryEventsByDate = scanResult.primaryEventsByDate;
    var primaryIndexBuilt = scanResult.primaryIndexBuilt;

    // Sort upcoming celebrations so the soonest ones are enriched first
    matchedItems.sort(function (a, b) {
      var ta = a.startTime
        ? typeof a.startTime.getTime === 'function'
          ? a.startTime.getTime()
          : 0
        : 0;
      var tb = b.startTime
        ? typeof b.startTime.getTime === 'function'
          ? b.startTime.getTime()
          : 0
        : 0;
      return ta - tb;
    });

    // Start the enrichment time budget after cursor resumption and calendar scanning
    // so each continuation click advances progress instead of looping at zero enrichments.
    var enrichStartTime = Date.now();
    var newlyEnrichedCount = 0;
    var alreadyActiveCount = carriedActiveCount;
    var pendingCount = 0;
    var readOnlyCount = 0;
    var failedCount = 0;
    var enrichedDetails = [];
    var nextCursorCalIndex = null;
    var nextCursorEventOffset = 0;

    var userReminderPrefs = syncUserProps
      ? parseUserReminderPreferencesFromMap(syncUserProps)
      : getUserReminderPreferences();
    var userReminders = userReminderPrefs.reminders;
    var weeklyAutoSyncEnabled = syncUserProps
      ? parseWeeklyAutoSyncEnabledFromMap(syncUserProps)
      : getWeeklyAutoSyncEnabled();
    var autoEnrichEnabled =
      (syncUserProps
        ? parseAutoEnrichOnSyncEnabledFromMap(syncUserProps)
        : getAutoEnrichOnSyncEnabled()) ||
      Boolean(e && e.parameters && String(e.parameters.enrichEvents) === 'true');
    var syncObs = getObservability();
    var syncGiftHistory = syncUserProps
      ? parseGiftHistoryFromMap(syncUserProps)
      : syncObs && typeof syncObs.getGiftHistory === 'function'
        ? syncObs.getGiftHistory()
        : [];
    var syncAffiliateId = getConfiguredFloristAffiliateId(core, syncUserProps, syncScriptProps);
    var syncReminderOverrides = syncUserProps
      ? getUserRecipientReminderOverrides(syncUserProps)
      : undefined;
    var syncProfilesMap = syncUserProps ? getGasRecipientProfilesMap(syncUserProps) : undefined;
    var syncApplyPrefs = {
      reminders: userReminderPrefs.reminders,
      remindersMuted: userReminderPrefs.remindersMuted,
      alertHour: userReminderPrefs.alertHour,
      reminderChannel: userReminderPrefs.reminderChannel,
      giftHistory: syncGiftHistory,
    };
    if (syncReminderOverrides) {
      syncApplyPrefs.reminderOverridesMap = syncReminderOverrides;
    }
    if (weeklyAutoSyncEnabled && !isPagination) {
      ensureWeeklyTriggerInstalled(false, defaultTimeZone);
    }

    var syncSnapshotBatch = new SnapshotBatchContext(syncUserProps);
    try {
      for (var m = 0; m < matchedItems.length; m++) {
        renewSyncLease(syncLease);
        var item = matchedItems[m];
        var timeElapsed = Date.now() - enrichStartTime;
        var withinBudget = timeElapsed < MANUAL_SYNC_BUDGET_MS;
        var itemIsReadOnly = isCalendarReadOnly(item.cal, item.calId);
        var itemTimeZone = item.calTimeZone || defaultTimeZone;
        var itemStatus = autoEnrichEnabled ? 'Pending' : 'ReadOnlyScan';

        if (item.isAlreadyEnriched) {
          alreadyActiveCount++;
          itemStatus = 'Active';
          // Single-pass reminder reconciliation when reminders differ and calendar is editable
          if (
            autoEnrichEnabled &&
            !isPagination &&
            withinBudget &&
            !itemIsReadOnly &&
            !isEventMarkedGiftSent(item.event, item.classification, syncGiftHistory)
          ) {
            try {
              applyPopupReminders(
                item.event,
                userReminders,
                item.calId,
                Object.assign({}, syncApplyPrefs, {
                  recipientName: item.classification && item.classification.recipientName,
                  userPropsMap: syncUserProps,
                  reminderOverridesMap: syncReminderOverrides,
                }),
                itemTimeZone
              );
            } catch (_) {}
          }
        } else if (itemIsReadOnly) {
          // Lazily build primary events index once if we resumed past calendar 0
          if (
            !primaryIndexBuilt &&
            _batchSyncHelper &&
            typeof _batchSyncHelper.buildPrimaryEventsDateIndex === 'function'
          ) {
            primaryIndexBuilt = true;
            try {
              primaryEventsByDate = _batchSyncHelper.buildPrimaryEventsDateIndex(
                listEventsInRange('primary', startDate, future)
              );
            } catch (primErr) {
              logAddOnWarn(
                'AddOn:onSyncAllCelebrations',
                '[Auto-Gifter] Note indexing primary companions: ' + primErr,
                {},
                primErr
              );
            }
          }
          var companion =
            _batchSyncHelper && typeof _batchSyncHelper.findCompanionEventInIndex === 'function'
              ? _batchSyncHelper.findCompanionEventInIndex(
                  primaryEventsByDate,
                  item.event,
                  item.classification
                )
              : null;
          if (companion && isAlreadyEnriched(companion.description || '')) {
            alreadyActiveCount++;
            itemStatus = 'Active';
          } else {
            // Read-only calendars cannot be mutated directly without explicit per-event opt-in;
            // track separately from failures and preserve the 3.5s budget.
            readOnlyCount++;
            itemStatus = 'ReadOnly';
          }
        } else if (!autoEnrichEnabled) {
          itemStatus = 'Ready';
        } else if (!isPagination && withinBudget && newlyEnrichedCount < MANUAL_SYNC_MAX_ENRICH) {
          // enrichCalendarEvent patches description and merged reminders in a single write
          try {
            var ok = enrichCalendarEvent(
              item.event,
              item.cal,
              item.calId,
              item.eventId,
              item.classification,
              item.notes,
              core,
              userReminders,
              null,
              {
                primaryEventsByDate: primaryEventsByDate,
                timeZone: itemTimeZone,
                affiliateId: syncAffiliateId,
                reminderPrefs: Object.assign({}, userReminderPrefs, {
                  recipientName: item.classification && item.classification.recipientName,
                  userPropsMap: syncUserProps,
                  reminderOverridesMap: syncReminderOverrides,
                }),
                userProps: syncUserProps,
                reminderOverridesMap: syncReminderOverrides,
                profilesMap: syncProfilesMap,
                giftHistory: syncGiftHistory,
                snapshotBatch: syncSnapshotBatch,
              }
            );
            if (ok) {
              newlyEnrichedCount++;
              itemStatus = 'Enriched';
            } else {
              failedCount++;
              itemStatus = 'Failed';
            }
          } catch (err) {
            failedCount++;
            itemStatus = 'Failed';
            logAddOnWarn(
              'AddOn:onSyncAllCelebrations',
              '[Auto-Gifter] Sync enrich note: ' + err,
              {},
              err
            );
          }
        } else {
          pendingCount++;
          itemStatus = 'Pending';
          if (
            nextCursorCalIndex === null ||
            item.calIndex < nextCursorCalIndex ||
            (item.calIndex === nextCursorCalIndex && item.eventIndex < nextCursorEventOffset)
          ) {
            nextCursorCalIndex = item.calIndex;
            nextCursorEventOffset = item.eventIndex;
          }
        }

        enrichedDetails.push({
          title: item.title,
          recipient: item.classification.recipientName || 'Friend',
          type: item.classification.celebrationType || 'birthday',
          occasionCategory:
            item.classification.occasionCategory ||
            item.classification.celebrationType ||
            'birthday',
          isMilestone: Boolean(item.classification.isMilestone),
          date: item.dateStr || 'Upcoming',
          dateIso:
            (item.event &&
              item.event.start &&
              typeof item.event.start.date === 'string' &&
              /^\d{4}-\d{2}-\d{2}/.test(item.event.start.date) &&
              item.event.start.date.slice(0, 10)) ||
            (function () {
              var policyDate = getEventStartDateForPolicy(item.event, itemTimeZone);
              if (policyDate && typeof policyDate.getFullYear === 'function') {
                return (
                  policyDate.getFullYear() +
                  '-' +
                  String(policyDate.getMonth() + 1).padStart(2, '0') +
                  '-' +
                  String(policyDate.getDate()).padStart(2, '0')
                );
              }
              return '';
            })(),
          status: itemStatus,
          calendarId: item.calId,
          eventId: item.eventId,
          isReadOnly: itemIsReadOnly,
        });
      }
    } finally {
      syncSnapshotBatch.flush();
    }

    var buttonCursorCalIndex = 0;
    var buttonCursorEventOffset = 0;
    if (!isPagination) {
      if (pendingCount > 0 && nextCursorCalIndex !== null) {
        buttonCursorCalIndex = nextCursorCalIndex;
        buttonCursorEventOffset = nextCursorEventOffset;
        saveSyncCursor({
          cursorCalendarIndex: nextCursorCalIndex,
          cursorEventOffset: nextCursorEventOffset,
          calendarIds: currentCalIds,
          windowDays: windowDays,
          carriedActiveCount: newlyEnrichedCount + alreadyActiveCount,
        });
      } else {
        clearSavedSyncCursor();
      }
    } else if (pendingCount > 0) {
      if (
        savedCursor &&
        typeof savedCursor.cursorCalendarIndex === 'number' &&
        typeof savedCursor.cursorEventOffset === 'number'
      ) {
        buttonCursorCalIndex = savedCursor.cursorCalendarIndex;
        buttonCursorEventOffset = savedCursor.cursorEventOffset;
      } else if (nextCursorCalIndex !== null) {
        buttonCursorCalIndex = nextCursorCalIndex;
        buttonCursorEventOffset = nextCursorEventOffset;
      }
    }

    logAddOnInfo(
      '[Auto-Gifter] === Batch sync complete. Window: ' +
        windowDays +
        'd, Scanned: ' +
        scannedCount +
        ', Newly enriched: ' +
        newlyEnrichedCount +
        ', Already active: ' +
        alreadyActiveCount +
        ', Pending: ' +
        pendingCount +
        ', Read-only: ' +
        readOnlyCount +
        ', Failed: ' +
        failedCount +
        ' ===',
      isPagination ? {} : { persistHealthLog: true }
    );

    var syncCachePayload = {
      windowDays: windowDays,
      defaultTimeZone: defaultTimeZone,
      autoEnrichEnabled: autoEnrichEnabled,
      pendingCount: pendingCount,
      newlyEnrichedCount: newlyEnrichedCount,
      alreadyActiveCount: alreadyActiveCount,
      readOnlyCount: readOnlyCount,
      failedCount: failedCount,
      scannedCount: scannedCount,
      calendarCount: cals.length,
      weeklyAutoSyncEnabled: weeklyAutoSyncEnabled,
      buttonCursorCalIndex: buttonCursorCalIndex,
      buttonCursorEventOffset: buttonCursorEventOffset,
      items: enrichedDetails,
    };
    var resultsToken = storeSyncResultsSnapshot(syncCachePayload);
    if (resultsToken) {
      syncCachePayload.resultsToken = resultsToken;
    }
    saveSyncResultsCache(syncCachePayload);

    var clearCelebrationFilters = String(params.clearCelebrationFilters) === 'true';
    return buildSyncResultsCardResponse(syncCachePayload, pageOffset, {
      core: core,
      userProps: syncUserProps,
      isPagination: isPagination,
      isContinuation: isContinuation,
      resultsToken: resultsToken,
      notificationText: cursorResetNotice,
      filterState: {
        searchQuery: clearCelebrationFilters ? '' : String(params.syncSearchQuery || ''),
        statusFilter: clearCelebrationFilters ? 'all' : String(params.syncStatusFilter || 'all'),
        occasionFilter: clearCelebrationFilters
          ? 'all'
          : String(params.syncOccasionFilter || 'all'),
        relationshipFilter: clearCelebrationFilters
          ? 'all'
          : extractCardFormStringInput(e, 'celebrationRelationshipFilter') ||
            String(params.celebrationRelationshipFilter || 'all'),
        tagFilter: clearCelebrationFilters
          ? ''
          : extractCardFormStringInput(e, 'celebrationTagFilter') ||
            String(params.celebrationTagFilter || ''),
      },
    });
  } catch (err) {
    logAddOnError('AddOn:onSyncAllCelebrations', (err && err.message) || String(err), {}, err);
    if (isAuthorizationError(err)) {
      var reauthCard = handleAuthorizationError('Sync Celebrations');
      var authNav = CardService.newNavigation();
      if (typeof authNav.updateCard === 'function') {
        authNav.updateCard(reauthCard);
      }
      return CardService.newActionResponseBuilder().setNavigation(authNav).build();
    }
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText(
          'Could not sync celebrations: ' + formatAddonErrorMessage(err)
        )
      )
      .build();
  } finally {
    releaseSyncLease(syncLease);
  }
}

var OBSOLETE_TRIGGER_HANDLERS = ['dailyCelebrationScan'];

/**
 * Inspects all project triggers and deletes any obsolete legacy triggers
 * (e.g., dailyCelebrationScan) as well as duplicate autoSyncWeeklyTrigger entries,
 * keeping at most one healthy autoSyncWeeklyTrigger.
 *
 * @param {boolean} [alreadyLocked] True when caller already holds LockService.getUserLock()
 * @return {{ prunedObsolete: number, prunedDuplicates: number, hasWeeklyTrigger: boolean }}
 */
function pruneObsoleteTriggers(alreadyLocked) {
  var result = {
    prunedObsolete: 0,
    prunedDuplicates: 0,
    hasWeeklyTrigger: false,
  };
  if (typeof ScriptApp === 'undefined' || typeof ScriptApp.getProjectTriggers !== 'function') {
    return result;
  }

  var lock = alreadyLocked ? null : acquireUserLock(2000);
  if (lock === false) {
    logAddOnInfo(
      '[Auto-Gifter] pruneObsoleteTriggers skipped: another execution holds the user lock.'
    );
    return result;
  }

  try {
    var triggers = ScriptApp.getProjectTriggers() || [];
    var seenWeekly = false;
    for (var i = 0; i < triggers.length; i++) {
      var trigger = triggers[i];
      var handler =
        trigger && typeof trigger.getHandlerFunction === 'function'
          ? trigger.getHandlerFunction()
          : '';
      if (!handler) continue;

      if (OBSOLETE_TRIGGER_HANDLERS.indexOf(handler) !== -1) {
        if (typeof ScriptApp.deleteTrigger === 'function') {
          try {
            ScriptApp.deleteTrigger(trigger);
            result.prunedObsolete++;
          } catch (delErr) {
            logAddOnWarn(
              'AddOn:pruneObsoleteTriggers',
              '[Auto-Gifter] Note deleting obsolete trigger (' + handler + '): ' + delErr,
              { handler: handler },
              delErr
            );
          }
        }
      } else if (handler === 'autoSyncWeeklyTrigger') {
        if (seenWeekly) {
          if (typeof ScriptApp.deleteTrigger === 'function') {
            try {
              ScriptApp.deleteTrigger(trigger);
              result.prunedDuplicates++;
            } catch (dupErr) {
              logAddOnWarn(
                'AddOn:pruneObsoleteTriggers',
                '[Auto-Gifter] Note deleting duplicate weekly trigger: ' + dupErr,
                {},
                dupErr
              );
            }
          }
        } else {
          seenWeekly = true;
        }
      }
    }
    result.hasWeeklyTrigger = seenWeekly;

    if (result.prunedObsolete > 0 || result.prunedDuplicates > 0) {
      logAddOnInfo(
        '[Auto-Gifter] Pruned ' +
          result.prunedObsolete +
          ' obsolete trigger(s) and ' +
          result.prunedDuplicates +
          ' duplicate autoSyncWeeklyTrigger trigger(s).'
      );
      var obs = getObservability();
      if (obs && typeof obs.log === 'function') {
        obs.log(
          'INFO',
          'AddOn:pruneObsoleteTriggers',
          'Pruned obsolete or duplicate project triggers',
          result,
          null,
          'gas_trigger'
        );
      }
    }
  } catch (err) {
    logAddOnWarn(
      'AddOn:pruneObsoleteTriggers',
      '[Auto-Gifter] Note pruning triggers: ' + err,
      {},
      err
    );
  } finally {
    releaseUserLock(lock);
  }
  return result;
}

/**
 * Self-pruning tombstone for the retired dailyCelebrationScan time-driven trigger.
 * Ensures orphaned triggers on inactive user accounts cleanly delete themselves
 * instead of failing daily in Apps Script background executions.
 *
 * @return {{ prunedObsolete: number, prunedDuplicates: number, hasWeeklyTrigger: boolean }}
 */
function dailyCelebrationScan() {
  var fallback = {
    prunedObsolete: 0,
    prunedDuplicates: 0,
    hasWeeklyTrigger: false,
  };
  try {
    var result = pruneObsoleteTriggers(false) || fallback;
    logAddOnInfo(
      '[Auto-Gifter] dailyCelebrationScan tombstone self-pruned: prunedObsolete=' +
        result.prunedObsolete +
        ', prunedDuplicates=' +
        result.prunedDuplicates +
        ', hasWeeklyTrigger=' +
        result.hasWeeklyTrigger
    );
    return result;
  } catch (err) {
    try {
      logAddOnError(
        'AddOn:dailyCelebrationScan',
        '[Auto-Gifter] Note in dailyCelebrationScan tombstone: ' + err,
        {},
        err,
        'gas_trigger'
      );
    } catch (_logErr) {
      // Swallow logging errors so the tombstone never throws
    }
    return fallback;
  }
}

/**
 * Removes any existing autoSyncWeeklyTrigger and obsolete legacy time-driven triggers
 * from the project.
 *
 * @param {boolean} [alreadyLocked] True when caller already holds LockService.getUserLock()
 * @return {{ removed: number, skippedDueToLock: boolean, status: string }}
 */
function removeWeeklyTrigger(alreadyLocked) {
  if (typeof ScriptApp === 'undefined' || typeof ScriptApp.getProjectTriggers !== 'function') {
    return { removed: 0, skippedDueToLock: false, status: 'unavailable' };
  }

  var lock = alreadyLocked ? null : acquireUserLock(2000);
  if (lock === false) {
    logAddOnWarn(
      'AddOn:removeWeeklyTrigger',
      '[Auto-Gifter] removeWeeklyTrigger deferred: another execution holds the user lock.',
      { skippedDueToLock: true }
    );
    return { removed: 0, skippedDueToLock: true, status: 'lock_contention' };
  }

  var deleted = 0;
  var hadError = false;
  try {
    var triggers = ScriptApp.getProjectTriggers() || [];
    for (var i = 0; i < triggers.length; i++) {
      var handler =
        triggers[i] && typeof triggers[i].getHandlerFunction === 'function'
          ? triggers[i].getHandlerFunction()
          : '';
      if (
        handler === 'autoSyncWeeklyTrigger' ||
        OBSOLETE_TRIGGER_HANDLERS.indexOf(handler) !== -1
      ) {
        if (typeof ScriptApp.deleteTrigger === 'function') {
          ScriptApp.deleteTrigger(triggers[i]);
          deleted++;
        }
      }
    }
    if (deleted > 0) {
      logAddOnInfo('[Auto-Gifter] Removed ' + deleted + ' weekly/obsolete time-driven trigger(s).');
    }
  } catch (err) {
    hadError = true;
    logAddOnWarn(
      'AddOn:removeWeeklyTrigger',
      '[Auto-Gifter] Note removing weekly trigger: ' + err,
      {},
      err
    );
  } finally {
    releaseUserLock(lock);
  }
  return {
    removed: deleted,
    skippedDueToLock: false,
    status: hadError ? 'error' : deleted > 0 ? 'removed' : 'none',
  };
}

/**
 * Automatically ensures a single healthy weekly time-driven trigger is registered
 * and prunes any orphaned dailyCelebrationScan or duplicate autoSyncWeeklyTrigger triggers.
 *
 * @param {boolean} [alreadyLocked] True when caller already holds LockService.getUserLock()
 * @param {string} [preferredTimeZone] Optional pre-resolved IANA timezone to avoid network fallback while locked
 */
function ensureWeeklyTriggerInstalled(alreadyLocked, preferredTimeZone) {
  if (typeof ScriptApp === 'undefined' || typeof ScriptApp.getProjectTriggers !== 'function')
    return;

  // Resolve timezone before acquiring LockService.getUserLock() so any Calendar.CalendarList.get
  // fallback RPC never runs while the per-user lock is held.
  var preResolvedTimeZone =
    typeof preferredTimeZone === 'string' && preferredTimeZone.trim()
      ? preferredTimeZone.trim()
      : alreadyLocked
        ? ''
        : resolveUserTimeZone();

  var lock = alreadyLocked ? null : acquireUserLock(2000);
  if (lock === false) {
    logAddOnInfo(
      '[Auto-Gifter] ensureWeeklyTriggerInstalled skipped: another execution holds the user lock.'
    );
    return;
  }

  try {
    var pruneResult = pruneObsoleteTriggers(true);
    if (!pruneResult.hasWeeklyTrigger && typeof ScriptApp.newTrigger === 'function') {
      var userTimeZone = preResolvedTimeZone || resolveUserTimeZone();
      var triggerBuilder = ScriptApp.newTrigger('autoSyncWeeklyTrigger')
        .timeBased()
        .everyWeeks(1)
        .onWeekDay(ScriptApp.WeekDay.MONDAY)
        .atHour(2);
      if (userTimeZone && typeof triggerBuilder.inTimezone === 'function') {
        triggerBuilder = triggerBuilder.inTimezone(userTimeZone);
      }
      triggerBuilder.create();
      logAddOnInfo(
        '[Auto-Gifter] Automatic weekly sync trigger installed (runs weekly on Mondays at 2:00 AM ' +
          (userTimeZone || 'script timezone') +
          ').'
      );
    }
  } catch (err) {
    logAddOnError(
      'AddOn:ensureWeeklyTriggerInstalled',
      '[Auto-Gifter] Note installing weekly trigger: ' + err,
      {},
      err
    );
  } finally {
    releaseUserLock(lock);
  }
}

/**
 * Automatic background weekly trigger function.
 * Runs every week on Mondays at 2:00 AM (up to 6 minutes execution limit in background),
 * scans next 30 days of events, and updates reminder notifications and gift links on autopilot!
 */
function autoSyncWeeklyTrigger() {
  var obs = getObservability();

  function runWeeklySync() {
    logAddOnInfo('[Auto-Gifter] === autoSyncWeeklyTrigger background run started ===');
    var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
    if (!core || typeof Calendar === 'undefined' || !Calendar.Events) {
      return { skippedUnavailable: true };
    }

    var syncLease = acquireSyncLease('weekly', { waitMs: 5000 });
    if (syncLease === false) {
      logAddOnInfo(
        '[Auto-Gifter] autoSyncWeeklyTrigger skipped: another sync holds the sync lease.'
      );
      if (obs && typeof obs.log === 'function') {
        obs.log(
          'INFO',
          'AddOn:autoSyncWeeklyTrigger',
          'Skipped weekly sync because sync lease or user lock is held',
          {
            skippedDueToLock: true,
          },
          null,
          'gas_trigger'
        );
      }
      return { skippedDueToLock: true };
    }

    var syncStartTime = Date.now();
    var totalScanned = 0;
    var newlyEnriched = 0;
    var alreadyEnriched = 0;
    var skippedBudget = 0;
    var calendarErrors = 0;
    var eventErrors = 0;
    var budgetExhausted = false;

    try {
      var weeklyScriptProps = readScriptPropertiesBulk();
      hydratePartnerCredentialsFromScriptProperties(core, weeklyScriptProps);
      // Self-heal obsolete/duplicate triggers on every background run inside its own short lock
      pruneObsoleteTriggers(false);

      var weeklyUserProps = readUserPropertiesBulk();
      var weeklyCals = getCalendarsToScan(weeklyUserProps);
      if (!Array.isArray(weeklyCals)) {
        weeklyCals = [];
      }
      var weeklyDefaultTimeZone = extractPrimaryTimeZone(weeklyCals) || resolveUserTimeZone();
      var weeklyReminderPrefs = weeklyUserProps
        ? parseUserReminderPreferencesFromMap(weeklyUserProps)
        : getUserReminderPreferences();
      var userReminders = weeklyReminderPrefs.reminders;
      var syncWindowDays = weeklyUserProps
        ? parseUserSyncWindowDaysFromMap(weeklyUserProps)
        : getUserSyncWindowDays();
      var autoEnrichEnabled = weeklyUserProps
        ? parseAutoEnrichOnSyncEnabledFromMap(weeklyUserProps)
        : getAutoEnrichOnSyncEnabled();
      var weeklyIgnoredEvents = weeklyUserProps
        ? parseIgnoredEventsFromMap(weeklyUserProps)
        : getIgnoredEvents();
      var weeklyGiftHistory = weeklyUserProps
        ? parseGiftHistoryFromMap(weeklyUserProps)
        : obs && typeof obs.getGiftHistory === 'function'
          ? obs.getGiftHistory()
          : [];
      var weeklyAffiliateId = getConfiguredFloristAffiliateId(
        core,
        weeklyUserProps,
        weeklyScriptProps
      );
      var weeklyReminderOverrides = weeklyUserProps
        ? getUserRecipientReminderOverrides(weeklyUserProps)
        : undefined;
      var weeklyProfilesMap = weeklyUserProps
        ? getGasRecipientProfilesMap(weeklyUserProps)
        : undefined;
      var weeklyApplyPrefs = {
        reminders: weeklyReminderPrefs.reminders,
        remindersMuted: weeklyReminderPrefs.remindersMuted,
        alertHour: weeklyReminderPrefs.alertHour,
        reminderChannel: weeklyReminderPrefs.reminderChannel,
        giftHistory: weeklyGiftHistory,
      };
      if (weeklyReminderOverrides) {
        weeklyApplyPrefs.reminderOverridesMap = weeklyReminderOverrides;
      }

      var weeklySnapshotBatch = new SnapshotBatchContext(weeklyUserProps);
      var scanResult;
      try {
        scanResult = scanCelebrationsInWindow(core, {
          calendars: weeklyCals,
          windowDays: syncWindowDays,
          defaultTimeZone: weeklyDefaultTimeZone,
          ignoredEvents: weeklyIgnoredEvents,
          onBeforeCalendar: function () {
            if (Date.now() - syncStartTime >= WEEKLY_SYNC_BUDGET_MS) {
              budgetExhausted = true;
              return false;
            }
            renewSyncLease(syncLease);
          },
          onBeforeEvent: function () {
            if (Date.now() - syncStartTime >= WEEKLY_SYNC_BUDGET_MS) {
              budgetExhausted = true;
              skippedBudget++;
              return false;
            }
            renewSyncLease(syncLease);
          },
          onFetchError: function (_cal, calErr, calIndex) {
            calendarErrors++;
            if (obs && typeof obs.log === 'function') {
              obs.log(
                'WARN',
                'AddOn:autoSyncWeeklyTrigger',
                'Failed listing events for calendar during weekly sync',
                {
                  calendarIndex: calIndex,
                },
                calErr,
                'gas_trigger'
              );
            }
          },
          onMatch: function (match) {
            if (!autoEnrichEnabled) {
              if (match.isAlreadyEnriched) {
                alreadyEnriched++;
              }
              return;
            }

            if (match.isAlreadyEnriched) {
              alreadyEnriched++;
              if (
                !match.calIsReadOnly &&
                !isEventMarkedGiftSent(match.event, match.classification, weeklyGiftHistory) &&
                Date.now() - syncStartTime < WEEKLY_SYNC_BUDGET_MS
              ) {
                try {
                  applyPopupReminders(
                    match.event,
                    userReminders,
                    match.calId,
                    weeklyApplyPrefs,
                    match.calTimeZone || weeklyDefaultTimeZone
                  );
                } catch (remErr) {
                  eventErrors++;
                  if (obs && typeof obs.log === 'function') {
                    obs.log(
                      'WARN',
                      'AddOn:autoSyncWeeklyTrigger',
                      'Failed applying reminders during weekly sync',
                      {
                        celebrationType: match.classification.celebrationType || 'unknown',
                      },
                      remErr,
                      'gas_trigger'
                    );
                  }
                }
              }
              return;
            }

            if (match.calIsReadOnly) {
              return;
            }

            if (Date.now() - syncStartTime >= WEEKLY_SYNC_BUDGET_MS) {
              budgetExhausted = true;
              skippedBudget++;
              return false;
            }

            try {
              var ok = enrichCalendarEvent(
                match.event,
                match.cal,
                match.calId,
                match.eventId,
                match.classification,
                match.notes,
                core,
                userReminders,
                null,
                {
                  primaryEventsByDate: match.primaryEventsByDate,
                  timeZone: match.calTimeZone || weeklyDefaultTimeZone,
                  affiliateId: weeklyAffiliateId,
                  reminderPrefs: Object.assign({}, weeklyReminderPrefs, {
                    recipientName: match.classification && match.classification.recipientName,
                    userPropsMap: weeklyUserProps,
                    reminderOverridesMap: weeklyReminderOverrides,
                  }),
                  userProps: weeklyUserProps,
                  reminderOverridesMap: weeklyReminderOverrides,
                  profilesMap: weeklyProfilesMap,
                  giftHistory: weeklyGiftHistory,
                  snapshotBatch: weeklySnapshotBatch,
                }
              );
              if (ok) newlyEnriched++;
            } catch (err) {
              eventErrors++;
              logAddOnWarn(
                'AddOn:autoSyncWeeklyTrigger',
                'Event enrichment failed during weekly sync',
                {
                  celebrationType: match.classification.celebrationType || 'unknown',
                },
                err,
                'gas_trigger'
              );
            }
          },
        });
      } finally {
        weeklySnapshotBatch.flush();
      }
      totalScanned = scanResult.scannedCount;

      var summary = {
        totalScanned: totalScanned,
        newlyEnriched: newlyEnriched,
        alreadyEnriched: alreadyEnriched,
        skippedBudget: skippedBudget,
        calendarErrors: calendarErrors,
        eventErrors: eventErrors,
        budgetExhausted: budgetExhausted,
        readOnlyScan: !autoEnrichEnabled,
        durationMs: Date.now() - syncStartTime,
      };

      logAddOnInfo(
        '[Auto-Gifter] === autoSyncWeeklyTrigger complete: Scanned ' +
          totalScanned +
          ', Newly enriched ' +
          newlyEnriched +
          ', Already active ' +
          alreadyEnriched +
          ', Budget skipped ' +
          skippedBudget +
          ' ==='
      );

      if (obs && typeof obs.log === 'function') {
        obs.log(
          'INFO',
          'AddOn:autoSyncWeeklyTrigger',
          'Weekly background sync summary',
          Object.assign({}, summary, { persistHealthLog: true }),
          null,
          'gas_trigger'
        );
      }

      return summary;
    } finally {
      releaseSyncLease(syncLease);
    }
  }

  if (obs && typeof obs.measure === 'function') {
    return obs.measure(
      'AddOn:autoSyncWeeklyTrigger',
      'autoSyncWeeklyTrigger',
      runWeeklySync,
      'gas_trigger'
    );
  }
  return runWeeklySync();
}

/**
 * Standalone manual test execution function.
 * You can select "testEnrichmentInEditor" from the Run function dropdown in Apps Script
 * and click Run ▶️ to see exact logs in the Execution log window.
 */
function testEnrichmentInEditor() {
  logAddOnInfo('====================================================');
  logAddOnInfo('🌸 STARTING AUTO-GIFTER MANUAL DIAGNOSTIC TEST 🌸');
  logAddOnInfo('====================================================');

  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  if (!core) {
    console.error('❌ ERROR: AutoGifterCore engine could not be loaded.');
    return;
  }
  logAddOnInfo('✓ CoreEngine loaded. Affiliate ID: 2026097209');

  if (typeof Calendar === 'undefined' || !Calendar.Events) {
    console.error('❌ ERROR: Calendar Advanced Service is unavailable.');
    return;
  }

  var primaryCal = {
    id: 'primary',
    summary: 'Primary Calendar',
    primary: true,
    accessRole: 'owner',
  };
  try {
    if (Calendar.CalendarList && typeof Calendar.CalendarList.get === 'function') {
      var fetched = callCalendarApiWithRetry('CalendarList.get', function () {
        return Calendar.CalendarList.get('primary');
      });
      if (fetched) primaryCal = fetched;
    }
  } catch (_) {}
  logAddOnInfo(
    '✓ Default Calendar name: ' +
      (primaryCal.summary || 'Primary Calendar') +
      ' (ID: ' +
      (primaryCal.id || 'primary') +
      ')'
  );

  var now = new Date();
  var startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7);
  var future = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  logAddOnInfo('✓ Scanning range: ' + startDate.toDateString() + ' to ' + future.toDateString());

  var events = listEventsInRange('primary', startDate, future);
  logAddOnInfo('✓ Total events found in primary calendar: ' + events.length);

  var enrichedCount = 0;
  for (var i = 0; i < events.length; i++) {
    var event = events[i];
    var title = event.summary || '';
    var notes = event.description || '';
    var classification = core.classifyEvent(
      title,
      notes,
      getEventStartDateForPolicy(event, resolveUserTimeZone())
    );

    if (classification && classification.isCelebration) {
      logAddOnInfo('\n----------------------------------------------------');
      logAddOnInfo('🎉 MATCHED CELEBRATION #' + (enrichedCount + 1));
      logAddOnInfo('   Title length: ' + title.length);
      logAddOnInfo('   Start Date: ' + getV3EventDateString(event));
      logAddOnInfo('   Has celebrant: ' + Boolean(classification.recipientName));
      logAddOnInfo('   Occasion: ' + classification.celebrationType);
      logAddOnInfo('   Current notes length: ' + (notes ? notes.length : 0));

      var ok = enrichCalendarEvent(
        event,
        primaryCal,
        'primary',
        event.id,
        classification,
        notes,
        core
      );
      logAddOnInfo('   Enrichment status: ' + (ok ? '✅ SUCCESS' : '❌ FAILED'));
      logAddOnInfo('   New notes preview:\n' + (event.description || '').slice(0, 300) + '...\n');
      enrichedCount++;
    }
  }

  logAddOnInfo('====================================================');
  logAddOnInfo('🏁 DIAGNOSTIC TEST FINISHED. Total enriched: ' + enrichedCount);
  logAddOnInfo('====================================================');
}

/**
 * Force resets OAuth tokens for this project.
 * Running this function forces Google Apps Script to display the
 * "Authorization Required" popup with full Calendar write permissions.
 */
function forceReauthorization() {
  logAddOnInfo('🔄 Invalidating existing authorization tokens...');
  if (typeof ScriptApp !== 'undefined' && typeof ScriptApp.invalidateAuth === 'function') {
    ScriptApp.invalidateAuth();
    logAddOnInfo(
      '✅ Authorization tokens invalidated. Now run "testEnrichmentInEditor" to authorize the new scopes!'
    );
  } else {
    logAddOnInfo(
      'Please visit https://myaccount.google.com/connections to remove Yearly permissions and re-authorize.'
    );
  }
}

/**
 * Manual test runner for the automatic background trigger.
 * Select "runWeeklyTriggerNow" in Apps Script dropdown and click Run ▶️
 * to test the 30-day background sweep and see full logs!
 */
function runWeeklyTriggerNow() {
  logAddOnInfo('🔄 Manually executing weekly background sync...');
  ensureWeeklyTriggerInstalled();
  autoSyncWeeklyTrigger();
  logAddOnInfo('✅ Weekly background sync test completed successfully.');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    escapeCardHtml: escapeCardHtml,
    OPEN_LINK_URL_PREFIXES: OPEN_LINK_URL_PREFIXES,
    isAllowlistedOpenLinkUrl: isAllowlistedOpenLinkUrl,
    isAlreadyEnriched: isAlreadyEnriched,
    isCalendarNotFoundError: isCalendarNotFoundError,
    findCalendarEvent: findCalendarEvent,
    enrichCalendarEvent: enrichCalendarEvent,
    getReminderMinutesFor11Am: getReminderMinutesFor11Am,
    getReminderMinutesForHour: getReminderMinutesForHour,
    resolveUserTimeZone: resolveUserTimeZone,
    getPrimaryCalendarMetadata: getPrimaryCalendarMetadata,
    clearPrimaryCalendarMetadataCache: clearPrimaryCalendarMetadataCache,
    resetFormatterCaches: resetFormatterCaches,
    getLocalWallClockDate: getLocalWallClockDate,
    getEventStartDateForPolicy: getEventStartDateForPolicy,
    mergeEventReminders: mergeEventReminders,
    buildPopupRemindersPayload: buildPopupRemindersPayload,
    remindersAlreadyMatch: remindersAlreadyMatch,
    applyPopupReminders: applyPopupReminders,
    getConfiguredFloristAffiliateId: getConfiguredFloristAffiliateId,
    onCalendarEventOpen: onCalendarEventOpen,
    onCalendarHomepage: onCalendarHomepage,
    createQuickAddCelebrationSection: createQuickAddCelebrationSection,
    validateQuickAddDate: validateQuickAddDate,
    buildQuickAddEventResource: buildQuickAddEventResource,
    onQuickAddCelebration: onQuickAddCelebration,
    buildCelebrationCard: buildCelebrationCard,
    buildNonCelebrationCard: buildNonCelebrationCard,
    buildEmptyCard: buildEmptyCard,
    getBrowseFlowersUrl: getBrowseFlowersUrl,
    formatAddonErrorMessage: formatAddonErrorMessage,
    formatGiftCardButtonLabel: formatGiftCardButtonLabel,
    onTreatAsCelebration: onTreatAsCelebration,
    onRetryCalendarEventOpen: onRetryCalendarEventOpen,
    isAuthorizationError: isAuthorizationError,
    handleAuthorizationError: handleAuthorizationError,
    buildReauthorizationCard: buildReauthorizationCard,
    createReminderSettingsSection: createReminderSettingsSection,
    getActiveCalendarIdentity: getActiveCalendarIdentity,
    createAccountAuthorizationSection: createAccountAuthorizationSection,
    onForceReauthorization: onForceReauthorization,
    onSaveAddonSettings: onSaveAddonSettings,
    onViewHealthLogsCard: onViewHealthLogsCard,
    getUserReminderSettings: getUserReminderSettings,
    saveUserReminderSettings: saveUserReminderSettings,
    RECIPIENT_REMINDERS_PROP_KEY: RECIPIENT_REMINDERS_PROP_KEY,
    sanitizeRecipientReminderDays: sanitizeRecipientReminderDays,
    getUserRecipientReminderOverrides: getUserRecipientReminderOverrides,
    getRecipientReminderDays: getRecipientReminderDays,
    saveRecipientReminderDays: saveRecipientReminderDays,
    resolveEffectiveReminderDays: resolveEffectiveReminderDays,
    getUserReminderPreferences: getUserReminderPreferences,
    saveUserReminderPreferences: saveUserReminderPreferences,
    RECIPIENT_REGION_PROP_KEY: RECIPIENT_REGION_PROP_KEY,
    getUserRecipientRegion: getUserRecipientRegion,
    saveUserRecipientRegion: saveUserRecipientRegion,
    onSelectRecipientRegion: onSelectRecipientRegion,
    getUserSyncWindowDays: getUserSyncWindowDays,
    saveUserSyncWindowDays: saveUserSyncWindowDays,
    getWeeklyAutoSyncEnabled: getWeeklyAutoSyncEnabled,
    saveWeeklyAutoSyncEnabled: saveWeeklyAutoSyncEnabled,
    getAutoEnrichOnSyncEnabled: getAutoEnrichOnSyncEnabled,
    saveAutoEnrichOnSyncEnabled: saveAutoEnrichOnSyncEnabled,
    getEnrichmentSnapshot: getEnrichmentSnapshot,
    saveEnrichmentSnapshot: saveEnrichmentSnapshot,
    removeEnrichmentSnapshot: removeEnrichmentSnapshot,
    SnapshotBatchContext: SnapshotBatchContext,
    MAX_ENRICHMENT_SNAPSHOTS: MAX_ENRICHMENT_SNAPSHOTS,
    SYNC_LEASE_PROP_KEY: SYNC_LEASE_PROP_KEY,
    SYNC_LEASE_TTL_MS: SYNC_LEASE_TTL_MS,
    SYNC_LEASE_RENEW_INTERVAL_MS: SYNC_LEASE_RENEW_INTERVAL_MS,
    acquireSyncLease: acquireSyncLease,
    renewSyncLease: renewSyncLease,
    releaseSyncLease: releaseSyncLease,
    pruneObsoleteTriggers: pruneObsoleteTriggers,
    dailyCelebrationScan: dailyCelebrationScan,
    removeWeeklyTrigger: removeWeeklyTrigger,
    ensureWeeklyTriggerInstalled: ensureWeeklyTriggerInstalled,
    autoSyncWeeklyTrigger: autoSyncWeeklyTrigger,
    runWeeklyTriggerNow: runWeeklyTriggerNow,
    onEnrichCalendarEvent: onEnrichCalendarEvent,
    onUndoEnrichCalendarEvent: onUndoEnrichCalendarEvent,
    onDismissCelebration: onDismissCelebration,
    onRestoreCelebration: onRestoreCelebration,
    resolveGasMasterEventId: resolveGasMasterEventId,
    isGasRecurringEvent: isGasRecurringEvent,
    fetchGasMasterEvent: fetchGasMasterEvent,
    saveGasDeleteUndoSnapshot: saveGasDeleteUndoSnapshot,
    getGasDeleteUndoSnapshot: getGasDeleteUndoSnapshot,
    clearGasDeleteUndoSnapshot: clearGasDeleteUndoSnapshot,
    buildEditCelebrationPatchBody: buildEditCelebrationPatchBody,
    onPopCard: onPopCard,
    onOpenEditCelebration: onOpenEditCelebration,
    onSaveEditCelebration: onSaveEditCelebration,
    onDeleteCelebration: onDeleteCelebration,
    onUndoDeleteCelebration: onUndoDeleteCelebration,
    getIgnoredEvents: getIgnoredEvents,
    buildIgnoredEventsIndex: buildIgnoredEventsIndex,
    isEventIgnored: isEventIgnored,
    ignoreEvent: ignoreEvent,
    restoreIgnoredEvent: restoreIgnoredEvent,
    onCreateEditableReminderCopy: onCreateEditableReminderCopy,
    onSyncAllCelebrations: onSyncAllCelebrations,
    collectGasAvailableProfileTags: collectGasAvailableProfileTags,
    filterGasCelebrationDetails: filterGasCelebrationDetails,
    onOpenCelebrationFromSync: onOpenCelebrationFromSync,
    onBackToHome: onBackToHome,
    getV3EventDateString: getV3EventDateString,
    parseSyncWindowDays: parseSyncWindowDays,
    isCalendarReadOnly: isCalendarReadOnly,
    onRegenerateGreeting: onRegenerateGreeting,
    onSelectGreetingTone: onSelectGreetingTone,
    onSelectRelationship: onSelectRelationship,
    onSaveRecipientProfile: onSaveRecipientProfile,
    onAddGasGiftIdea: onAddGasGiftIdea,
    onToggleGasGiftIdeaStatus: onToggleGasGiftIdeaStatus,
    onDeleteGasGiftIdea: onDeleteGasGiftIdea,
    onMarkGasGiftIdeaOrdered: onMarkGasGiftIdeaOrdered,
    RECIPIENT_PROFILES_PROP_KEY: RECIPIENT_PROFILES_PROP_KEY,
    MAX_GAS_RECIPIENT_PROFILES_BYTES: MAX_GAS_RECIPIENT_PROFILES_BYTES,
    MAX_GAS_RECIPIENT_TAGS: MAX_GAS_RECIPIENT_TAGS,
    MAX_GAS_RECIPIENT_TAG_LENGTH: MAX_GAS_RECIPIENT_TAG_LENGTH,
    MAX_GAS_RECIPIENT_GIFT_IDEAS: MAX_GAS_RECIPIENT_GIFT_IDEAS,
    MAX_GAS_SHIPPING_STREET_LENGTH: MAX_GAS_SHIPPING_STREET_LENGTH,
    MAX_GAS_SHIPPING_UNIT_LENGTH: MAX_GAS_SHIPPING_UNIT_LENGTH,
    MAX_GAS_SHIPPING_CITY_LENGTH: MAX_GAS_SHIPPING_CITY_LENGTH,
    MAX_GAS_SHIPPING_STATE_LENGTH: MAX_GAS_SHIPPING_STATE_LENGTH,
    MAX_GAS_SHIPPING_POSTAL_LENGTH: MAX_GAS_SHIPPING_POSTAL_LENGTH,
    MAX_GAS_RECIPIENT_PHONE_LENGTH: MAX_GAS_RECIPIENT_PHONE_LENGTH,
    sanitizeGasRecipientTags: sanitizeGasRecipientTags,
    sanitizeGasGiftIdea: sanitizeGasGiftIdea,
    sanitizeGasGiftIdeas: sanitizeGasGiftIdeas,
    sanitizeGasTargetBudget: sanitizeGasTargetBudget,
    resolveGasBudgetFilterFromTargetBudget: resolveGasBudgetFilterFromTargetBudget,
    sanitizeGasShippingAddress: sanitizeGasShippingAddress,
    sanitizeGasRecipientPhone: sanitizeGasRecipientPhone,
    formatGasShippingAddress: formatGasShippingAddress,
    sanitizeGasRecipientProfile: sanitizeGasRecipientProfile,
    sanitizeGasClaimLink: sanitizeGasClaimLink,
    normalizeGasRecipientKey: normalizeGasRecipientKey,
    getGasRecipientProfile: getGasRecipientProfile,
    saveGasRecipientProfile: saveGasRecipientProfile,
    onToggleShareGiftLink: onToggleShareGiftLink,
    onManualMarkSent: onManualMarkSent,
    onUndoMarkSent: onUndoMarkSent,
    buildGiftTrackerCard: buildGiftTrackerCard,
    buildGiftTrackerEditCard: buildGiftTrackerEditCard,
    onOpenGiftTracker: onOpenGiftTracker,
    onFilterGiftTracker: onFilterGiftTracker,
    onCycleGiftTrackerStatus: onCycleGiftTrackerStatus,
    onOpenGiftTrackerEditor: onOpenGiftTrackerEditor,
    onSaveGiftTrackerDetails: onSaveGiftTrackerDetails,
    buildGasGiftReorderUrl: buildGasGiftReorderUrl,
    clearEventPopupReminders: clearEventPopupReminders,
    isEventMarkedGiftSent: isEventMarkedGiftSent,
    getEventGiftSentRecord: getEventGiftSentRecord,
    onSelectBudgetFilter: onSelectBudgetFilter,
    onSelectDeliveryDate: onSelectDeliveryDate,
    onShiftDeliveryDate: onShiftDeliveryDate,
    onApplyFloralFilters: onApplyFloralFilters,
    onClearFloralFilters: onClearFloralFilters,
    onShareGreetingWhatsApp: onShareGreetingWhatsApp,
    onShareGreetingEmail: onShareGreetingEmail,
    testEnrichmentInEditor: testEnrichmentInEditor,
    forceReauthorization: forceReauthorization,
    listAllCalendarListEntries: listAllCalendarListEntries,
    normalizeAccessibleCalendars: normalizeAccessibleCalendars,
    isDefaultScannedCalendar: isDefaultScannedCalendar,
    formatCalendarPickerLabel: formatCalendarPickerLabel,
    getSavedSelectedCalendarIds: getSavedSelectedCalendarIds,
    saveSelectedCalendarIds: saveSelectedCalendarIds,
    readCachedAccessibleCalendars: readCachedAccessibleCalendars,
    writeCachedAccessibleCalendars: writeCachedAccessibleCalendars,
    onRefreshCalendarList: onRefreshCalendarList,
    getCalendarsToScan: getCalendarsToScan,
    parseGasBulkImportText: parseGasBulkImportText,
    getWritableCalendarsForImport: getWritableCalendarsForImport,
    validateWritableImportTargetCalendar: validateWritableImportTargetCalendar,
    buildBulkImportCard: buildBulkImportCard,
    buildBulkImportPreviewCard: buildBulkImportPreviewCard,
    buildBulkImportResultCard: buildBulkImportResultCard,
    formatBulkImportRowError: formatBulkImportRowError,
    onOpenBulkImport: onOpenBulkImport,
    onPreviewBulkImport: onPreviewBulkImport,
    onEditBulkImportInput: onEditBulkImportInput,
    onConfirmBulkImport: onConfirmBulkImport,
    SELECTED_CALENDAR_IDS_PROP_KEY: SELECTED_CALENDAR_IDS_PROP_KEY,
    CACHED_CALENDAR_LIST_CACHE_KEY: CACHED_CALENDAR_LIST_CACHE_KEY,
    CACHED_CALENDAR_LIST_PROP_KEY: CACHED_CALENDAR_LIST_PROP_KEY,
    BULK_IMPORT_MAX_ROWS: BULK_IMPORT_MAX_ROWS,
    BULK_IMPORT_PREVIEW_TTL_SECONDS: BULK_IMPORT_PREVIEW_TTL_SECONDS,
    BULK_IMPORT_EXECUTION_BUDGET_MS: BULK_IMPORT_EXECUTION_BUDGET_MS,
    BULK_IMPORT_RESULT_MAX_FAILED_ITEMS: BULK_IMPORT_RESULT_MAX_FAILED_ITEMS,
    listEventsInRange: listEventsInRange,
    scanCelebrationsInWindow: scanCelebrationsInWindow,
    isRetryableCalendarApiError: isRetryableCalendarApiError,
    callCalendarApiWithRetry: callCalendarApiWithRetry,
    CALENDAR_API_MAX_RETRIES: CALENDAR_API_MAX_RETRIES,
    MAX_CALENDAR_LIST_PAGES: MAX_CALENDAR_LIST_PAGES,
    MAX_EVENTS_PAGES_PER_CALENDAR: MAX_EVENTS_PAGES_PER_CALENDAR,
    EVENTS_LIST_MAX_RESULTS: EVENTS_LIST_MAX_RESULTS,
    EVENTS_LIST_FIELDS: EVENTS_LIST_FIELDS,
    EVENT_GET_FIELDS: EVENT_GET_FIELDS,
    CALENDAR_LIST_MAX_RESULTS: CALENDAR_LIST_MAX_RESULTS,
    CALENDAR_LIST_FIELDS: CALENDAR_LIST_FIELDS,
    hydratePartnerCredentialsFromScriptProperties: hydratePartnerCredentialsFromScriptProperties,
    provisionPartnerScriptProperties: provisionPartnerScriptProperties,
    formatContextualActionLabel: formatContextualActionLabel,
    validateQuickAddOriginYear: validateQuickAddOriginYear,
    RECIPIENT_PROFILES_SHARD_PREFIX: RECIPIENT_PROFILES_SHARD_PREFIX,
    RECIPIENT_PROFILES_SHARD_COUNT_KEY: RECIPIENT_PROFILES_SHARD_COUNT_KEY,
    MAX_GAS_RECIPIENT_PROFILE_SHARDS: MAX_GAS_RECIPIENT_PROFILE_SHARDS,
    getGasRecipientProfilesMap: getGasRecipientProfilesMap,
    saveGasRecipientProfilesMap: saveGasRecipientProfilesMap,
    SNOOZED_EVENTS_PROP_KEY: SNOOZED_EVENTS_PROP_KEY,
    MAX_GAS_SNOOZED_EVENTS: MAX_GAS_SNOOZED_EVENTS,
    getGasSnoozeEventKey: getGasSnoozeEventKey,
    sanitizeGasSnoozeRecord: sanitizeGasSnoozeRecord,
    getGasSnoozedEvents: getGasSnoozedEvents,
    computeGasSnoozeWakeTime: computeGasSnoozeWakeTime,
    snoozeGasEvent: snoozeGasEvent,
    unsnoozeGasEvent: unsnoozeGasEvent,
    isGasEventSnoozed: isGasEventSnoozed,
    onSnoozeCelebration: onSnoozeCelebration,
    onUnsnoozeCelebration: onUnsnoozeCelebration,
    GAS_BACKUP_SCHEMA_VERSION: GAS_BACKUP_SCHEMA_VERSION,
    exportGasBackupJson: exportGasBackupJson,
    parseAndValidateGasBackupJson: parseAndValidateGasBackupJson,
    restoreGasBackupJson: restoreGasBackupJson,
    buildDataBackupCard: buildDataBackupCard,
    onOpenDataBackupCard: onOpenDataBackupCard,
    onRestoreGasBackupJson: onRestoreGasBackupJson,
    SYNC_RESULTS_CACHE_KEY: SYNC_RESULTS_CACHE_KEY,
    SYNC_RESULTS_SNAPSHOT_CACHE_KEY_PREFIX: SYNC_RESULTS_SNAPSHOT_CACHE_KEY_PREFIX,
    SYNC_RESULTS_SNAPSHOT_TTL_SECONDS: SYNC_RESULTS_SNAPSHOT_TTL_SECONDS,
    SYNC_RESULTS_SNAPSHOT_CHUNK_BYTES: SYNC_RESULTS_SNAPSHOT_CHUNK_BYTES,
    saveSyncResultsCache: saveSyncResultsCache,
    readSyncResultsCache: readSyncResultsCache,
    storeSyncResultsSnapshot: storeSyncResultsSnapshot,
    loadSyncResultsSnapshot: loadSyncResultsSnapshot,
    classifySyncItemBucket: classifySyncItemBucket,
    matchesSyncFilters: matchesSyncFilters,
    buildSyncResultsCard: buildSyncResultsCard,
    buildSyncResultsCardResponse: buildSyncResultsCardResponse,
    onFilterSyncResults: onFilterSyncResults,
    onResetSyncFilters: onResetSyncFilters,
  };
}
