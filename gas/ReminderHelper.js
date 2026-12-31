/**
 * Shared Timezone & 11:00 AM Reminder Helper (Google Apps Script & Node.js compatible)
 *
 * Resolves the user's Google Calendar timezone via the Calendar Advanced Service
 * (Calendar.CalendarList.get('primary').timeZone) with fallback to Session.getScriptTimeZone()
 * and 'Etc/UTC', and computes accurate local 11:00 AM reminder offsets for timed and all-day events.
 */

/* global Calendar, CacheService, Session */

var ReminderHelper = (function () {
  var PRIMARY_CALENDAR_META_CACHE_KEY = 'autogifter_primary_calendar_meta_v1';
  var PRIMARY_CALENDAR_META_CACHE_TTL_SECONDS = 3600;
  var _cachedUserTimeZone = null;
  var _cachedPrimaryCalendarMeta = null;
  var _hourMinuteFormatterCache = Object.create(null);

  function isValidEmailIdentity(value) {
    return typeof value === 'string' && value.indexOf('@') !== -1 && Boolean(value.trim());
  }

  function getUserCacheSafe() {
    try {
      if (
        typeof CacheService !== 'undefined' &&
        CacheService &&
        typeof CacheService.getUserCache === 'function'
      ) {
        return CacheService.getUserCache();
      }
    } catch (_) {}
    return null;
  }

  function readPrimaryCalendarMetaFromUserCache() {
    try {
      var userCache = getUserCacheSafe();
      if (!userCache || typeof userCache.get !== 'function') {
        return null;
      }
      var raw = userCache.get(PRIMARY_CALENDAR_META_CACHE_KEY);
      if (typeof raw !== 'string' || !raw.trim()) {
        return null;
      }
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') {
        return null;
      }
      var normalized = {};
      if (isValidEmailIdentity(parsed.id)) {
        normalized.id = parsed.id.trim();
      }
      if (typeof parsed.timeZone === 'string' && parsed.timeZone.trim()) {
        normalized.timeZone = parsed.timeZone.trim();
      }
      if (parsed.idChecked === true) {
        normalized.idChecked = true;
      }
      if (!normalized.id && !normalized.timeZone && !normalized.idChecked) {
        return null;
      }
      return normalized;
    } catch (_) {
      return null;
    }
  }

  function writePrimaryCalendarMetaToUserCache(meta) {
    if (!meta || typeof meta !== 'object') {
      return;
    }
    try {
      var userCache = getUserCacheSafe();
      if (!userCache || typeof userCache.put !== 'function') {
        return;
      }
      var existing = readPrimaryCalendarMetaFromUserCache() || {};
      var merged = {};
      if (isValidEmailIdentity(existing.id)) {
        merged.id = existing.id.trim();
      }
      if (typeof existing.timeZone === 'string' && existing.timeZone.trim()) {
        merged.timeZone = existing.timeZone.trim();
      }
      if (existing.idChecked === true) {
        merged.idChecked = true;
      }

      if (isValidEmailIdentity(meta.id)) {
        merged.id = meta.id.trim();
      }
      if (typeof meta.timeZone === 'string' && meta.timeZone.trim()) {
        merged.timeZone = meta.timeZone.trim();
      }
      if (meta.idChecked === true) {
        merged.idChecked = true;
      }

      if (!merged.id && !merged.timeZone && !merged.idChecked) {
        return;
      }

      userCache.put(
        PRIMARY_CALENDAR_META_CACHE_KEY,
        JSON.stringify(merged),
        PRIMARY_CALENDAR_META_CACHE_TTL_SECONDS
      );
    } catch (_) {}
  }

  function clearPrimaryCalendarMetaFromUserCache() {
    try {
      var userCache = getUserCacheSafe();
      if (userCache && typeof userCache.remove === 'function') {
        userCache.remove(PRIMARY_CALENDAR_META_CACHE_KEY);
      }
    } catch (_) {}
  }

  function hydrateMemoryMeta(meta) {
    if (!meta || typeof meta !== 'object') {
      return null;
    }
    var next = _cachedPrimaryCalendarMeta ? Object.assign({}, _cachedPrimaryCalendarMeta) : {};
    if (isValidEmailIdentity(meta.id)) {
      next.id = meta.id.trim();
    }
    if (typeof meta.timeZone === 'string' && meta.timeZone.trim()) {
      next.timeZone = meta.timeZone.trim();
      _cachedUserTimeZone = next.timeZone;
    }
    if (meta.idChecked === true) {
      next.idChecked = true;
    }
    if (!next.id && !next.timeZone && !next.idChecked) {
      return null;
    }
    _cachedPrimaryCalendarMeta = next;
    return Object.assign({}, next);
  }

  /**
   * Merges partial primary calendar metadata into module memory and UserCache (1-hour TTL).
   *
   * @param {{ id?: string, timeZone?: string, idChecked?: boolean }} partialMeta
   * @return {{ id?: string, timeZone?: string, idChecked?: boolean }|null}
   */
  function cachePrimaryCalendarMetadata(partialMeta) {
    if (!partialMeta || typeof partialMeta !== 'object') {
      return _cachedPrimaryCalendarMeta ? Object.assign({}, _cachedPrimaryCalendarMeta) : null;
    }
    var hydrated = hydrateMemoryMeta(partialMeta);
    if (hydrated) {
      writePrimaryCalendarMetaToUserCache(hydrated);
    }
    return hydrated;
  }

  /**
   * Reads cached primary calendar metadata from module memory or UserCache without
   * issuing any Calendar API RPCs.
   *
   * @return {{ id?: string, timeZone?: string, idChecked?: boolean }|null}
   */
  function getCachedPrimaryCalendarMetadata() {
    if (_cachedPrimaryCalendarMeta) {
      return Object.assign({}, _cachedPrimaryCalendarMeta);
    }
    var cached = readPrimaryCalendarMetaFromUserCache();
    if (cached) {
      return hydrateMemoryMeta(cached);
    }
    return null;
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
    var requireId = Boolean(options && options.requireId);
    var memMeta = _cachedPrimaryCalendarMeta;
    if (memMeta && (!requireId || memMeta.id || memMeta.idChecked)) {
      return Object.assign({}, memMeta);
    }

    var userCached = readPrimaryCalendarMetaFromUserCache();
    if (userCached) {
      var hydrated = hydrateMemoryMeta(userCached);
      if (hydrated && (!requireId || hydrated.id || hydrated.idChecked)) {
        return hydrated;
      }
    }

    try {
      if (
        typeof Calendar !== 'undefined' &&
        Calendar &&
        Calendar.CalendarList &&
        typeof Calendar.CalendarList.get === 'function'
      ) {
        var primaryCal = Calendar.CalendarList.get('primary', { fields: 'id,timeZone' });
        if (primaryCal && typeof primaryCal === 'object') {
          var fetched = { idChecked: true };
          if (isValidEmailIdentity(primaryCal.id)) {
            fetched.id = primaryCal.id.trim();
          }
          if (typeof primaryCal.timeZone === 'string' && primaryCal.timeZone.trim()) {
            fetched.timeZone = primaryCal.timeZone.trim();
          }
          return cachePrimaryCalendarMetadata(fetched);
        }
      }
    } catch (_) {}

    return _cachedPrimaryCalendarMeta ? Object.assign({}, _cachedPrimaryCalendarMeta) : null;
  }

  /**
   * Resets cached primary calendar metadata and timezone state.
   * Clears both module memory and CacheService.getUserCache() by default; pass
   * `{ preserveUserCache: true }` to reset only module memory (for simulating cold GAS runs).
   *
   * @param {{ preserveUserCache?: boolean }} [options]
   */
  function resetCache(options) {
    _cachedUserTimeZone = null;
    _cachedPrimaryCalendarMeta = null;
    _hourMinuteFormatterCache = Object.create(null);
    if (!options || options.preserveUserCache !== true) {
      clearPrimaryCalendarMetaFromUserCache();
    }
  }

  /**
   * Resolves the user's primary calendar timezone with fallback to Session.getScriptTimeZone()
   * and finally 'Etc/UTC'. Memoized in module scope and cached in UserCache (1-hour TTL).
   *
   * @return {string} IANA timezone identifier (e.g. 'America/New_York', 'Asia/Tokyo', 'Etc/UTC')
   */
  function resolveUserTimeZone() {
    if (typeof _cachedUserTimeZone === 'string' && _cachedUserTimeZone) {
      return _cachedUserTimeZone;
    }

    var cachedMeta = readPrimaryCalendarMetaFromUserCache();
    if (cachedMeta && typeof cachedMeta.timeZone === 'string' && cachedMeta.timeZone.trim()) {
      hydrateMemoryMeta(cachedMeta);
      return _cachedUserTimeZone;
    }

    try {
      if (
        typeof Calendar !== 'undefined' &&
        Calendar &&
        Calendar.CalendarList &&
        typeof Calendar.CalendarList.get === 'function'
      ) {
        var primaryCal = Calendar.CalendarList.get('primary', { fields: 'timeZone' });
        if (primaryCal && typeof primaryCal.timeZone === 'string' && primaryCal.timeZone.trim()) {
          var tz = primaryCal.timeZone.trim();
          cachePrimaryCalendarMetadata({ timeZone: tz });
          return tz;
        }
      }
    } catch (_) {}

    try {
      if (
        typeof Session !== 'undefined' &&
        Session &&
        typeof Session.getScriptTimeZone === 'function'
      ) {
        var scriptTz = Session.getScriptTimeZone();
        if (typeof scriptTz === 'string' && scriptTz.trim()) {
          _cachedUserTimeZone = scriptTz.trim();
          return _cachedUserTimeZone;
        }
      }
    } catch (_) {}

    _cachedUserTimeZone = 'Etc/UTC';
    return _cachedUserTimeZone;
  }

  /**
   * Extracts local wall-clock hour (0-23) and minute (0-59) for a Date in a given IANA timezone.
   *
   * @param {Date} date
   * @param {string} timeZone
   * @return {{ hour: number, minute: number }}
   */
  function getLocalHourMinute(date, timeZone) {
    var tz = typeof timeZone === 'string' && timeZone.trim() ? timeZone.trim() : 'Etc/UTC';
    try {
      if (typeof Intl !== 'undefined' && Intl.DateTimeFormat) {
        var formatter = _hourMinuteFormatterCache[tz];
        if (!formatter) {
          formatter = new Intl.DateTimeFormat('en-US', {
            timeZone: tz,
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
          });
          _hourMinuteFormatterCache[tz] = formatter;
        }
        var parts = formatter.formatToParts(date);
        var hour = NaN;
        var minute = NaN;
        for (var i = 0; i < parts.length; i++) {
          if (parts[i].type === 'hour') {
            hour = parseInt(parts[i].value, 10);
          } else if (parts[i].type === 'minute') {
            minute = parseInt(parts[i].value, 10);
          }
        }
        if (!isNaN(hour) && !isNaN(minute)) {
          if (hour === 24) hour = 0;
          return { hour: hour, minute: minute };
        }
      }
    } catch (_) {}

    return {
      hour: date.getUTCHours(),
      minute: date.getUTCMinutes(),
    };
  }

  /**
   * Normalizes an alert hour to an integer in [0, 23], defaulting to 11 (11:00 AM).
   *
   * @param {*} hour
   * @return {number}
   */
  function normalizeAlertHour(hour) {
    if (hour === null || hour === undefined || hour === '') {
      return 11;
    }
    var n = Number(hour);
    if (isFinite(n)) {
      var rounded = Math.round(n);
      if (rounded >= 0 && rounded <= 23) {
        return rounded;
      }
    }
    return 11;
  }

  /**
   * Calculates reminder minutes before a Calendar API v3 event so alerts trigger at
   * the configured alertHour (0-23) in the user's Google Calendar timezone.
   *
   * @param {Object} event Calendar v3 Event resource
   * @param {number} days Number of days before the event (0 = Same Day)
   * @param {number} [alertHour=11] Wall-clock hour (0-23)
   * @param {string} [timeZone] Optional explicit IANA timezone override
   * @return {number} Reminder offset in minutes before event start
   */
  function getReminderMinutesForHour(event, days, alertHour, timeZone) {
    var d = Number(days);
    if (isNaN(d) || d < 0) d = 0;
    var hour = normalizeAlertHour(alertHour);

    var isAllDay = Boolean(event && event.start && event.start.date && !event.start.dateTime);
    if (isAllDay) {
      // For all-day events starting at 00:00 midnight local time,
      // alertHour on d-days before is max(0, (d * 24 - alertHour) * 60) minutes.
      return Math.max(0, Math.round((d * 24 - hour) * 60));
    }

    if (event && event.start && event.start.dateTime) {
      try {
        var st = new Date(event.start.dateTime);
        if (!isNaN(st.getTime())) {
          var resolvedTz =
            (typeof timeZone === 'string' && timeZone.trim()) ||
            (event.start.timeZone &&
              typeof event.start.timeZone === 'string' &&
              event.start.timeZone.trim()) ||
            resolveUserTimeZone();
          var localParts = getLocalHourMinute(st, resolvedTz);
          var totalMinutes = d * 24 * 60 + (localParts.hour * 60 + localParts.minute) - hour * 60;
          return Math.max(0, Math.round(totalMinutes));
        }
      } catch (_) {}
    }

    return Math.max(0, Math.round((d * 24 - hour) * 60));
  }

  /**
   * Calculates reminder minutes before a Calendar API v3 event so alerts trigger at
   * 11:00 AM in the user's Google Calendar timezone.
   *
   * @param {Object} event Calendar v3 Event resource
   * @param {number} days Number of days before the event
   * @param {string} [timeZone] Optional explicit IANA timezone override
   * @return {number} Reminder offset in minutes before event start
   */
  function getReminderMinutesFor11Am(event, days, timeZone) {
    var d = Number(days);
    if (isNaN(d) || d < 0) d = 1;
    return getReminderMinutesForHour(event, d, 11, timeZone);
  }

  return {
    PRIMARY_CALENDAR_META_CACHE_KEY: PRIMARY_CALENDAR_META_CACHE_KEY,
    PRIMARY_CALENDAR_META_CACHE_TTL_SECONDS: PRIMARY_CALENDAR_META_CACHE_TTL_SECONDS,
    resetCache: resetCache,
    getPrimaryCalendarMetadata: getPrimaryCalendarMetadata,
    getCachedPrimaryCalendarMetadata: getCachedPrimaryCalendarMetadata,
    cachePrimaryCalendarMetadata: cachePrimaryCalendarMetadata,
    resolveUserTimeZone: resolveUserTimeZone,
    getLocalHourMinute: getLocalHourMinute,
    normalizeAlertHour: normalizeAlertHour,
    getReminderMinutesForHour: getReminderMinutesForHour,
    getReminderMinutesFor11Am: getReminderMinutesFor11Am,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = ReminderHelper;
}
