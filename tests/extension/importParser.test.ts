export {};

const ImportParser = require('../../extension/popup/importParser.js');

describe('Client-Side CSV & ICS Celebration Import Parser (extension/popup/importParser.js)', () => {
  describe('validateMonthDay and parseFlexibleDate', () => {
    it('accepts valid dates including February 29 and rejects impossible dates', () => {
      expect(ImportParser.validateMonthDay(2, 29)).toEqual({ ok: true, month: 2, day: 29 });
      expect(ImportParser.validateMonthDay(5, 14)).toEqual({ ok: true, month: 5, day: 14 });
      expect(ImportParser.validateMonthDay(2, 30).ok).toBe(false);
      expect(ImportParser.validateMonthDay(4, 31).ok).toBe(false);
      expect(ImportParser.validateMonthDay(13, 1).ok).toBe(false);
      expect(ImportParser.validateMonthDay(0, 10).ok).toBe(false);
    });

    it('parses ISO, compact ICS, US slash, Month Day, and Day Month formats with optional 4-digit years', () => {
      expect(ImportParser.parseFlexibleDate('2026-05-14')).toEqual({
        month: 5,
        day: 14,
        year: 2026,
      });
      expect(ImportParser.parseFlexibleDate('20260514T000000Z')).toEqual({
        month: 5,
        day: 14,
        year: 2026,
      });
      expect(ImportParser.parseFlexibleDate('02/29/2028')).toEqual({
        month: 2,
        day: 29,
        year: 2028,
      });
      expect(ImportParser.parseFlexibleDate('7/4')).toEqual({ month: 7, day: 4 });
      expect(ImportParser.parseFlexibleDate('05/14/90')).toEqual({ month: 5, day: 14 });
      expect(ImportParser.parseFlexibleDate('May 14, 1990')).toEqual({
        month: 5,
        day: 14,
        year: 1990,
      });
      expect(ImportParser.parseFlexibleDate('14 May 1990')).toEqual({
        month: 5,
        day: 14,
        year: 1990,
      });
      expect(ImportParser.parseFlexibleDate('14th Sept')).toEqual({ month: 9, day: 14 });
      expect(ImportParser.parseFlexibleDate('not-a-date')).toBeNull();
    });
  });

  describe('parseCsvCelebrations', () => {
    it('parses CSV with headers, quoted commas, and separate or combined dates', () => {
      const csv = [
        'Name,Occasion,Date,Repeat',
        '"Chen, Sarah",Birthday,1992-05-14,true',
        'Alex & Sam,Anniversary,08/22/2020,yes',
        'Leap Friend,Other,Feb 29,false',
      ].join('\n');

      const res = ImportParser.parseCsvCelebrations(csv, []);
      expect(res.format).toBe('csv');
      expect(res.validCount).toBe(3);
      expect(res.duplicateCount).toBe(0);
      expect(res.invalidCount).toBe(0);
      expect(res.rows[0]).toMatchObject({
        recipientName: 'Chen, Sarah',
        occasion: 'birthday',
        month: 5,
        day: 14,
        dateLabel: 'May 14',
        repeatYearly: true,
        valid: true,
        selected: true,
      });
      expect(res.rows[1]).toMatchObject({
        recipientName: 'Alex & Sam',
        occasion: 'anniversary',
        month: 8,
        day: 22,
      });
      expect(res.rows[2]).toMatchObject({
        recipientName: 'Leap Friend',
        occasion: 'other',
        month: 2,
        day: 29,
        repeatYearly: false,
      });
    });

    it('supports separate Month and Day columns as well as headerless CSVs', () => {
      const withMonthDay = 'Recipient,Month,Day\nMaya Lin,December,3\n';
      const parsed1 = ImportParser.parseCsvCelebrations(withMonthDay, []);
      expect(parsed1.validCount).toBe(1);
      expect(parsed1.rows[0]).toMatchObject({ recipientName: 'Maya Lin', month: 12, day: 3 });

      const headerless2 = 'Jordan,03/18\n';
      const parsed2 = ImportParser.parseCsvCelebrations(headerless2, []);
      expect(parsed2.validCount).toBe(1);
      expect(parsed2.rows[0]).toMatchObject({ recipientName: 'Jordan', month: 3, day: 18 });

      const headerless3 = 'Taylor,May,9\n';
      const parsed3 = ImportParser.parseCsvCelebrations(headerless3, []);
      expect(parsed3.validCount).toBe(1);
      expect(parsed3.rows[0]).toMatchObject({ recipientName: 'Taylor', month: 5, day: 9 });
    });

    it('flags empty names, invalid dates, and duplicates against existing cache and within the file', () => {
      const csv = [
        'Name,Occasion,Date',
        'Sarah Chen,Birthday,05/14',
        'Sarah Chen,Birthday,05/14',
        'Existing Friend,Birthday,11/02',
        ',Birthday,06/10',
        'Bad Date Person,Birthday,02/30',
      ].join('\n');

      const existing = [
        {
          recipientName: 'Existing Friend',
          rawTitle: "Existing Friend's Birthday 🎂",
          date: '2026-11-02',
        },
      ];

      const res = ImportParser.parseCsvCelebrations(csv, existing);
      expect(res.validCount).toBe(1);
      expect(res.duplicateCount).toBe(2);
      expect(res.invalidCount).toBe(2);

      expect(res.rows[0]).toMatchObject({ valid: true, isDuplicate: false, selected: true });
      expect(res.rows[1]).toMatchObject({
        valid: true,
        isDuplicate: true,
        duplicateReason: 'Duplicate in file',
        selected: false,
      });
      expect(res.rows[2]).toMatchObject({
        valid: true,
        isDuplicate: true,
        duplicateReason: 'Already in calendar',
        selected: false,
      });
      expect(res.rows[3]).toMatchObject({
        valid: false,
        error: 'Missing recipient name',
        selected: false,
      });
      expect(res.rows[4]).toMatchObject({
        valid: false,
        selected: false,
      });
      expect(res.rows[4].error).toContain('Invalid date');
    });
  });

  describe('parseIcsCelebrations and parseImportFileContent', () => {
    it('parses VEVENT blocks with folded lines, VALUE=DATE, RRULE, and duplicate detection', () => {
      const ics = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'BEGIN:VEVENT',
        "SUMMARY:Sarah Chen\\, Jr.'s",
        '  Birthday',
        'DTSTART;VALUE=DATE:20260514',
        'RRULE:FREQ=YEARLY',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'SUMMARY:Alex & Sam Anniversary',
        'DTSTART:20260822T090000Z',
        'RRULE:FREQ=MONTHLY',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n');

      const res = ImportParser.parseImportFileContent('birthdays.ics', ics, [
        { recipientName: 'Alex & Sam', date: '2026-08-22' },
      ]);

      expect(res.format).toBe('ics');
      expect(res.validCount).toBe(1);
      expect(res.duplicateCount).toBe(1);
      expect(res.invalidCount).toBe(0);
      expect(res.rows[0]).toMatchObject({
        recipientName: 'Sarah Chen, Jr.',
        occasion: 'birthday',
        month: 5,
        day: 14,
        repeatYearly: true,
        selected: true,
      });
      expect(res.rows[1]).toMatchObject({
        recipientName: 'Alex & Sam',
        occasion: 'anniversary',
        month: 8,
        day: 22,
        repeatYearly: false,
        isDuplicate: true,
        selected: false,
      });
    });

    it('retains valid origin years from CSV columns and date strings and safely drops invalid years', () => {
      const refDate = new Date(2026, 0, 10); // Jan 10, 2026
      const csv = [
        'Name,Occasion,Month,Day,Birth Year',
        'Sarah Chen,Birthday,May,14,1990',
        'Leap Friend,Birthday,February,29,1996',
        'Yearless Friend,Birthday,June,5,',
        'Bad Text Year,Birthday,July,4,abcd',
        'Too Old Year,Birthday,August,10,1850',
        'Future Year,Birthday,September,15,2026',
      ].join('\n');

      const res = ImportParser.parseCsvCelebrations(csv, [], { referenceDate: refDate });
      expect(res.validCount).toBe(6);
      expect(res.invalidCount).toBe(0);
      expect(res.rows[0]).toMatchObject({
        recipientName: 'Sarah Chen',
        originYear: 1990,
        year: 1990,
        turningAge: 36,
        valid: true,
      });
      expect(res.rows[1]).toMatchObject({
        recipientName: 'Leap Friend',
        month: 2,
        day: 29,
        originYear: 1996,
        turningAge: 32, // Next Feb 29 after Jan 10, 2026 is 2028
        valid: true,
      });
      expect(res.rows[2]).toMatchObject({ originYear: null, turningAge: null, valid: true });
      expect(res.rows[3]).toMatchObject({ originYear: null, turningAge: null, valid: true });
      expect(res.rows[4]).toMatchObject({ originYear: null, turningAge: null, valid: true });
      expect(res.rows[5]).toMatchObject({ originYear: null, turningAge: null, valid: true });

      const startYearCsv = 'Name,Occasion,Date,Start Year\nAlex & Sam,Anniversary,08/22,2020\n';
      const annivRes = ImportParser.parseCsvCelebrations(startYearCsv, [], {
        referenceDate: refDate,
      });
      expect(annivRes.rows[0]).toMatchObject({
        recipientName: 'Alex & Sam',
        occasion: 'anniversary',
        originYear: 2020,
        turningAge: 6,
      });
    });

    it('retains valid origin years from ICS DTSTART and drops current/future occurrence years', () => {
      const refDate = new Date(2026, 0, 10);
      const ics = [
        'BEGIN:VCALENDAR',
        'BEGIN:VEVENT',
        "SUMMARY:Sarah Chen's Birthday",
        'DTSTART;VALUE=DATE:19900514',
        'RRULE:FREQ=YEARLY',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'SUMMARY:Alex & Sam Anniversary',
        'DTSTART;VALUE=DATE:20260822',
        'RRULE:FREQ=YEARLY',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n');

      const res = ImportParser.parseImportFileContent('dates.ics', ics, [], {
        referenceDate: refDate,
      });
      expect(res.validCount).toBe(2);
      expect(res.rows[0]).toMatchObject({
        recipientName: 'Sarah Chen',
        originYear: 1990,
        turningAge: 36,
      });
      expect(res.rows[1]).toMatchObject({
        recipientName: 'Alex & Sam',
        originYear: null,
        turningAge: null,
      });
    });

    it('returns empty rows for empty CSV input', () => {
      const res = ImportParser.parseImportFileContent('empty.csv', '   \n  ', []);
      expect(res).toEqual({
        format: 'csv',
        rows: [],
        validCount: 0,
        duplicateCount: 0,
        invalidCount: 0,
      });
    });
  });

  describe('Google Contacts CSV parsing', () => {
    it('parses wide 20+ column Google Contacts CSV with split names, Birthday, Event 1 columns, yearless dates, and skipped no-birthday contacts', () => {
      const refDate = new Date(2026, 0, 10);
      const googleCsv = [
        'First Name,Middle Name,Last Name,Phonetic First Name,Phonetic Middle Name,Phonetic Last Name,Name Prefix,Name Suffix,Nickname,File As,Organization Name,Organization Title,Organization Department,Birthday,Notes,Photo,Labels,E-mail 1 - Label,E-mail 1 - Value,Event 1 - Label,Event 1 - Value',
        'Alice,Marie,Smith,,,,,,,,,,,1990-07-22,,,,,,alice@example.com,,',
        'Bob,,Jones,,,,,,,,,,,--04-15,,,,,,bob@example.com,,',
        'Clara,,Wu,,,,,,,,,,,,,,,,clara@example.com,Anniversary,2018-09-22',
        'David,,Kim,,,,,,,,,,,,,,,,david@example.com,,',
        'Eve,,NoBday,,,,,,,,,,,,,,,,eve@example.com,,',
      ].join('\n');

      const res = ImportParser.parseImportFileContent('contacts.csv', googleCsv, [], {
        referenceDate: refDate,
      });

      expect(res.format).toBe('csv');
      expect(res.validCount).toBe(3);
      expect(res.duplicateCount).toBe(0);
      expect(res.invalidCount).toBe(0);
      expect(res.skippedNoDateCount).toBe(2);

      expect(res.rows[0]).toMatchObject({
        recipientName: 'Alice Marie Smith',
        occasion: 'birthday',
        month: 7,
        day: 22,
        originYear: 1990,
        turningAge: 36,
        repeatYearly: true,
        valid: true,
        selected: true,
      });
      expect(res.rows[1]).toMatchObject({
        recipientName: 'Bob Jones',
        occasion: 'birthday',
        month: 4,
        day: 15,
        originYear: null,
        turningAge: null,
        valid: true,
        selected: true,
      });
      expect(res.rows[2]).toMatchObject({
        recipientName: 'Clara Wu',
        occasion: 'anniversary',
        month: 9,
        day: 22,
        originYear: 2018,
        turningAge: 8,
        valid: true,
        selected: true,
      });
    });

    it('recognizes Given Name and Family Name headers and handles contacts with both Birthday and Event 1', () => {
      const csv = [
        'Given Name,Family Name,Birthday,Event 1 - Label,Event 1 - Value',
        'Maya,Lin,1992-05-14,Anniversary,--10-08',
        'NoDate,Person,,,',
      ].join('\n');

      const res = ImportParser.parseCsvCelebrations(csv, []);
      expect(res.validCount).toBe(2);
      expect(res.invalidCount).toBe(0);
      expect(res.skippedNoDateCount).toBe(1);
      expect(res.rows[0]).toMatchObject({
        recipientName: 'Maya Lin',
        occasion: 'birthday',
        month: 5,
        day: 14,
      });
      expect(res.rows[1]).toMatchObject({
        recipientName: 'Maya Lin',
        occasion: 'anniversary',
        month: 10,
        day: 8,
      });
    });
  });

  describe('vCard 3.0 & 4.0 (.vcf) parsing', () => {
    it('auto-detects .vcf and BEGIN:VCARD, unfolds RFC 6350 folded lines, parses FN/N, BDAY, ANNIVERSARY, yearless --MMDD, and skips no-birthday cards', () => {
      const refDate = new Date(2026, 0, 10);
      const vcf = [
        'BEGIN:VCARD',
        'VERSION:4.0',
        'FN:Alice',
        '  Smith',
        'BDAY:1990-07-22',
        'END:VCARD',
        'BEGIN:VCARD',
        'VERSION:4.0',
        'N:Jones;Bob;Ray;;',
        'BDAY:--0415',
        'END:VCARD',
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Clara\\, Wu',
        'BDAY;VALUE=DATE:19881103',
        'ANNIVERSARY;VALUE=DATE:2019-09-22',
        'END:VCARD',
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Apple Yearless',
        'item1.BDAY;X-APPLE-OMIT-YEAR=1604:1604-06-18',
        'END:VCARD',
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:No Birthday Contact',
        'EMAIL:nobday@example.com',
        'END:VCARD',
      ].join('\r\n');

      const res = ImportParser.parseImportFileContent('apple-contacts.vcf', vcf, [], {
        referenceDate: refDate,
      });

      expect(res.format).toBe('vcard');
      expect(res.validCount).toBe(5);
      expect(res.duplicateCount).toBe(0);
      expect(res.invalidCount).toBe(0);
      expect(res.skippedNoDateCount).toBe(1);

      expect(res.rows[0]).toMatchObject({
        recipientName: 'Alice Smith',
        occasion: 'birthday',
        month: 7,
        day: 22,
        originYear: 1990,
        turningAge: 36,
        repeatYearly: true,
      });
      expect(res.rows[1]).toMatchObject({
        recipientName: 'Bob Ray Jones',
        occasion: 'birthday',
        month: 4,
        day: 15,
        originYear: null,
        turningAge: null,
      });
      expect(res.rows[2]).toMatchObject({
        recipientName: 'Clara, Wu',
        occasion: 'birthday',
        month: 11,
        day: 3,
        originYear: 1988,
      });
      expect(res.rows[3]).toMatchObject({
        recipientName: 'Clara, Wu',
        occasion: 'anniversary',
        month: 9,
        day: 22,
        originYear: 2019,
        turningAge: 7,
      });
      expect(res.rows[4]).toMatchObject({
        recipientName: 'Apple Yearless',
        occasion: 'birthday',
        month: 6,
        day: 18,
        originYear: null,
        turningAge: null,
      });
    });

    it('detects BEGIN:VCARD even when filename does not end in .vcf and parses yearless --MM-DD dates', () => {
      const vcf = 'BEGIN:VCARD\nVERSION:4.0\nFN:Monica Friend\nBDAY:--08-09\nEND:VCARD\n';
      const res = ImportParser.parseImportFileContent('export.txt', vcf, []);
      expect(res.format).toBe('vcard');
      expect(res.validCount).toBe(1);
      expect(res.rows[0]).toMatchObject({
        recipientName: 'Monica Friend',
        occasion: 'birthday',
        month: 8,
        day: 9,
        originYear: null,
      });
    });
  });
});
