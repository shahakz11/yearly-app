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

    it('previews CSV rows with duplicate and invalid detection, then imports selected rows into chosen writable calendar', () => {
      seedMixedCalendars();

      // Seed an existing birthday in Family Shared to verify deduplication
      const nextYear = new Date().getFullYear() + 1;
      MockCalendarAdvancedService.addEvent('family-shared@group.calendar.google.com', {
        id: 'existing_sarah',
        summary: "Sarah Chen's Birthday 🎂",
        start: { date: `${nextYear}-05-14` },
        end: { date: `${nextYear}-05-15` },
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
});
