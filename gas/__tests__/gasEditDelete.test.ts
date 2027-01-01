import {
  setupGasGlobals,
  resetGasGlobals,
  MockCalendarAdvancedService,
  MockPropertiesService,
  MockCacheService,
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

  function findButtonAction(cardOrResp: any, buttonText: string): any {
    const stack: any[] = [cardOrResp];
    while (stack.length > 0) {
      const node = stack.pop();
      if (!node || typeof node !== 'object') continue;
      if (node.text === buttonText && node.onClickAction) {
        return node.onClickAction;
      }
      if (Array.isArray(node)) {
        for (const item of node) stack.push(item);
      } else {
        for (const key of Object.keys(node)) {
          stack.push(node[key]);
        }
      }
    }
    return null;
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

  it('onOpenEditCelebration passes baseline field values, routes Cancel to onPopCard, and rejects read-only events', () => {
    seedPrimaryEvent({ description: 'Loves dark chocolate' });
    const editResp = AddOn.onOpenEditCelebration({
      parameters: {
        calendarId: 'primary',
        eventId: 'gas-evt-1',
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        eventDate: '2026-05-14',
        isReadOnly: 'false',
      },
    });
    const json = JSON.stringify(editResp);
    expect(json).toContain('Edit Celebration');
    expect(json).toContain('onSaveEditCelebration');
    expect(editResp.navigation.pushCard).toBeTruthy();

    const saveAction = findButtonAction(editResp, 'Save Changes');
    expect(saveAction).toBeTruthy();
    expect(saveAction.functionName).toBe('onSaveEditCelebration');
    expect(saveAction.parameters).toMatchObject({
      calendarId: 'primary',
      eventId: 'gas-evt-1',
      initialRecipientName: 'Sarah',
      initialOccasion: 'birthday',
      initialMonth: '5',
      initialDay: '14',
      initialRepeatYearly: 'true',
      originalNotes: 'Loves dark chocolate',
    });

    const cancelAction = findButtonAction(editResp, 'Cancel');
    expect(cancelAction).toBeTruthy();
    expect(cancelAction.functionName).toBe('onPopCard');

    const popResp = AddOn.onPopCard();
    expect(popResp.navigation).toMatchObject({
      popCard: true,
      updateCard: null,
      pushCard: null,
      popToRoot: false,
    });

    const roResp = AddOn.onOpenEditCelebration({
      parameters: {
        calendarId: 'addressbook#contacts@group.v.calendar.google.com',
        eventId: 'ro-evt-1',
        isReadOnly: 'true',
      },
    });
    expect(JSON.stringify(roResp)).toContain('This calendar event is read-only');
  });

  it('onSaveEditCelebration patches master event ID preserving original start year, preserves Yearly gift link blocks when notes unchanged, pops+updates card, and validates inputs', () => {
    seedPrimaryEvent({
      id: 'master-evt-99',
      start: { date: '1996-05-14' },
      end: { date: '1996-05-15' },
      recurrence: ['RRULE:FREQ=YEARLY;BYMONTH=5;BYMONTHDAY=14'],
    });
    seedPrimaryEvent({
      id: 'master-evt-99_20260514',
      recurringEventId: 'master-evt-99',
      start: { date: '2026-05-14' },
      end: { date: '2026-05-15' },
    });

    const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');

    const resp = AddOn.onSaveEditCelebration({
      parameters: {
        calendarId: 'primary',
        eventId: 'master-evt-99_20260514',
        masterEventId: 'master-evt-99',
        initialRecipientName: 'Sarah',
        initialOccasion: 'birthday',
        initialMonth: '5',
        initialDay: '14',
        initialRepeatYearly: 'true',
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
    expect(patchBody.start).toEqual({ date: '1996-05-20' });
    expect(patchBody.end).toEqual({ date: '1996-05-21' });
    expect(patchBody.start?.dateTime).toBeUndefined();
    expect(patchBody.end?.dateTime).toBeUndefined();
    // repeatYearly stayed true -> custom RRULE preserved by omitting recurrence
    expect(patchBody.recurrence).toBeUndefined();
    // Notes unchanged -> description omitted so existing notes + Yearly gift links remain intact
    expect(patchBody.description).toBeUndefined();
    expect(JSON.stringify(resp)).toContain('Updated');
    expect(resp.navigation.popCard).toBe(true);
    expect(resp.navigation.updateCard).toBeTruthy();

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

  it('editing only Personal Notes on a timed milestone event patches ONLY description and leaves summary, start, end, and recurrence untouched', () => {
    seedPrimaryEvent({
      id: 'timed-milestone-master',
      summary: "Sarah's 30th Birthday Dinner",
      description: 'Prefers sushi',
      start: {
        dateTime: '1996-05-14T19:00:00-04:00',
        timeZone: 'America/New_York',
      },
      end: {
        dateTime: '1996-05-14T21:30:00-04:00',
        timeZone: 'America/New_York',
      },
      recurrence: ['RRULE:FREQ=YEARLY;BYMONTH=5;BYMONTHDAY=14'],
    });
    seedPrimaryEvent({
      id: 'timed-milestone-master_20260514',
      recurringEventId: 'timed-milestone-master',
      summary: "Sarah's 30th Birthday Dinner",
      description: 'Prefers sushi',
      start: {
        dateTime: '2026-05-14T19:00:00-04:00',
        timeZone: 'America/New_York',
      },
      end: {
        dateTime: '2026-05-14T21:30:00-04:00',
        timeZone: 'America/New_York',
      },
    });

    const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');

    const resp = AddOn.onSaveEditCelebration({
      parameters: {
        calendarId: 'primary',
        eventId: 'timed-milestone-master_20260514',
        initialRecipientName: 'Sarah',
        initialOccasion: 'birthday',
        initialMonth: '5',
        initialDay: '14',
        initialRepeatYearly: 'true',
        originalNotes: 'Prefers sushi',
      },
      formInput: {
        editRecipientName: 'Sarah',
        editOccasion: 'birthday',
        editMonth: '5',
        editDay: '14',
        editRepeatYearly: 'true',
        editNotes: 'Prefers omakase and dark chocolate',
      },
    });

    expect(patchSpy).toHaveBeenCalledTimes(1);
    const [patchBody, patchCalId, patchEvtId] = patchSpy.mock.calls[0];
    expect(patchCalId).toBe('primary');
    expect(patchEvtId).toBe('timed-milestone-master');
    expect(patchBody).toEqual({
      description: 'Prefers omakase and dark chocolate',
    });
    expect(patchBody.summary).toBeUndefined();
    expect(patchBody.start).toBeUndefined();
    expect(patchBody.end).toBeUndefined();
    expect(patchBody.recurrence).toBeUndefined();
    expect(resp.navigation.popCard).toBe(true);
    expect(resp.navigation.updateCard).toBeTruthy();
  });

  it('changing Month and Day on a timed event preserves original start year, time of day, duration, and timezone without date property', () => {
    seedPrimaryEvent({
      id: 'timed-dinner-master',
      summary: "Sarah's 30th Birthday Dinner",
      description: '',
      start: {
        dateTime: '1996-05-14T23:00:00-04:00',
        timeZone: 'America/New_York',
      },
      end: {
        dateTime: '1996-05-15T01:30:00-04:00',
        timeZone: 'America/New_York',
      },
      recurrence: ['RRULE:FREQ=YEARLY'],
    });

    const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');

    AddOn.onSaveEditCelebration({
      parameters: {
        calendarId: 'primary',
        eventId: 'timed-dinner-master',
        initialRecipientName: 'Sarah',
        initialOccasion: 'birthday',
        initialMonth: '5',
        initialDay: '14',
        initialRepeatYearly: 'true',
        originalNotes: '',
      },
      formInput: {
        editRecipientName: 'Sarah',
        editOccasion: 'birthday',
        editMonth: '5',
        editDay: '31',
        editRepeatYearly: 'true',
        editNotes: '',
      },
    });

    expect(patchSpy).toHaveBeenCalledTimes(1);
    const [patchBody] = patchSpy.mock.calls[0];
    expect(patchBody.summary).toBeUndefined();
    expect(patchBody.recurrence).toBeUndefined();
    expect(patchBody.start).toEqual({
      dateTime: '1996-05-31T23:00:00-04:00',
      timeZone: 'America/New_York',
    });
    expect(patchBody.end).toEqual({
      dateTime: '1996-06-01T01:30:00-04:00',
      timeZone: 'America/New_York',
    });
    expect('date' in patchBody.start!).toBe(false);
    expect('date' in patchBody.end!).toBe(false);
  });

  it('changing Month and Day on a multi-day all-day event preserves span and toggling repeatYearly patches recurrence', () => {
    seedPrimaryEvent({
      id: 'multiday-master',
      summary: "Alex's Anniversary Weekend",
      description: '',
      start: { date: '2015-08-10' },
      end: { date: '2015-08-13' },
      recurrence: ['RRULE:FREQ=YEARLY'],
    });

    const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');

    AddOn.onSaveEditCelebration({
      parameters: {
        calendarId: 'primary',
        eventId: 'multiday-master',
        initialRecipientName: 'Alex',
        initialOccasion: 'anniversary',
        initialMonth: '8',
        initialDay: '10',
        initialRepeatYearly: 'true',
        originalNotes: '',
      },
      formInput: {
        editRecipientName: 'Alex',
        editOccasion: 'anniversary',
        editMonth: '9',
        editDay: '29',
        editRepeatYearly: '',
        editNotes: '',
      },
    });

    expect(patchSpy).toHaveBeenCalledTimes(1);
    const [patchBody] = patchSpy.mock.calls[0];
    expect(patchBody.start).toEqual({ date: '2015-09-29' });
    expect(patchBody.end).toEqual({ date: '2015-10-02' });
    expect(patchBody.recurrence).toEqual([]);
    expect('dateTime' in patchBody.start!).toBe(false);
    expect('dateTime' in patchBody.end!).toBe(false);
  });

  it('onDeleteCelebration requires two-step confirmation with pop Cancel, snapshots master event in UserCache, pops to root on delete, and restores master series on Undo', () => {
    seedPrimaryEvent({
      id: 'series-master-5',
      summary: "Sarah's 30th Birthday Dinner",
      description: 'Original master notes',
      start: { date: '1996-05-14' },
      end: { date: '1996-05-15' },
      recurrence: ['RRULE:FREQ=YEARLY;BYMONTH=5;BYMONTHDAY=14'],
      location: 'Downtown Bistro',
      timeZone: 'America/New_York',
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 1440 }] },
    });
    seedPrimaryEvent({
      id: 'series-master-5_20260514',
      recurringEventId: 'series-master-5',
      summary: "Sarah's 30th Birthday Dinner",
      start: { date: '2026-05-14' },
      end: { date: '2026-05-15' },
      recurrence: undefined,
    });

    const removeSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'remove');
    const insertSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'insert');
    const cachePutSpy = jest.spyOn(MockCacheService.getUserCache(), 'put');

    // Step 1: confirmation prompt with pop-only Cancel
    const step1 = AddOn.onDeleteCelebration({
      parameters: {
        calendarId: 'primary',
        eventId: 'series-master-5_20260514',
        eventTitle: "Sarah's 30th Birthday Dinner",
        confirmed: 'false',
        isReadOnly: 'false',
      },
    });
    const step1Json = JSON.stringify(step1);
    expect(removeSpy).not.toHaveBeenCalled();
    expect(step1Json).toContain('Confirm Delete');
    expect(step1Json).toContain('recurring yearly series');
    expect(step1.navigation.pushCard).toBeTruthy();

    const cancelDeleteAction = findButtonAction(step1, 'Cancel');
    expect(cancelDeleteAction).toBeTruthy();
    expect(cancelDeleteAction.functionName).toBe('onPopCard');

    // Step 2: confirmed delete
    const step2 = AddOn.onDeleteCelebration({
      parameters: {
        calendarId: 'primary',
        eventId: 'series-master-5_20260514',
        eventTitle: "Sarah's 30th Birthday Dinner",
        confirmed: 'true',
        isReadOnly: 'false',
      },
    });
    expect(removeSpy).toHaveBeenCalledWith('primary', 'series-master-5');
    expect(cachePutSpy).toHaveBeenCalledWith(
      'AUTOGIFTER_DELETE_UNDO_SNAPSHOT',
      expect.any(String),
      600
    );
    const step2Json = JSON.stringify(step2);
    expect(step2Json).toContain('onUndoDeleteCelebration');
    expect(step2.navigation.popToRoot).toBe(true);
    expect(step2.navigation.updateCard).toBeTruthy();

    // Undo snapshot stored in UserCache
    expect(MockCacheService.getUserCache().get('AUTOGIFTER_DELETE_UNDO_SNAPSHOT')).not.toBeNull();

    // Undo restores master series metadata via Calendar.Events.insert
    const undoResp = AddOn.onUndoDeleteCelebration({ parameters: {} });
    expect(insertSpy).toHaveBeenCalledTimes(1);
    const [restoredResource, restoredCalId] = insertSpy.mock.calls[0];
    expect(restoredCalId).toBe('primary');
    expect(restoredResource).toMatchObject({
      summary: "Sarah's 30th Birthday Dinner",
      description: 'Original master notes',
      start: { date: '1996-05-14' },
      end: { date: '1996-05-15' },
      recurrence: ['RRULE:FREQ=YEARLY;BYMONTH=5;BYMONTHDAY=14'],
      location: 'Downtown Bistro',
      timeZone: 'America/New_York',
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 1440 }] },
    });
    expect(JSON.stringify(undoResp)).toContain('Restored');
    expect(MockCacheService.getUserCache().get('AUTOGIFTER_DELETE_UNDO_SNAPSHOT')).toBeNull();
  });

  it('falls back to UserProperties when UserCache throws on snapshot write', () => {
    seedPrimaryEvent({ id: 'fallback-evt-1' });
    jest.spyOn(MockCacheService.getUserCache(), 'put').mockImplementation(() => {
      throw new Error('Cache unavailable');
    });
    const removeSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'remove');
    const insertSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'insert');

    const delResp = AddOn.onDeleteCelebration({
      parameters: {
        calendarId: 'primary',
        eventId: 'fallback-evt-1',
        confirmed: 'true',
      },
    });
    expect(removeSpy).toHaveBeenCalledWith('primary', 'fallback-evt-1');
    expect(JSON.stringify(delResp)).toContain('onUndoDeleteCelebration');
    expect(
      MockPropertiesService.getUserProperties().getProperty('AUTOGIFTER_DELETE_UNDO_SNAPSHOT')
    ).not.toBeNull();

    const undoResp = AddOn.onUndoDeleteCelebration({ parameters: {} });
    expect(insertSpy).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(undoResp)).toContain('Restored');
    expect(
      MockPropertiesService.getUserProperties().getProperty('AUTOGIFTER_DELETE_UNDO_SNAPSHOT')
    ).toBeNull();
  });

  it('aborts deletion and renders warning card when both CacheService and PropertiesService fail, then allows explicit permanent deletion without Undo', () => {
    seedPrimaryEvent({ id: 'fail-closed-evt-1' });
    jest.spyOn(MockCacheService.getUserCache(), 'put').mockImplementation(() => {
      throw new Error('Cache quota exceeded');
    });
    jest.spyOn(MockPropertiesService.getUserProperties(), 'setProperty').mockImplementation(() => {
      throw new Error('Property quota exceeded');
    });
    const removeSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'remove');

    // Attempt normal confirmed delete -> blocked, warning card rendered
    const warningResp = AddOn.onDeleteCelebration({
      parameters: {
        calendarId: 'primary',
        eventId: 'fail-closed-evt-1',
        confirmed: 'true',
      },
    });
    expect(removeSpy).not.toHaveBeenCalled();
    const warningJson = JSON.stringify(warningResp);
    expect(warningJson).toContain('Undo Unavailable');
    expect(warningJson).toContain('Delete Permanently Without Undo');
    expect(warningResp.navigation.updateCard).toBeTruthy();

    const permDeleteAction = findButtonAction(warningResp, 'Delete Permanently Without Undo');
    expect(permDeleteAction).toBeTruthy();
    expect(permDeleteAction.functionName).toBe('onDeleteCelebration');
    expect(permDeleteAction.parameters.allowWithoutUndo).toBe('true');
    expect(permDeleteAction.parameters.confirmed).toBe('true');

    const warningCancelAction = findButtonAction(warningResp, 'Cancel');
    expect(warningCancelAction).toBeTruthy();
    expect(warningCancelAction.functionName).toBe('onPopCard');

    // Confirm explicit permanent deletion without undo
    const permResp = AddOn.onDeleteCelebration({
      parameters: permDeleteAction.parameters,
    });
    expect(removeSpy).toHaveBeenCalledWith('primary', 'fail-closed-evt-1');
    const permJson = JSON.stringify(permResp);
    expect(permJson).not.toContain('Undo Delete');
    expect(permJson).not.toContain('onUndoDeleteCelebration');
    expect(permResp.notification.text).toContain('Permanently deleted');
    expect(permResp.notification.text.toLowerCase()).not.toContain('undo');
    expect(permResp.navigation.popToRoot).toBe(true);
    expect(permResp.navigation.updateCard).toBeTruthy();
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

  it('fetchGasMasterEvent passes { fields: EVENT_GET_FIELDS } to Calendar.Events.get directly and during edit/delete flows', () => {
    seedPrimaryEvent({
      id: 'master-mask-1',
      summary: "Clara's Birthday",
      description: 'Prefers peonies',
      location: 'Austin, TX',
    });
    seedPrimaryEvent({
      id: 'master-mask-1_20260514',
      recurringEventId: 'master-mask-1',
      summary: "Clara's Birthday",
      description: 'Prefers peonies',
    });

    const eventsGetSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'get');
    const fetched = AddOn.fetchGasMasterEvent('primary', 'master-mask-1', null);
    expect(fetched).not.toBeNull();
    expect(fetched.id).toBe('master-mask-1');
    expect(eventsGetSpy).toHaveBeenCalledWith('primary', 'master-mask-1', {
      fields: AddOn.EVENT_GET_FIELDS,
    });

    eventsGetSpy.mockClear();
    const saveResp = AddOn.onSaveEditCelebration({
      parameters: {
        calendarId: 'primary',
        eventId: 'master-mask-1_20260514',
        masterEventId: 'master-mask-1',
        initialRecipientName: 'Clara',
        initialOccasion: 'birthday',
        initialMonth: '5',
        initialDay: '14',
        initialRepeatYearly: 'true',
      },
      commonEventObject: {
        formInputs: {
          editRecipientName: { stringInputs: { value: ['Clara'] } },
          editOccasion: { stringInputs: { value: ['birthday'] } },
          editMonth: { stringInputs: { value: ['5'] } },
          editDay: { stringInputs: { value: ['14'] } },
          editRepeatYearly: { stringInputs: { value: ['true'] } },
          editNotes: { stringInputs: { value: ['Prefers peonies and tea'] } },
        },
      },
    });
    expect(saveResp.type).toBe('ActionResponse');
    expect(eventsGetSpy).toHaveBeenCalledWith('primary', 'master-mask-1', {
      fields: AddOn.EVENT_GET_FIELDS,
    });
  });
});

export {};
