import {
  setupGasGlobals,
  resetGasGlobals,
  MockCalendarAdvancedService,
  MockPropertiesService,
} from './mocks/GasMocks';

setupGasGlobals();

const AutoGifterCore = require('../CoreEngine');
const AddOn = require('../AddOn');

describe('GAS Add-on Inline Edit & Delete Celebrations (gas/AddOn.js)', () => {
  beforeEach(() => {
    resetGasGlobals();
    (global as any).AutoGifterCore = AutoGifterCore;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function seedPrimaryEvent(overrides: Record<string, any> = {}) {
    const evt = {
      id: 'gas-evt-1',
      summary: "Sarah's Birthday",
      description: 'Loves dark chocolate\n🌸 Yearly Gift Ideas\nhttps://yearly.click/test',
      start: { date: '2026-05-14' },
      end: { date: '2026-05-15' },
      recurrence: ['RRULE:FREQ=YEARLY'],
      ...overrides,
    };
    MockCalendarAdvancedService.addEvent('primary', evt);
    return evt;
  }

  it('resolves master event IDs and detects recurring events', () => {
    expect(AddOn.resolveGasMasterEventId({ id: 'e1_20260514', recurringEventId: 'e1' })).toBe('e1');
    expect(AddOn.resolveGasMasterEventId({ id: 'e2' })).toBe('e2');
    expect(AddOn.isGasRecurringEvent({ id: 'e1_20260514', recurringEventId: 'e1' })).toBe(true);
    expect(AddOn.isGasRecurringEvent({ id: 'e2', recurrence: ['RRULE:FREQ=YEARLY'] })).toBe(true);
    expect(AddOn.isGasRecurringEvent({ id: 'e3' })).toBe(false);
  });

  it('exposes Edit Event and Delete Event buttons on writable celebration cards and read-only links on read-only cards', () => {
    const writableCard = AddOn.buildCelebrationCard(
      {
        id: 'gas-evt-1',
        summary: "Sarah's Birthday",
        description: '',
        start: { date: '2026-05-14' },
        _calendarId: 'primary',
      },
      {
        isCelebration: true,
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
      },
      AutoGifterCore,
      'primary',
      'gas-evt-1'
    );
    const writableJson = JSON.stringify(writableCard);
    expect(writableJson).toContain('onOpenEditCelebration');
    expect(writableJson).toContain('onDeleteCelebration');
    expect(writableJson).toContain('Edit Event');
    expect(writableJson).toContain('Delete Event');

    const readOnlyCard = AddOn.buildCelebrationCard(
      {
        id: 'ro-evt-1',
        summary: "Mom's Birthday",
        description: '',
        start: { date: '2026-05-14' },
        _calendarId: 'addressbook#contacts@group.v.calendar.google.com',
        _calendar: { accessRole: 'reader' },
      },
      {
        isCelebration: true,
        recipientName: 'Mom',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
      },
      AutoGifterCore,
      'addressbook#contacts@group.v.calendar.google.com',
      'ro-evt-1'
    );
    const roJson = JSON.stringify(readOnlyCard);
    expect(roJson).not.toContain('onOpenEditCelebration');
    expect(roJson).not.toContain('onDeleteCelebration');
    expect(roJson).toContain('https://contacts.google.com/');
  });

  it('onOpenEditCelebration builds edit card for writable events and rejects read-only events', () => {
    seedPrimaryEvent();
    const editResp = AddOn.onOpenEditCelebration({
      parameters: {
        calendarId: 'primary',
        eventId: 'gas-evt-1',
        eventTitle: "Sarah's Birthday",
        isReadOnly: 'false',
      },
    });
    const json = JSON.stringify(editResp);
    expect(json).toContain('Edit Celebration');
    expect(json).toContain('onSaveEditCelebration');

    const roResp = AddOn.onOpenEditCelebration({
      parameters: {
        calendarId: 'addressbook#contacts@group.v.calendar.google.com',
        eventId: 'ro-evt-1',
        isReadOnly: 'true',
      },
    });
    expect(JSON.stringify(roResp)).toContain('This calendar event is read-only');
  });

  it('onSaveEditCelebration patches master event ID, preserves Yearly gift link blocks when notes unchanged, and validates inputs', () => {
    seedPrimaryEvent({ id: 'master-evt-99' });
    seedPrimaryEvent({
      id: 'master-evt-99_20260514',
      recurringEventId: 'master-evt-99',
    });

    const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');

    const resp = AddOn.onSaveEditCelebration({
      parameters: {
        calendarId: 'primary',
        eventId: 'master-evt-99_20260514',
        masterEventId: 'master-evt-99',
        originalNotes: 'Loves dark chocolate',
        isReadOnly: 'false',
      },
      formInput: {
        editRecipientName: 'Sarah Chen',
        editOccasion: 'birthday',
        editMonth: '5',
        editDay: '20',
        editRepeatYearly: 'true',
        editNotes: 'Loves dark chocolate',
      },
    });

    expect(patchSpy).toHaveBeenCalledTimes(1);
    const [patchBody, patchCalId, patchEvtId] = patchSpy.mock.calls[0];
    expect(patchCalId).toBe('primary');
    expect(patchEvtId).toBe('master-evt-99');
    expect(patchBody.summary).toContain("Sarah Chen's Birthday");
    expect(patchBody.start).toEqual({ date: '2027-05-20' });
    expect(patchBody.end).toEqual({ date: '2027-05-21' });
    // Notes unchanged -> description omitted so existing notes + Yearly gift links remain intact
    expect(patchBody.description).toBeUndefined();
    expect(JSON.stringify(resp)).toContain('Updated');

    // Invalid date returns notification without patching
    patchSpy.mockClear();
    const badDate = AddOn.onSaveEditCelebration({
      parameters: {
        calendarId: 'primary',
        eventId: 'master-evt-99',
        masterEventId: 'master-evt-99',
        isReadOnly: 'false',
      },
      formInput: {
        editRecipientName: 'Sarah Chen',
        editOccasion: 'birthday',
        editMonth: '2',
        editDay: '30',
      },
    });
    expect(patchSpy).not.toHaveBeenCalled();
    expect(JSON.stringify(badDate)).toContain('February');
  });

  it('onDeleteCelebration requires two-step confirmation with recurring warning, removes master event, and onUndoDeleteCelebration restores it', () => {
    seedPrimaryEvent({ id: 'series-master-5' });
    seedPrimaryEvent({
      id: 'series-master-5_20260514',
      recurringEventId: 'series-master-5',
    });

    const removeSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'remove');
    const insertSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'insert');

    // Step 1: confirmation prompt
    const step1 = AddOn.onDeleteCelebration({
      parameters: {
        calendarId: 'primary',
        eventId: 'series-master-5_20260514',
        eventTitle: "Sarah's Birthday",
        confirmed: 'false',
        isReadOnly: 'false',
      },
    });
    const step1Json = JSON.stringify(step1);
    expect(removeSpy).not.toHaveBeenCalled();
    expect(step1Json).toContain('Confirm Delete');
    expect(step1Json).toContain('recurring yearly series');

    // Step 2: confirmed delete
    const step2 = AddOn.onDeleteCelebration({
      parameters: {
        calendarId: 'primary',
        eventId: 'series-master-5_20260514',
        eventTitle: "Sarah's Birthday",
        confirmed: 'true',
        isReadOnly: 'false',
      },
    });
    expect(removeSpy).toHaveBeenCalledWith('primary', 'series-master-5');
    const step2Json = JSON.stringify(step2);
    expect(step2Json).toContain('onUndoDeleteCelebration');

    // Undo snapshot stored in UserProperties
    const allProps = MockPropertiesService.getUserProperties().getProperties();
    const undoKey = Object.keys(allProps).find(
      (k) => k.toLowerCase().includes('delete') || k.toLowerCase().includes('undo')
    );
    expect(undoKey).toBeTruthy();

    // Undo restores event via Calendar.Events.insert
    const undoResp = AddOn.onUndoDeleteCelebration({ parameters: {} });
    expect(insertSpy).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(undoResp)).toContain('Restored');
    expect(MockPropertiesService.getUserProperties().getProperty(undoKey!)).toBeNull();
  });

  it('blocks deletion of read-only events and handles missing undo snapshot gracefully', () => {
    const removeSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'remove');
    const roDel = AddOn.onDeleteCelebration({
      parameters: {
        calendarId: 'addressbook#contacts@group.v.calendar.google.com',
        eventId: 'ro-1',
        confirmed: 'true',
        isReadOnly: 'true',
      },
    });
    expect(removeSpy).not.toHaveBeenCalled();
    expect(JSON.stringify(roDel)).toContain('Read-only');

    const emptyUndo = AddOn.onUndoDeleteCelebration({ parameters: {} });
    expect(JSON.stringify(emptyUndo)).toContain('No recently deleted');
  });
});

export {};
