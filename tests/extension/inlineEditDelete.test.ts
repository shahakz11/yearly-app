import { setupMockEnvironment, MockEvent } from './helpers/domMock';

describe('Inline Edit & Delete Celebrations (storage, background, popup, content)', () => {
  // =========================================================================
  // 1. Storage layer (extension/storage.js)
  // =========================================================================
  describe('extension/storage.js — update, delete, undo & recurring resolution', () => {
    let env: ReturnType<typeof setupMockEnvironment>;
    let storage: any;
    let core: any;

    function reloadStorage() {
      jest.resetModules();
      const mod = require('../../extension/storage.js');
      (global as any).AutoGifterStorage = mod;
      return mod;
    }

    beforeEach(() => {
      env = setupMockEnvironment();
      core = require('../../extension/core/CoreEngine.js');
      (global as any).AutoGifterCore = core;
      storage = reloadStorage();
      env.chrome.identity._mockToken = 'mock-oauth-token';
    });

    afterEach(() => {
      delete (global as any).fetch;
      delete (global as any).AutoGifterStorage;
      jest.restoreAllMocks();
    });

    it('resolves master event ID for recurring instances and detects recurring celebrations', () => {
      expect(storage.resolveMasterEventId({ id: 'evt1_20260514', recurringEventId: 'evt1' })).toBe(
        'evt1'
      );
      expect(storage.resolveMasterEventId({ id: 'evt2' })).toBe('evt2');
      expect(storage.resolveMasterEventId(null)).toBe('');

      expect(
        storage.isRecurringCelebration({ id: 'evt1_20260514', recurringEventId: 'evt1' })
      ).toBe(true);
      expect(
        storage.isRecurringCelebration({ id: 'evt2', recurrence: ['RRULE:FREQ=YEARLY'] })
      ).toBe(true);
      expect(storage.isRecurringCelebration({ id: 'evt3' })).toBe(false);
    });

    it('builds PATCH payload preserving notes when notesModified is false and rebuilding enriched notes when modified', () => {
      const baseEvent = {
        id: 'evt-100',
        summary: "Sarah's Birthday",
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        dateISO: '2026-05-14',
        isEnriched: false,
      };

      const preserved = storage.buildUpdateCelebrationPayload(baseEvent, {
        recipientName: 'Sarah Chen',
        occasionType: 'birthday',
        month: 5,
        day: 15,
        repeatYearly: true,
        notesModified: false,
      });
      expect(preserved.ok).toBe(true);
      expect(preserved.payload.summary).toContain("Sarah Chen's Birthday");
      expect(preserved.payload.start).toEqual({ date: '2027-05-15' });
      expect(preserved.payload.end).toEqual({ date: '2027-05-16' });
      expect(preserved.payload.recurrence).toEqual(['RRULE:FREQ=YEARLY']);
      expect(preserved.payload.description).toBeUndefined();

      const invalidDate = storage.buildUpdateCelebrationPayload(baseEvent, {
        recipientName: 'Sarah',
        occasionType: 'birthday',
        month: 2,
        day: 31,
      });
      expect(invalidDate.ok).toBe(false);

      const emptyName = storage.buildUpdateCelebrationPayload(baseEvent, {
        recipientName: '   ',
        occasionType: 'birthday',
        month: 5,
        day: 15,
      });
      expect(emptyName.ok).toBe(false);

      const modifiedNotes = storage.buildUpdateCelebrationPayload(
        {
          ...baseEvent,
          isEnriched: true,
          description: 'Old note\n🌸 Yearly Gift Ideas\nhttps://yearly.click/test',
        },
        {
          recipientName: 'Sarah Chen',
          occasionType: 'anniversary',
          month: 6,
          day: 20,
          repeatYearly: false,
          notes: 'Loves dark chocolate',
          notesModified: true,
        }
      );
      expect(modifiedNotes.ok).toBe(true);
      expect(modifiedNotes.payload.recurrence).toEqual([]);
      expect(modifiedNotes.payload.description).toContain('Loves dark chocolate');
    });

    it('rejects direct PATCH and DELETE on read-only events without calling Google Calendar API', async () => {
      const fetchSpy = jest.fn();
      (global as any).fetch = fetchSpy;

      const roEvent = {
        id: 'ro-1',
        calendarId: 'addressbook#contacts@group.v.calendar.google.com',
        isReadOnly: true,
        recipientName: 'Mom',
        summary: "Mom's Birthday",
        dateISO: '2026-05-14',
      };

      const upd = await storage.updateCelebrationEvent(roEvent, {
        recipientName: 'Mom',
        occasionType: 'birthday',
        month: 5,
        day: 15,
      });
      expect(upd.ok).toBe(false);
      expect(upd.error).toContain('read-only');

      const del = await storage.deleteCelebrationEvent(roEvent);
      expect(del.ok).toBe(false);
      expect(del.error).toContain('read-only');
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('updates a recurring event via master ID PATCH, updates local cache, and supports undoCelebrationEdit', async () => {
      const cached = [
        {
          id: 'master-1_20260514',
          recurringEventId: 'master-1',
          calendarId: 'primary',
          summary: "Sarah's Birthday",
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          dateISO: '2026-05-14',
          description: 'Original note',
          isReadOnly: false,
        },
      ];
      storage.saveCachedCelebrations(cached);

      const fetchMock = jest.fn().mockImplementation((url: string, opts?: any) => {
        if (opts && opts.method === 'PATCH') {
          const body = JSON.parse(opts.body);
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              id: 'master-1',
              summary: body.summary,
              start: body.start,
              end: body.end,
              recurrence: body.recurrence,
              description: body.description || 'Original note\n--- Yearly ---',
            }),
          });
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            id: 'master-1',
            summary: "Sarah's Birthday",
            start: { date: '2026-05-14' },
            end: { date: '2026-05-15' },
            description: 'Original note\n--- Yearly ---',
            recurrence: ['RRULE:FREQ=YEARLY'],
          }),
        });
      });
      (global as any).fetch = fetchMock;

      const res = await storage.updateCelebrationEvent(cached[0], {
        recipientName: 'Sarah Chen',
        occasionType: 'birthday',
        month: 5,
        day: 16,
        repeatYearly: true,
        notesModified: false,
      });

      expect(res.ok).toBe(true);
      expect(res.targetEventId).toBe('master-1');
      // Verify PATCH targeted master-1 and did NOT overwrite description
      const patchCall = fetchMock.mock.calls.find((c: any[]) => c[1]?.method === 'PATCH');
      expect(patchCall[0]).toContain('/events/master-1');
      expect(JSON.parse(patchCall[1].body).description).toBeUndefined();

      // Verify local cache updated
      const afterCache = storage.getCachedCelebrations();
      expect(afterCache[0].recipientName).toBe('Sarah Chen');
      expect(afterCache[0].date).toBe('2027-05-16');

      // Verify undo snapshot saved and undoCelebrationEdit reverts via PATCH
      const snap = await storage.getCelebrationUndoSnapshot();
      expect(snap).toBeTruthy();
      expect(snap.kind).toBe('edit');

      const undoRes = await storage.undoCelebrationEdit(snap);
      expect(undoRes.ok).toBe(true);
      const revertedCache = storage.getCachedCelebrations();
      expect(revertedCache[0].recipientName).toBe('Sarah');
    });

    it('clears recurringEventId to null when recurrence is cleared to [] and restores it on undo', async () => {
      const cached = [
        {
          id: 'master-2_20260514',
          recurringEventId: 'master-2',
          calendarId: 'primary',
          rawTitle: "Sarah's Birthday",
          summary: "Sarah's Birthday",
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          occasionCategory: 'everyday',
          date: '2026-05-14',
          dateISO: '2026-05-14',
          recurrence: ['RRULE:FREQ=YEARLY'],
          isReadOnly: false,
        },
      ];
      storage.saveCachedCelebrations(cached);

      const fetchMock = jest.fn().mockImplementation((_url: string, opts?: any) => {
        if (opts && opts.method === 'PATCH') {
          const body = JSON.parse(opts.body);
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              id: 'master-2',
              summary: body.summary,
              start: body.start,
              end: body.end,
              recurrence: body.recurrence,
              description: body.description,
            }),
          });
        }
        return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
      });
      (global as any).fetch = fetchMock;

      const res = await storage.updateCelebrationEvent(cached[0], {
        recipientName: 'Sarah',
        occasionType: 'birthday',
        month: 5,
        day: 14,
        repeatYearly: false,
        notes: 'Prefers peonies',
        notesModified: true,
      });

      expect(res.ok).toBe(true);
      expect(res.celebration.recurrence).toEqual([]);
      expect(res.celebration.recurringEventId).toBeNull();
      expect(res.celebration.description).toBe('Prefers peonies');

      const afterCache = storage.getCachedCelebrations();
      expect(afterCache[0].recurrence).toEqual([]);
      expect(afterCache[0].recurringEventId).toBeNull();
      expect(afterCache[0].description).toBe('Prefers peonies');

      const undoRes = await storage.undoCelebrationEdit(res.undoSnapshot);
      expect(undoRes.ok).toBe(true);
      const revertedCache = storage.getCachedCelebrations();
      expect(revertedCache[0].recurringEventId).toBe('master-2');
      expect(revertedCache[0].recurrence).toEqual(['RRULE:FREQ=YEARLY']);
      expect(revertedCache[0].description).toBe('');
    });

    it('deletes a recurring series via master ID DELETE, removes instances from cache, and restores via POST on undo', async () => {
      const cached = [
        {
          id: 'series-1_20260514',
          recurringEventId: 'series-1',
          calendarId: 'primary',
          summary: "Alex's Birthday",
          recipientName: 'Alex',
          celebrationType: 'birthday',
          dateISO: '2026-05-14',
          isReadOnly: false,
        },
        {
          id: 'series-1_20270514',
          recurringEventId: 'series-1',
          calendarId: 'primary',
          summary: "Alex's Birthday",
          recipientName: 'Alex',
          celebrationType: 'birthday',
          dateISO: '2027-05-14',
          isReadOnly: false,
        },
        {
          id: 'other-evt',
          calendarId: 'primary',
          summary: "Jordan's Anniversary",
          recipientName: 'Jordan',
          celebrationType: 'anniversary',
          dateISO: '2026-07-01',
          isReadOnly: false,
        },
      ];
      storage.saveCachedCelebrations(cached);

      const fetchMock = jest.fn().mockImplementation((url: string, opts?: any) => {
        if (!opts || !opts.method || opts.method === 'GET') {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              id: 'series-1',
              summary: "Alex's Birthday",
              description: 'Prefers orchids',
              start: { date: '2026-05-14' },
              end: { date: '2026-05-15' },
              recurrence: ['RRULE:FREQ=YEARLY'],
            }),
          });
        }
        if (opts.method === 'DELETE') {
          return Promise.resolve({ ok: true, status: 204, json: async () => ({}) });
        }
        if (opts.method === 'POST') {
          const body = JSON.parse(opts.body);
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              id: 'restored-series-1',
              summary: body.summary,
              description: body.description,
              start: body.start,
              end: body.end,
              recurrence: body.recurrence,
            }),
          });
        }
        return Promise.resolve({ ok: false, status: 500, json: async () => ({}) });
      });
      (global as any).fetch = fetchMock;

      const delRes = await storage.deleteCelebrationEvent(cached[0]);
      expect(delRes.ok).toBe(true);
      expect(delRes.targetEventId).toBe('series-1');
      expect(delRes.isRecurring).toBe(true);

      const deleteCall = fetchMock.mock.calls.find((c: any[]) => c[1]?.method === 'DELETE');
      expect(deleteCall[0]).toContain('/events/series-1');

      // Both recurring instances removed, unrelated event preserved
      const remaining = storage.getCachedCelebrations();
      expect(remaining.map((e: any) => e.id)).toEqual(['other-evt']);

      // Restore via undo snapshot
      const restoreRes = await storage.restoreDeletedCelebrationEvent(delRes.undoSnapshot);
      expect(restoreRes.ok).toBe(true);
      expect(restoreRes.eventId).toBe('restored-series-1');
      expect(storage.getCachedCelebrations().some((e: any) => e.id === 'restored-series-1')).toBe(
        true
      );
    });

    it('treats HTTP 404 on DELETE as an error while retaining HTTP 410 as already-gone success', async () => {
      const cached = [
        {
          id: 'evt-404-test',
          calendarId: 'primary',
          rawTitle: "Maya's Birthday",
          recipientName: 'Maya',
          celebrationType: 'birthday',
          date: '2026-05-18',
          isReadOnly: false,
        },
      ];
      storage.saveCachedCelebrations(cached);

      (global as any).fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 404,
        json: async () => ({ error: { code: 404, message: 'Not Found' } }),
      });

      const res404 = await storage.deleteCelebrationEvent(cached[0]);
      expect(res404.ok).toBe(false);
      expect(res404.error).toContain('404');
      // Cache must still retain the event after failed 404 delete
      expect(storage.getCachedCelebrations().some((e: any) => e.id === 'evt-404-test')).toBe(true);

      // HTTP 410 (Gone) is still treated as already deleted
      (global as any).fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 410,
        json: async () => ({}),
      });
      const res410 = await storage.deleteCelebrationEvent(cached[0]);
      expect(res410.ok).toBe(true);
      expect(storage.getCachedCelebrations().some((e: any) => e.id === 'evt-404-test')).toBe(false);
    });

    it('resolves celebration event metadata from cache first and falls back to Google Calendar API v3 on cache miss', async () => {
      storage.saveCachedCelebrations([
        {
          id: 'cached-evt-1',
          calendarId: 'family@group.calendar.google.com',
          isReadOnly: false,
          description: 'Loves orchids',
          recurrence: ['RRULE:FREQ=YEARLY'],
        },
      ]);

      const fetchSpy = jest.fn();
      (global as any).fetch = fetchSpy;

      // Missing ID returns error
      const missing = await storage.resolveCelebrationEvent({});
      expect(missing.ok).toBe(false);

      // Cache hit does not hit network
      const hit = await storage.resolveCelebrationEvent({
        eventId: 'cached-evt-1',
        calendarId: 'family@group.calendar.google.com',
      });
      expect(hit.ok).toBe(true);
      expect(hit.source).toBe('cache');
      expect(hit.celebration.description).toBe('Loves orchids');
      expect(fetchSpy).not.toHaveBeenCalled();

      // Cache miss fetches calendarList permissions and live event metadata
      const apiFetch = jest.fn().mockImplementation((url: string) => {
        if (url.includes('/users/me/calendarList/')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              id: 'addressbook#contacts@group.v.calendar.google.com',
              accessRole: 'reader',
            }),
          });
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            id: 'live-bday-1',
            summary: "Dad's Birthday",
            description: 'Born 1960',
            start: { date: '2026-06-10' },
            end: { date: '2026-06-11' },
            recurrence: ['RRULE:FREQ=YEARLY'],
            htmlLink: 'https://calendar.google.com/event?eid=dad',
          }),
        });
      });
      (global as any).fetch = apiFetch;

      const miss = await storage.resolveCelebrationEvent({
        eventId: 'live-bday-1',
        calendarId: 'addressbook#contacts@group.v.calendar.google.com',
      });
      expect(miss.ok).toBe(true);
      expect(miss.source).toBe('api');
      expect(miss.celebration.isReadOnly).toBe(true);
      expect(miss.celebration.calendarId).toBe('addressbook#contacts@group.v.calendar.google.com');
      expect(miss.celebration.recurrence).toEqual(['RRULE:FREQ=YEARLY']);
    });
  });

  // =========================================================================
  // 2. Background Service Worker (extension/background.js)
  // =========================================================================
  describe('extension/background.js — message handlers & badge refresh', () => {
    let env: ReturnType<typeof setupMockEnvironment>;
    let mockStorage: any;

    function loadBg(storageOverride?: any) {
      jest.resetModules();
      (global as any).AutoGifterStorage =
        storageOverride !== undefined ? storageOverride : mockStorage;
      return require('../../extension/background.js');
    }

    beforeEach(() => {
      env = setupMockEnvironment();
      mockStorage = {
        getCachedCelebrationsAsync: jest
          .fn()
          .mockResolvedValue([{ id: 'e1', recipientName: 'Sarah', daysUntil: 3 }]),
        updateCelebrationEvent: jest.fn().mockResolvedValue({ ok: true, event: { id: 'e1' } }),
        resolveCelebrationEvent: jest.fn().mockResolvedValue({
          ok: true,
          source: 'api',
          celebration: {
            id: 'e1',
            calendarId: 'family@group.calendar.google.com',
            isReadOnly: true,
          },
        }),
        deleteCelebrationEvent: jest.fn().mockResolvedValue({ ok: true, masterEventId: 'e1' }),
        restoreDeletedCelebrationEvent: jest
          .fn()
          .mockResolvedValue({ ok: true, event: { id: 'e1-restored' } }),
        undoCelebrationEdit: jest.fn().mockResolvedValue({ ok: true, event: { id: 'e1' } }),
      };
      loadBg();
    });

    afterEach(() => {
      delete (global as any).AutoGifterStorage;
      jest.restoreAllMocks();
    });

    it('proxies UPDATE_CELEBRATION_EVENT, DELETE_CELEBRATION_EVENT, RESTORE_DELETED_CELEBRATION, and UNDO_CELEBRATION_EDIT and refreshes badge', async () => {
      const sendMsg = (msg: any) =>
        new Promise<any>((resolve) => {
          env.chrome.runtime.onMessage._trigger(msg, {}, resolve);
        });

      const upd = await sendMsg({
        type: 'UPDATE_CELEBRATION_EVENT',
        eventObj: { id: 'e1' },
        updates: { recipientName: 'Sarah Chen', month: 5, day: 15 },
      });
      expect(upd.ok).toBe(true);
      expect(mockStorage.updateCelebrationEvent).toHaveBeenCalledTimes(1);

      const del = await sendMsg({
        type: 'DELETE_CELEBRATION_EVENT',
        eventObj: { id: 'e1' },
      });
      expect(del.ok).toBe(true);
      expect(mockStorage.deleteCelebrationEvent).toHaveBeenCalledTimes(1);

      const res = await sendMsg({
        type: 'RESTORE_DELETED_CELEBRATION',
        snapshot: { kind: 'delete' },
      });
      expect(res.ok).toBe(true);
      expect(mockStorage.restoreDeletedCelebrationEvent).toHaveBeenCalledTimes(1);

      const undo = await sendMsg({
        type: 'UNDO_CELEBRATION_EDIT',
        snapshot: { kind: 'edit' },
      });
      expect(undo.ok).toBe(true);
      expect(mockStorage.undoCelebrationEdit).toHaveBeenCalledTimes(1);
      expect(mockStorage.getCachedCelebrationsAsync).toHaveBeenCalled();
    });

    it('returns graceful error when storage module is unavailable', async () => {
      loadBg(null);
      const sendMsg = (msg: any) =>
        new Promise<any>((resolve) => {
          env.chrome.runtime.onMessage._trigger(msg, {}, resolve);
        });

      const res = await sendMsg({ type: 'DELETE_CELEBRATION_EVENT', eventObj: { id: 'e1' } });
      expect(res.ok).toBe(false);

      const resolveUnavailable = await sendMsg({
        type: 'RESOLVE_CELEBRATION_EVENT',
        eventId: 'e1',
      });
      expect(resolveUnavailable.ok).toBe(false);
    });

    it('handles RESOLVE_CELEBRATION_EVENT and catches storage errors', async () => {
      const sendMsg = (msg: any) =>
        new Promise<any>((resolve) => {
          env.chrome.runtime.onMessage._trigger(msg, {}, resolve);
        });

      const resolved = await sendMsg({
        type: 'RESOLVE_CELEBRATION_EVENT',
        eventId: 'e1',
        calendarId: 'family@group.calendar.google.com',
      });
      expect(resolved.ok).toBe(true);
      expect(mockStorage.resolveCelebrationEvent).toHaveBeenCalledWith(
        { eventId: 'e1', calendarId: 'family@group.calendar.google.com' },
        { interactive: false }
      );

      mockStorage.resolveCelebrationEvent.mockRejectedValueOnce(new Error('network boom'));
      const failed = await sendMsg({
        type: 'RESOLVE_CELEBRATION_EVENT',
        event: { id: 'e2', calendarId: 'primary' },
        interactive: true,
      });
      expect(failed.ok).toBe(false);
      expect(failed.error).toContain('network boom');
    });
  });

  // =========================================================================
  // 3. Popup UI (extension/popup/popup.js)
  // =========================================================================
  describe('extension/popup/popup.js — inline edit, two-step delete, read-only & undo toast', () => {
    let env: ReturnType<typeof setupMockEnvironment>;
    let popup: any;
    let storage: any;

    function buildMinimalPopupDom() {
      env.document.body.innerHTML = '';
      const ids = [
        ['span', 'statusPill'],
        ['button', 'settingsToggleBtn'],
        ['section', 'settingsDrawer'],
        ['button', 'closeSettingsBtn'],
        ['input', 'enableRemindersToggle'],
        ['div', 'remindersControlsGroup'],
        ['p', 'remindersSummaryText'],
        ['input', 'remind14d'],
        ['input', 'remind7d'],
        ['input', 'remind3d'],
        ['input', 'remind1d'],
        ['input', 'remind0d'],
        ['select', 'alertHourSelect'],
        ['div', 'reminderChannelGroup'],
        ['button', 'channelPopupBtn'],
        ['button', 'channelEmailBtn'],
        ['input', 'gchatWebhookInput'],
        ['button', 'saveSettingsBtn'],
        ['span', 'saveFeedback'],
        ['button', 'reconnectCalendarBtn'],
        ['button', 'resetSettingsBtn'],
        ['button', 'addCelebrationToggleBtn'],
        ['section', 'addCelebrationPanel'],
        ['form', 'addCelebrationForm'],
        ['input', 'addRecipientName'],
        ['select', 'addOccasionType'],
        ['select', 'addCelebrationMonth'],
        ['select', 'addCelebrationDay'],
        ['input', 'addRepeatYearly'],
        ['input', 'addCelebrationNotes'],
        ['span', 'addCelebrationError'],
        ['button', 'addCelebrationSubmitBtn'],
        ['button', 'addCelebrationCancelBtn'],
        ['section', 'connectBanner'],
        ['button', 'connectCalendarBtn'],
        ['button', 'syncNowBtn'],
        ['span', 'syncBannerMeta'],
        ['div', 'syncProgressBar'],
        ['div', 'syncProgressFill'],
        ['section', 'upcomingSection'],
        ['div', 'celebrationList'],
        ['div', 'celebrationsList'],
        ['div', 'emptyState'],
        ['div', 'onboardingTip'],
        ['button', 'dismissTipBtn'],
        ['div', 'undoToast'],
        ['span', 'undoToastMessage'],
        ['button', 'undoDismissBtn'],
        ['button', 'viewAllCalendarsBtn'],
        ['button', 'openCalendarBtn'],
      ];
      for (const [tag, id] of ids) {
        const el = env.document.createElement(tag);
        el.id = id;
        env.document.body.appendChild(el);
      }
    }

    beforeEach(async () => {
      jest.resetModules();
      env = setupMockEnvironment();
      env.document.readyState = 'loading';
      buildMinimalPopupDom();
      const core = require('../../extension/core/CoreEngine.js');
      (global as any).AutoGifterCore = core;
      storage = require('../../extension/storage.js');
      (global as any).AutoGifterStorage = storage;
      jest.spyOn(storage, 'loadCelebrations').mockResolvedValue({
        ok: true,
        source: 'cache',
        events: [],
      });
      jest.spyOn(storage, 'fetchActiveAccountEmail').mockResolvedValue({
        ok: false,
        email: null,
      });
      popup = require('../../extension/popup/popup.js');
      if (typeof popup.init === 'function') {
        await popup.init();
      }
      await new Promise((r) => setTimeout(r, 25));
    }, 15000);

    afterEach(() => {
      delete (global as any).AutoGifterStorage;
      delete (global as any).AutoGifterCore;
      jest.restoreAllMocks();
    });

    it('renders header Edit button, opens inline edit form, saves changes, and shows Undo toast', async () => {
      const writableEvent = {
        id: 'evt-edit-1',
        calendarId: 'primary',
        summary: "Sarah's Birthday",
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        dateISO: '2026-05-14',
        daysUntil: 5,
        isReadOnly: false,
        description: 'Likes jasmine tea',
        recurrence: ['RRULE:FREQ=YEARLY'],
      };
      storage.saveCachedCelebrations([writableEvent]);

      const updateSpy = jest.spyOn(storage, 'updateCelebrationEvent').mockResolvedValue({
        ok: true,
        event: { ...writableEvent, recipientName: 'Sarah Chen', summary: "Sarah Chen's Birthday" },
        undoSnapshot: { kind: 'edit', eventObj: writableEvent },
      });
      const undoSpy = jest.spyOn(storage, 'undoCelebrationEdit').mockResolvedValue({
        ok: true,
        event: writableEvent,
      });

      const container = env.document.getElementById('celebrationList')!;
      const card = popup.renderCelebrationCard(writableEvent, container);

      // Click header Edit button (<= 3 clicks to save)
      const headerEditBtn = card.querySelector('.card-edit-btn');
      expect(headerEditBtn).toBeTruthy();
      expect(headerEditBtn.getAttribute('aria-label')).toContain('Edit');
      headerEditBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));

      const nameInput = card.querySelector('.inline-edit-input');
      expect(nameInput).toBeTruthy();
      nameInput.value = 'Sarah Chen';

      const form = card.querySelector('.inline-edit-form');
      form.dispatchEvent(new MockEvent('submit', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 15));

      expect(updateSpy).toHaveBeenCalledTimes(1);
      const toastText = env.document.getElementById('undoToastMessage')!.textContent;
      expect(toastText).toContain('Updated');

      // Click Undo on toast
      env.document
        .getElementById('undoDismissBtn')!
        .dispatchEvent(new MockEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 15));
      expect(undoSpy).toHaveBeenCalledTimes(1);
    });

    it('shows two-step inline delete confirmation with recurring warning and restores on Undo', async () => {
      const recurringEvent = {
        id: 'evt-del-1_20260514',
        recurringEventId: 'evt-del-1',
        calendarId: 'primary',
        summary: "Alex's Birthday",
        recipientName: 'Alex',
        celebrationType: 'birthday',
        dateISO: '2026-05-14',
        daysUntil: 3,
        isReadOnly: false,
      };
      storage.saveCachedCelebrations([recurringEvent]);

      const deleteSpy = jest.spyOn(storage, 'deleteCelebrationEvent').mockResolvedValue({
        ok: true,
        targetEventId: 'evt-del-1',
        isRecurring: true,
        undoSnapshot: { kind: 'delete', eventObj: recurringEvent },
      });
      const restoreSpy = jest.spyOn(storage, 'restoreDeletedCelebrationEvent').mockResolvedValue({
        ok: true,
        event: recurringEvent,
      });

      const container = env.document.getElementById('celebrationList')!;
      const card = popup.renderCelebrationCard(recurringEvent, container);

      // Open inline edit panel -> click Delete Event -> confirm deletion
      card.querySelector('.card-edit-btn').dispatchEvent(new MockEvent('click', { bubbles: true }));
      card
        .querySelector('.btn-inline-delete')
        .dispatchEvent(new MockEvent('click', { bubbles: true }));

      const confirmBox = card.querySelector('.inline-delete-confirm');
      expect(confirmBox).toBeTruthy();
      expect(confirmBox.textContent).toContain('recurring yearly series');

      card
        .querySelector('.btn-confirm-delete')
        .dispatchEvent(new MockEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 15));

      expect(deleteSpy).toHaveBeenCalledTimes(1);
      expect(env.document.getElementById('undoToastMessage')!.textContent).toContain('Deleted');

      // Click Undo on toast
      env.document
        .getElementById('undoDismissBtn')!
        .dispatchEvent(new MockEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 15));
      expect(restoreSpy).toHaveBeenCalledTimes(1);
    });

    it('never renders direct Edit/Delete controls for read-only events and shows clear guidance', () => {
      const readOnlyEvent = {
        id: 'ro-bday-1',
        calendarId: 'addressbook#contacts@group.v.calendar.google.com',
        summary: "Mom's Birthday",
        recipientName: 'Mom',
        celebrationType: 'birthday',
        dateISO: '2026-05-14',
        daysUntil: 10,
        isReadOnly: true,
        htmlLink: 'https://calendar.google.com/calendar/event?eid=abc',
      };

      const container = env.document.getElementById('celebrationList')!;
      const card = popup.renderCelebrationCard(readOnlyEvent, container);
      expect(card.querySelector('.card-edit-btn')).toBeNull();
      expect(card.querySelector('.btn-inline-delete')).toBeNull();

      // Expand card to check read-only guidance
      card
        .querySelector('.card-accordion-trigger')
        .dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(card.textContent).toContain('Read-only calendar');
      expect(card.textContent).toContain('Google Contacts');
      // Dismiss button clearly distinguishes hiding in Yearly from deleting
      const dismissBtn = card.querySelector('.card-dismiss-btn');
      expect(dismissBtn).toBeTruthy();
      expect(dismissBtn.title).toContain('Hide in Yearly');
    });

    it('updates buildCelebrationsRenderSignature for description, recurrence, recurringEventId, rawTitle, occasionCategory, and isReadOnly', () => {
      const baseItem = {
        id: 'evt-sig-1',
        calendarId: 'primary',
        rawTitle: "Sarah's Birthday",
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        occasionCategory: 'everyday',
        date: '2026-05-14',
        daysUntil: 5,
        hasYearlyLinks: false,
        companionEventId: null,
        isReadOnly: false,
        description: 'Prefers jasmine tea',
        recurrence: ['RRULE:FREQ=YEARLY'],
        recurringEventId: 'evt-sig-master',
      };

      const baseSig = popup.buildCelebrationsRenderSignature([baseItem], true, false);
      // Deterministic for distinct array instances with identical recurrence rules
      const sameSig = popup.buildCelebrationsRenderSignature(
        [{ ...baseItem, recurrence: ['RRULE:FREQ=YEARLY'] }],
        true,
        false
      );
      expect(sameSig).toBe(baseSig);

      expect(
        popup.buildCelebrationsRenderSignature(
          [{ ...baseItem, description: 'Loves dark chocolate' }],
          true,
          false
        )
      ).not.toBe(baseSig);

      expect(
        popup.buildCelebrationsRenderSignature([{ ...baseItem, recurrence: [] }], true, false)
      ).not.toBe(baseSig);

      expect(
        popup.buildCelebrationsRenderSignature(
          [{ ...baseItem, recurringEventId: null }],
          true,
          false
        )
      ).not.toBe(baseSig);

      expect(
        popup.buildCelebrationsRenderSignature(
          [{ ...baseItem, rawTitle: "Sarah Chen's Birthday" }],
          true,
          false
        )
      ).not.toBe(baseSig);

      expect(
        popup.buildCelebrationsRenderSignature(
          [{ ...baseItem, occasionCategory: 'milestone' }],
          true,
          false
        )
      ).not.toBe(baseSig);

      expect(
        popup.buildCelebrationsRenderSignature([{ ...baseItem, isReadOnly: true }], true, false)
      ).not.toBe(baseSig);
    });

    it('skips DOM rebuilds on unchanged renderCelebrationsPage calls and re-renders when isReadOnly changes', async () => {
      const baseEvent = {
        id: 'evt-ro-toggle',
        calendarId: 'shared-cal',
        rawTitle: "Taylor's Birthday",
        recipientName: 'Taylor',
        celebrationType: 'birthday',
        occasionCategory: 'everyday',
        date: '2026-06-10',
        daysUntil: 12,
        isReadOnly: false,
        description: 'Likes orchids',
        recurrence: ['RRULE:FREQ=YEARLY'],
      };

      jest.spyOn(storage, 'loadCelebrations').mockResolvedValueOnce({
        ok: true,
        source: 'cache',
        celebrations: [baseEvent],
      });
      await popup.refreshCelebrations();

      const listEl = env.document.getElementById('celebrationsList')!;
      const initialCard = listEl.querySelector('.celebration-card')!;
      expect(initialCard).toBeTruthy();
      expect(initialCard.querySelector('.card-edit-btn')).toBeTruthy();

      // Consecutive render with unchanged data skips DOM rebuild
      expect(popup.renderCelebrationsPage()).toBe(false);
      expect(listEl.querySelector('.celebration-card')).toBe(initialCard);

      // Switching isReadOnly to true triggers signature change and re-renders card actions
      jest.spyOn(storage, 'loadCelebrations').mockResolvedValueOnce({
        ok: true,
        source: 'sync',
        celebrations: [{ ...baseEvent, isReadOnly: true }],
      });
      await popup.refreshCelebrations();

      const updatedCard = listEl.querySelector('.celebration-card')!;
      expect(updatedCard).toBeTruthy();
      expect(updatedCard).not.toBe(initialCard);
      expect(updatedCard.querySelector('.card-edit-btn')).toBeNull();
    });

    it('updates reopened Edit form after saving notes-only or unchecking Repeat yearly, and restores values on Undo', async () => {
      const initialEvent = {
        id: 'evt-sarah-1_20260514',
        recurringEventId: 'evt-sarah-1',
        calendarId: 'primary',
        rawTitle: "Sarah Chen's Birthday",
        recipientName: 'Sarah Chen',
        celebrationType: 'birthday',
        occasionCategory: 'everyday',
        date: '2026-05-14',
        daysUntil: 5,
        isReadOnly: false,
        description: 'Prefers jasmine tea',
        recurrence: ['RRULE:FREQ=YEARLY'],
      };

      jest.spyOn(storage, 'loadCelebrations').mockResolvedValueOnce({
        ok: true,
        source: 'cache',
        celebrations: [initialEvent],
      });
      await popup.refreshCelebrations();

      const listEl = env.document.getElementById('celebrationsList')!;
      const undoSnapshot = {
        kind: 'edit',
        eventId: initialEvent.id,
        targetEventId: 'evt-sarah-1',
        previousCelebration: { ...initialEvent },
      };

      const getNotesInput = () =>
        listEl
          .querySelectorAll('.inline-edit-input')
          .find((el: any) => String(el.id || '').endsWith('-edit-notes'))!;

      // 1. Notes-only edit -> save -> reopen Edit shows updated notes
      const notesOnlyUpdated = {
        ...initialEvent,
        description: 'Loves oolong tea',
      };
      jest.spyOn(storage, 'updateCelebrationEvent').mockResolvedValueOnce({
        ok: true,
        eventId: initialEvent.id,
        targetEventId: 'evt-sarah-1',
        celebration: notesOnlyUpdated,
        undoSnapshot,
      });

      listEl
        .querySelector('.card-edit-btn')!
        .dispatchEvent(new MockEvent('click', { bubbles: true }));
      let notesInput = getNotesInput();
      expect(notesInput).toBeTruthy();
      expect(notesInput.value).toBe('Prefers jasmine tea');
      notesInput.value = 'Loves oolong tea';
      listEl
        .querySelector('.inline-edit-form')!
        .dispatchEvent(new MockEvent('submit', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 15));

      listEl
        .querySelector('.card-edit-btn')!
        .dispatchEvent(new MockEvent('click', { bubbles: true }));
      notesInput = getNotesInput();
      let repeatCheckbox = listEl.querySelector('.inline-edit-repeat-checkbox')!;
      expect(notesInput.value).toBe('Loves oolong tea');
      expect(repeatCheckbox.checked).toBe(true);

      // 2. Uncheck Repeat yearly & update notes -> save -> reopen Edit shows unchecked repeat & new notes
      const nonRecurringUpdated = {
        ...notesOnlyUpdated,
        description: 'Loves dark chocolate',
        recurrence: [],
        recurringEventId: null,
      };
      jest.spyOn(storage, 'updateCelebrationEvent').mockResolvedValueOnce({
        ok: true,
        eventId: initialEvent.id,
        targetEventId: 'evt-sarah-1',
        celebration: nonRecurringUpdated,
        undoSnapshot: {
          kind: 'edit',
          eventId: initialEvent.id,
          targetEventId: 'evt-sarah-1',
          previousCelebration: { ...notesOnlyUpdated },
        },
      });
      jest.spyOn(storage, 'undoCelebrationEdit').mockResolvedValueOnce({
        ok: true,
        eventId: initialEvent.id,
        targetEventId: 'evt-sarah-1',
        celebration: { ...notesOnlyUpdated },
      });

      notesInput.value = 'Loves dark chocolate';
      repeatCheckbox.checked = false;
      listEl
        .querySelector('.inline-edit-form')!
        .dispatchEvent(new MockEvent('submit', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 15));

      listEl
        .querySelector('.card-edit-btn')!
        .dispatchEvent(new MockEvent('click', { bubbles: true }));
      notesInput = getNotesInput();
      repeatCheckbox = listEl.querySelector('.inline-edit-repeat-checkbox')!;
      expect(notesInput.value).toBe('Loves dark chocolate');
      expect(repeatCheckbox.checked).toBe(false);

      // 3. Click Undo on toast -> reopen Edit shows pre-edit notes & Repeat yearly checked
      env.document
        .getElementById('undoDismissBtn')!
        .dispatchEvent(new MockEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 15));

      listEl
        .querySelector('.card-edit-btn')!
        .dispatchEvent(new MockEvent('click', { bubbles: true }));
      notesInput = getNotesInput();
      repeatCheckbox = listEl.querySelector('.inline-edit-repeat-checkbox')!;
      expect(notesInput.value).toBe('Loves oolong tea');
      expect(repeatCheckbox.checked).toBe(true);
    });

    it('mounts standalone footer delete confirmation without edit form, handles focus/Escape/Keep Event, and deletes with Undo', async () => {
      const recurringEvent = {
        id: 'evt-footer-del_20260514',
        recurringEventId: 'evt-footer-del',
        calendarId: 'primary',
        summary: "Sarah Chen's 30th Birthday",
        rawTitle: "Sarah Chen's 30th Birthday",
        recipientName: 'Sarah Chen',
        celebrationType: 'birthday',
        dateISO: '2026-05-14',
        daysUntil: 4,
        isReadOnly: false,
      };
      storage.saveCachedCelebrations([recurringEvent]);

      const scrollCalls: Array<{ className: string; args: any[] }> = [];
      const origCreateElement = env.document.createElement.bind(env.document);
      jest.spyOn(env.document, 'createElement').mockImplementation((tag: string) => {
        const el = origCreateElement(tag) as any;
        el.scrollIntoView = jest.fn((...args: any[]) => {
          scrollCalls.push({ className: el.className, args });
        });
        return el;
      });

      const deleteSpy = jest.spyOn(storage, 'deleteCelebrationEvent').mockResolvedValue({
        ok: true,
        targetEventId: 'evt-footer-del',
        isRecurring: true,
        undoSnapshot: { kind: 'delete', eventObj: recurringEvent },
      });
      const restoreSpy = jest.spyOn(storage, 'restoreDeletedCelebrationEvent').mockResolvedValue({
        ok: true,
        celebration: recurringEvent,
      });

      const container = env.document.getElementById('celebrationList')!;
      const card = popup.renderCelebrationCard(recurringEvent, container);
      card
        .querySelector('.card-accordion-trigger')
        .dispatchEvent(new MockEvent('click', { bubbles: true }));

      const footerActions = card.querySelector('.card-footer-actions');
      const footerDeleteBtn = card.querySelector('.btn-delete-event-inline');
      expect(footerActions).toBeTruthy();
      expect(footerDeleteBtn).toBeTruthy();
      expect(footerDeleteBtn.getAttribute('aria-expanded')).toBe('false');

      // Click footer Delete -> mounts standalone confirm inside .card-footer-actions without .inline-edit-form
      footerDeleteBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));

      expect(card.querySelector('.inline-edit-form')).toBeNull();
      const confirmBox = footerActions.querySelector('.inline-delete-confirm');
      expect(confirmBox).toBeTruthy();
      expect(confirmBox.getAttribute('role')).toBe('alertdialog');
      expect(confirmBox.textContent).toContain('recurring yearly series');
      expect(footerDeleteBtn.getAttribute('aria-expanded')).toBe('true');

      const confirmDeleteBtn = confirmBox.querySelector('.btn-confirm-delete');
      expect(confirmDeleteBtn).toBeTruthy();
      expect(env.document.activeElement).toBe(confirmDeleteBtn);
      expect(confirmBox.scrollIntoView).toHaveBeenCalledWith({
        block: 'nearest',
        behavior: 'smooth',
      });

      // Clicking Keep Event dismisses confirmation and returns focus to footer Delete button
      confirmBox
        .querySelector('.btn-cancel-delete')
        .dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(footerActions.querySelector('.inline-delete-confirm')).toBeNull();
      expect(footerDeleteBtn.getAttribute('aria-expanded')).toBe('false');
      expect(env.document.activeElement).toBe(footerDeleteBtn);

      // Re-open and press Escape -> dismisses confirmation and returns focus to footer Delete button
      footerDeleteBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      const confirmBox2 = footerActions.querySelector('.inline-delete-confirm');
      expect(confirmBox2).toBeTruthy();
      confirmBox2.dispatchEvent(new MockEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(footerActions.querySelector('.inline-delete-confirm')).toBeNull();
      expect(footerDeleteBtn.getAttribute('aria-expanded')).toBe('false');
      expect(env.document.activeElement).toBe(footerDeleteBtn);

      // Re-open and confirm delete -> invokes deleteCelebrationEvent and Undo toast
      footerDeleteBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      footerActions
        .querySelector('.btn-confirm-delete')
        .dispatchEvent(new MockEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 15));

      expect(deleteSpy).toHaveBeenCalledTimes(1);
      expect(env.document.getElementById('undoToastMessage')!.textContent).toContain('Deleted');

      env.document
        .getElementById('undoDismissBtn')!
        .dispatchEvent(new MockEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 15));
      expect(restoreSpy).toHaveBeenCalledTimes(1);
      expect(scrollCalls.length).toBeGreaterThan(0);
    });

    it('keeps footer delete and inline edit mutually exclusive, scrolls inlineEditHost into view, and focuses nameInput', () => {
      const writableEvent = {
        id: 'evt-scroll-1',
        calendarId: 'primary',
        summary: "Jordan's Birthday",
        recipientName: 'Jordan',
        celebrationType: 'birthday',
        dateISO: '2026-06-20',
        daysUntil: 6,
        isReadOnly: false,
      };

      const origCreateElement = env.document.createElement.bind(env.document);
      jest.spyOn(env.document, 'createElement').mockImplementation((tag: string) => {
        const el = origCreateElement(tag) as any;
        el.scrollIntoView = jest.fn();
        return el;
      });

      const container = env.document.getElementById('celebrationList')!;
      const card = popup.renderCelebrationCard(writableEvent, container);
      card
        .querySelector('.card-accordion-trigger')
        .dispatchEvent(new MockEvent('click', { bubbles: true }));

      const inlineEditHost = card.querySelector('.inline-edit-host') as any;
      const footerActions = card.querySelector('.card-footer-actions');
      const footerDeleteBtn = card.querySelector('.btn-delete-event-inline');
      const footerEditBtn = card.querySelector('.btn-edit-event-inline');

      // Open footer delete first
      footerDeleteBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(footerActions.querySelector('.inline-delete-confirm')).toBeTruthy();

      // Clicking footer Edit closes footer delete, scrolls inlineEditHost into view, and focuses nameInput
      footerEditBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(footerActions.querySelector('.inline-delete-confirm')).toBeNull();
      expect(footerDeleteBtn.getAttribute('aria-expanded')).toBe('false');
      expect(inlineEditHost.classList.contains('hidden')).toBe(false);
      expect(inlineEditHost.scrollIntoView).toHaveBeenCalledWith({
        block: 'nearest',
        behavior: 'smooth',
      });
      const nameInput = card.querySelector('.inline-edit-input');
      expect(env.document.activeElement).toBe(nameInput);

      // Inside edit form, clicking Delete Event reveals confirm box, scrolls it into view, and focuses confirm btn
      const editDeleteBtn = card.querySelector('.btn-inline-delete');
      editDeleteBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      const editConfirmBox = inlineEditHost.querySelector('.inline-delete-confirm') as any;
      expect(editConfirmBox.classList.contains('hidden')).toBe(false);
      expect(editConfirmBox.scrollIntoView).toHaveBeenCalledWith({
        block: 'nearest',
        behavior: 'smooth',
      });
      expect(env.document.activeElement).toBe(editConfirmBox.querySelector('.btn-confirm-delete'));

      // Pressing Escape inside edit form's confirm box hides it and returns focus to Delete Event button
      editConfirmBox.dispatchEvent(new MockEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(editConfirmBox.classList.contains('hidden')).toBe(true);
      expect(env.document.activeElement).toBe(editDeleteBtn);

      // Clicking footer Delete while edit form is open closes inlineEditHost
      footerDeleteBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(inlineEditHost.classList.contains('hidden')).toBe(true);
      expect(card.querySelector('.inline-edit-form')).toBeNull();
      expect(footerActions.querySelector('.inline-delete-confirm')).toBeTruthy();
    });

    it('scrolls inlineEditHost into view and focuses nameInput when clicking Edit Reminder Copy', () => {
      const readOnlyCompanionEvent = {
        id: 'ro-comp-1',
        calendarId: 'addressbook#contacts@group.v.calendar.google.com',
        summary: "Mom's Birthday",
        recipientName: 'Mom',
        celebrationType: 'birthday',
        dateISO: '2026-07-04',
        daysUntil: 12,
        isReadOnly: true,
        hasYearlyLinks: true,
        companionEventId: 'comp-evt-123',
      };

      const origCreateElement = env.document.createElement.bind(env.document);
      jest.spyOn(env.document, 'createElement').mockImplementation((tag: string) => {
        const el = origCreateElement(tag) as any;
        el.scrollIntoView = jest.fn();
        return el;
      });

      const container = env.document.getElementById('celebrationList')!;
      const card = popup.renderCelebrationCard(readOnlyCompanionEvent, container);
      card
        .querySelector('.card-accordion-trigger')
        .dispatchEvent(new MockEvent('click', { bubbles: true }));

      const inlineEditHost = card.querySelector('.inline-edit-host') as any;
      const editCopyBtn = card.querySelector('.btn-edit-copy');
      expect(editCopyBtn).toBeTruthy();
      editCopyBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));

      expect(inlineEditHost.classList.contains('hidden')).toBe(false);
      expect(inlineEditHost.scrollIntoView).toHaveBeenCalledWith({
        block: 'nearest',
        behavior: 'smooth',
      });
      expect(env.document.activeElement).toBe(card.querySelector('.inline-edit-input'));
    });

    it('dismisses inline edit on Escape and restores focus to triggering edit button, preserving nested delete confirm priority', async () => {
      env.document.getElementById('settingsDrawer')?.classList.add('hidden');
      const editableEvent = {
        id: 'evt-esc-1',
        calendarId: 'primary',
        summary: "Maya's Birthday",
        recipientName: 'Maya',
        celebrationType: 'birthday',
        dateISO: '2026-08-15',
        daysUntil: 20,
        isReadOnly: false,
      };
      const container = env.document.getElementById('celebrationList')!;
      const card = popup.renderCelebrationCard(editableEvent, container);
      card
        .querySelector('.card-accordion-trigger')
        .dispatchEvent(new MockEvent('click', { bubbles: true }));

      const inlineEditHost = card.querySelector('.inline-edit-host') as any;
      const footerEditBtn = card.querySelector('.btn-edit-event-inline') as any;
      expect(footerEditBtn).toBeTruthy();

      footerEditBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(inlineEditHost.classList.contains('hidden')).toBe(false);

      // Open nested delete confirm inside inline edit
      const editDeleteBtn = card.querySelector('.btn-inline-delete') as any;
      editDeleteBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      const editConfirmBox = inlineEditHost.querySelector('.inline-delete-confirm') as any;
      expect(editConfirmBox.classList.contains('hidden')).toBe(false);

      // First Escape closes only the nested delete confirm, keeping inline edit open
      env.document.dispatchEvent(new MockEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(editConfirmBox.classList.contains('hidden')).toBe(true);
      expect(inlineEditHost.classList.contains('hidden')).toBe(false);
      expect(env.document.activeElement).toBe(editDeleteBtn);

      // Second Escape closes inline edit and returns focus to footerEditBtn
      env.document.dispatchEvent(new MockEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(inlineEditHost.classList.contains('hidden')).toBe(true);
      expect(env.document.activeElement).toBe(footerEditBtn);
    });

    it('dismisses Quick Add drawer on Escape and restores focus to #toggleQuickAddBtn', async () => {
      env.document.getElementById('settingsDrawer')?.classList.add('hidden');
      const toggleBtn = env.document.createElement('button') as any;
      toggleBtn.id = 'toggleQuickAddBtn';
      const quickAddSlot = env.document.createElement('div') as any;
      quickAddSlot.id = 'quickAddActiveSlot';
      quickAddSlot.className = 'hidden';
      const creatorCard = env.document.createElement('div') as any;
      creatorCard.id = 'celebrationCreatorCard';
      env.document.body.appendChild(toggleBtn);
      env.document.body.appendChild(quickAddSlot);
      env.document.body.appendChild(creatorCard);

      await popup.init();
      popup.setQuickAddPanelOpen(true);
      expect(quickAddSlot.classList.contains('hidden')).toBe(false);

      env.document.dispatchEvent(new MockEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(quickAddSlot.classList.contains('hidden')).toBe(true);
      expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
      expect(env.document.activeElement).toBe(toggleBtn);
    });
  });

  // =========================================================================
  // 4. In-Calendar Modal (extension/content/content.js)
  // =========================================================================
  describe('extension/content/content.js — in-calendar modal inline edit, delete & undo', () => {
    let env: ReturnType<typeof setupMockEnvironment>;
    let content: any;

    beforeEach(() => {
      jest.resetModules();
      env = setupMockEnvironment();
      (global as any).AutoGifterCore = require('../../extension/core/CoreEngine.js');
      (
        global as any
      ).AutoGifterDialogController = require('../../extension/content/dialogController.js');
      (
        global as any
      ).AutoGifterCalendarDomAdapter = require('../../extension/content/calendarDomAdapter.js');
      content = require('../../extension/content/content.js');
    });

    afterEach(() => {
      content.closeGiftModal();
    });

    it('opens inline edit and two-step delete in modal and proxies writes via background messages', async () => {
      const sentMessages: any[] = [];
      (env.chrome.runtime as any).sendMessage = jest.fn((msg: any, cb: any) => {
        sentMessages.push(msg);
        if (msg.type === 'UPDATE_CELEBRATION_EVENT') {
          cb({
            ok: true,
            event: { id: 'evt-modal-1', recipientName: 'Taylor Swift', dateISO: '2026-12-13' },
            undoSnapshot: { kind: 'edit' },
          });
        } else if (msg.type === 'DELETE_CELEBRATION_EVENT') {
          cb({
            ok: true,
            masterEventId: 'evt-modal-1',
            wasRecurring: true,
            undoSnapshot: { kind: 'delete' },
          });
        } else if (msg.type === 'RESTORE_DELETED_CELEBRATION') {
          cb({ ok: true, event: { id: 'evt-modal-restored' } });
        } else {
          cb({ ok: true });
        }
      });

      const modal = content.openGiftModal({
        eventId: 'evt-modal-1_20261213',
        recurringEventId: 'evt-modal-1',
        calendarId: 'primary',
        recipientName: 'Taylor',
        celebrationType: 'birthday',
        dateISO: '2026-12-13',
        summary: "Taylor's Birthday",
        isReadOnly: false,
      });

      const editBtn = modal.querySelector('.autogifter-btn-modal-edit');
      expect(editBtn).toBeTruthy();
      editBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));

      const nameInput = modal.querySelector('#autogifter-modal-edit-name');
      nameInput.value = 'Taylor Swift';
      modal
        .querySelector('.autogifter-modal-edit-form')
        .dispatchEvent(new MockEvent('submit', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 15));

      expect(sentMessages.some((m) => m.type === 'UPDATE_CELEBRATION_EVENT')).toBe(true);

      // Now trigger two-step delete
      modal
        .querySelector('.autogifter-btn-modal-delete')
        .dispatchEvent(new MockEvent('click', { bubbles: true }));
      const confirmBox = modal.querySelector('.autogifter-modal-delete-confirm');
      expect(confirmBox).toBeTruthy();
      expect(confirmBox.textContent).toContain('recurring yearly series');

      modal
        .querySelector('.autogifter-btn-modal-confirm-delete')
        .dispatchEvent(new MockEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 15));

      expect(sentMessages.some((m) => m.type === 'DELETE_CELEBRATION_EVENT')).toBe(true);

      // Undo restore from banner
      const undoBtn = modal.querySelector('.autogifter-btn-modal-undo');
      expect(undoBtn).toBeTruthy();
      undoBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 15));

      expect(sentMessages.some((m) => m.type === 'RESTORE_DELETED_CELEBRATION')).toBe(true);
    });

    it('hides direct edit/delete buttons in modal for read-only events', () => {
      const modal = content.openGiftModal({
        eventId: 'ro-modal-1',
        calendarId: 'addressbook#contacts@group.v.calendar.google.com',
        recipientName: 'Dad',
        celebrationType: 'birthday',
        dateISO: '2026-06-10',
        isReadOnly: true,
      });

      expect(modal.querySelector('.autogifter-btn-modal-edit')).toBeNull();
      expect(modal.querySelector('.autogifter-btn-modal-delete')).toBeNull();
      expect(modal.querySelector('.autogifter-modal-readonly-label')).toBeTruthy();
    });

    it('decodes base64 data-eventid on badge click, hydrates from cache, and shows error instead of Deleted banner on HTTP 404', async () => {
      const b64EventId = Buffer.from('evt-maya-123 family@group.calendar.google.com').toString(
        'base64'
      );
      env.chrome.storage.local.set({
        autogifter_cached_celebrations: [
          {
            id: 'evt-maya-123',
            calendarId: 'family@group.calendar.google.com',
            isReadOnly: false,
            recurringEventId: 'evt-maya-master',
            recurrence: ['RRULE:FREQ=YEARLY'],
            description: 'Loves sunflowers',
            hasYearlyLinks: true,
            htmlLink: 'https://calendar.google.com/event?eid=maya',
            date: '2026-05-18',
          },
        ],
      });

      const sentMessages: any[] = [];
      (env.chrome.runtime as any).sendMessage = jest.fn((msg: any, cb: any) => {
        sentMessages.push(msg);
        if (msg.type === 'UPDATE_CELEBRATION_EVENT') {
          cb({
            ok: true,
            celebration: {
              id: 'evt-maya-123',
              recipientName: 'Maya Lin',
              rawTitle: "Maya Lin's Birthday",
            },
            undoSnapshot: { kind: 'edit' },
          });
        } else if (msg.type === 'DELETE_CELEBRATION_EVENT') {
          cb({ ok: false, error: 'Failed to delete celebration (HTTP 404)' });
        } else {
          cb({ ok: true });
        }
      });

      const container = env.document.createElement('div');
      const chip = env.document.createElement('div');
      chip.setAttribute('data-eventid', b64EventId);
      chip.setAttribute('aria-label', "Maya's Birthday, May 18, 2026");
      container.appendChild(chip);
      env.document.body.appendChild(container);

      const badge = content.injectBadge(
        chip,
        { recipientName: 'Maya', celebrationType: 'birthday', confidenceScore: 95 },
        "Maya's Birthday",
        { extracted: true, date: '2026-05-18', daysUntil: 5 }
      );
      expect(badge).toBeTruthy();
      badge.dispatchEvent(new MockEvent('click', { bubbles: true }));

      const shadowHost = env.document.getElementById('autogifter-modal-host') as any;
      const modal = shadowHost.shadowRoot.querySelector('#autogifter-modal');
      expect(modal).toBeTruthy();

      // Open Edit form -> hydrated notes & recurring series
      modal
        .querySelector('.autogifter-btn-modal-edit')
        .dispatchEvent(new MockEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 15));

      const notesInput = modal.querySelector('#autogifter-modal-edit-notes');
      expect(notesInput.value).toBe('Loves sunflowers');
      modal
        .querySelector('.autogifter-modal-edit-form')
        .dispatchEvent(new MockEvent('submit', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 15));

      const updMsg = sentMessages.find((m) => m.type === 'UPDATE_CELEBRATION_EVENT');
      expect(updMsg).toBeTruthy();
      expect(updMsg.event.id).toBe('evt-maya-123');
      expect(updMsg.event.calendarId).toBe('family@group.calendar.google.com');
      expect(updMsg.event.recurringEventId).toBe('evt-maya-master');

      // Delete returns HTTP 404 -> error box visible, undo banner stays hidden
      modal
        .querySelector('.autogifter-btn-modal-delete')
        .dispatchEvent(new MockEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 15));
      modal
        .querySelector('.autogifter-btn-modal-confirm-delete')
        .dispatchEvent(new MockEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 15));

      const delMsg = sentMessages.find((m) => m.type === 'DELETE_CELEBRATION_EVENT');
      expect(delMsg.event.id).toBe('evt-maya-123');
      expect(delMsg.event.calendarId).toBe('family@group.calendar.google.com');

      const errBox = modal.querySelector('.autogifter-modal-edit-error');
      expect(errBox.classList.contains('autogifter-panel-hidden')).toBe(false);
      expect(errBox.textContent).toContain('HTTP 404');
      const undoBanner = modal.querySelector('.autogifter-modal-undo-banner');
      expect(undoBanner.textContent).not.toContain('Deleted');
    });

    it('renders read-only bar and blocks edit form when background fallback resolves a read-only calendar', async () => {
      const roB64 = Buffer.from('bday-contact-42 addressbook#contacts@group.v.calendar.google.com')
        .toString('base64')
        .replace(/=+$/, '');

      (env.chrome.runtime as any).sendMessage = jest.fn((msg: any, cb: any) => {
        if (msg.type === 'RESOLVE_CELEBRATION_EVENT') {
          cb({
            ok: true,
            source: 'api',
            celebration: {
              id: 'bday-contact-42',
              calendarId: 'addressbook#contacts@group.v.calendar.google.com',
              isReadOnly: true,
            },
          });
          return;
        }
        cb({ ok: true });
      });

      const modal = content.openGiftModal({
        eventId: roB64,
        recipientName: 'Dad',
        celebrationType: 'birthday',
        eventDate: '2026-06-10',
      });
      await new Promise((r) => setTimeout(r, 20));

      expect(modal.querySelector('.autogifter-btn-modal-edit')).toBeNull();
      expect(modal.querySelector('.autogifter-btn-modal-delete')).toBeNull();
      expect(modal.querySelector('.autogifter-modal-readonly-label')?.textContent).toContain(
        'Read-only calendar'
      );
      expect(modal.querySelector('.autogifter-btn-modal-link')?.href).toBe(
        'https://contacts.google.com/'
      );
    });

    it('supports roving tabindex and arrow keys on modal edit occasion radiogroup', () => {
      (
        global as any
      ).AutoGifterAriaCompositeController = require('../../extension/shared/ariaCompositeController.js');
      const modal = content.openGiftModal({
        eventId: 'evt-modal-radio-1',
        calendarId: 'primary',
        recipientName: 'Maya Lin',
        celebrationType: 'birthday',
        dateISO: '2026-05-14',
        summary: "Maya Lin's Birthday",
        isReadOnly: false,
      });

      const editBtn = modal.querySelector('.autogifter-btn-modal-edit');
      expect(editBtn).toBeTruthy();
      editBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));

      const pills = Array.from(modal.querySelectorAll('.autogifter-modal-occasion-pill')) as any[];
      expect(pills.length).toBe(3);
      const [birthdayBtn, anniversaryBtn, otherBtn] = pills;

      // Initial roving tabindex: only Birthday is tabbable and checked
      expect(birthdayBtn.getAttribute('aria-checked')).toBe('true');
      expect(birthdayBtn.getAttribute('tabindex')).toBe('0');
      expect(anniversaryBtn.getAttribute('aria-checked')).toBe('false');
      expect(anniversaryBtn.getAttribute('tabindex')).toBe('-1');
      expect(otherBtn.getAttribute('tabindex')).toBe('-1');

      // ArrowRight moves focus and selection to Anniversary
      birthdayBtn.focus();
      birthdayBtn.dispatchEvent(new MockEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      expect(anniversaryBtn.getAttribute('aria-checked')).toBe('true');
      expect(anniversaryBtn.getAttribute('tabindex')).toBe('0');
      expect(birthdayBtn.getAttribute('aria-checked')).toBe('false');
      expect(birthdayBtn.getAttribute('tabindex')).toBe('-1');
      expect(env.document.activeElement).toBe(anniversaryBtn);

      // ArrowDown moves to Other
      anniversaryBtn.dispatchEvent(new MockEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      expect(otherBtn.getAttribute('aria-checked')).toBe('true');
      expect(otherBtn.getAttribute('tabindex')).toBe('0');
      expect(env.document.activeElement).toBe(otherBtn);

      // ArrowLeft moves back to Anniversary
      otherBtn.dispatchEvent(new MockEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      expect(anniversaryBtn.getAttribute('aria-checked')).toBe('true');
      expect(anniversaryBtn.getAttribute('tabindex')).toBe('0');
      expect(env.document.activeElement).toBe(anniversaryBtn);

      // ArrowUp moves back to Birthday
      anniversaryBtn.dispatchEvent(new MockEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      expect(birthdayBtn.getAttribute('aria-checked')).toBe('true');
      expect(birthdayBtn.getAttribute('tabindex')).toBe('0');
      expect(env.document.activeElement).toBe(birthdayBtn);

      delete (global as any).AutoGifterAriaCompositeController;
    });
  });
});

export {};
