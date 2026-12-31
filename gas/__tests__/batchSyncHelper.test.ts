export {};

const BatchSyncHelper = require('../BatchSyncHelper.js');

describe('GAS BatchSyncHelper (gas/BatchSyncHelper.js)', () => {
  afterEach(() => {
    delete (global as any).Calendar;
  });

  describe('isDescriptionEnriched & isReadOnlyCalendar', () => {
    it('distinguishes current enriched descriptions from legacy or plain notes', () => {
      expect(BatchSyncHelper.isDescriptionEnriched('')).toBe(false);
      expect(BatchSyncHelper.isDescriptionEnriched(null)).toBe(false);
      expect(
        BatchSyncHelper.isDescriptionEnriched(
          '<a href="https://www.floristone.com/cart.cfm?dcode=B07">Order</a>'
        )
      ).toBe(true);
      expect(
        BatchSyncHelper.isDescriptionEnriched(
          '🔔 Reminder <a href="https://www.floristone.com/cart.cfm?dcode=B07">Order</a>'
        )
      ).toBe(false);
      expect(
        BatchSyncHelper.isDescriptionEnriched(
          '<a href="https://www.floristone.com/cart.cfm">Order</a> http://www.floristone.com/index.cfm'
        )
      ).toBe(false);
    });

    it('identifies read-only calendars by accessRole and calendarId patterns', () => {
      expect(BatchSyncHelper.isReadOnlyCalendar({ accessRole: 'reader', id: 'cal1' })).toBe(true);
      expect(BatchSyncHelper.isReadOnlyCalendar({ accessRole: 'freeBusyReader' }, 'cal1')).toBe(
        true
      );
      expect(BatchSyncHelper.isReadOnlyCalendar({ accessRole: 'owner', id: 'primary' })).toBe(
        false
      );
      expect(BatchSyncHelper.isReadOnlyCalendar({ accessRole: 'writer' }, 'work@example.com')).toBe(
        false
      );
      expect(
        BatchSyncHelper.isReadOnlyCalendar(null, 'addressbook#contacts@group.v.calendar.google.com')
      ).toBe(true);
      expect(BatchSyncHelper.isReadOnlyCalendar(null, 'en.usa#holiday@example.com')).toBe(true);
      expect(BatchSyncHelper.isReadOnlyCalendar(null, '')).toBe(false);
    });
  });

  describe('formatYmdKey, formatEventDateKey & date index helpers', () => {
    it('formats YYYY-MM-DD keys for all-day, timed, and invalid events', () => {
      expect(BatchSyncHelper.formatYmdKey(2026, 0, 5)).toBe('2026-01-05');
      expect(BatchSyncHelper.formatYmdKey(2026, 10, 25)).toBe('2026-11-25');
      expect(BatchSyncHelper.formatEventDateKey(null)).toBe('');
      expect(BatchSyncHelper.formatEventDateKey({})).toBe('');
      expect(BatchSyncHelper.formatEventDateKey({ start: { date: '2026-10-12' } })).toBe(
        '2026-10-12'
      );
      expect(
        BatchSyncHelper.formatEventDateKey({ start: { dateTime: '2026-10-12T15:30:00Z' } })
      ).toMatch(/^2026-10-1[23]$/);
      expect(BatchSyncHelper.formatEventDateKey({ start: { dateTime: 'not-a-date' } })).toBe('');
      expect(BatchSyncHelper.formatEventDateKey({ start: {} })).toBe('');
    });

    it('builds and deduplicates the primary events date index', () => {
      expect(BatchSyncHelper.buildPrimaryEventsDateIndex(null)).toEqual({});

      const evtA = { id: 'evt-1', summary: "Sarah's Birthday", start: { date: '2026-10-12' } };
      const evtDup = { id: 'evt-1', summary: "Sarah's Birthday", start: { date: '2026-10-12' } };
      const evtNoId = { summary: 'No ID event', start: { date: '2026-10-12' } };
      const index = BatchSyncHelper.buildPrimaryEventsDateIndex([evtA, evtDup, evtNoId]);

      expect(index['2026-10-12']).toHaveLength(2);
      expect(BatchSyncHelper.addEventToDateIndex(null, evtA)).toBeNull();
      expect(BatchSyncHelper.addEventToDateIndex(index, null)).toBe(index);
      expect(BatchSyncHelper.addEventToDateIndex(index, { id: 'no-date' })).toBe(index);

      BatchSyncHelper.addEventToDateIndex(index, { id: 'evt-override' }, '2026-11-01T00:00:00Z');
      expect(index['2026-11-01']).toHaveLength(1);
    });
  });

  describe('findCompanionEventInList & findCompanionEventInIndex', () => {
    it('matches companion events by recipientName, clean title, or FloristOne description', () => {
      expect(BatchSyncHelper.findCompanionEventInList([], {}, {})).toBeNull();
      expect(BatchSyncHelper.findCompanionEventInIndex(null, {}, {})).toBeNull();

      const source = {
        id: 'src-1',
        summary: "🎂 Sarah's Birthday",
        start: { date: '2026-10-12' },
      };
      const companionByDesc = {
        id: 'comp-1',
        summary: 'Yearly Gift Reminder',
        description: 'FloristOne bouquet for Sarah',
        start: { date: '2026-10-12' },
      };
      const sameId = { id: 'src-1', summary: "Sarah's Birthday" };

      expect(
        BatchSyncHelper.findCompanionEventInList([null, sameId, companionByDesc], source, {
          recipientName: 'Sarah',
        })
      ).toBe(companionByDesc);

      const index = BatchSyncHelper.buildPrimaryEventsDateIndex([companionByDesc]);
      expect(
        BatchSyncHelper.findCompanionEventInIndex(index, source, { recipientName: 'Sarah' })
      ).toBe(companionByDesc);
      expect(
        BatchSyncHelper.findCompanionEventInIndex(
          index,
          { id: 'src-2', summary: 'Other' },
          { recipientName: 'Unknown' },
          '2026-10-12'
        )
      ).toBeNull();
      expect(
        BatchSyncHelper.findCompanionEventInIndex(index, { id: 'src-3' }, {}, '2099-01-01')
      ).toBeNull();
    });
  });

  describe('remindersAlreadyMatch & reconcileEventReminders', () => {
    it('evaluates muted, empty, default, >=5 overrides, channel modes, and fallback calcFn', () => {
      // Muted
      expect(
        BatchSyncHelper.remindersAlreadyMatch(
          { reminders: { useDefault: false, overrides: [] } },
          [7, 3],
          null,
          { remindersMuted: true }
        )
      ).toBe(true);
      expect(
        BatchSyncHelper.remindersAlreadyMatch(
          { reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 100 }] } },
          [7, 3],
          null,
          { remindersMuted: true }
        )
      ).toBe(false);

      // Empty reminders list
      expect(BatchSyncHelper.remindersAlreadyMatch({}, [], null)).toBe(true);

      // Missing/default reminders
      expect(BatchSyncHelper.remindersAlreadyMatch({}, [7], null)).toBe(false);
      expect(
        BatchSyncHelper.remindersAlreadyMatch({ reminders: { useDefault: true } }, [7], null)
      ).toBe(false);

      // >= 5 existing overrides
      expect(
        BatchSyncHelper.remindersAlreadyMatch(
          {
            reminders: {
              useDefault: false,
              overrides: [
                { method: 'popup', minutes: 10 },
                { method: 'popup', minutes: 20 },
                { method: 'popup', minutes: 30 },
                { method: 'popup', minutes: 40 },
                { method: 'popup', minutes: 50 },
              ],
            },
          },
          [7, 3],
          null
        )
      ).toBe(true);

      // Default calcFn + both channels + invalid day entry skipped
      const sevenDayMins = (7 * 24 - 11) * 60;
      expect(
        BatchSyncHelper.remindersAlreadyMatch(
          {
            reminders: {
              useDefault: false,
              overrides: [
                null,
                { method: 'popup', minutes: sevenDayMins },
                { method: 'email', minutes: sevenDayMins },
              ],
            },
          },
          [7, -1, NaN],
          null,
          { reminderChannel: 'both' }
        )
      ).toBe(true);

      // Email channel mismatch
      expect(
        BatchSyncHelper.remindersAlreadyMatch(
          {
            reminders: {
              useDefault: false,
              overrides: [{ method: 'popup', minutes: sevenDayMins }],
            },
          },
          [7],
          null,
          { reminderChannel: 'email' }
        )
      ).toBe(false);
    });

    it('reconciles reminders via Calendar.Events.patch only when needed', () => {
      const patchMock = jest.fn();

      // Missing event or Calendar global
      expect(BatchSyncHelper.reconcileEventReminders(null, [7], 'primary')).toBe(false);
      expect(BatchSyncHelper.reconcileEventReminders({ id: 'e1' }, [7], 'primary')).toBe(false);

      (global as any).Calendar = { Events: { patch: patchMock } };

      // Empty reminders and not muted
      expect(BatchSyncHelper.reconcileEventReminders({ id: 'e1' }, [], 'primary')).toBe(false);

      // Already matching
      const matchedEvent = {
        id: 'e2',
        reminders: { useDefault: false, overrides: [] },
      };
      expect(
        BatchSyncHelper.reconcileEventReminders(matchedEvent, [7], 'primary', () => ({}), null, {
          remindersMuted: true,
        })
      ).toBe(false);

      // Null payload from buildPayloadFn
      const evt3 = { id: 'e3', reminders: { useDefault: true } };
      expect(BatchSyncHelper.reconcileEventReminders(evt3, [7], 'primary', () => null, null)).toBe(
        false
      );
      expect(BatchSyncHelper.reconcileEventReminders(evt3, [7], 'primary', null, null)).toBe(false);

      // Successful patch
      const payload = {
        useDefault: false,
        overrides: [{ method: 'popup', minutes: 9420 }],
      };
      const evt4: any = { id: 'e4', _calendarId: 'team@cal', reminders: { useDefault: true } };
      const patched = BatchSyncHelper.reconcileEventReminders(
        evt4,
        [7],
        '',
        () => payload,
        (_e: any, d: number) => d * 100
      );
      expect(patched).toBe(true);
      expect(patchMock).toHaveBeenCalledWith({ reminders: payload }, 'team@cal', 'e4');
      expect(evt4.reminders).toEqual(payload);
    });
  });
});
