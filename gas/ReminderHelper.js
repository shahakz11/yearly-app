/**
 * Shared Timezone & 11:00 AM Reminder Helper (Google Apps Script & Node.js compatible)
 *
 * Resolves the user's Google Calendar timezone via the Calendar Advanced Service
 * (Calendar.CalendarList.get('primary').timeZone) with fallback to Session.getScriptTimeZone()
 * and 'Etc/UTC', and computes accurate local 11:00 AM reminder offsets for timed and all-day events.
 */

/* global Calendar, Session */

var ReminderHelper = (function () {
  var _cachedUserTimeZone = null;
  var _hourMinuteFormatterCache = Object.create(null);

  /**
   * Resets per-execution cached timezone state (intended for test isolation).
   */
  function resetCache() {
    _cachedUserTimeZone = null;
    _hourMinuteFormatterCache = Object.create(null);
  }

  /**
   * Resolves the user's primary calendar timezone with fallback to Session.getScriptTimeZone()
   * and finally 'Etc/UTC'. Memoized in module scope for the current GAS execution.
   *
   * @return {string} IANA timezone identifier (e.g. 'America/New_York', 'Asia/Tokyo', 'Etc/UTC')
   */
  function resolveUserTimeZone() {
    if (typeof _cachedUserTimeZone === 'string' && _cachedUserTimeZone) {
      return _cachedUserTimeZone;
    }

    try {
      if (
        typeof Calendar !== 'undefined' &&
        Calendar &&
        Calendar.CalendarList &&
        typeof Calendar.CalendarList.get === 'function'
      ) {
        var primaryCal = Calendar.CalendarList.get('primary');
        if (primaryCal && typeof primaryCal.timeZone === 'string' && primaryCal.timeZone.trim()) {
          _cachedUserTimeZone = primaryCal.timeZone.trim();
          return _cachedUserTimeZone;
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
    resetCache: resetCache,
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
