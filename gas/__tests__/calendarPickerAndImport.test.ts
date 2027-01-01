import {
  setupGasGlobals,
  resetGasGlobals,
  MockCalendarAdvancedService,
  MockCacheService,
} from './mocks/GasMocks';

setupGasGlobals();

const AutoGifterCore = require('../CoreEngine');
const AddOn = require('../AddOn');

describe('GAS Calendar Picker & Paste CSV / ICS Bulk Importer', () => {
  beforeEach(() => {
    resetGasGlobals();
    (global as any).AutoGifterCore = AutoGifterCore;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function seedMixedCalendars() {
    MockCalendarAdvancedService.addCalendar({
      id: 'primary',
      summary: 'Primary Calendar',
      primary: true,
      accessRole: 'owner',
      timeZone: 'America/New_York',
      selected: true,
    } as any);
    MockCalendarAdvancedService.addCalendar({
      id: 'family-shared@group.calendar.google.com',
      summary: 'Original Family',
      summaryOverride: 'Family Shared',
      primary: false,
      accessRole: 'writer',
      selected: true,
    } as any);
    MockCalendarAdvancedService.addCalendar({
      id: 'work-team@group.calendar.google.com',
      summary: 'Work Team',
      primary: false,
      accessRole: 'reader',
      selected: true,
    } as any);
    MockCalendarAdvancedService.addCalendar({
      id: 'addressbook#contacts@group.v.calendar.google.com',
      summary: 'Contacts Birthdays',
      primary: false,
      accessRole: 'reader',
      selected: true,
    } as any);
    MockCalendarAdvancedService.addCalendar({
      id: 'hidden-cal@group.calendar.google.com',
      summary: 'Hidden Calendar',
      primary: false,
      accessRole: 'owner',
      hidden: true,
    } as any);
    MockCalendarAdvancedService.addCalendar({
      id: 'deleted-cal@group.calendar.google.com',
      summary: 'Deleted Calendar',
      primary: false,
      accessRole: 'owner',
      deleted: true,
    } as any);
    MockCalendarAdvancedService.addCalendar({
      id: 'freebusy@group.calendar.google.com',
      summary: 'Busy Only',
      primary: false,
      accessRole: 'freeBusyReader',
    } as any);
  }

  describe('1. Calendar list fields, picker UI, and UserProperties persistence', () => {
    it('extends CALENDAR_LIST_FIELDS with summaryOverride, hidden, deleted, and selected', () => {
      expect(AddOn.CALENDAR_LIST_FIELDS).toContain('summaryOverride');
      expect(AddOn.CALENDAR_LIST_FIELDS).toContain('hidden');
      expect(AddOn.CALENDAR_LIST_FIELDS).toContain('deleted');
      expect(AddOn.CALENDAR_LIST_FIELDS).toContain('selected');
    });

    it('renders Calendars to Scan checkbox group in createReminderSettingsSection for owner, writer, and reader calendars while excluding hidden, deleted, and freeBusyReader', () => {
      seedMixedCalendars();

      const section = AddOn.createReminderSettingsSection().build();
      const calPicker = section.widgets.find(
        (w: any) => w.type === 'SelectionInput' && w.fieldName === 'selectedCalendarIds'
      );

      expect(calPicker).toBeDefined();
      expect(calPicker.inputType).toBe('CHECK_BOX');
      expect(calPicker.title).toBe('Calendars to Scan');

      const ids = calPicker.items.map((it: any) => it.value);
      expect(ids).toContain('primary');
      expect(ids).toContain('family-shared@group.calendar.google.com');
      expect(ids).toContain('work-team@group.calendar.google.com');
      expect(ids).toContain('addressbook#contacts@group.v.calendar.google.com');
      expect(ids).not.toContain('hidden-cal@group.calendar.google.com');
      expect(ids).not.toContain('deleted-cal@group.calendar.google.com');
      expect(ids).not.toContain('freebusy@group.calendar.google.com');

      // summaryOverride is preferred over summary
      const familyItem = calPicker.items.find(
        (it: any) => it.value === 'family-shared@group.calendar.google.com'
      );
      expect(familyItem.text).toContain('Family Shared');
      expect(familyItem.text).toContain('Writer');
    });

    it('persists selectedCalendarIds in UserProperties via onSaveAddonSettings and requires at least one calendar', () => {
      seedMixedCalendars();

      // Empty selection is rejected without writing to UserProperties
      const emptyResp = AddOn.onSaveAddonSettings({
        formInputs: {
          selectedCalendarIds: [],
          reminders: ['7'],
          enableReminders: ['true'],
        },
      });
      expect(emptyResp.notification.text).toMatch(/at least one calendar/i);
      expect(AddOn.getSavedSelectedCalendarIds()).toBeNull();

      // CardService V2 submission omitting selectedCalendarIds (all unchecked) is also rejected
      const v2EmptyResp = AddOn.onSaveAddonSettings({
        commonEventObject: {
          formInputs: {
            reminders: { stringInputs: { value: ['7'] } },
            alertHour: { stringInputs: { value: ['11'] } },
          },
        },
      });
      expect(v2EmptyResp.notification.text).toMatch(/at least one calendar/i);

      // Valid selection persists and survives reload
      const saveResp = AddOn.onSaveAddonSettings({
        parameters: { sourceCard: 'homepage' },
        formInputs: {
          selectedCalendarIds: ['primary', 'family-shared@group.calendar.google.com'],
          reminders: ['7', '3'],
          enableReminders: ['true'],
          alertHour: ['11'],
          reminderChannel: ['popup'],
        },
      });
      expect(saveResp.notification.text).toContain('Settings saved');
      expect(AddOn.getSavedSelectedCalendarIds()).toEqual([
        'primary',
        'family-shared@group.calendar.google.com',
      ]);

      // Re-rendering settings reflects persisted selection
      const reopened = AddOn.createReminderSettingsSection().build();
      const calPicker = reopened.widgets.find((w: any) => w.fieldName === 'selectedCalendarIds');
      const checkedIds = calPicker.items
        .filter((it: any) => it.selected)
        .map((it: any) => it.value);
      expect(checkedIds).toEqual(['primary', 'family-shared@group.calendar.google.com']);
    });

    it('onRefreshCalendarList fetches and caches accessible calendars and expands settings on homepage', () => {
      seedMixedCalendars();

      const resp = AddOn.onRefreshCalendarList({ parameters: { sourceCard: 'homepage' } });
      expect(resp.notification.text).toContain('Loaded 4 accessible calendars');
      expect(resp.navigation.updateCard).toBeDefined();

      const settingsSec = resp.navigation.updateCard.sections.find(
        (s: any) => s.header && s.header.includes('Reminder & Sync Settings')
      );
      expect(settingsSec.collapsible).toBe(false);
      const calPicker = settingsSec.widgets.find((w: any) => w.fieldName === 'selectedCalendarIds');
      expect(calPicker.items.length).toBe(4);

      // Subsequent homepage load uses cached calendar list with 0 CalendarList.list RPCs
      const listSpy = jest.spyOn(MockCalendarAdvancedService.CalendarList, 'list');
      const homeCard = AddOn.onCalendarHomepage({});
      expect(listSpy).not.toHaveBeenCalled();
      const homeSettings = homeCard.sections.find(
        (s: any) => s.header && s.header.includes('Reminder & Sync Settings')
      );
      const homePicker = homeSettings.widgets.find(
        (w: any) => w.fieldName === 'selectedCalendarIds'
      );
      expect(homePicker.items.length).toBe(4);
    });
  });

  describe('2. getCalendarsToScan honors saved selections on manual and weekly sync', () => {
    it('falls back to default rules (owned, holiday, contacts) when user has no saved preference', () => {
      seedMixedCalendars();
      const cals = AddOn.getCalendarsToScan();
      const ids = cals.map((c: any) => c.id);
      expect(ids).toContain('primary');
      expect(ids).toContain('addressbook#contacts@group.v.calendar.google.com');
      // Non-default shared writer/reader calendars are not scanned unless selected
      expect(ids).not.toContain('family-shared@group.calendar.google.com');
      expect(ids).not.toContain('work-team@group.calendar.google.com');
      expect(ids).not.toContain('hidden-cal@group.calendar.google.com');
    });

    it('scans saved shared writer and reader calendars and skips unchecked calendars on manual and weekly sync', () => {
      seedMixedCalendars();
      AddOn.saveSelectedCalendarIds([
        'family-shared@group.calendar.google.com',
        'work-team@group.calendar.google.com',
      ]);

      const cals = AddOn.getCalendarsToScan();
      const ids = cals.map((c: any) => c.id);
      expect(ids).toEqual([
        'family-shared@group.calendar.google.com',
        'work-team@group.calendar.google.com',
      ]);

      const futureDate = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
      const ymd = `${futureDate.getFullYear()}-${String(futureDate.getMonth() + 1).padStart(2, '0')}-${String(futureDate.getDate()).padStart(2, '0')}`;

      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_unchecked_primary',
        summary: "Unchecked Boss's Birthday",
        start: { date: ymd },
        end: { date: ymd },
      });
      MockCalendarAdvancedService.addEvent('family-shared@group.calendar.google.com', {
        id: 'evt_family_bday',
        summary: "Maya's Birthday",
        start: { date: ymd },
        end: { date: ymd },
      });

      const listSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'list');

      // Manual sync
      AddOn.onSyncAllCelebrations({});
      const manualCalledCals = listSpy.mock.calls.map((call) => call[0]);
      expect(manualCalledCals).toContain('family-shared@group.calendar.google.com');
      expect(manualCalledCals).toContain('work-team@group.calendar.google.com');
      expect(manualCalledCals).not.toContain('primary');

      // Weekly background sync
      listSpy.mockClear();
      AddOn.autoSyncWeeklyTrigger();
      const weeklyCalledCals = listSpy.mock.calls.map((call) => call[0]);
      expect(weeklyCalledCals).toContain('family-shared@group.calendar.google.com');
      expect(weeklyCalledCals).toContain('work-team@group.calendar.google.com');
      expect(weeklyCalledCals).not.toContain('primary');
    });
  });

  describe('3. Bulk Import (CSV / ICS) button, target calendar filtering, preview, and insertion', () => {
    it('adds a Bulk Import (CSV / ICS) button in Quick Add that pushes the import card with only writable target calendars', () => {
      seedMixedCalendars();

      const homeCard = AddOn.onCalendarHomepage({});
      const quickSection = homeCard.sections.find((s: any) => s.header === 'Quick Add Celebration');
      const buttons = quickSection.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons || []);
      const bulkBtn = buttons.find(
        (b: any) => b.onClickAction && b.onClickAction.functionName === 'onOpenBulkImport'
      );
      expect(bulkBtn).toBeDefined();
      expect(bulkBtn.text).toBe('Bulk Import (CSV / ICS)');
      expect(bulkBtn.style).toBe('OUTLINED');

      const openResp = AddOn.onOpenBulkImport({});
      const importCard = openResp.navigation.pushCard;
      expect(importCard).toBeDefined();

      const targetSelect = importCard.sections[0].widgets.find(
        (w: any) => w.fieldName === 'bulkImportCalendarId'
      );
      expect(targetSelect).toBeDefined();
      expect(targetSelect.inputType).toBe('DROPDOWN');
      const targetIds = targetSelect.items.map((it: any) => it.value);
      expect(targetIds).toEqual(['primary', 'family-shared@group.calendar.google.com']);
      // Read-only calendars must not appear as write targets
      expect(targetIds).not.toContain('work-team@group.calendar.google.com');
      expect(targetIds).not.toContain('addressbook#contacts@group.v.calendar.google.com');

      const textInput = importCard.sections[0].widgets.find(
        (w: any) => w.fieldName === 'bulkImportText'
      );
      expect(textInput).toBeDefined();
      expect(textInput.multiline).toBe(true);
    });

    it('rejects read-only target calendars and empty or invalid paste input with inline guidance', () => {
      seedMixedCalendars();

      // Read-only target rejected
      const roResp = AddOn.onPreviewBulkImport({
        formInputs: {
          bulkImportCalendarId: ['work-team@group.calendar.google.com'],
          bulkImportText: ['Sarah Chen, 05-14, Birthday'],
        },
      });
      const roCardJson = JSON.stringify(roResp.navigation.updateCard);
      expect(roCardJson).toMatch(/read-only/i);

      // Empty paste shows inline error with CSV/ICS format instructions
      const emptyResp = AddOn.onPreviewBulkImport({
        formInputs: {
          bulkImportCalendarId: ['primary'],
          bulkImportText: ['   '],
        },
      });
      const emptyCardJson = JSON.stringify(emptyResp.navigation.updateCard);
      expect(emptyCardJson).toContain('Name, Date, optional Occasion');
      expect(emptyCardJson).toContain('BEGIN:VEVENT');

      // Completely invalid CSV shows inline error with expected format
      const badResp = AddOn.onPreviewBulkImport({
        formInputs: {
          bulkImportCalendarId: ['primary'],
          bulkImportText: ['Just some random text without a date\nBad Row, 02-30, Birthday'],
        },
      });
      const badCardJson = JSON.stringify(badResp.navigation.updateCard);
      expect(badCardJson).toContain('Could not parse any valid rows');
      expect(badCardJson).toContain('Name, Date, optional Occasion');
    });

    function getUpcomingMay14Year(now = new Date()): number {
      const utcYear = now.getUTCFullYear();
      const utcMonth = now.getUTCMonth() + 1;
      const utcDay = now.getUTCDate();
      return utcMonth < 5 || (utcMonth === 5 && utcDay <= 14) ? utcYear : utcYear + 1;
    }

    it('previews CSV rows with duplicate and invalid detection, then imports selected rows into chosen writable calendar', () => {
      seedMixedCalendars();

      // Seed an existing birthday in Family Shared to verify deduplication
      const may14Year = getUpcomingMay14Year();
      MockCalendarAdvancedService.addEvent('family-shared@group.calendar.google.com', {
        id: 'existing_sarah',
        summary: "Sarah Chen's Birthday 🎂",
        start: { date: `${may14Year}-05-14` },
        end: { date: `${may14Year}-05-15` },
      });

      const csvText = [
        'Sarah Chen, 05-14, Birthday',
        'Mom & Dad, 09-22, Anniversary',
        'David Park, 11-03, Birthday',
        'David Park, 11-03, Birthday',
        'Invalid Date Person, 02-30, Birthday',
      ].join('\n');

      const previewResp = AddOn.onPreviewBulkImport({
        formInputs: {
          bulkImportCalendarId: ['family-shared@group.calendar.google.com'],
          bulkImportText: [csvText],
        },
      });

      const previewCard = previewResp.navigation.updateCard;
      expect(previewCard).toBeDefined();
      const summaryWidget = previewCard.sections[0].widgets[0];
      expect(summaryWidget.text).toContain('2 ready to import');
      expect(summaryWidget.text).toContain('2 duplicates');
      expect(summaryWidget.text).toContain('1 skipped invalid');

      const confirmBtn = previewCard.sections[0].widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons || [])
        .find(
          (b: any) => b.onClickAction && b.onClickAction.functionName === 'onConfirmBulkImport'
        );
      expect(confirmBtn).toBeDefined();

      const insertSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'insert');
      const confirmResp = AddOn.onConfirmBulkImport({
        parameters: confirmBtn.onClickAction.parameters,
        formInputs: { bulkImportRowIndices: ['0', '1'] },
      });

      expect(insertSpy).toHaveBeenCalledTimes(2);
      expect(insertSpy.mock.calls[0][1]).toBe('family-shared@group.calendar.google.com');
      expect(insertSpy.mock.calls[0][0].summary).toContain('Mom & Dad');
      expect((insertSpy.mock.calls[0][0] as any).recurrence).toEqual(['RRULE:FREQ=YEARLY']);
      expect(insertSpy.mock.calls[1][0].summary).toContain('David Park');
      expect(confirmResp.notification.text).toContain('Imported 2 celebrations into Family Shared');
      expect(confirmResp.notification.text).toContain('3 skipped');
    });

    it.each([
      { label: 'January 1 (non-leap year)', isoDate: '2027-01-01T00:00:00Z', expectedYear: 2027 },
      { label: 'May 14 (non-leap year)', isoDate: '2027-05-14T12:00:00Z', expectedYear: 2027 },
      {
        label: 'May 15 before leap year (365-day span to 2028-05-14)',
        isoDate: '2027-05-15T00:00:00Z',
        expectedYear: 2028,
      },
      {
        label: 'December 31 before leap year',
        isoDate: '2027-12-31T23:59:59Z',
        expectedYear: 2028,
      },
      { label: 'January 1 (leap year)', isoDate: '2028-01-01T00:00:00Z', expectedYear: 2028 },
      { label: 'May 14 (leap year)', isoDate: '2028-05-14T12:00:00Z', expectedYear: 2028 },
      { label: 'May 15 (leap year)', isoDate: '2028-05-15T00:00:00Z', expectedYear: 2029 },
      { label: 'December 31 (leap year)', isoDate: '2028-12-31T23:59:59Z', expectedYear: 2029 },
    ])(
      'detects existing May 14 duplicate across calendar boundaries on $label',
      ({ isoDate, expectedYear }) => {
        jest.useFakeTimers();
        try {
          jest.setSystemTime(new Date(isoDate));
          seedMixedCalendars();

          const may14Year = getUpcomingMay14Year();
          expect(may14Year).toBe(expectedYear);

          MockCalendarAdvancedService.addEvent('family-shared@group.calendar.google.com', {
            id: 'existing_sarah',
            summary: "Sarah Chen's Birthday 🎂",
            start: { date: `${may14Year}-05-14` },
            end: { date: `${may14Year}-05-15` },
          });

          const csvText = [
            'Sarah Chen, 05-14, Birthday',
            'Mom & Dad, 09-22, Anniversary',
            'David Park, 11-03, Birthday',
            'David Park, 11-03, Birthday',
            'Invalid Date Person, 02-30, Birthday',
          ].join('\n');

          const previewResp = AddOn.onPreviewBulkImport({
            formInputs: {
              bulkImportCalendarId: ['family-shared@group.calendar.google.com'],
              bulkImportText: [csvText],
            },
          });

          const previewCard = previewResp.navigation.updateCard;
          expect(previewCard).toBeDefined();
          const summaryWidget = previewCard.sections[0].widgets[0];
          expect(summaryWidget.text).toContain('2 ready to import');
          expect(summaryWidget.text).toContain('2 duplicates');
          expect(summaryWidget.text).toContain('1 skipped invalid');
        } finally {
          jest.useRealTimers();
        }
      }
    );

    it('parses ICS VEVENT blocks (SUMMARY, DTSTART, folded lines) and enforces the 50-row per-batch cap', () => {
      seedMixedCalendars();

      const icsLines = ['BEGIN:VCALENDAR', 'VERSION:2.0'];
      for (let i = 1; i <= 55; i++) {
        const month = String(((i - 1) % 12) + 1).padStart(2, '0');
        const day = String(((i - 1) % 27) + 1).padStart(2, '0');
        icsLines.push('BEGIN:VEVENT');
        icsLines.push(`SUMMARY:Friend ${i}'s Birthday`);
        icsLines.push(`DTSTART;VALUE=DATE:2026${month}${day}`);
        icsLines.push('RRULE:FREQ=YEARLY');
        icsLines.push('END:VEVENT');
      }
      icsLines.push('END:VCALENDAR');

      const previewResp = AddOn.onPreviewBulkImport({
        formInputs: {
          bulkImportCalendarId: ['primary'],
          bulkImportText: [icsLines.join('\r\n')],
        },
      });

      const previewCard = previewResp.navigation.updateCard;
      const summaryWidget = previewCard.sections[0].widgets[0];
      expect(summaryWidget.text).toContain('50 ready to import');
      expect(summaryWidget.bottomLabel).toContain('5 more exceed the per-batch limit of 50');

      const confirmBtn = previewCard.sections[0].widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons || [])
        .find(
          (b: any) => b.onClickAction && b.onClickAction.functionName === 'onConfirmBulkImport'
        );

      const insertSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'insert');
      const confirmResp = AddOn.onConfirmBulkImport({
        parameters: confirmBtn.onClickAction.parameters,
      });

      expect(insertSpy).toHaveBeenCalledTimes(50);
      expect(confirmResp.notification.text).toContain(
        'Imported 50 celebrations into Primary Calendar'
      );
      // Preview cache entry is cleaned up after confirm
      expect(
        MockCacheService.getUserCache().get(
          'autogifter_bulk_import_preview_' + confirmBtn.onClickAction.parameters.previewToken
        )
      ).toBeNull();
    });
  });

  describe('4. Bulk Import retry backoff, summary card, failed-row retry, and expiry recovery', () => {
    it('configures 6-hour preview cache TTL (21600s) and 22-second execution loop budget', () => {
      expect(AddOn.BULK_IMPORT_PREVIEW_TTL_SECONDS).toBe(21600);
      expect(AddOn.BULK_IMPORT_EXECUTION_BUDGET_MS).toBe(22000);
      expect(AddOn.BULK_IMPORT_RESULT_MAX_FAILED_ITEMS).toBe(10);
    });

    it('retries transient HTTP 429 and 5xx insert errors via callCalendarApiWithRetry and succeeds when a later attempt passes', () => {
      seedMixedCalendars();

      const csvText = [
        'Sarah Chen, 05-14, Birthday',
        'Mom & Dad, 09-22, Anniversary',
        'David Park, 11-03, Birthday',
      ].join('\n');

      const previewResp = AddOn.onPreviewBulkImport({
        formInputs: {
          bulkImportCalendarId: ['primary'],
          bulkImportText: [csvText],
        },
      });
      const previewCard = previewResp.navigation.updateCard;
      const confirmBtn = previewCard.sections[0].widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons || [])
        .find(
          (b: any) => b.onClickAction && b.onClickAction.functionName === 'onConfirmBulkImport'
        );

      const originalInsert = MockCalendarAdvancedService.Events.insert.bind(
        MockCalendarAdvancedService.Events
      );
      const attemptsBySummary: Record<string, number> = {};
      const insertSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'insert')
        .mockImplementation((resource: any, calId: string) => {
          const key = String(resource.summary || '');
          attemptsBySummary[key] = (attemptsBySummary[key] || 0) + 1;
          if (key.includes('Sarah Chen') && attemptsBySummary[key] === 1) {
            const err: any = new Error('HTTP 429 Too Many Requests: rateLimitExceeded');
            err.code = 429;
            throw err;
          }
          if (key.includes('Mom & Dad') && attemptsBySummary[key] <= 2) {
            const err: any = new Error('HTTP 503 Service Unavailable: backend error');
            err.code = 503;
            throw err;
          }
          return originalInsert(resource, calId);
        });

      const sleepSpy = jest.spyOn((global as any).Utilities, 'sleep');

      const confirmResp = AddOn.onConfirmBulkImport({
        parameters: confirmBtn.onClickAction.parameters,
      });

      // 2 attempts for Sarah (429 -> ok) + 3 attempts for Mom & Dad (503 -> 503 -> ok) + 1 for David = 6
      expect(insertSpy).toHaveBeenCalledTimes(6);
      expect(sleepSpy).toHaveBeenCalledTimes(3);
      expect(confirmResp.notification.text).toContain(
        'Imported 3 celebrations into Primary Calendar.'
      );
      expect(confirmResp.navigation.popToRoot).toBe(true);
      expect(
        MockCacheService.getUserCache().get(
          'autogifter_bulk_import_preview_' + confirmBtn.onClickAction.parameters.previewToken
        )
      ).toBeNull();
    });

    it('rethrows authorization errors immediately without retrying so OAuth recovery works unchanged', () => {
      seedMixedCalendars();

      const previewResp = AddOn.onPreviewBulkImport({
        formInputs: {
          bulkImportCalendarId: ['primary'],
          bulkImportText: ['Sarah Chen, 05-14, Birthday'],
        },
      });
      const confirmBtn = previewResp.navigation.updateCard.sections[0].widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons || [])
        .find(
          (b: any) => b.onClickAction && b.onClickAction.functionName === 'onConfirmBulkImport'
        );

      const insertSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'insert')
        .mockImplementation(() => {
          throw new Error('Authorization is required to perform that action.');
        });

      expect(() =>
        AddOn.onConfirmBulkImport({
          parameters: confirmBtn.onClickAction.parameters,
        })
      ).toThrow(/AuthorizationException/i);

      expect(insertSpy).toHaveBeenCalledTimes(1);
    });

    it('stores a failed-only retry payload in UserCache, renders buildBulkImportResultCard without popToRoot, and succeeds on Retry Failed', () => {
      seedMixedCalendars();

      const csvText = [
        'Sarah Chen, 05-14, Birthday',
        'Mom & Dad, 09-22, Anniversary',
        'David Park, 11-03, Birthday',
        'Alex Rivera, 07-19, Birthday',
        'Alex Rivera, 07-19, Birthday',
        'Invalid Row, 02-30, Birthday',
      ].join('\n');

      const previewResp = AddOn.onPreviewBulkImport({
        formInputs: {
          bulkImportCalendarId: ['family-shared@group.calendar.google.com'],
          bulkImportText: [csvText],
        },
      });
      const confirmBtn = previewResp.navigation.updateCard.sections[0].widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons || [])
        .find(
          (b: any) => b.onClickAction && b.onClickAction.functionName === 'onConfirmBulkImport'
        );

      const originalInsert = MockCalendarAdvancedService.Events.insert.bind(
        MockCalendarAdvancedService.Events
      );
      let failPersistentRows = true;
      const insertSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'insert')
        .mockImplementation((resource: any, calId: string) => {
          const summary = String(resource.summary || '');
          if (failPersistentRows && summary.includes('Sarah Chen')) {
            const err: any = new Error('HTTP 429 rateLimitExceeded');
            err.code = 429;
            throw err;
          }
          if (failPersistentRows && summary.includes('Mom & Dad')) {
            const err: any = new Error('HTTP 503 backend error');
            err.code = 503;
            throw err;
          }
          return originalInsert(resource, calId);
        });

      const partialResp = AddOn.onConfirmBulkImport({
        parameters: confirmBtn.onClickAction.parameters,
        formInputs: { bulkImportRowIndices: ['0', '1', '2', '3'] },
      });

      // Must NOT popToRoot on partial failure
      expect(partialResp.navigation.popToRoot).toBeFalsy();
      const resultCard = partialResp.navigation.updateCard;
      expect(resultCard).toBeDefined();
      expect(resultCard.header.title).toBe('Bulk Import Summary');
      expect(resultCard.header.subtitle).toBe('Family Shared');

      // Separate Imported (2), Failed (2), and Skipped (2: 1 duplicate + 1 invalid) counts
      const summaryWidget = resultCard.sections[0].widgets[0];
      expect(summaryWidget.topLabel).toBe('Import Result');
      expect(summaryWidget.text).toContain('2 imported · 2 failed · 2 skipped');

      // Failed celebrations list with concise error reasons
      const failedSection = resultCard.sections[1];
      expect(failedSection.header).toBe('Failed Celebrations (2)');
      expect(failedSection.widgets).toHaveLength(2);
      expect(failedSection.widgets[0].text).toContain('Sarah Chen');
      expect(failedSection.widgets[0].bottomLabel).toBe('Rate limit exceeded — please retry');
      expect(failedSection.widgets[1].text).toContain('Mom &amp; Dad');
      expect(failedSection.widgets[1].bottomLabel).toBe('Temporary Calendar API error');

      // Action buttons: Retry Failed (2), Edit Input, Back to Home
      const actionButtons = resultCard.sections[2].widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons || []);
      const retryBtn = actionButtons.find((b: any) => b.text === 'Retry Failed (2)');
      const editBtn = actionButtons.find((b: any) => b.text === 'Edit Input');
      const homeBtn = actionButtons.find((b: any) => b.text === 'Back to Home');
      expect(retryBtn).toBeDefined();
      expect(retryBtn.style).toBe('FILLED');
      expect(editBtn).toBeDefined();
      expect(editBtn.style).toBe('OUTLINED');
      expect(homeBtn).toBeDefined();
      expect(homeBtn.style).toBe('OUTLINED');

      // Verify retry payload in UserCache contains ONLY the 2 failed rows + metadata
      const retryToken = retryBtn.onClickAction.parameters.previewToken;
      expect(retryToken).toBeTruthy();
      const rawRetryPayload = MockCacheService.getUserCache().get(
        'autogifter_bulk_import_preview_' + retryToken
      );
      expect(rawRetryPayload).toBeTruthy();
      const retryPayload = JSON.parse(rawRetryPayload as string);
      expect(retryPayload.targetCalendarId).toBe('family-shared@group.calendar.google.com');
      expect(retryPayload.targetCalendarSummary).toBe('Family Shared');
      expect(retryPayload.rawText).toContain('Sarah Chen');
      expect(retryPayload.batchRows).toHaveLength(2);
      expect(retryPayload.batchRows.map((r: any) => r.recipientName)).toEqual([
        'Sarah Chen',
        'Mom & Dad',
      ]);

      // Clicking Retry Failed imports ONLY the 2 failed rows and pops to Home on success
      insertSpy.mockClear();
      failPersistentRows = false;
      const retryResp = AddOn.onConfirmBulkImport({
        parameters: retryBtn.onClickAction.parameters,
      });

      expect(insertSpy).toHaveBeenCalledTimes(2);
      expect(insertSpy.mock.calls[0][0].summary).toContain('Sarah Chen');
      expect(insertSpy.mock.calls[1][0].summary).toContain('Mom & Dad');
      expect(retryResp.navigation.popToRoot).toBe(true);
      expect(retryResp.navigation.updateCard).toBeDefined();
      expect(retryResp.notification.text).toContain('Imported 2 celebrations into Family Shared.');
      expect(
        MockCacheService.getUserCache().get('autogifter_bulk_import_preview_' + retryToken)
      ).toBeNull();
    });

    it('caps visible failed rows on buildBulkImportResultCard to 10 with a remaining count summary', () => {
      const failedRows = [];
      for (let i = 1; i <= 13; i++) {
        failedRows.push({
          row: {
            recipientName: `Person ${i}`,
            occasion: 'birthday',
            month: 5,
            day: i,
            dateLabel: `May ${i}`,
          },
          error: 'Rate limit exceeded — please retry',
        });
      }

      const card = AddOn.buildBulkImportResultCard({
        targetCalendarId: 'primary',
        targetCalendarSummary: 'Primary Calendar',
        createdCount: 7,
        skippedCount: 1,
        failedRows,
        retryToken: 'retry_tok_123',
      });

      const failedSection = card.sections[1];
      expect(failedSection.header).toBe('Failed Celebrations (13)');
      const decoratedItems = failedSection.widgets.filter((w: any) => w.type === 'DecoratedText');
      const overflowParagraph = failedSection.widgets.find((w: any) => w.type === 'TextParagraph');
      expect(decoratedItems).toHaveLength(10);
      expect(overflowParagraph).toBeDefined();
      expect(overflowParagraph.text).toContain('3 more failed celebrations');
    });

    it('stops inserting after the 22-second execution safety budget and marks remaining rows as retryable failures', () => {
      seedMixedCalendars();

      const csvText = [
        'Sarah Chen, 05-14, Birthday',
        'Mom & Dad, 09-22, Anniversary',
        'David Park, 11-03, Birthday',
      ].join('\n');

      const previewResp = AddOn.onPreviewBulkImport({
        formInputs: {
          bulkImportCalendarId: ['primary'],
          bulkImportText: [csvText],
        },
      });
      const confirmBtn = previewResp.navigation.updateCard.sections[0].widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons || [])
        .find(
          (b: any) => b.onClickAction && b.onClickAction.functionName === 'onConfirmBulkImport'
        );

      const baseNow = 1700000000000;
      let nowCallCount = 0;
      jest.spyOn(Date, 'now').mockImplementation(() => {
        nowCallCount += 1;
        // Call 1: loopStartMs, Call 2: row 0 check (within budget), Call 3+: row 1 check (>= 22000ms)
        if (nowCallCount <= 2) return baseNow;
        return baseNow + 22500;
      });

      const insertSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'insert');
      const confirmResp = AddOn.onConfirmBulkImport({
        parameters: confirmBtn.onClickAction.parameters,
      });

      expect(insertSpy).toHaveBeenCalledTimes(1);
      expect(confirmResp.navigation.popToRoot).toBeFalsy();
      const resultCard = confirmResp.navigation.updateCard;
      expect(resultCard.sections[0].widgets[0].text).toContain('1 imported · 2 failed · 0 skipped');
      expect(resultCard.sections[1].widgets[0].bottomLabel).toContain('Execution time budget');
    });

    it('navigates expired preview tokens in onConfirmBulkImport and onEditBulkImportInput back to buildBulkImportCard with preserved calendar and inline expiry notice', () => {
      seedMixedCalendars();

      const confirmExpiredResp = AddOn.onConfirmBulkImport({
        parameters: {
          previewToken: 'expired_token_xyz',
          targetCalendarId: 'family-shared@group.calendar.google.com',
        },
      });
      const confirmCard = confirmExpiredResp.navigation.updateCard;
      expect(confirmCard).toBeDefined();
      expect(confirmCard.header.title).toBe('Bulk Import (CSV / ICS / vCard)');
      const confirmNotice = confirmCard.sections[0].widgets.find(
        (w: any) => w.type === 'DecoratedText' && w.topLabel === 'Preview Expired'
      );
      expect(confirmNotice).toBeDefined();
      expect(confirmNotice.text).toMatch(/preview expired/i);
      const confirmCalSelect = confirmCard.sections[0].widgets.find(
        (w: any) => w.fieldName === 'bulkImportCalendarId'
      );
      const confirmSelected = confirmCalSelect.items.find((it: any) => it.selected);
      expect(confirmSelected.value).toBe('family-shared@group.calendar.google.com');

      const editExpiredResp = AddOn.onEditBulkImportInput({
        parameters: {
          previewToken: 'expired_token_xyz',
          targetCalendarId: 'family-shared@group.calendar.google.com',
        },
      });
      const editCard = editExpiredResp.navigation.updateCard;
      expect(editCard).toBeDefined();
      expect(editCard.header.title).toBe('Bulk Import (CSV / ICS / vCard)');
      const editNotice = editCard.sections[0].widgets.find(
        (w: any) => w.type === 'DecoratedText' && w.topLabel === 'Preview Expired'
      );
      expect(editNotice).toBeDefined();
      expect(editNotice.text).toMatch(/preview expired/i);
      const editCalSelect = editCard.sections[0].widgets.find(
        (w: any) => w.fieldName === 'bulkImportCalendarId'
      );
      const editSelected = editCalSelect.items.find((it: any) => it.selected);
      expect(editSelected.value).toBe('family-shared@group.calendar.google.com');
    });

    it('parses Google Contacts CSV with split names, Event 1 columns, and skipped no-birthday contacts in GAS Bulk Import', () => {
      seedMixedCalendars();

      const googleCsv = [
        'First Name,Middle Name,Last Name,Phonetic First Name,Phonetic Middle Name,Phonetic Last Name,Name Prefix,Name Suffix,Nickname,File As,Organization Name,Organization Title,Organization Department,Birthday,Notes,Photo,Labels,E-mail 1 - Label,E-mail 1 - Value,Event 1 - Label,Event 1 - Value',
        'Alice,,Smith,,,,,,,,,,,1990-07-22,,,,,,alice@example.com,,',
        'Bob,,Jones,,,,,,,,,,,--04-15,,,,,,bob@example.com,,',
        'Clara,,Wu,,,,,,,,,,,,,,,,clara@example.com,Anniversary,--09-22',
        'David,,NoBday,,,,,,,,,,,,,,,,david@example.com,,',
      ].join('\n');

      const parsed = AddOn.parseGasBulkImportText(googleCsv, []);
      expect(parsed.ok).toBe(true);
      expect(parsed.format).toBe('csv');
      expect(parsed.readyCount).toBe(3);
      expect(parsed.invalidCount).toBe(0);
      expect(parsed.skippedNoDateCount).toBe(1);
      expect(parsed.rows[0]).toMatchObject({
        recipientName: 'Alice Smith',
        occasion: 'birthday',
        month: 7,
        day: 22,
      });
      expect(parsed.rows[1]).toMatchObject({
        recipientName: 'Bob Jones',
        occasion: 'birthday',
        month: 4,
        day: 15,
      });
      expect(parsed.rows[2]).toMatchObject({
        recipientName: 'Clara Wu',
        occasion: 'anniversary',
        month: 9,
        day: 22,
      });

      const previewResp = AddOn.onPreviewBulkImport({
        formInputs: {
          bulkImportCalendarId: ['primary'],
          bulkImportText: [googleCsv],
        },
      });
      const previewCard = previewResp.navigation.updateCard;
      const summaryWidget = previewCard.sections[0].widgets[0];
      expect(summaryWidget.text).toContain('3 ready to import');
      expect(summaryWidget.text).toContain('1 skipped (no birthday)');
    });

    it('parses vCard 3.0 and 4.0 payloads with folded lines, FN/N, BDAY, yearless --MMDD, ANNIVERSARY, and skipped contacts', () => {
      seedMixedCalendars();

      const vcfText = [
        'BEGIN:VCARD',
        'VERSION:4.0',
        'FN:Alice',
        '  Smith',
        'BDAY:1990-07-22',
        'END:VCARD',
        'BEGIN:VCARD',
        'VERSION:4.0',
        'N:Jones;Bob;;;',
        'BDAY:--0415',
        'END:VCARD',
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Clara Wu',
        'ANNIVERSARY;VALUE=DATE:2018-09-22',
        'END:VCARD',
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:No Birthday',
        'EMAIL:nobday@example.com',
        'END:VCARD',
      ].join('\r\n');

      const parsed = AddOn.parseGasBulkImportText(vcfText, []);
      expect(parsed.ok).toBe(true);
      expect(parsed.format).toBe('vcard');
      expect(parsed.readyCount).toBe(3);
      expect(parsed.invalidCount).toBe(0);
      expect(parsed.skippedNoDateCount).toBe(1);
      expect(parsed.rows[0]).toMatchObject({
        recipientName: 'Alice Smith',
        occasion: 'birthday',
        month: 7,
        day: 22,
        repeatYearly: true,
      });
      expect(parsed.rows[1]).toMatchObject({
        recipientName: 'Bob Jones',
        occasion: 'birthday',
        month: 4,
        day: 15,
      });
      expect(parsed.rows[2]).toMatchObject({
        recipientName: 'Clara Wu',
        occasion: 'anniversary',
        month: 9,
        day: 22,
      });

      const openResp = AddOn.onOpenBulkImport({});
      const importCard = openResp.navigation.pushCard;
      const cardJson = JSON.stringify(importCard);
      expect(cardJson).toContain('Google Contacts CSV');
      expect(cardJson).toContain('vCard (.vcf)');
    });
  });

  describe('4. CardService v2 settings save & overridden Celebration calendar refresh', () => {
    it('persists selectedCalendarIds and reminder/sync settings together from CardService v2 commonEventObject.formInputs', () => {
      seedMixedCalendars();

      const resp = AddOn.onSaveAddonSettings({
        commonEventObject: {
          parameters: { sourceCard: 'homepage' },
          formInputs: {
            selectedCalendarIds: {
              stringInputs: { value: ['primary', 'family-shared@group.calendar.google.com'] },
            },
            reminders: { stringInputs: { value: ['14', '7'] } },
            alertHour: { stringInputs: { value: ['10'] } },
            reminderChannel: { stringInputs: { value: ['both'] } },
            enableReminders: { stringInputs: { value: ['true'] } },
            syncWindowDays: { stringInputs: { value: ['90'] } },
            recipientRegion: { stringInputs: { value: ['US'] } },
            weeklyAutoSync: { stringInputs: { value: ['true'] } },
            autoEnrichOnSync: { stringInputs: { value: ['true'] } },
          },
        },
      });

      expect(resp.notification.text).toContain('14, 7 days before at 10:00 AM (both)');
      expect(AddOn.getSavedSelectedCalendarIds()).toEqual([
        'primary',
        'family-shared@group.calendar.google.com',
      ]);
      const prefs = AddOn.getUserReminderPreferences();
      expect(prefs.reminders).toEqual([14, 7]);
      expect(prefs.remindersMuted).toBe(false);
      expect(prefs.alertHour).toBe(10);
      expect(prefs.reminderChannel).toBe('both');
      expect(AddOn.getUserSyncWindowDays()).toBe(90);
      expect(AddOn.getWeeklyAutoSyncEnabled()).toBe(true);
      expect(AddOn.getAutoEnrichOnSyncEnabled()).toBe(true);
    });

    it('onRefreshCalendarList preserves manually overridden Celebration card with expanded settings and falls back to homepage when event is missing', () => {
      seedMixedCalendars();
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_override_refresh',
        summary: 'Alex',
        description: 'Coffee catch-up',
        start: { date: '2027-07-20' },
        end: { date: '2027-07-21' },
      });

      const resp = AddOn.onRefreshCalendarList({
        commonEventObject: {
          parameters: {
            sourceCard: 'celebration',
            calendarId: 'primary',
            eventId: 'evt_override_refresh',
            isManualOverride: 'true',
            recipientName: 'Alex',
            celebrationType: 'birthday',
          },
        },
      });

      expect(resp.notification.text).toContain('Loaded 4 accessible calendars');
      const card = resp.navigation.updateCard;
      expect(card).toBeDefined();
      expect(card.header.subtitle).toContain("Alex's Celebration");

      const settingsSec = card.sections.find(
        (s: any) => s.header && s.header.includes('Reminder & Sync Settings')
      );
      expect(settingsSec).toBeDefined();
      expect(settingsSec.collapsible).toBe(false);

      const calPicker = settingsSec.widgets.find((w: any) => w.fieldName === 'selectedCalendarIds');
      expect(calPicker.items.length).toBe(4);

      const refreshBtn = settingsSec.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons)
        .find((b: any) => b.text === 'Refresh Calendars');
      expect(refreshBtn.onClickAction.parameters).toMatchObject({
        sourceCard: 'celebration',
        calendarId: 'primary',
        eventId: 'evt_override_refresh',
        isManualOverride: 'true',
        recipientName: 'Alex',
        celebrationType: 'birthday',
      });

      // Missing/deleted event falls back gracefully to homepage
      const missingResp = AddOn.onRefreshCalendarList({
        commonEventObject: {
          parameters: {
            sourceCard: 'celebration',
            calendarId: 'primary',
            eventId: 'evt_missing_refresh',
            isManualOverride: 'true',
            recipientName: 'Alex',
            celebrationType: 'birthday',
          },
        },
      });
      expect(missingResp.navigation.updateCard).toBeDefined();
      expect(missingResp.navigation.updateCard.header.subtitle).not.toContain("Alex's Celebration");
    });
  });

  describe('5. Preloaded UserProperties and hoisted profiles map in bulk import and quick add', () => {
    function seedShardedRecipientProfiles(shardCount: number): string[] {
      const userProps = (global as any).PropertiesService.getUserProperties();
      const shardPayloads: string[] = [];
      if (shardCount <= 0) {
        return shardPayloads;
      }

      const shard0: Record<string, any> = {};
      for (let i = 1; i <= 10; i++) {
        shard0[`friend ${i}`] = {
          name: `Friend ${i}`,
          deliveryZip: String(10000 + i),
          updatedAt: 1700000000000 + i,
        };
      }
      const raw0 = JSON.stringify(shard0);
      shardPayloads.push(raw0);

      const propsToWrite: Record<string, string> = {
        [AddOn.RECIPIENT_PROFILES_PROP_KEY]: raw0,
        [AddOn.RECIPIENT_PROFILES_SHARD_COUNT_KEY]: String(shardCount),
      };

      for (let s = 1; s < shardCount; s++) {
        const shard: Record<string, any> = {};
        for (let i = 1; i <= 10; i++) {
          const idx = s * 10 + i;
          shard[`friend ${idx}`] = {
            name: `Friend ${idx}`,
            deliveryZip: String(10000 + idx),
            updatedAt: 1700000000000 + idx,
          };
        }
        const rawShard = JSON.stringify(shard);
        shardPayloads.push(rawShard);
        propsToWrite[AddOn.RECIPIENT_PROFILES_SHARD_PREFIX + s] = rawShard;
      }

      userProps.setProperties(propsToWrite, false);
      return shardPayloads;
    }

    it.each([0, 3, 5])(
      'onConfirmBulkImport imports 50 rows with %i profile shards using at most 1 getProperties() call, 0 getProperty() calls, and 1 JSON.parse() per shard while preserving deliveryZip',
      (shardCount) => {
        seedMixedCalendars();
        const shardPayloads = seedShardedRecipientProfiles(shardCount);
        const shardPayloadSet = new Set(shardPayloads);

        const batchRows = [];
        for (let i = 1; i <= 50; i++) {
          batchRows.push({
            recipientName: `Friend ${i}`,
            occasion: 'birthday',
            month: ((i - 1) % 12) + 1,
            day: ((i - 1) % 27) + 1,
            repeatYearly: true,
          });
        }

        const previewToken = `tok_perf_${shardCount}`;
        MockCacheService.getUserCache().put(
          'autogifter_bulk_import_preview_' + previewToken,
          JSON.stringify({
            targetCalendarId: 'primary',
            targetCalendarSummary: 'Primary Calendar',
            format: 'csv',
            rawText: '',
            batchRows,
            duplicateCount: 0,
            invalidCount: 0,
          }),
          21600
        );

        const userProps = (global as any).PropertiesService.getUserProperties();
        const getPropertiesSpy = jest.spyOn(userProps, 'getProperties');
        const getPropertySpy = jest.spyOn(userProps, 'getProperty');

        let shardJsonParseCalls = 0;
        const originalJsonParse = JSON.parse;
        jest.spyOn(JSON, 'parse').mockImplementation((text: string, reviver?: any) => {
          if (shardPayloadSet.has(text)) {
            shardJsonParseCalls += 1;
          }
          return originalJsonParse.call(JSON, text, reviver);
        });

        const getPropsCountDuringLoop: number[] = [];
        const originalInsert = MockCalendarAdvancedService.Events.insert.bind(
          MockCalendarAdvancedService.Events
        );
        const insertSpy = jest
          .spyOn(MockCalendarAdvancedService.Events, 'insert')
          .mockImplementation((resource: any, calId: string) => {
            getPropsCountDuringLoop.push(getPropertiesSpy.mock.calls.length);
            return originalInsert(resource, calId);
          });

        const confirmResp = AddOn.onConfirmBulkImport({
          parameters: {
            previewToken,
            targetCalendarId: 'primary',
          },
        });

        expect(insertSpy).toHaveBeenCalledTimes(50);
        expect(confirmResp.notification.text).toContain(
          'Imported 50 celebrations into Primary Calendar'
        );

        // Zero per-row PropertiesService RPCs: strictly 1 getProperties() across all 50 rows
        expect(getPropsCountDuringLoop).toHaveLength(50);
        expect(Math.max(...getPropsCountDuringLoop)).toBe(1);
        expect(getPropertySpy).toHaveBeenCalledTimes(0);
        // At most 2 getProperties() calls total (1 for onConfirmBulkImport + 1 for trailing onCalendarHomepage refresh)
        expect(getPropertiesSpy.mock.calls.length).toBeLessThanOrEqual(2);
        // Strictly 1 JSON.parse() per profile shard
        expect(shardJsonParseCalls).toBe(shardCount);

        // Verify deliveryZip values resolved from shard 0 and higher shards are preserved in event descriptions
        if (shardCount >= 1) {
          expect(insertSpy.mock.calls[0][0].description).toContain('10001');
        }
        if (shardCount >= 3) {
          expect(insertSpy.mock.calls[24][0].description).toContain('10025');
        }
        if (shardCount >= 5) {
          expect(insertSpy.mock.calls[44][0].description).toContain('10045');
        }
      }
    );

    it('onQuickAddCelebration attaches preloaded userPropsMap with 0 getProperty() calls while preserving resolved deliveryZip', () => {
      seedMixedCalendars();
      seedShardedRecipientProfiles(3);

      const userProps = (global as any).PropertiesService.getUserProperties();
      const getPropertiesSpy = jest.spyOn(userProps, 'getProperties');
      const getPropertySpy = jest.spyOn(userProps, 'getProperty');

      let getPropsCountAtInsert = 0;
      const originalInsert = MockCalendarAdvancedService.Events.insert.bind(
        MockCalendarAdvancedService.Events
      );
      const insertSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'insert')
        .mockImplementation((resource: any, calId: string) => {
          getPropsCountAtInsert = getPropertiesSpy.mock.calls.length;
          return originalInsert(resource, calId);
        });

      const resp = AddOn.onQuickAddCelebration({
        formInputs: {
          quickAddName: ['Friend 25'],
          quickAddOccasion: ['birthday'],
          quickAddMonth: ['8'],
          quickAddDay: ['14'],
          quickAddRepeatYearly: ['true'],
        },
      });

      expect(insertSpy).toHaveBeenCalledTimes(1);
      expect(resp.notification.text).toContain("Friend 25's Birthday");
      expect(getPropsCountAtInsert).toBe(1);
      expect(getPropertySpy).toHaveBeenCalledTimes(0);
      expect(insertSpy.mock.calls[0][0].description).toContain('10025');
    });

    it('preserves explicit data.deliveryZip precedence, keeps reminder preferences free of userPropsMap, and handles null readUserPropertiesBulk() gracefully', () => {
      seedMixedCalendars();
      seedShardedRecipientProfiles(2);

      const userProps = (global as any).PropertiesService.getUserProperties();
      const propsMap = userProps.getProperties();

      // parseUserReminderPreferencesFromMap (via getUserReminderPreferences(propsMap)) must only return its 4 fields
      const parsedPrefs = AddOn.getUserReminderPreferences(propsMap);
      expect(Object.keys(parsedPrefs).sort()).toEqual([
        'alertHour',
        'reminderChannel',
        'reminders',
        'remindersMuted',
      ]);
      expect((parsedPrefs as any).userPropsMap).toBeUndefined();
      expect((parsedPrefs as any).profilesMap).toBeUndefined();

      // Explicit data.deliveryZip takes precedence over preloaded profilesMap / userPropsMap
      const profilesMap = AddOn.getGasRecipientProfilesMap(propsMap);
      const builtWithExplicitZip = AddOn.buildQuickAddEventResource(
        {
          recipientName: 'Friend 1',
          occasion: 'birthday',
          month: 5,
          day: 14,
          deliveryZip: '94107',
          repeatYearly: true,
        },
        AutoGifterCore,
        [7, 3],
        Object.assign({}, parsedPrefs, { userPropsMap: propsMap, profilesMap }),
        '',
        new Date(2027, 0, 1)
      );
      expect(builtWithExplicitZip.ok).toBe(true);
      expect(builtWithExplicitZip.resource.description).toContain('94107');
      expect(builtWithExplicitZip.resource.description).not.toContain('10001');

      // When readUserPropertiesBulk() fails and returns null, onQuickAddCelebration still succeeds gracefully
      jest.spyOn(userProps, 'getProperties').mockImplementation(() => {
        throw new Error('PropertiesService temporarily unavailable');
      });
      const insertSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'insert');
      const fallbackResp = AddOn.onQuickAddCelebration({
        formInputs: {
          quickAddName: ['Friend 1'],
          quickAddOccasion: ['birthday'],
          quickAddMonth: ['6'],
          quickAddDay: ['10'],
          quickAddRepeatYearly: ['true'],
        },
      });
      expect(insertSpy).toHaveBeenCalledTimes(1);
      expect(fallbackResp.notification.text).toContain("Friend 1's Birthday");
    });
  });
});
