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

    function normalizeHttpsUrl(url) {
      if (!url) return '';
      return String(url)
        .trim()
        .replace(/^http:\/\//i, 'https://');
    }

    function getCoreEngine() {
      if (root && root.AutoGifterCore) return root.AutoGifterCore;
      try {
        return require('../core/CoreEngine.js');
      } catch (_e) {
        try {
          return require('../../shared/CoreEngine.js');
        } catch (_err) {
          throw new Error('AutoGifterCore not available');
        }
      }
    }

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

    var currentObserver = null;
    var mainContainerObserver = null;
    var debounceTimer = null;
    var cacheRefreshTimer = null;
    var lastCachedCelebrationsSignature = null;
    var cachedAffiliateId = null;
    var chipClassificationCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
    var chipToBadgeMap = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
    var badgeToChipMap = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
    var activeBadgePairs = [];
    var chipKeyCounter = 0;
    var resizeListenerAttached = false;
    var BADGE_TARGET_SIZE_PX = 24;
    var BADGE_RIGHT_INSET_PX = 2;
    var BADGE_TALL_CHIP_THRESHOLD_PX = 34;
    var BADGE_TALL_CHIP_TOP_INSET_PX = 4;
    var GIFT_HISTORY_KEY = 'autogifter_gift_history';
    var cachedGiftHistory = [];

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
      if (recId && targetId && recId === targetId) return true;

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
      if (
        typeof chrome !== 'undefined' &&
        chrome.storage &&
        chrome.storage.local &&
        typeof chrome.storage.local.get === 'function'
      ) {
        try {
          chrome.storage.local.get([GIFT_HISTORY_KEY], function (res) {
            if (res && Array.isArray(res[GIFT_HISTORY_KEY])) {
              cachedGiftHistory = res[GIFT_HISTORY_KEY];
              refreshTrackedBadgeSentStates();
            }
          });
        } catch (_) {}
      }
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
      if (
        typeof chrome !== 'undefined' &&
        chrome.storage &&
        chrome.storage.local &&
        typeof chrome.storage.local.set === 'function'
      ) {
        return new Promise(function (resolve) {
          var payload = {};
          payload[GIFT_HISTORY_KEY] = cachedGiftHistory;
          try {
            chrome.storage.local.set(payload, function () {
              resolve(cachedGiftHistory);
            });
          } catch (_) {
            resolve(cachedGiftHistory);
          }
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
            // Swallow runtime.lastError if background worker is unavailable
            if (chrome.runtime && chrome.runtime.lastError) {
              return;
            }
          });
        } catch (_) {}
      }
    }

    async function markGiftSentFromModal(payload) {
      var storage = getStorageHelper();
      var entry = {
        eventId: String(payload.eventId || '').trim(),
        calendarId: String(payload.calendarId || 'primary').trim(),
        recipientName: String(payload.recipientName || 'Friend').trim(),
        celebrationType: String(payload.celebrationType || 'birthday').trim(),
        eventDate: String(payload.eventDate || '').trim(),
        year: resolveEventYear(payload),
        giftName: String(payload.giftName || '').trim(),
        brand: String(payload.brand || 'FloristOne').trim(),
        timestamp: new Date().toISOString(),
        status: 'sent',
      };

      if (storage && typeof storage.markCelebrationSent === 'function') {
        var res = await storage.markCelebrationSent(
          {
            id: entry.eventId,
            calendarId: entry.calendarId,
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
        return !matchesGiftRecord(rec, entry);
      });
      filtered.unshift(entry);
      await persistGiftHistoryFromContent(filtered);
      notifyBackgroundReminderUpdate('SUPPRESS_EVENT_REMINDERS', {
        id: entry.eventId,
        calendarId: entry.calendarId,
        recipientName: entry.recipientName,
        date: entry.eventDate,
      });
      refreshTrackedBadgeSentStates();
      return entry;
    }

    async function undoGiftSentFromModal(payload) {
      var storage = getStorageHelper();
      var query = {
        eventId: String(payload.eventId || '').trim(),
        calendarId: String(payload.calendarId || 'primary').trim(),
        recipientName: String(payload.recipientName || 'Friend').trim(),
        eventDate: String(payload.eventDate || '').trim(),
        year: resolveEventYear(payload),
      };

      if (storage && typeof storage.undoCelebrationSent === 'function') {
        await storage.undoCelebrationSent(
          {
            id: query.eventId,
            calendarId: query.calendarId,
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

      if (typeof chrome !== 'undefined' && chrome.storage) {
        if (chrome.storage.local && chrome.storage.local.get) {
          try {
            chrome.storage.local.get(['floristAffiliateId'], function (res) {
              if (res && res.floristAffiliateId && String(res.floristAffiliateId).trim()) {
                cachedAffiliateId = String(res.floristAffiliateId).trim();
              }
            });
          } catch (_) {}
        }
        if (chrome.storage.sync && chrome.storage.sync.get) {
          try {
            chrome.storage.sync.get(['floristAffiliateId'], function (res) {
              if (res && res.floristAffiliateId && String(res.floristAffiliateId).trim()) {
                cachedAffiliateId = String(res.floristAffiliateId).trim();
              }
            });
          } catch (_) {}
        }
      }
    }

    function getConfiguredAffiliateId(core, explicitAffiliateId) {
      if (explicitAffiliateId && String(explicitAffiliateId).trim()) {
        return String(explicitAffiliateId).trim();
      }
      if (cachedAffiliateId) {
        return cachedAffiliateId;
      }
      return (core && core.FLORIST_ONE_AFFILIATE_ID) || '2026097209';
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
        if (changes && changes.autogifter_gift_history) {
          var nextHist = changes.autogifter_gift_history.newValue;
          cachedGiftHistory = Array.isArray(nextHist) ? nextHist : [];
          refreshTrackedBadgeSentStates();
        }
      });
    }
    loadConfiguredAffiliateId();
    loadGiftHistoryCache();

    function stripTimeAndDatePrefixes(str) {
      if (!str) return '';
      var s = str.trim();
      // 1. Remove range prefixes with multilingual prepositions:
      // e.g. "De 6pm a 7pm ", "De 18:00 a 19:00 ", "Das 18:00 às 19:00 ", "From 6pm to 7pm ", "Von 18:00 bis 19:00 "
      s = s.replace(
        /^(?:de|from|von|das|du|בין|מ)\s+\d{1,2}(?::\d{2})?\s*(?:[a-z]{0,2})?\s+(?:a|to|bis|às|à|au|ל|עד|–|-)\s+\d{1,2}(?::\d{2})?\s*(?:[a-z]{0,2})?\s*[,:–—-]?\s*/i,
        ''
      );
      // 2. Remove standard time ranges e.g. "6:00pm - 7:00pm ", "18:00 – 19:00 ", "6pm to 7pm "
      s = s.replace(
        /^\d{1,2}(?::\d{2})?\s*(?:am|pm|AM|PM)?\s*(?:[-–—]|to|a)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm|AM|PM)?\s*[,:–—-]?\s*/i,
        ''
      );
      // 3. Remove single time prefix e.g. "6:00 PM, ", "6pm ", "18:00 "
      s = s.replace(/^\d{1,2}(?::\d{2})?\s*(?:am|pm|AM|PM)\s*[,:–—-]?\s*/i, '');
      s = s.replace(/^\d{1,2}:\d{2}\s*[,:–—-]?\s*/i, '');
      // 4. Remove leading weekdays e.g. "Wednesday, ", "Mon, "
      s = s.replace(
        /^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun|lunes|martes|miércoles|miercoles|jueves|viernes|sábado|sabado|domingo)\s*[,:–—-]?\s*/i,
        ''
      );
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
          if (/^(?:calendario|calendar)\s*:/i.test(seg)) continue;
          if (
            /^(?:sin ubicación|sin ubicacion|no location|sin invitados|no attendees|organizador|organizer)/i.test(
              seg
            )
          )
            continue;
          if (isDateOnly(seg) || isTimeOnly(seg)) continue;
          if (
            /\d{1,2}\s+de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)/i.test(
              seg
            )
          )
            continue;
          if (
            /(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}/i.test(
              seg
            )
          )
            continue;

          // If this segment has celebration emoji or keyword, prioritize it
          if (
            /[\u{1F000}-\u{1FFFF}]|🎂|💍|🎉|🎈|birthday|bday|cumpleaños|anniversary|milestone/iu.test(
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

      // 2. Strip embedded "Todo el día", "All day", "Allday", "All-day" (even attached to words like "Omer ArvivTodo el día")
      s = s.replace(/(?:todo el d[ií]a|all[\s-]?day)/gi, ' ');

      // 3. Strip time and date prefixes
      s = stripTimeAndDatePrefixes(s);

      // 4. Strip trailing metadata patterns
      s = s.replace(
        /[\s–—-]+(?:sin ubicación|sin ubicacion|no location|todo el d[ií]a|all[\s-]?day).*$/i,
        ''
      );
      s = s.replace(/\s+/g, ' ').trim();

      return s;
    }

    function isMetadataSegment(str) {
      if (!str) return true;
      var lower = str.toLowerCase().trim();
      if (lower === 'sin ubicación' || lower === 'sin ubicacion' || lower === 'no location')
        return true;
      if (
        lower === 'todo el día' ||
        lower === 'todo el dia' ||
        lower === 'all day' ||
        lower === 'allday'
      )
        return true;
      if (isDateOnly(lower) || isTimeOnly(lower)) return true;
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

    function isDateOnly(str) {
      return /^(?:(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|january|february|march|april|may|june|july|august|september|october|november|december|lunes|martes|miércoles|miercoles|jueves|viernes|sábado|sabado|domingo)\b(?:\s+\d{1,2}(?:st|nd|rd|th)?)?(?:,?\s*\d{4})?|\d{1,2}(?:st|nd|rd|th)?(?:\s+de\s+[a-záéíóú]+)?(?:,?\s*\d{4})?|\d{4})$/i.test(
        str.trim()
      );
    }

    var MONTH_NAME_MAP = {
      jan: 1,
      january: 1,
      enero: 1,
      janvier: 1,
      feb: 2,
      february: 2,
      febrero: 2,
      fevrier: 2,
      février: 2,
      mar: 3,
      march: 3,
      marzo: 3,
      mars: 3,
      apr: 4,
      april: 4,
      abril: 4,
      avril: 4,
      may: 5,
      mayo: 5,
      mai: 5,
      jun: 6,
      june: 6,
      junio: 6,
      juin: 6,
      jul: 7,
      july: 7,
      julio: 7,
      juillet: 7,
      aug: 8,
      august: 8,
      agosto: 8,
      aout: 8,
      août: 8,
      sep: 9,
      sept: 9,
      september: 9,
      septiembre: 9,
      septembre: 9,
      oct: 10,
      october: 10,
      octubre: 10,
      octobre: 10,
      nov: 11,
      november: 11,
      noviembre: 11,
      novembre: 11,
      dec: 12,
      december: 12,
      diciembre: 12,
      decembre: 12,
      décembre: 12,
    };

    function padTwo(n) {
      return n < 10 ? '0' + n : String(n);
    }

    function formatLocalDateIso(d) {
      return d.getFullYear() + '-' + padTwo(d.getMonth() + 1) + '-' + padTwo(d.getDate());
    }

    function buildValidDateResult(year, month, day, refDate) {
      if (month < 1 || month > 12 || day < 1 || day > 31) return null;
      var candidate = new Date(year, month - 1, day, 12, 0, 0);
      if (
        candidate.getFullYear() !== year ||
        candidate.getMonth() !== month - 1 ||
        candidate.getDate() !== day
      ) {
        return null;
      }
      var eventUtc = Date.UTC(year, month - 1, day);
      var refUtc = Date.UTC(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
      var daysUntil = Math.round((eventUtc - refUtc) / 86400000);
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

      // 2. English Month Day[, Year] (e.g. "October 2, 2026", "Dec 12", "Oct 16, 2026")
      var enMonthFirst = text.match(
        /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/i
      );
      if (enMonthFirst) {
        var m1 = MONTH_NAME_MAP[enMonthFirst[1].toLowerCase()];
        var d1 = parseInt(enMonthFirst[2], 10);
        var y1 = enMonthFirst[3] ? parseInt(enMonthFirst[3], 10) : refDate.getFullYear();
        var enRes = buildValidDateResult(y1, m1, d1, refDate);
        if (enRes) return enRes;
      }

      // 3. Spanish / French / Day-first formats (e.g. "14 de octubre de 2026", "15 octobre 2026", "2 October 2026")
      var dayFirst = text.match(
        /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:de\s+)?(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|janvier|f[eé]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[eé]cembre)\.?(?:\s+(?:de\s+)?(\d{4}))?\b/i
      );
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

    function extractEventDateFromChip(chip, referenceDate) {
      var refDate =
        referenceDate instanceof Date && !isNaN(referenceDate.getTime())
          ? referenceDate
          : referenceDate
            ? new Date(referenceDate)
            : new Date();
      if (isNaN(refDate.getTime())) {
        refDate = new Date();
      }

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

    function positionBadgeForChip(chip, badge) {
      if (!chip || !badge || !badge.style) return;
      var hasOffsetGeometry =
        typeof chip.offsetLeft === 'number' &&
        typeof chip.offsetTop === 'number' &&
        typeof chip.offsetWidth === 'number';
      if (!hasOffsetGeometry) return;

      var left = Math.max(
        chip.offsetLeft,
        chip.offsetLeft + chip.offsetWidth - BADGE_TARGET_SIZE_PX - BADGE_RIGHT_INSET_PX
      );
      var top = chip.offsetTop;
      if (typeof chip.offsetHeight === 'number' && chip.offsetHeight > 0) {
        if (chip.offsetHeight <= BADGE_TALL_CHIP_THRESHOLD_PX) {
          top = chip.offsetTop + Math.round((chip.offsetHeight - BADGE_TARGET_SIZE_PX) / 2);
        } else {
          top = chip.offsetTop + BADGE_TALL_CHIP_TOP_INSET_PX;
        }
      }

      badge.style.left = left + 'px';
      badge.style.top = top + 'px';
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

    function repositionTrackedBadges() {
      pruneOrphanedBadges();
      for (var i = 0; i < activeBadgePairs.length; i++) {
        positionBadgeForChip(activeBadgePairs[i].chip, activeBadgePairs[i].badge);
      }
    }

    function injectBadge(chip, classification, rawTitle, eventDateInfo) {
      if (!chip || !classification || !chip.parentNode) return null;

      var existingBadge = findBadgeForChip(chip);
      if (existingBadge) {
        var existingEventId =
          typeof chip.getAttribute === 'function' ? chip.getAttribute('data-eventid') || '' : '';
        var existingSentRecord = findGiftSentRecordForEvent({
          eventId: existingEventId,
          recipientName: classification.recipientName || '',
          eventDate:
            eventDateInfo && eventDateInfo.extracted
              ? eventDateInfo.date
              : existingBadge.dataset && existingBadge.dataset.eventDate
                ? existingBadge.dataset.eventDate
                : '',
        });
        applyBadgeSentState(existingBadge, classification.recipientName || '', existingSentRecord);
        positionBadgeForChip(chip, existingBadge);
        return null;
      }

      var chipKey = getChipBadgeKey(chip);
      var dateInfo = eventDateInfo || extractEventDateFromChip(chip);
      var chipEventId =
        typeof chip.getAttribute === 'function' ? chip.getAttribute('data-eventid') || '' : '';
      var sentRecord = findGiftSentRecordForEvent({
        eventId: chipEventId,
        recipientName: classification.recipientName || '',
        eventDate: dateInfo && dateInfo.extracted ? dateInfo.date : '',
      });

      var badge = document.createElement('button');
      badge.type = 'button';
      badge.setAttribute('type', 'button');
      badge.className = 'autogifter-badge';
      badge.setAttribute('data-autogifter-for', chipKey);

      var iconSpan = document.createElement('span');
      iconSpan.setAttribute('aria-hidden', 'true');
      iconSpan.textContent = '🎁';
      badge.appendChild(iconSpan);

      badge.dataset.eventId = chipEventId;
      badge.dataset.recipientName = classification.recipientName || '';
      badge.dataset.celebrationType = classification.celebrationType || '';
      badge.dataset.occasionCategory = classification.occasionCategory || '';
      badge.dataset.confidenceScore = String(classification.confidenceScore || 0);
      badge.dataset.eventTitle = rawTitle || '';
      if (dateInfo && dateInfo.extracted && dateInfo.date) {
        badge.dataset.eventDate = dateInfo.date;
      }

      applyBadgeSentState(badge, classification.recipientName || '', sentRecord);

      badge.addEventListener('click', function (e) {
        e.stopPropagation();
        e.preventDefault();
        openGiftModal({
          eventId: chipEventId,
          recipientName: classification.recipientName || 'Friend',
          celebrationType: classification.celebrationType || 'birthday',
          occasionCategory: classification.occasionCategory,
          confidenceScore: classification.confidenceScore,
          rawTitle: rawTitle,
          eventDate: dateInfo && dateInfo.extracted ? dateInfo.date : undefined,
          daysUntil: dateInfo && dateInfo.extracted ? dateInfo.daysUntil : undefined,
          triggerElement: badge,
        });
      });

      chip.parentNode.insertBefore(badge, getNextSiblingNode(chip));

      chip.setAttribute('data-autogifter-injected', 'true');
      chip.setAttribute('data-yearly-badge', 'true');
      registerBadgePair(chip, badge);
      positionBadgeForChip(chip, badge);

      return badge;
    }

    function getTelemetry() {
      if (typeof AutoGifterTelemetry !== 'undefined') return AutoGifterTelemetry;
      if (typeof window !== 'undefined' && window.AutoGifterTelemetry)
        return window.AutoGifterTelemetry;
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterTelemetry)
        return globalThis.AutoGifterTelemetry;
      try {
        return require('../core/telemetry.js');
      } catch (_e) {
        return null;
      }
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
      chipClassificationCache.set(chip, {
        signature: getChipRawSignature(chip),
        title: title,
        result: result,
        badged: Boolean(badged),
      });
    }

    function classifyChipWithCache(chip, core) {
      var signature = getChipRawSignature(chip);
      if (chipClassificationCache) {
        var cached = chipClassificationCache.get(chip);
        if (cached && cached.signature === signature) {
          return {
            title: cached.title,
            result: cached.result,
            badged: cached.badged,
            cacheHit: true,
          };
        }
      }

      var title = extractTitleFromChip(chip);
      var result = title ? core.classifyEvent(title) : null;
      var entry = {
        signature: signature,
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

    function persistCelebrationsCache(celebrations) {
      if (
        !Array.isArray(celebrations) ||
        celebrations.length === 0 ||
        typeof chrome === 'undefined' ||
        !chrome.storage ||
        !chrome.storage.local ||
        typeof chrome.storage.local.set !== 'function'
      ) {
        return false;
      }

      var signature = serializeCelebrationsSignature(celebrations);
      if (signature && signature === lastCachedCelebrationsSignature) {
        return false;
      }

      if (typeof chrome.storage.local.get === 'function') {
        try {
          chrome.storage.local.get(['autogifter_cached_celebrations'], function (res) {
            var existing = res && res.autogifter_cached_celebrations;
            if (hasDatedOAuthCache(existing)) {
              return;
            }
            if (signature && serializeCelebrationsSignature(existing) === signature) {
              lastCachedCelebrationsSignature = signature;
              return;
            }
            lastCachedCelebrationsSignature = signature;
            chrome.storage.local.set(
              { autogifter_cached_celebrations: celebrations },
              function () {}
            );
          });
          return true;
        } catch (_) {
          return false;
        }
      }

      lastCachedCelebrationsSignature = signature;
      chrome.storage.local.set({ autogifter_cached_celebrations: celebrations }, function () {});
      return true;
    }

    function scanCalendarChips(rootElement, options) {
      var opts = options || {};
      var shouldInject = opts.injectBadges !== false;
      var shouldCollect = opts.collectCelebrations === true;
      var referenceDate = opts.referenceDate;
      var rootEl = rootElement || (typeof document !== 'undefined' ? document.body : null);
      if (!rootEl) return { injectedCount: 0, celebrations: [] };

      var chips = getCalendarDomAdapter().findEventChips(rootEl);

      if (shouldInject) {
        pruneOrphanedBadges();
      }

      var core = getCoreEngine();
      var injectedCount = 0;
      var celebrations = [];
      var seenKeys = {};
      var suggestedBrand = null;

      for (var i = 0; i < chips.length; i++) {
        var chip = chips[i];
        var classified = classifyChipWithCache(chip, core);
        var title = classified.title;
        var result = classified.result;

        if (!title || !result || !result.isCelebration) {
          if (shouldInject && (!classified.cacheHit || classified.badged)) {
            var hasStaleBadge =
              Boolean(findBadgeForChip(chip)) ||
              chip.getAttribute('data-autogifter-injected') === 'true' ||
              chip.getAttribute('data-yearly-badge') === 'true';
            if (hasStaleBadge && removeStaleBadge(chip)) {
              updateChipCacheEntry(chip, title, result, false);
            }
          }
          continue;
        }

        var needsBadgeInjection = false;
        if (shouldInject) {
          var existingBadge = findBadgeForChip(chip);
          var hasInjectedAttr =
            chip.getAttribute('data-autogifter-injected') === 'true' ||
            chip.getAttribute('data-yearly-badge') === 'true';
          if (existingBadge && hasInjectedAttr) {
            positionBadgeForChip(chip, existingBadge);
            if (!classified.cacheHit || !classified.badged) {
              updateChipCacheEntry(chip, title, result, true);
            }
          } else {
            needsBadgeInjection = true;
          }
        }

        var eventDateInfo = null;
        if (needsBadgeInjection || shouldCollect) {
          eventDateInfo = extractEventDateFromChip(chip, referenceDate);
        }

        if (needsBadgeInjection) {
          var badge = injectBadge(chip, result, title, eventDateInfo);
          if (badge) {
            injectedCount++;
            updateChipCacheEntry(chip, title, result, true);
          }
        }

        if (shouldCollect) {
          var eventId = chip.getAttribute('data-eventid') || 'dom-evt-' + i;
          var rName = result.recipientName || result.name || 'Friend';
          var cType = result.celebrationType || result.type || 'birthday';
          var occasionCategory =
            result.occasionCategory ||
            (core.resolveOccasionCategory
              ? core.resolveOccasionCategory(cType, title)
              : 'everyday');
          var dateInfo = extractDateFromChip(chip, referenceDate);
          var dedupKey = rName + '_' + cType + '_' + occasionCategory + '_' + (dateInfo.date || '');
          if (seenKeys[dedupKey]) continue;
          seenKeys[dedupKey] = true;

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

      if (shouldCollect) {
        persistCelebrationsCache(celebrations);
      }

      return { injectedCount: injectedCount, celebrations: celebrations };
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

    function closeGiftModal() {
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
      var existing = document.getElementById('autogifter-modal');
      if (existing && existing.parentNode) {
        existing.parentNode.removeChild(existing);
      }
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
      var activeRegion =
        core && typeof core.detectUserRegion === 'function'
          ? core.detectUserRegion(params.region || params.locale)
          : 'US';
      var selectedAmount = params.suggestedAmount || (core && core.DEFAULT_GIFT_CARD_AMOUNT) || 25;
      var standardAmounts =
        core && Array.isArray(core.STANDARD_AMOUNTS) ? core.STANDARD_AMOUNTS : [15, 25, 50, 100];
      var affiliateId = getConfiguredAffiliateId(core, params.affiliateId);
      var eventIdParam = params.eventId || params.id || '';
      var calendarIdParam = params.calendarId || 'primary';
      var eventDateParam = params.eventDate || params.date || '';
      var nowParam = params.now;
      var modalSentRecord = findGiftSentRecordForEvent({
        eventId: eventIdParam,
        recipientName: recipientName,
        eventDate: eventDateParam,
      });

      function getModalDeliveryPolicy() {
        if (core && typeof core.evaluateDeliveryPolicy === 'function') {
          return core.evaluateDeliveryPolicy({
            eventDate: eventDateParam,
            region: activeRegion,
            now: nowParam,
          });
        }
        return {
          region: activeRegion,
          isNorthAmerica: activeRegion === 'US' || activeRegion === 'CA',
          regionScope: 'US and Canada',
          serviceFeeDisclosure: 'Service fee applies at checkout',
          scopeAndFeeNotice: 'US & Canada local florist delivery · Service fee applies at checkout',
          eventDate: eventDateParam || '',
          cutoffStatus: 'unknown',
          cutoffNotice:
            'Same-day delivery available Mon–Fri before 3:00 PM & Sat before 2:00 PM recipient time',
          isPastCutoff: false,
          recommendDigitalGiftCard: activeRegion !== 'US' && activeRegion !== 'CA',
          digitalFallbackCta: 'Delivering outside US or Canada? Switch to digital gift cards',
        };
      }

      var initialDeliveryPolicy = getModalDeliveryPolicy();
      var deliveryDateForUrls =
        initialDeliveryPolicy && initialDeliveryPolicy.eventDate
          ? initialDeliveryPolicy.eventDate
          : undefined;

      var bestsellers = core.getBestsellers ? core.getBestsellers(occasionCategory, 5) : [];
      var selectedItem = bestsellers.length > 0 ? bestsellers[0] : null;
      var selectedItemId = selectedItem ? selectedItem.id : 'B07';
      var selectedPartner = null;
      var activeTab = 'flowers';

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

      function showQuickLogPrompt(bouquetName) {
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
          modalSentRecord = await markGiftSentFromModal({
            eventId: eventIdParam,
            calendarId: calendarIdParam,
            recipientName: recipientName,
            celebrationType: celebrationType,
            eventDate: eventDateParam,
            giftName: bouquetName || '',
            brand: 'FloristOne',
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
          var sentDetail = modalSentRecord.giftName || modalSentRecord.brand || '';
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
            await undoGiftSentFromModal({
              eventId: eventIdParam,
              calendarId: calendarIdParam,
              recipientName: recipientName,
              eventDate: eventDateParam,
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
          pendingText.textContent = 'Already ordered a gift? Pause 7d & 3d reminders.';

          var markBtn = document.createElement('button');
          markBtn.type = 'button';
          markBtn.className = 'autogifter-btn-mark-sent';
          markBtn.dataset.action = 'modal-mark-sent';
          markBtn.textContent = '✓ Mark as Sent';
          markBtn.addEventListener('click', async function (ev) {
            ev.stopPropagation();
            markBtn.disabled = true;
            markBtn.textContent = 'Saving...';
            modalSentRecord = await markGiftSentFromModal({
              eventId: eventIdParam,
              calendarId: calendarIdParam,
              recipientName: recipientName,
              celebrationType: celebrationType,
              eventDate: eventDateParam,
              giftName: selectedItem && selectedItem.name ? selectedItem.name : '',
              brand: 'FloristOne',
            });
            quickLogPrompt.classList.add('autogifter-panel-hidden');
            renderGiftStatusBar();
          });

          giftStatusBar.appendChild(pendingText);
          giftStatusBar.appendChild(markBtn);
        }
      }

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

      var browseUrl = normalizeHttpsUrl(
        core && typeof core.getFloristOneBrowseUrl === 'function'
          ? core.getFloristOneBrowseUrl({
              surface: 'ext_modal',
              occasion: celebrationType,
              slot: 'browse',
              affiliateId: affiliateId,
            })
          : 'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=' +
              encodeURIComponent(affiliateId)
      );

      // =========================================================================
      // LEFT COLUMN (TOP): PERSONALIZED GREETING COMPOSER & 1-TAP SHARE BAR
      // =========================================================================
      var greetingTones = ['warm', 'fun', 'formal'];
      var toneLabels = { warm: 'Warm', fun: 'Fun', formal: 'Formal' };
      var relationshipOptions = [
        { value: 'friend', label: 'Friend' },
        { value: 'family', label: 'Family' },
        { value: 'partner', label: 'Partner' },
        { value: 'colleague', label: 'Colleague' },
        { value: 'client', label: 'Client' },
      ];
      var toneIndex = 0;
      var activeTone = greetingTones[0];
      var activeRelationship = 'friend';

      function generateCurrentGreeting() {
        if (core && typeof core.generateGreeting === 'function') {
          return core.generateGreeting({
            recipientName: recipientName,
            celebrationType: celebrationType,
            tone: activeTone,
            relationship: activeRelationship,
          });
        }
        return 'Happy ' + celebrationType + ', ' + recipientName + '! 🎉';
      }

      var greetingSection = document.createElement('section');
      greetingSection.className = 'autogifter-section autogifter-greeting-section';

      var greetingTitle = document.createElement('h4');
      greetingTitle.className = 'autogifter-column-title';
      greetingTitle.textContent = 'Personalized Greeting';
      greetingSection.appendChild(greetingTitle);

      // Tone Pills + Relationship Dropdown Row
      var controlsRow = document.createElement('div');
      controlsRow.className = 'autogifter-greeting-controls';

      var tonePillsGroup = document.createElement('div');
      tonePillsGroup.className = 'autogifter-tone-pills';
      tonePillsGroup.setAttribute('role', 'group');
      tonePillsGroup.setAttribute('aria-label', 'Message tone');

      var toneButtons = [];
      greetingTones.forEach(function (tone, idx) {
        var tBtn = document.createElement('button');
        tBtn.type = 'button';
        tBtn.className = 'autogifter-tone-pill' + (tone === activeTone ? ' active' : '');
        tBtn.dataset.tone = tone;
        tBtn.setAttribute('aria-pressed', tone === activeTone ? 'true' : 'false');
        tBtn.textContent = toneLabels[tone];
        tBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          toneIndex = idx;
          activeTone = tone;
          updateTonePills();
          greetingTextarea.value = generateCurrentGreeting();
          updateShareLinks();
        });
        toneButtons.push(tBtn);
        tonePillsGroup.appendChild(tBtn);
      });

      function updateTonePills() {
        for (var i = 0; i < toneButtons.length; i++) {
          var isCurrent = toneButtons[i].dataset.tone === activeTone;
          if (isCurrent) {
            toneButtons[i].classList.add('active');
            toneButtons[i].setAttribute('aria-pressed', 'true');
          } else {
            toneButtons[i].classList.remove('active');
            toneButtons[i].setAttribute('aria-pressed', 'false');
          }
        }
      }

      var relationshipSelect = document.createElement('select');
      relationshipSelect.className = 'autogifter-relationship-select';
      relationshipSelect.setAttribute('aria-label', 'Relationship');
      relationshipOptions.forEach(function (opt) {
        var optionEl = document.createElement('option');
        optionEl.value = opt.value;
        optionEl.textContent = opt.label;
        if (opt.value === activeRelationship) {
          optionEl.selected = true;
        }
        relationshipSelect.appendChild(optionEl);
      });
      relationshipSelect.value = activeRelationship;
      relationshipSelect.addEventListener('change', function (e) {
        e.stopPropagation();
        activeRelationship = relationshipSelect.value || 'friend';
        greetingTextarea.value = generateCurrentGreeting();
        updateShareLinks();
      });

      controlsRow.appendChild(tonePillsGroup);
      controlsRow.appendChild(relationshipSelect);
      greetingSection.appendChild(controlsRow);

      // Editable Message Card with Regenerate Button
      var messageCard = document.createElement('div');
      messageCard.className = 'autogifter-message-card';

      var greetingHeaderRow = document.createElement('div');
      greetingHeaderRow.className = 'autogifter-greeting-header';
      var greetingLabel = document.createElement('span');
      greetingLabel.className = 'autogifter-section-label';
      greetingLabel.textContent = 'Message';
      var regenBtn = document.createElement('button');
      regenBtn.type = 'button';
      regenBtn.className = 'autogifter-btn-regenerate';
      regenBtn.textContent = '🔄 Regenerate';
      greetingHeaderRow.appendChild(greetingLabel);
      greetingHeaderRow.appendChild(regenBtn);

      var greetingTextarea = document.createElement('textarea');
      greetingTextarea.className = 'autogifter-greeting-input';
      greetingTextarea.rows = 4;
      greetingTextarea.setAttribute('aria-label', 'Personalized greeting');
      greetingTextarea.value = generateCurrentGreeting();

      messageCard.appendChild(greetingHeaderRow);
      messageCard.appendChild(greetingTextarea);
      greetingSection.appendChild(messageCard);

      // One-Tap Share Action Bar: Copy, WhatsApp, Email
      var shareRow = document.createElement('div');
      shareRow.className = 'autogifter-share-row';

      var copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'autogifter-btn-copy';
      copyBtn.textContent = '📋 Copy';

      var whatsappLink = document.createElement('a');
      whatsappLink.className = 'autogifter-btn-whatsapp';
      whatsappLink.target = '_blank';
      whatsappLink.rel = 'noopener noreferrer';
      whatsappLink.textContent = '💬 WhatsApp';

      var emailLink = document.createElement('a');
      emailLink.className = 'autogifter-btn-email';
      emailLink.textContent = '✉️ Email';

      function getActiveShareContext() {
        if (selectedPartner && core && typeof core.buildPartnerUrl === 'function') {
          var partnerShareUrl = core.buildPartnerUrl(selectedPartner.id, {
            amount: selectedAmount,
            surface: 'chrome_modal',
            occasion: celebrationType,
            recipientName: recipientName,
          });
          if (partnerShareUrl) {
            return {
              giftLink: normalizeHttpsUrl(partnerShareUrl),
              brandName: selectedPartner.name,
              amount: selectedAmount,
            };
          }
        }
        if (selectedItem) {
          var selectedSlot = 'slot1';
          for (var bi = 0; bi < bestsellers.length; bi++) {
            if (bestsellers[bi] && bestsellers[bi].id === selectedItem.id) {
              selectedSlot = 'slot' + (bi + 1);
              break;
            }
          }
          var rawBouquetUrl =
            core && typeof core.getFloristOneCartUrl === 'function'
              ? core.getFloristOneCartUrl(selectedItem.id, {
                  affiliateId: affiliateId,
                  surface: 'ext_modal',
                  occasion: celebrationType,
                  slot: selectedSlot,
                })
              : selectedItem.cartUrl || '';
          return {
            giftLink: normalizeHttpsUrl(rawBouquetUrl || selectedItem.cartUrl || ''),
            brandName: undefined,
            amount: undefined,
          };
        }
        return {
          giftLink: '',
          brandName: undefined,
          amount: undefined,
        };
      }

      function updateShareLinks() {
        var msg = greetingTextarea.value || '';
        var ctx = getActiveShareContext();
        var shareOptions = {
          greeting: msg,
          giftLink: ctx.giftLink,
          brandName: ctx.brandName,
          amount: ctx.amount,
        };
        var waUrl =
          core && typeof core.buildWhatsAppShareUrl === 'function'
            ? core.buildWhatsAppShareUrl(shareOptions)
            : 'https://api.whatsapp.com/send?text=' +
              encodeURIComponent(msg + (ctx.giftLink ? '\n' + ctx.giftLink : ''));
        whatsappLink.href = waUrl;
        whatsappLink.setAttribute('href', waUrl);

        var emailSubject =
          celebrationType === 'sympathy'
            ? 'Thinking of you, ' + recipientName
            : celebrationType === 'get_well'
              ? 'Get Well Soon, ' + recipientName
              : celebrationType === 'thank_you'
                ? 'Thank You, ' + recipientName + '!'
                : celebrationType === 'memorial_day'
                  ? 'Memorial Day Wishes, ' + recipientName
                  : 'Happy ' +
                    (celebrationType === 'anniversary' ? 'Anniversary' : 'Celebration') +
                    ', ' +
                    recipientName +
                    '!';
        var mailUrl =
          core && typeof core.buildEmailShareUrl === 'function'
            ? core.buildEmailShareUrl({
                greeting: msg,
                giftLink: ctx.giftLink,
                brandName: ctx.brandName,
                amount: ctx.amount,
                subject: emailSubject,
              })
            : 'mailto:?subject=' +
              encodeURIComponent(emailSubject) +
              '&body=' +
              encodeURIComponent(msg);
        emailLink.href = mailUrl;
        emailLink.setAttribute('href', mailUrl);
      }
      updateShareLinks();

      copyBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        var textToCopy = greetingTextarea.value || '';
        if (
          typeof navigator !== 'undefined' &&
          navigator.clipboard &&
          typeof navigator.clipboard.writeText === 'function'
        ) {
          try {
            Promise.resolve(navigator.clipboard.writeText(textToCopy)).catch(function () {});
          } catch (_) {}
        }
        copyBtn.textContent = '✓ Copied!';
        copyBtn.classList.add('copied');
        setTimeout(function () {
          copyBtn.textContent = '📋 Copy';
          copyBtn.classList.remove('copied');
        }, 1500);
      });

      whatsappLink.addEventListener('click', function (e) {
        e.stopPropagation();
      });

      emailLink.addEventListener('click', function (e) {
        e.stopPropagation();
      });

      regenBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        toneIndex = (toneIndex + 1) % greetingTones.length;
        activeTone = greetingTones[toneIndex];
        updateTonePills();
        greetingTextarea.value = generateCurrentGreeting();
        updateShareLinks();
      });

      greetingTextarea.addEventListener('input', function () {
        updateShareLinks();
      });

      shareRow.appendChild(copyBtn);
      shareRow.appendChild(whatsappLink);
      shareRow.appendChild(emailLink);
      greetingSection.appendChild(shareRow);

      // =========================================================================
      // OPTIONAL GIFT (GIFT CARDS VS BOUQUETS) & PINNED CATEGORY TABS
      // =========================================================================
      var giftColumn = document.createElement('section');
      giftColumn.className = 'autogifter-gift-column';

      // Tiered Category Tabs (pinned above .autogifter-modal-body)
      var tabsRow = document.createElement('div');
      tabsRow.className = 'autogifter-tabs-row';
      tabsRow.setAttribute('role', 'tablist');
      tabsRow.setAttribute('aria-label', 'Gift categories');

      var giftCardsTabBtn = document.createElement('button');
      giftCardsTabBtn.id = 'autogifter-tab-giftcards';
      giftCardsTabBtn.type = 'button';
      giftCardsTabBtn.className = 'autogifter-tab-btn active';
      giftCardsTabBtn.dataset.tab = 'giftcards';
      giftCardsTabBtn.setAttribute('role', 'tab');
      giftCardsTabBtn.setAttribute('aria-selected', 'true');
      giftCardsTabBtn.setAttribute('aria-controls', 'autogifter-panel-giftcards');
      giftCardsTabBtn.setAttribute('tabindex', '0');
      giftCardsTabBtn.textContent = '🎁 Digital Gift Cards ($15–$100)';

      var flowersTabBtn = document.createElement('button');
      flowersTabBtn.id = 'autogifter-tab-flowers';
      flowersTabBtn.type = 'button';
      flowersTabBtn.className = 'autogifter-tab-btn';
      flowersTabBtn.dataset.tab = 'flowers';
      flowersTabBtn.setAttribute('role', 'tab');
      flowersTabBtn.setAttribute('aria-selected', 'false');
      flowersTabBtn.setAttribute('aria-controls', 'autogifter-panel-flowers');
      flowersTabBtn.setAttribute('tabindex', '-1');
      flowersTabBtn.textContent = '💐 Flower Bouquets';

      tabsRow.appendChild(giftCardsTabBtn);
      tabsRow.appendChild(flowersTabBtn);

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
      tierLabel.textContent = 'Select Budget:';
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
          renderGiftCardPartners();
          updateShareLinks();
        });
        tierBtnsWrap.appendChild(pill);
      });
      tierRow.appendChild(tierBtnsWrap);
      giftCardsSection.appendChild(tierRow);

      var partnersList = document.createElement('div');
      partnersList.className = 'autogifter-partners-list';
      giftCardsSection.appendChild(partnersList);

      // --- PANEL 2: FLORISTONE TOP 5 BOUQUETS ($89.95+) ---
      var bouquetSection = document.createElement('div');
      bouquetSection.id = 'autogifter-panel-flowers';
      bouquetSection.className =
        'autogifter-section autogifter-flowers-panel autogifter-panel-hidden';
      bouquetSection.dataset.panel = 'flowers';
      bouquetSection.setAttribute('role', 'tabpanel');
      bouquetSection.setAttribute('aria-labelledby', 'autogifter-tab-flowers');

      var floralNoticeBanner = document.createElement('div');
      floralNoticeBanner.className = 'autogifter-region-notice';
      bouquetSection.appendChild(floralNoticeBanner);

      var bouquetsContainer = document.createElement('div');
      bouquetsContainer.className = 'autogifter-bouquets-list';

      function toggleBouquet(item) {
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

      bestsellers.forEach(function (item, index) {
        var slot = 'slot' + (index + 1);
        var isExpanded = item.id === selectedItemId;
        var descId =
          'autogifter-bouquet-desc-' + String(item.id || index).replace(/[^a-zA-Z0-9_-]/g, '');

        var itemCard = document.createElement('div');
        itemCard.className = 'autogifter-bouquet-card' + (isExpanded ? ' active' : '');
        itemCard.dataset.itemId = item.id;

        // 1. Large Product Image (Visual Hero)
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
        itemCard.appendChild(imgWrap);

        // 2. Info column with semantic disclosure button (Name, Price, Chevron) and description panel
        var infoDiv = document.createElement('div');
        infoDiv.className = 'autogifter-bouquet-info';

        var titlePriceRow = document.createElement('div');
        titlePriceRow.className = 'autogifter-bouquet-head-row';

        var toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'autogifter-bouquet-toggle';
        toggleBtn.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
        toggleBtn.setAttribute('aria-controls', descId);

        var nameSpan = document.createElement('span');
        nameSpan.className = 'autogifter-bouquet-name';
        nameSpan.textContent = item.name;

        var metaSpan = document.createElement('span');
        metaSpan.className = 'autogifter-bouquet-meta';

        var priceSpan = document.createElement('span');
        priceSpan.className = 'autogifter-bouquet-price';
        priceSpan.textContent =
          typeof item.price === 'number' && isFinite(item.price) ? '$' + item.price.toFixed(2) : '';

        var chevronSpan = document.createElement('span');
        chevronSpan.className = 'autogifter-bouquet-chevron';
        chevronSpan.setAttribute('aria-hidden', 'true');
        chevronSpan.textContent = '▾';

        metaSpan.appendChild(priceSpan);
        metaSpan.appendChild(chevronSpan);
        toggleBtn.appendChild(nameSpan);
        toggleBtn.appendChild(metaSpan);

        toggleBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          toggleBouquet(item);
        });

        titlePriceRow.appendChild(toggleBtn);
        infoDiv.appendChild(titlePriceRow);

        var descDiv = document.createElement('div');
        descDiv.id = descId;
        descDiv.className = 'autogifter-bouquet-desc';
        descDiv.textContent = item.description || '';
        infoDiv.appendChild(descDiv);

        // 3. CTA Link (sibling outside toggle button to avoid nested interactive controls)
        var actionRow = document.createElement('div');
        actionRow.className = 'autogifter-bouquet-action-row';

        var rawOrderUrl =
          core && typeof core.getFloristOneCartUrl === 'function'
            ? core.getFloristOneCartUrl(item.id, {
                affiliateId: affiliateId,
                surface: 'ext_modal',
                occasion: celebrationType,
                slot: slot,
                deliveryDate: deliveryDateForUrls,
              })
            : core && typeof core.buildGiftUrl === 'function'
              ? core.buildGiftUrl(
                  item.id,
                  undefined,
                  'ext_modal__' + celebrationType + '__' + slot,
                  undefined,
                  affiliateId,
                  undefined,
                  deliveryDateForUrls ? { deliveryDate: deliveryDateForUrls } : undefined
                )
              : item.cartUrl || '';
        var orderUrl = normalizeHttpsUrl(rawOrderUrl || item.cartUrl || '');

        var orderLink = document.createElement('a');
        orderLink.href = orderUrl;
        orderLink.setAttribute('href', orderUrl);
        orderLink.target = '_blank';
        orderLink.rel = 'noopener noreferrer';
        orderLink.className = 'autogifter-btn-order';
        orderLink.textContent = '🛒 Order on FloristOne';
        var orderAriaLabel =
          core && typeof core.formatFloristOneOrderLabel === 'function'
            ? core.formatFloristOneOrderLabel(item)
            : formatFloristOneOrderLabelFallback(item);
        orderLink.setAttribute('aria-label', orderAriaLabel);
        orderLink.addEventListener('click', function (e) {
          e.stopPropagation();
          var telemetry = getTelemetry();
          if (telemetry && typeof telemetry.logOutboundClick === 'function') {
            try {
              telemetry.logOutboundClick({
                surface: 'ext_modal',
                occasion: celebrationType,
                slot: slot,
                actionType: 'order',
                sku: item.id,
              });
            } catch (_) {}
          }
          showQuickLogPrompt(item && item.name ? item.name : 'FloristOne bouquet');
        });
        actionRow.appendChild(orderLink);
        infoDiv.appendChild(actionRow);

        itemCard.appendChild(infoDiv);

        // Pointer convenience on non-interactive card surface (semantic toggle button handles keyboard/AT)
        itemCard.addEventListener('click', function () {
          toggleBouquet(item);
        });

        bouquetsContainer.appendChild(itemCard);
      });
      bouquetSection.appendChild(bouquetsContainer);

      giftColumn.appendChild(giftCardsSection);
      giftColumn.appendChild(bouquetSection);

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
            toggle.setAttribute('aria-expanded', isActive ? 'true' : 'false');
          }
        }
        updateShareLinks();
      }

      function updateTabVisibility() {
        if (activeTab === 'giftcards') {
          giftCardsTabBtn.classList.add('active');
          flowersTabBtn.classList.remove('active');
          giftCardsTabBtn.setAttribute('aria-selected', 'true');
          flowersTabBtn.setAttribute('aria-selected', 'false');
          giftCardsTabBtn.setAttribute('tabindex', '0');
          flowersTabBtn.setAttribute('tabindex', '-1');
          giftCardsSection.classList.remove('autogifter-panel-hidden');
          bouquetSection.classList.add('autogifter-panel-hidden');
        } else {
          flowersTabBtn.classList.add('active');
          giftCardsTabBtn.classList.remove('active');
          flowersTabBtn.setAttribute('aria-selected', 'true');
          giftCardsTabBtn.setAttribute('aria-selected', 'false');
          flowersTabBtn.setAttribute('tabindex', '0');
          giftCardsTabBtn.setAttribute('tabindex', '-1');
          bouquetSection.classList.remove('autogifter-panel-hidden');
          giftCardsSection.classList.add('autogifter-panel-hidden');
        }
      }

      var digitalFallbackLink = document.createElement('a');
      digitalFallbackLink.className = 'autogifter-digital-fallback-link';
      digitalFallbackLink.target = '_blank';
      digitalFallbackLink.rel = 'noopener noreferrer';
      digitalFallbackLink.addEventListener('click', function (e) {
        e.stopPropagation();
      });

      function renderGiftCardPartners() {
        var surfaceInfo =
          core && typeof core.getPartnersForSurface === 'function'
            ? core.getPartnersForSurface({ region: activeRegion })
            : { isNorthAmerica: true, digitalGiftCards: [], floralNotice: 'US & Canada delivery' };
        var deliveryPolicy = getModalDeliveryPolicy();

        // Update delivery policy strip
        scopePolicyText.textContent = deliveryPolicy.scopeAndFeeNotice;
        cutoffPolicyText.textContent = deliveryPolicy.cutoffNotice;
        scopeDot.className =
          'autogifter-policy-dot ' + (deliveryPolicy.isNorthAmerica ? 'scope' : 'warning');
        cutoffDot.className =
          'autogifter-policy-dot ' +
          (deliveryPolicy.isPastCutoff || deliveryPolicy.cutoffStatus === 'scheduled_sunday'
            ? 'warning'
            : 'cutoff');
        deliveryPolicyBanner.className =
          'autogifter-delivery-policy-banner' +
          (deliveryPolicy.recommendDigitalGiftCard ? ' warning' : '');
        deliveryPolicyBanner.dataset.cutoffStatus = deliveryPolicy.cutoffStatus || 'unknown';

        // Update secondary digital gift card fallback link
        var partners = surfaceInfo.digitalGiftCards || [];
        var fallbackPartner = partners.length > 0 ? partners[0] : null;
        var fallbackUrl =
          fallbackPartner && core && typeof core.buildPartnerUrl === 'function'
            ? core.buildPartnerUrl(fallbackPartner.id, {
                amount: selectedAmount,
                surface: 'chrome_modal',
                occasion: celebrationType,
                recipientName: recipientName,
              })
            : '';
        digitalFallbackLink.textContent = deliveryPolicy.digitalFallbackCta;
        if (fallbackUrl) {
          digitalFallbackLink.href = normalizeHttpsUrl(fallbackUrl);
          digitalFallbackLink.setAttribute('href', normalizeHttpsUrl(fallbackUrl));
        }

        // Update region pills & floral notice banner
        if (surfaceInfo.isNorthAmerica) {
          usRegionBtn.classList.add('active');
          intlRegionBtn.classList.remove('active');
          usRegionBtn.setAttribute('aria-pressed', 'true');
          intlRegionBtn.setAttribute('aria-pressed', 'false');
          floralNoticeBanner.className = 'autogifter-region-notice';
          floralNoticeBanner.textContent = '🇺🇸🇨🇦 ' + surfaceInfo.floralNotice;
        } else {
          intlRegionBtn.classList.add('active');
          usRegionBtn.classList.remove('active');
          intlRegionBtn.setAttribute('aria-pressed', 'true');
          usRegionBtn.setAttribute('aria-pressed', 'false');
          floralNoticeBanner.className = 'autogifter-region-notice warning';
          floralNoticeBanner.textContent = '⚠️ ' + surfaceInfo.floralNotice;
        }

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

        // Render verified partner cards
        partnersList.innerHTML = '';
        if (partners.length === 0) {
          giftCardsTabBtn.classList.add('autogifter-panel-hidden');
          giftCardsTabBtn.disabled = true;
          selectedPartner = null;
          activeTab = 'flowers';
        } else {
          giftCardsTabBtn.classList.remove('autogifter-panel-hidden');
          giftCardsTabBtn.disabled = false;
        }
        partners.forEach(function (partner, partnerIdx) {
          var isPartnerSelected = Boolean(selectedPartner && selectedPartner.id === partner.id);
          var pCard = document.createElement('div');
          pCard.className = 'autogifter-partner-card' + (isPartnerSelected ? ' active' : '');
          pCard.dataset.partnerId = partner.id;

          var leftCol = document.createElement('div');
          leftCol.className = 'autogifter-partner-info';

          var topLine = document.createElement('div');
          topLine.className = 'autogifter-partner-head';

          var nameSpan = document.createElement('span');
          nameSpan.className = 'autogifter-partner-name';
          nameSpan.textContent = partner.logoEmoji + ' ' + partner.name;

          var regionBadge = document.createElement('span');
          regionBadge.className = 'autogifter-partner-region' + (partner.isGlobal ? ' global' : '');
          regionBadge.textContent = (partner.isGlobal ? '🌍 ' : '🇺🇸 ') + partner.regionLabel;

          topLine.appendChild(nameSpan);
          topLine.appendChild(regionBadge);
          leftCol.appendChild(topLine);

          var tagP = document.createElement('div');
          tagP.className = 'autogifter-partner-tagline';
          tagP.textContent = partner.tagline;
          leftCol.appendChild(tagP);

          var partnerUrl =
            core && typeof core.buildPartnerUrl === 'function'
              ? core.buildPartnerUrl(partner.id, {
                  amount: selectedAmount,
                  surface: 'chrome_modal',
                  occasion: celebrationType,
                  recipientName: recipientName,
                })
              : '';

          var ctaLink = document.createElement('a');
          ctaLink.href = partnerUrl;
          ctaLink.setAttribute('href', partnerUrl);
          ctaLink.target = '_blank';
          ctaLink.rel = 'noopener noreferrer';
          ctaLink.className = 'autogifter-btn-giftcard';
          ctaLink.textContent = 'Send $' + selectedAmount + ' eGift →';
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
                  sku: partner.id,
                });
              } catch (_) {}
            }
          });

          pCard.addEventListener('click', function () {
            selectedPartner = partner;
            renderGiftCardPartners();
            updateShareLinks();
          });

          pCard.appendChild(leftCol);
          pCard.appendChild(ctaLink);
          partnersList.appendChild(pCard);
        });
        updateTabVisibility();
      }

      var tabButtons = [giftCardsTabBtn, flowersTabBtn];

      function getEnabledTabButtons() {
        return tabButtons.filter(function (btn) {
          return btn && !btn.disabled;
        });
      }

      function activateTabButton(targetBtn, shouldFocus) {
        if (!targetBtn || targetBtn.disabled) return;
        activeTab = targetBtn.dataset.tab || 'flowers';
        updateTabVisibility();
        if (shouldFocus && typeof targetBtn.focus === 'function') {
          targetBtn.focus();
        }
      }

      tabsRow.addEventListener('keydown', function (e) {
        var key = e && e.key;
        if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        var enabledTabs = getEnabledTabButtons();
        if (enabledTabs.length === 0) return;

        var currentIndex = enabledTabs.indexOf(e.target);
        if (currentIndex === -1) {
          for (var ti = 0; ti < enabledTabs.length; ti++) {
            if (enabledTabs[ti].dataset.tab === activeTab) {
              currentIndex = ti;
              break;
            }
          }
          if (currentIndex === -1) currentIndex = 0;
        }

        var nextIndex = currentIndex;
        if (key === 'ArrowRight') {
          nextIndex = (currentIndex + 1) % enabledTabs.length;
        } else if (key === 'ArrowLeft') {
          nextIndex = (currentIndex - 1 + enabledTabs.length) % enabledTabs.length;
        } else if (key === 'Home') {
          nextIndex = 0;
        } else if (key === 'End') {
          nextIndex = enabledTabs.length - 1;
        }
        activateTabButton(enabledTabs[nextIndex], true);
      });

      giftCardsTabBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (giftCardsTabBtn.disabled) return;
        activeTab = 'giftcards';
        updateTabVisibility();
      });

      flowersTabBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        activeTab = 'flowers';
        updateTabVisibility();
      });

      usRegionBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        activeRegion = 'US';
        renderGiftCardPartners();
        updateShareLinks();
      });

      intlRegionBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        activeRegion = 'GLOBAL';
        var intlInfo =
          core && typeof core.getPartnersForSurface === 'function'
            ? core.getPartnersForSurface({ region: 'GLOBAL' })
            : { digitalGiftCards: [] };
        activeTab =
          intlInfo.digitalGiftCards && intlInfo.digitalGiftCards.length > 0
            ? 'giftcards'
            : 'flowers';
        renderGiftCardPartners();
        updateShareLinks();
      });

      renderGiftCardPartners();
      updateTabVisibility();

      var columnsContainer = document.createElement('div');
      columnsContainer.className = 'autogifter-modal-columns';
      columnsContainer.appendChild(giftColumn);
      columnsContainer.appendChild(greetingSection);

      var modalBody = document.createElement('div');
      modalBody.className = 'autogifter-modal-body';
      modalBody.appendChild(giftStatusBar);
      modalBody.appendChild(quickLogPrompt);
      modalBody.appendChild(deliveryPolicyBanner);
      modalBody.appendChild(columnsContainer);

      card.appendChild(closeBtn);
      card.appendChild(header);
      card.appendChild(regionBar);
      card.appendChild(tabsRow);
      card.appendChild(modalBody);

      // Browse all other flowers and gifts link
      var browseFooter = document.createElement('div');
      browseFooter.className = 'autogifter-modal-footer';
      var browseLink = document.createElement('a');
      browseLink.href = browseUrl;
      browseLink.setAttribute('href', browseUrl);
      browseLink.target = '_blank';
      browseLink.rel = 'noopener noreferrer';
      browseLink.className = 'autogifter-browse-all-link';
      browseLink.textContent = '💐 Browse All Flowers on FloristOne (US & Canada)';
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
      if (digitalFallbackLink.getAttribute('href')) {
        var fallbackWrap = document.createElement('div');
        fallbackWrap.className = 'autogifter-digital-fallback-wrap';
        fallbackWrap.appendChild(digitalFallbackLink);
        browseFooter.appendChild(fallbackWrap);
      }

      browseFooter.appendChild(browseLink);

      var disclosureNote = document.createElement('div');
      disclosureNote.className = 'autogifter-modal-disclosure';
      disclosureNote.innerHTML =
        '<span class="autogifter-disclosure-icon" aria-hidden="true">ℹ️</span> Yearly is free &amp; supported by affiliate partnerships (Giftcards.com, Amazon, FloristOne &amp; more). We may earn a commission on qualifying purchases at no extra cost to you.';
      browseFooter.appendChild(disclosureNote);

      modalBody.appendChild(browseFooter);

      dialog.appendChild(card);

      document.body.appendChild(dialog);

      var controllerLib = getDialogController();
      if (controllerLib && typeof controllerLib.createDialogController === 'function') {
        activeDialogController = controllerLib.createDialogController(dialog, {
          triggerElement: params && params.triggerElement ? params.triggerElement : undefined,
          initialFocus: closeBtn,
          onClose: function (closedDialog) {
            if (activeDialogController && activeDialogController.dialog === closedDialog) {
              activeDialogController = null;
            }
            if (closedDialog && closedDialog.parentNode) {
              closedDialog.parentNode.removeChild(closedDialog);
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
      if (currentObserver) {
        currentObserver.disconnect();
        currentObserver = null;
      }
      if (mainContainerObserver) {
        mainContainerObserver.disconnect();
        mainContainerObserver = null;
      }
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      if (cacheRefreshTimer) {
        clearTimeout(cacheRefreshTimer);
        cacheRefreshTimer = null;
      }
      lastCachedCelebrationsSignature = null;

      var adapter = getCalendarDomAdapter();
      var doc = typeof document !== 'undefined' ? document : null;
      var target = adapter.resolveObserverTarget(targetNode, doc);
      if (!target) return null;

      var isAutoScoped = !targetNode;
      var calendarMain = isAutoScoped && doc ? adapter.findCalendarMain(doc) : null;
      var isObservingMain = Boolean(calendarMain && target === calendarMain);

      scanCalendarChips(target, { injectBadges: true, collectCelebrations: true });

      if (typeof MutationObserver !== 'undefined') {
        var pendingRoots = typeof Set !== 'undefined' ? new Set() : null;
        var pendingRootsList = [];
        var fallbackToFullTarget = false;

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

        var scheduleCelebrationCacheRefresh = function () {
          if (cacheRefreshTimer) return;
          cacheRefreshTimer = setTimeout(function () {
            cacheRefreshTimer = null;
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
            scanCelebrationEvents(refreshRoot);
          }, 400);
        };

        var flushPendingScans = function () {
          debounceTimer = null;
          pruneOrphanedBadges();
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
          var roots = pendingRoots ? Array.from(pendingRoots) : pendingRootsList.slice();
          fallbackToFullTarget = false;
          if (pendingRoots) {
            pendingRoots.clear();
          } else {
            pendingRootsList = [];
          }

          if (shouldScanFull) {
            scanAndInjectBadges(target);
            return;
          }

          for (var r = 0; r < roots.length; r++) {
            var rootNode = roots[r];
            if (typeof target.contains === 'function' && !target.contains(rootNode)) {
              continue;
            }
            var coveredByAncestor = false;
            for (var other = 0; other < roots.length; other++) {
              if (
                other !== r &&
                roots[other] &&
                typeof roots[other].contains === 'function' &&
                roots[other].contains(rootNode)
              ) {
                coveredByAncestor = true;
                break;
              }
            }
            if (!coveredByAncestor) {
              scanAndInjectBadges(rootNode);
            }
          }
        };

        currentObserver = new MutationObserver(function (mutations) {
          if (!mutations || mutations.length === 0) return;

          var hasRelevantMutation = false;

          for (var m = 0; m < mutations.length; m++) {
            var mutation = mutations[m];
            if (!mutation || adapter.isSelfMutationRecord(mutation)) continue;

            var addedNodes = mutation.addedNodes || [];
            var removedNodes = mutation.removedNodes || [];
            var hasNodeLists = addedNodes.length > 0 || removedNodes.length > 0;

            if (hasNodeLists) {
              var recordHasRelevantNode = false;
              var recordAddedRoot = false;

              for (var a = 0; a < addedNodes.length; a++) {
                var added = addedNodes[a];
                if (isAutoGifterUiNode(added)) continue;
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
              }

              for (var rm = 0; rm < removedNodes.length; rm++) {
                var removed = removedNodes[rm];
                if (isAutoGifterUiNode(removed)) continue;
                recordHasRelevantNode = true;
                if (mutation.target && !isAutoGifterUiNode(mutation.target)) {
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
              hasRelevantMutation = true;
              if (mutation.target) {
                addPendingRoot(mutation.target);
              } else {
                fallbackToFullTarget = true;
              }
            }
          }

          if (!hasRelevantMutation) return;

          if (isAutoScoped && !isObservingMain && doc) {
            var appearedMain = adapter.findCalendarMain(doc);
            if (appearedMain && appearedMain !== target) {
              initCalendarObserver();
              return;
            }
          }

          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(flushPendingScans, 150);
          scheduleCelebrationCacheRefresh();
        });

        currentObserver.observe(target, {
          childList: true,
          subtree: true,
        });

        if (isObservingMain && target.parentNode && doc) {
          var mainParent = target.parentNode;
          mainContainerObserver = new MutationObserver(function (mutations) {
            if (!mutations || mutations.length === 0) return;
            var hasNonSelf = false;
            for (var i = 0; i < mutations.length; i++) {
              if (!adapter.isSelfMutationRecord(mutations[i])) {
                hasNonSelf = true;
                break;
              }
            }
            if (!hasNonSelf) return;

            var latestMain = adapter.findCalendarMain(doc);
            if ((latestMain && latestMain !== target) || !adapter.isNodeConnected(target, doc)) {
              initCalendarObserver();
            }
          });
          mainContainerObserver.observe(mainParent, {
            childList: true,
            subtree: false,
          });
        }
      }

      if (
        !resizeListenerAttached &&
        typeof window !== 'undefined' &&
        typeof window.addEventListener === 'function'
      ) {
        resizeListenerAttached = true;
        window.addEventListener('resize', repositionTrackedBadges);
      }

      return currentObserver;
    }

    var MS_PER_DAY = 24 * 60 * 60 * 1000;

    var CHIP_MONTH_NAME_MAP = {
      january: 1,
      jan: 1,
      enero: 1,
      janvier: 1,
      february: 2,
      feb: 2,
      febrero: 2,
      fevrier: 2,
      février: 2,
      march: 3,
      mar: 3,
      marzo: 3,
      mars: 3,
      april: 4,
      apr: 4,
      abril: 4,
      avril: 4,
      may: 5,
      mayo: 5,
      mai: 5,
      june: 6,
      jun: 6,
      junio: 6,
      juin: 6,
      july: 7,
      jul: 7,
      julio: 7,
      juillet: 7,
      august: 8,
      aug: 8,
      agosto: 8,
      aout: 8,
      août: 8,
      september: 9,
      sep: 9,
      sept: 9,
      septiembre: 9,
      septembre: 9,
      october: 10,
      oct: 10,
      octubre: 10,
      octobre: 10,
      november: 11,
      nov: 11,
      noviembre: 11,
      novembre: 11,
      december: 12,
      dec: 12,
      diciembre: 12,
      decembre: 12,
      décembre: 12,
    };

    function buildChipDateResult(year, month, day, referenceNow) {
      if (
        !isFinite(year) ||
        !isFinite(month) ||
        !isFinite(day) ||
        year < 1970 ||
        year > 2100 ||
        month < 1 ||
        month > 12 ||
        day < 1 ||
        day > 31
      ) {
        return null;
      }
      var check = new Date(Date.UTC(year, month - 1, day));
      if (
        check.getUTCFullYear() !== year ||
        check.getUTCMonth() !== month - 1 ||
        check.getUTCDate() !== day
      ) {
        return null;
      }
      var now =
        referenceNow instanceof Date && !isNaN(referenceNow.getTime()) ? referenceNow : new Date();
      var targetDayUtc = Date.UTC(year, month - 1, day);
      var todayDayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
      var daysUntil = Math.round((targetDayUtc - todayDayUtc) / MS_PER_DAY);
      var mm = month < 10 ? '0' + month : String(month);
      var dd = day < 10 ? '0' + day : String(day);
      return {
        date: year + '-' + mm + '-' + dd,
        daysUntil: daysUntil,
        dateSource: 'dom_parsed',
      };
    }

    function parseChipDateFromText(text, referenceNow) {
      if (!text || typeof text !== 'string') return null;
      var now =
        referenceNow instanceof Date && !isNaN(referenceNow.getTime()) ? referenceNow : new Date();

      // 1. ISO YYYY-MM-DD
      var isoMatch = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
      if (isoMatch) {
        return buildChipDateResult(
          parseInt(isoMatch[1], 10),
          parseInt(isoMatch[2], 10),
          parseInt(isoMatch[3], 10),
          now
        );
      }

      // 2. Spanish: "14 de octubre de 2026" or "14 de octubre"
      var esMatch = text.match(
        /\b(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)(?:\s+de\s+(\d{4}))?\b/i
      );
      if (esMatch) {
        var esMonth = CHIP_MONTH_NAME_MAP[esMatch[2].toLowerCase()];
        var esYear = esMatch[3] ? parseInt(esMatch[3], 10) : now.getFullYear();
        return buildChipDateResult(esYear, esMonth, parseInt(esMatch[1], 10), now);
      }

      // 3. English Month Day, Year or Month Day (e.g. "October 2, 2026", "Dec 11")
      var enMonthFirst = text.match(
        /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/i
      );
      if (enMonthFirst) {
        var mKey = enMonthFirst[1].toLowerCase();
        var enMonth = CHIP_MONTH_NAME_MAP[mKey];
        var enYear = enMonthFirst[3] ? parseInt(enMonthFirst[3], 10) : now.getFullYear();
        return buildChipDateResult(enYear, enMonth, parseInt(enMonthFirst[2], 10), now);
      }

      // 4. Day Month Year (English or French, e.g. "2 October 2026", "14 octobre 2026")
      var dayFirst = text.match(
        /\b(\d{1,2})\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|janvier|f[eé]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[eé]cembre)(?:\s+(\d{4}))?\b/i
      );
      if (dayFirst) {
        var dfMonth = CHIP_MONTH_NAME_MAP[dayFirst[2].toLowerCase()];
        var dfYear = dayFirst[3] ? parseInt(dayFirst[3], 10) : now.getFullYear();
        return buildChipDateResult(dfYear, dfMonth, parseInt(dayFirst[1], 10), now);
      }

      return null;
    }

    function parseDateFromAttrValue(val, referenceNow) {
      if (!val || typeof val !== 'string') return null;
      var trimmed = val.trim();
      var iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (iso) {
        return buildChipDateResult(
          parseInt(iso[1], 10),
          parseInt(iso[2], 10),
          parseInt(iso[3], 10),
          referenceNow
        );
      }
      var compact = trimmed.match(/^(\d{4})(\d{2})(\d{2})$/);
      if (compact) {
        return buildChipDateResult(
          parseInt(compact[1], 10),
          parseInt(compact[2], 10),
          parseInt(compact[3], 10),
          referenceNow
        );
      }
      // Google Calendar packed datekey: ((year - 1970) << 9) | (month << 5) | day
      if (/^\d{4,6}$/.test(trimmed)) {
        var key = parseInt(trimmed, 10);
        if (key > 0) {
          var decodedYear = (key >> 9) + 1970;
          var decodedMonth = (key >> 5) & 15;
          var decodedDay = key & 31;
          var decoded = buildChipDateResult(decodedYear, decodedMonth, decodedDay, referenceNow);
          if (decoded) return decoded;
        }
      }
      return null;
    }

    function extractDateFromChip(chip, referenceNow) {
      var unknown = { date: null, daysUntil: null, dateSource: 'dom_unknown' };
      if (!chip || typeof chip.getAttribute !== 'function') return unknown;

      var ariaLabel = chip.getAttribute('aria-label');
      if (ariaLabel) {
        var fromAria = parseChipDateFromText(ariaLabel, referenceNow);
        if (fromAria) return fromAria;
      }

      var node = chip;
      var depth = 0;
      while (node && depth <= 6) {
        if (typeof node.getAttribute === 'function') {
          var attrs = ['data-date', 'data-iso-date', 'data-datekey'];
          for (var a = 0; a < attrs.length; a++) {
            var attrVal = node.getAttribute(attrs[a]);
            if (attrVal) {
              var parsedAttr = parseDateFromAttrValue(attrVal, referenceNow);
              if (parsedAttr) return parsedAttr;
            }
          }
        }
        node = node.parentNode || null;
        depth += 1;
      }

      return unknown;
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

    return {
      extractTitleFromChip: extractTitleFromChip,
      extractDateFromChip: extractDateFromChip,
      extractEventDateFromChip: extractEventDateFromChip,
      injectBadge: injectBadge,
      refreshTrackedBadgeSentStates: refreshTrackedBadgeSentStates,
      positionBadgeForChip: positionBadgeForChip,
      repositionTrackedBadges: repositionTrackedBadges,
      pruneOrphanedBadges: pruneOrphanedBadges,
      scanAndInjectBadges: scanAndInjectBadges,
      scanCelebrationEvents: scanCelebrationEvents,
      handleRuntimeMessage: handleRuntimeMessage,
      openGiftModal: openGiftModal,
      closeGiftModal: closeGiftModal,
      initCalendarObserver: initCalendarObserver,
    };
  }
);
