/**
 * Client-side CSV and ICS celebration import parser for the Yearly Chrome Extension popup.
 * Runs strictly in the browser — never sends user files or PII to any external server.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.YearlyImportParser = factory();
  }
})(
  typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this,
  function () {
    var MAX_DAYS_PER_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    var MONTH_NAMES = [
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
    var MONTH_SHORT = [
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

    var MONTH_LOOKUP = {};
    for (var mi = 0; mi < MONTH_NAMES.length; mi++) {
      MONTH_LOOKUP[MONTH_NAMES[mi].toLowerCase()] = mi + 1;
      MONTH_LOOKUP[MONTH_SHORT[mi].toLowerCase()] = mi + 1;
    }
    MONTH_LOOKUP.sept = 9;

    function validateMonthDay(month, day) {
      var m = Number(month);
      var d = Number(day);
      if (!Number.isInteger(m) || m < 1 || m > 12) {
        return { ok: false, error: 'Invalid month' };
      }
      var maxDay = MAX_DAYS_PER_MONTH[m - 1];
      if (!Number.isInteger(d) || d < 1 || d > maxDay) {
        return {
          ok: false,
          error: 'Invalid date (' + MONTH_SHORT[m - 1] + ' ' + d + ')',
        };
      }
      return { ok: true, month: m, day: d };
    }

    function formatMonthDayLabel(month, day) {
      var m = Number(month);
      var d = Number(day);
      if (!Number.isInteger(m) || m < 1 || m > 12 || !Number.isInteger(d)) {
        return '';
      }
      return MONTH_SHORT[m - 1] + ' ' + d;
    }

    function parseMonthToken(token) {
      if (token === null || token === undefined) return null;
      var trimmed = String(token).trim();
      if (!trimmed) return null;
      if (/^\d{1,2}$/.test(trimmed)) {
        var n = parseInt(trimmed, 10);
        return n >= 1 && n <= 12 ? n : null;
      }
      var clean = trimmed.toLowerCase().replace(/\.$/, '');
      return MONTH_LOOKUP[clean] || null;
    }

    function parseFlexibleDate(dateStr) {
      if (!dateStr) return null;
      var raw = String(dateStr).trim();
      if (!raw) return null;

      // ISO YYYY-MM-DD or YYYY/MM/DD
      var isoMatch = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
      if (isoMatch) {
        return {
          month: parseInt(isoMatch[2], 10),
          day: parseInt(isoMatch[3], 10),
          year: parseInt(isoMatch[1], 10),
        };
      }

      // Compact YYYYMMDD (common in ICS or spreadsheet exports)
      var compactMatch = raw.match(/^(\d{4})(\d{2})(\d{2})(?:T|$)/);
      if (compactMatch) {
        return {
          month: parseInt(compactMatch[2], 10),
          day: parseInt(compactMatch[3], 10),
          year: parseInt(compactMatch[1], 10),
        };
      }

      // MM/DD/YYYY or MM-DD-YYYY or MM/DD or MM-DD
      var slashMatch = raw.match(/^(\d{1,2})[-/](\d{1,2})(?:[-/](\d{2,4}))?$/);
      if (slashMatch) {
        var slashRes = { month: parseInt(slashMatch[1], 10), day: parseInt(slashMatch[2], 10) };
        if (slashMatch[3] && /^\d{4}$/.test(slashMatch[3])) {
          slashRes.year = parseInt(slashMatch[3], 10);
        }
        return slashRes;
      }

      // "May 14", "May 14, 1990", "May 14th"
      var monthFirstMatch = raw.match(
        /^([A-Za-z]{3,9}\.?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*(\d{2,4}))?$/
      );
      if (monthFirstMatch) {
        var m1 = parseMonthToken(monthFirstMatch[1]);
        if (m1) {
          var mfRes = { month: m1, day: parseInt(monthFirstMatch[2], 10) };
          if (monthFirstMatch[3] && /^\d{4}$/.test(monthFirstMatch[3])) {
            mfRes.year = parseInt(monthFirstMatch[3], 10);
          }
          return mfRes;
        }
      }

      // "14 May", "14 May 1990", "14th May"
      var dayFirstMatch = raw.match(
        /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9}\.?)(?:\s*,?\s*(\d{2,4}))?$/
      );
      if (dayFirstMatch) {
        var m2 = parseMonthToken(dayFirstMatch[2]);
        if (m2) {
          var dfRes = { month: m2, day: parseInt(dayFirstMatch[1], 10) };
          if (dayFirstMatch[3] && /^\d{4}$/.test(dayFirstMatch[3])) {
            dfRes.year = parseInt(dayFirstMatch[3], 10);
          }
          return dfRes;
        }
      }

      return null;
    }

    function isLeapYear(year) {
      return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    }

    function resolveNextEventYear(month, day, referenceDate) {
      var ref = referenceDate instanceof Date ? referenceDate : new Date();
      var refYear = ref.getFullYear();
      var refMonth = ref.getMonth() + 1;
      var refDay = ref.getDate();
      var year = refYear;
      if (month === 2 && day === 29) {
        if (!isLeapYear(year) || refMonth > 2 || (refMonth === 2 && refDay > 29)) {
          year += 1;
          while (!isLeapYear(year)) {
            year += 1;
          }
        }
      } else if (month < refMonth || (month === refMonth && day < refDay)) {
        year += 1;
      }
      return year;
    }

    function sanitizeImportedOriginYear(rawYear, month, day, referenceDate) {
      if (rawYear === null || rawYear === undefined || String(rawYear).trim() === '') {
        return null;
      }
      var trimmed = String(rawYear).trim();
      if (!/^\d{4}$/.test(trimmed)) {
        return null;
      }
      var parsed = parseInt(trimmed, 10);
      var eventYear = resolveNextEventYear(month, day, referenceDate);
      if (parsed < 1900 || parsed > eventYear - 1) {
        return null;
      }
      return parsed;
    }

    function normalizeOccasion(rawValue, fallbackText) {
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

    function cleanRecipientFromSummary(summary) {
      var text = String(summary || '').trim();
      if (!text) return '';
      // Strip leading/trailing emojis commonly used in celebration titles
      text = text.replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\s]+/gu, '');
      text = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\s]+$/gu, '');
      // Strip "'s Birthday" / "'s Anniversary" / "Birthday" suffix
      text = text.replace(/'s\s+(birthday|anniversary|celebration)$/i, '');
      text = text.replace(/s'\s+(birthday|anniversary|celebration)$/i, 's');
      text = text.replace(/\s+(birthday|anniversary|celebration)$/i, '');
      text = text.replace(/^(birthday|anniversary)\s*[:-]\s*/i, '');
      return text.trim();
    }

    function normalizeKeyName(name) {
      return String(name || '')
        .toLowerCase()
        .replace(/['’]s\b/g, '')
        .replace(/\b(birthday|anniversary|celebration)\b/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    }

    function buildDuplicateKey(name, month, day) {
      var norm = normalizeKeyName(name);
      if (!norm || !month || !day) return '';
      return norm + '|' + Number(month) + '|' + Number(day);
    }

    function buildExistingDuplicateSet(existingCelebrations) {
      var set = {};
      if (!Array.isArray(existingCelebrations)) return set;
      for (var i = 0; i < existingCelebrations.length; i++) {
        var item = existingCelebrations[i];
        if (!item) continue;
        var parsedDate = parseFlexibleDate(
          item.date || (item.start && (item.start.date || item.start.dateTime)) || ''
        );
        if (!parsedDate) continue;
        var nameKey = buildDuplicateKey(
          item.recipientName || item.rawTitle || '',
          parsedDate.month,
          parsedDate.day
        );
        if (nameKey) set[nameKey] = true;
        if (item.rawTitle) {
          var titleKey = buildDuplicateKey(item.rawTitle, parsedDate.month, parsedDate.day);
          if (titleKey) set[titleKey] = true;
        }
      }
      return set;
    }

    /**
     * RFC-4180 compliant CSV parser into array of rows (each row is string[]).
     */
    function parseCsvRows(csvText) {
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

    function detectCsvColumnMap(firstRow) {
      var map = {
        name: -1,
        occasion: -1,
        date: -1,
        month: -1,
        day: -1,
        year: -1,
        repeat: -1,
      };
      var matchedHeaderCount = 0;

      for (var i = 0; i < firstRow.length; i++) {
        var h = String(firstRow[i] || '')
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, ' ')
          .trim();
        if (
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
          matchedHeaderCount += 1;
        } else if (
          map.occasion === -1 &&
          (h === 'occasion' ||
            h === 'type' ||
            h === 'event' ||
            h === 'event type' ||
            h === 'category')
        ) {
          map.occasion = i;
          matchedHeaderCount += 1;
        } else if (
          map.date === -1 &&
          (h === 'date' ||
            h === 'birthday' ||
            h === 'dob' ||
            h === 'celebration date' ||
            h === 'start date')
        ) {
          map.date = i;
          matchedHeaderCount += 1;
        } else if (map.month === -1 && (h === 'month' || h === 'birth month')) {
          map.month = i;
          matchedHeaderCount += 1;
        } else if (map.day === -1 && (h === 'day' || h === 'birth day')) {
          map.day = i;
          matchedHeaderCount += 1;
        } else if (
          map.year === -1 &&
          (h === 'year' ||
            h === 'birth year' ||
            h === 'start year' ||
            h === 'origin year' ||
            h === 'born' ||
            h === 'since')
        ) {
          map.year = i;
          matchedHeaderCount += 1;
        } else if (
          map.repeat === -1 &&
          (h === 'repeat' || h === 'repeat yearly' || h === 'yearly')
        ) {
          map.repeat = i;
          matchedHeaderCount += 1;
        }
      }

      return {
        hasHeader: matchedHeaderCount >= 2 || (matchedHeaderCount === 1 && firstRow.length <= 2),
        map: map,
      };
    }

    function parseBooleanFlag(val, defaultValue) {
      if (val === undefined || val === null || String(val).trim() === '') {
        return defaultValue;
      }
      var lower = String(val).trim().toLowerCase();
      if (lower === 'false' || lower === '0' || lower === 'no' || lower === 'n') {
        return false;
      }
      return true;
    }

    function finalizeParsedRows(rawRows, existingCelebrations, format, options) {
      var opts = options && typeof options === 'object' ? options : {};
      var refDate = opts.referenceDate instanceof Date ? opts.referenceDate : undefined;
      var existingSet = buildExistingDuplicateSet(existingCelebrations);
      var seenInFile = {};
      var rows = [];
      var validCount = 0;
      var duplicateCount = 0;
      var invalidCount = 0;

      for (var i = 0; i < rawRows.length; i++) {
        var item = rawRows[i];
        var name = String(item.recipientName || '').trim();
        var occasion = normalizeOccasion(item.occasion, item.rawSummary || '');
        var repeatYearly = item.repeatYearly !== false;
        var dateCheck = validateMonthDay(item.month, item.day);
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
          var key = buildDuplicateKey(name, dateCheck.month, dateCheck.day);
          if (key && existingSet[key]) {
            isDuplicate = true;
            duplicateReason = 'Already in calendar';
          } else if (key && seenInFile[key]) {
            isDuplicate = true;
            duplicateReason = 'Duplicate in file';
          } else if (key) {
            seenInFile[key] = true;
          }
        }

        if (!isValid) {
          invalidCount += 1;
        } else if (isDuplicate) {
          duplicateCount += 1;
        } else {
          validCount += 1;
        }

        var originYear = isValid
          ? sanitizeImportedOriginYear(item.year, dateCheck.month, dateCheck.day, refDate)
          : null;
        var eventYear = isValid
          ? resolveNextEventYear(dateCheck.month, dateCheck.day, refDate)
          : null;
        var turningAge =
          originYear !== null &&
          eventYear !== null &&
          (occasion === 'birthday' || occasion === 'anniversary')
            ? eventYear - originYear
            : null;

        rows.push({
          index: i,
          rowNumber: item.rowNumber || i + 1,
          recipientName: name,
          occasion: occasion,
          month: isValid ? dateCheck.month : item.month || null,
          day: isValid ? dateCheck.day : item.day || null,
          year: originYear,
          originYear: originYear,
          turningAge: turningAge,
          dateLabel: isValid
            ? formatMonthDayLabel(dateCheck.month, dateCheck.day)
            : item.rawDate || 'Invalid date',
          repeatYearly: repeatYearly,
          valid: isValid,
          isDuplicate: isDuplicate,
          duplicateReason: duplicateReason,
          error: error,
          selected: isValid && !isDuplicate,
        });
      }

      return {
        format: format,
        rows: rows,
        validCount: validCount,
        duplicateCount: duplicateCount,
        invalidCount: invalidCount,
      };
    }

    /**
     * Parses a CSV file into validated celebration rows with duplicate detection.
     */
    function parseCsvCelebrations(csvText, existingCelebrations, options) {
      var matrix = parseCsvRows(csvText);
      if (matrix.length === 0) {
        return {
          format: 'csv',
          rows: [],
          validCount: 0,
          duplicateCount: 0,
          invalidCount: 0,
        };
      }

      var detected = detectCsvColumnMap(matrix[0]);
      var startIdx = detected.hasHeader ? 1 : 0;
      var map = detected.map;

      var rawRows = [];
      for (var r = startIdx; r < matrix.length; r++) {
        var cells = matrix[r];
        var name = '';
        var occasion = '';
        var month = null;
        var day = null;
        var year = null;
        var rawDate = '';
        var repeatYearly = true;

        if (detected.hasHeader) {
          name = map.name >= 0 ? cells[map.name] || '' : cells[0] || '';
          occasion = map.occasion >= 0 ? cells[map.occasion] || '' : '';
          repeatYearly = map.repeat >= 0 ? parseBooleanFlag(cells[map.repeat], true) : true;
          if (map.year >= 0 && String(cells[map.year] || '').trim() !== '') {
            year = cells[map.year];
          }
          if (map.month >= 0 && map.day >= 0) {
            var mVal = cells[map.month] || '';
            var dVal = cells[map.day] || '';
            rawDate = (mVal + ' ' + dVal).trim();
            month = parseMonthToken(mVal);
            day = /^\d{1,2}$/.test(String(dVal).trim()) ? parseInt(dVal, 10) : NaN;
          } else if (map.date >= 0) {
            rawDate = cells[map.date] || '';
            var parsedD = parseFlexibleDate(rawDate);
            if (parsedD) {
              month = parsedD.month;
              day = parsedD.day;
              if (year === null && parsedD.year !== undefined) {
                year = parsedD.year;
              }
            }
          }
        } else {
          // Headerless fallback:
          // 2 cols: Name, Date
          // 3 cols: Name, Month, Day OR Name, Occasion, Date
          // 4 cols: Name, Month, Day, Year
          name = cells[0] || '';
          if (cells.length >= 3) {
            var maybeMonth = parseMonthToken(cells[1]);
            if (maybeMonth !== null && /^\d{1,2}$/.test(String(cells[2] || '').trim())) {
              month = maybeMonth;
              day = parseInt(cells[2], 10);
              rawDate = (cells[1] + ' ' + cells[2]).trim();
              if (cells.length >= 4 && /^\d{4}$/.test(String(cells[3] || '').trim())) {
                year = cells[3];
              }
            } else {
              occasion = cells[1] || '';
              rawDate = cells[2] || '';
              var parsed3 = parseFlexibleDate(rawDate);
              if (parsed3) {
                month = parsed3.month;
                day = parsed3.day;
                if (parsed3.year !== undefined) {
                  year = parsed3.year;
                }
              }
            }
          } else if (cells.length === 2) {
            rawDate = cells[1] || '';
            var parsed2 = parseFlexibleDate(rawDate);
            if (parsed2) {
              month = parsed2.month;
              day = parsed2.day;
              if (parsed2.year !== undefined) {
                year = parsed2.year;
              }
            }
          }
        }

        rawRows.push({
          rowNumber: r + 1,
          recipientName: cleanRecipientFromSummary(name) || String(name || '').trim(),
          rawSummary: name,
          occasion: occasion,
          month: month,
          day: day,
          year: year,
          rawDate: rawDate,
          repeatYearly: repeatYearly,
        });
      }

      return finalizeParsedRows(rawRows, existingCelebrations, 'csv', options);
    }

    /**
     * Parses an iCalendar (.ics) file into validated celebration rows with duplicate detection.
     */
    function parseIcsCelebrations(icsText, existingCelebrations, options) {
      // Unfold RFC 5545 folded lines
      var unfolded = String(icsText || '')
        .replace(/^\uFEFF/, '')
        .replace(/\r\n[ \t]/g, '')
        .replace(/\n[ \t]/g, '');
      var lines = unfolded.split(/\r?\n/);

      var rawRows = [];
      var inEvent = false;
      var current = null;
      var eventIndex = 0;

      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (!line) continue;

        if (line.toUpperCase() === 'BEGIN:VEVENT') {
          inEvent = true;
          eventIndex += 1;
          current = {
            rowNumber: eventIndex,
            summary: '',
            dtstart: '',
            rrule: '',
            categories: '',
          };
          continue;
        }

        if (line.toUpperCase() === 'END:VEVENT') {
          if (inEvent && current) {
            var parsedDt = parseFlexibleDate(current.dtstart);
            var cleanedName = cleanRecipientFromSummary(current.summary);
            var isYearly = current.rrule ? /FREQ=YEARLY/i.test(current.rrule) : true;
            rawRows.push({
              rowNumber: current.rowNumber,
              recipientName: cleanedName || current.summary,
              rawSummary: current.summary,
              occasion: current.categories || '',
              month: parsedDt ? parsedDt.month : null,
              day: parsedDt ? parsedDt.day : null,
              year: parsedDt && parsedDt.year !== undefined ? parsedDt.year : null,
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

      return finalizeParsedRows(rawRows, existingCelebrations, 'ics', options);
    }

    /**
     * Auto-detects CSV or ICS format from file name or content and parses celebrations.
     */
    function parseImportFileContent(fileName, content, existingCelebrations, options) {
      var nameLower = String(fileName || '')
        .trim()
        .toLowerCase();
      var text = String(content || '');
      if (
        nameLower.endsWith('.ics') ||
        /BEGIN:VCALENDAR/i.test(text) ||
        /BEGIN:VEVENT/i.test(text)
      ) {
        return parseIcsCelebrations(text, existingCelebrations, options);
      }
      return parseCsvCelebrations(text, existingCelebrations, options);
    }

    return {
      MONTH_NAMES: MONTH_NAMES,
      MONTH_SHORT: MONTH_SHORT,
      validateMonthDay: validateMonthDay,
      formatMonthDayLabel: formatMonthDayLabel,
      parseFlexibleDate: parseFlexibleDate,
      parseCsvRows: parseCsvRows,
      parseCsvCelebrations: parseCsvCelebrations,
      parseIcsCelebrations: parseIcsCelebrations,
      parseImportFileContent: parseImportFileContent,
    };
  }
);
