/**
 * Shared Batch Sync & Indexed Enrichment Helper (Google Apps Script & Node.js compatible)
 *
 * Unifies enrichment-state detection, read-only calendar detection, in-memory YYYY-MM-DD
 * primary-calendar event indexing, companion event lookup, and single-pass popup reminder
 * reconciliation across GAS batch sync paths (gas/AddOn.js).
 */

/* global Calendar */

var BatchSyncHelper = (function () {
  /**
   * Returns true when an event description already contains the current
   * Yearly / FloristOne enrichment block and does not use legacy formats.
   *
   * @param {string} notes
   * @return {boolean}
   */
  function isDescriptionEnriched(notes) {
    return Boolean(
      notes &&
      notes.indexOf('<a href="https://www.floristone.com') !== -1 &&
      notes.indexOf('🔔 Reminder') === -1 &&
      notes.indexOf('http://www.floristone.com/index.cfm') === -1 &&
      notes.indexOf('   🛒 Order on FloristOne') === -1 &&
      notes.indexOf('   https://www.floristone.com') === -1
    );
  }

  /**
   * Determines whether a CalendarList entry / calendarId represents a read-only calendar.
   *
   * @param {Object|null} calEntry CalendarListEntry
   * @param {string} [calendarId]
   * @return {boolean}
   */
  function isReadOnlyCalendar(calEntry, calendarId) {
    if (calEntry && calEntry.accessRole) {
      if (calEntry.accessRole !== 'owner' && calEntry.accessRole !== 'writer') {
        return true;
      }
    }
    var cId = String(calendarId || (calEntry && calEntry.id) || '').toLowerCase();
    if (
      cId.indexOf('contacts') !== -1 ||
      cId.indexOf('group.v.calendar.google.com') !== -1 ||
      cId.indexOf('holiday') !== -1
    ) {
      return true;
    }
    return false;
  }

  /**
   * Formats year, zero-based month, and day into YYYY-MM-DD.
   *
   * @param {number} year
   * @param {number} monthZeroBased
   * @param {number} day
   * @return {string}
   */
  function formatYmdKey(year, monthZeroBased, day) {
    var mm = String(monthZeroBased + 1);
    if (mm.length < 2) mm = '0' + mm;
    var dd = String(day);
    if (dd.length < 2) dd = '0' + dd;
    return String(year) + '-' + mm + '-' + dd;
  }

  /**
   * Extracts a YYYY-MM-DD date key from a Calendar API v3 event for in-memory indexing.
   *
   * @param {Object} event Calendar v3 Event resource
   * @return {string} YYYY-MM-DD key, or '' if unavailable
   */
  function formatEventDateKey(event) {
    if (!event || !event.start) return '';
    if (event.start.date) {
      return String(event.start.date).slice(0, 10);
    }
    if (event.start.dateTime) {
      var parsed = new Date(event.start.dateTime);
      if (!isNaN(parsed.getTime())) {
        return formatYmdKey(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
      }
    }
    return '';
  }

  /**
   * Builds an in-memory YYYY-MM-DD map of primary calendar events fetched during
   * an initial batch scan.
   *
   * @param {Array<Object>} primaryEvents
   * @return {Object<string, Array<Object>>}
   */
  function buildPrimaryEventsDateIndex(primaryEvents) {
    var index = {};
    if (!Array.isArray(primaryEvents)) return index;
    for (var i = 0; i < primaryEvents.length; i++) {
      addEventToDateIndex(index, primaryEvents[i]);
    }
    return index;
  }

  /**
   * Inserts a newly created (or scanned) primary event into the in-memory YYYY-MM-DD index.
   * Deduplicates by event.id if already present on that date.
   *
   * @param {Object<string, Array<Object>>|null} dateIndex
   * @param {Object} event
   * @param {string} [dateKeyOverride]
   * @return {Object<string, Array<Object>>|null}
   */
  function addEventToDateIndex(dateIndex, event, dateKeyOverride) {
    if (!dateIndex || typeof dateIndex !== 'object' || !event) return dateIndex;
    var key =
      typeof dateKeyOverride === 'string' && dateKeyOverride
        ? dateKeyOverride.slice(0, 10)
        : formatEventDateKey(event);
    if (!key) return dateIndex;
    if (!Object.prototype.hasOwnProperty.call(dateIndex, key) || !Array.isArray(dateIndex[key])) {
      dateIndex[key] = [];
    }
    var bucket = dateIndex[key];
    if (event.id) {
      for (var i = 0; i < bucket.length; i++) {
        if (bucket[i] && bucket[i].id === event.id) {
          return dateIndex;
        }
      }
    }
    bucket.push(event);
    return dateIndex;
  }

  /**
   * Searches a candidate list of primary calendar events for a matching companion event.
   *
   * @param {Array<Object>} candidateEvents
   * @param {Object} sourceEvent
   * @param {Object} classification
   * @return {Object|null}
   */
  function findCompanionEventInList(candidateEvents, sourceEvent, classification) {
    if (!Array.isArray(candidateEvents) || candidateEvents.length === 0) return null;

    var rawTitle = sourceEvent && sourceEvent.summary ? String(sourceEvent.summary).trim() : '';
    var searchName = ((classification && classification.recipientName) || '').toLowerCase();
    var cleanTitleWithoutEmoji = rawTitle
      .replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\s]+/u, '')
      .toLowerCase();
    var sourceId = sourceEvent && sourceEvent.id ? sourceEvent.id : null;

    for (var k = 0; k < candidateEvents.length; k++) {
      var pe = candidateEvents[k];
      if (!pe) continue;
      var pTitle = (pe.summary || '').toLowerCase();
      var pDesc = pe.description || '';
      if (!sourceId || pe.id !== sourceId) {
        if (
          (searchName && pTitle.indexOf(searchName) !== -1) ||
          (cleanTitleWithoutEmoji && pTitle.indexOf(cleanTitleWithoutEmoji) !== -1) ||
          (pDesc.indexOf('FloristOne') !== -1 &&
            ((searchName && pDesc.toLowerCase().indexOf(searchName) !== -1) ||
              (cleanTitleWithoutEmoji && pTitle.indexOf(cleanTitleWithoutEmoji) !== -1)))
        ) {
          return pe;
        }
      }
    }

    return null;
  }

  /**
   * Looks up a matching primary companion event in memory using the YYYY-MM-DD date index,
   * avoiding in-loop Calendar.Events.list('primary', ...) RPCs.
   *
   * @param {Object<string, Array<Object>>} dateIndex
   * @param {Object} sourceEvent
   * @param {Object} classification
   * @param {string} [dateKeyOverride]
   * @return {Object|null}
   */
  function findCompanionEventInIndex(dateIndex, sourceEvent, classification, dateKeyOverride) {
    if (!dateIndex || typeof dateIndex !== 'object') return null;
    var key =
      typeof dateKeyOverride === 'string' && dateKeyOverride
        ? dateKeyOverride.slice(0, 10)
        : formatEventDateKey(sourceEvent);
    if (!key || !Object.prototype.hasOwnProperty.call(dateIndex, key)) {
      return null;
    }
    return findCompanionEventInList(dateIndex[key], sourceEvent, classification);
  }

  /**
   * Returns true if the event already contains all target Yearly reminders
   * (or is silenced when remindersMuted is true, or when reminders are turned off),
   * without requiring deletion of user's custom reminders when active.
   *
   * @param {Object} event Calendar v3 Event resource
   * @param {number[]} reminders
   * @param {function(Object, number): number} getReminderMinutesFn
   * @param {Object} [options] Optional `{ remindersMuted, reminderChannel }`
   * @return {boolean}
   */
  function remindersAlreadyMatch(event, reminders, getReminderMinutesFn, options) {
    var opts = options || {};
    if (opts.remindersMuted === true) {
      return Boolean(
        event &&
        event.reminders &&
        event.reminders.useDefault === false &&
        Array.isArray(event.reminders.overrides) &&
        event.reminders.overrides.length === 0
      );
    }
    var list = Array.isArray(reminders) ? reminders : [];
    if (list.length === 0) {
      return true;
    }
    if (
      !event ||
      !event.reminders ||
      event.reminders.useDefault !== false ||
      !Array.isArray(event.reminders.overrides)
    ) {
      return false;
    }
    var existingSet = {};
    for (var i = 0; i < event.reminders.overrides.length; i++) {
      var o = event.reminders.overrides[i];
      if (!o || typeof o.minutes !== 'number') continue;
      existingSet[String(o.method || 'popup').toLowerCase() + ':' + o.minutes] = true;
    }
    if (event.reminders.overrides.length >= 5) {
      return true;
    }
    var channel =
      opts.reminderChannel === 'email' || opts.reminderChannel === 'both'
        ? opts.reminderChannel
        : 'popup';
    var methods = channel === 'both' ? ['popup', 'email'] : [channel];
    var calcFn =
      typeof getReminderMinutesFn === 'function'
        ? getReminderMinutesFn
        : function (_evt, days) {
            var d = Number(days);
            if (isNaN(d) || d < 0) d = 0;
            return Math.max(0, (d * 24 - 11) * 60);
          };
    var targetEntries = [];
    for (var j = 0; j < list.length; j++) {
      var d = Number(list[j]);
      if (isNaN(d) || d < 0) continue;
      var mins = calcFn(event, d);
      for (var mi = 0; mi < methods.length && targetEntries.length < 5; mi++) {
        targetEntries.push(methods[mi] + ':' + mins);
      }
    }
    for (var m = 0; m < targetEntries.length; m++) {
      if (!existingSet[targetEntries[m]]) return false;
    }
    return true;
  }

  /**
   * Single-pass reminder reconciliation for an editable event.
   * Checks remindersAlreadyMatch at most once and patches via Calendar.Events.patch
   * only when required.
   *
   * @param {Object} event
   * @param {number[]} reminders
   * @param {string} calendarId
   * @param {function(Object, number[], Object=): (Object|null)} buildPayloadFn
   * @param {function(Object, number): number} getReminderMinutesFn
   * @param {Object} [options] Optional `{ remindersMuted, reminderChannel }`
   * @return {boolean} true if Calendar.Events.patch was applied, false otherwise
   */
  function reconcileEventReminders(
    event,
    reminders,
    calendarId,
    buildPayloadFn,
    getReminderMinutesFn,
    options
  ) {
    if (!event || !event.id) return false;
    if (
      typeof Calendar === 'undefined' ||
      !Calendar.Events ||
      typeof Calendar.Events.patch !== 'function'
    ) {
      return false;
    }
    var opts = options || {};
    var list = Array.isArray(reminders) ? reminders : [];
    if (opts.remindersMuted !== true && list.length === 0) return false;
    if (remindersAlreadyMatch(event, list, getReminderMinutesFn, opts)) return false;

    var payload = typeof buildPayloadFn === 'function' ? buildPayloadFn(event, list, opts) : null;
    if (!payload) return false;

    var targetCalId = calendarId || event._calendarId || 'primary';
    Calendar.Events.patch({ reminders: payload }, targetCalId, event.id);
    event.reminders = payload;
    return true;
  }

  return {
    isDescriptionEnriched: isDescriptionEnriched,
    isReadOnlyCalendar: isReadOnlyCalendar,
    formatYmdKey: formatYmdKey,
    formatEventDateKey: formatEventDateKey,
    buildPrimaryEventsDateIndex: buildPrimaryEventsDateIndex,
    addEventToDateIndex: addEventToDateIndex,
    findCompanionEventInList: findCompanionEventInList,
    findCompanionEventInIndex: findCompanionEventInIndex,
    remindersAlreadyMatch: remindersAlreadyMatch,
    reconcileEventReminders: reconcileEventReminders,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = BatchSyncHelper;
}
