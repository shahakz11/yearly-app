import { setupMockEnvironment } from './helpers/domMock';

describe('Background Service Worker (extension/background.js)', () => {
  let env: ReturnType<typeof setupMockEnvironment>;
  let bg: any;
  let mockStorage: any;

  function loadBackground(storageOverride?: any) {
    jest.resetModules();
    delete (global as any).AutoGifterStorage;
    if (storageOverride !== undefined) {
      (global as any).AutoGifterStorage = storageOverride;
    } else {
      (global as any).AutoGifterStorage = mockStorage;
    }
    return require('../../extension/background.js');
  }

  beforeEach(() => {
    env = setupMockEnvironment();
    mockStorage = {
      fetchCalendarEventsViaOAuth: jest.fn().mockResolvedValue({
        ok: true,
        data: {
          status: 'ok',
          sync: {
            scanned: 3,
            enriched: 2,
            events: [
              { id: 'e1', recipientName: 'Sarah', celebrationType: 'birthday', daysUntil: 2 },
              { id: 'e2', recipientName: 'Alex', celebrationType: 'anniversary', daysUntil: 5 },
              { id: 'e3', recipientName: 'Later', celebrationType: 'birthday', daysUntil: 20 },
            ],
          },
        },
      }),
      saveSettings: jest.fn().mockResolvedValue({}),
    };
    bg = loadBackground();
  });

  afterEach(() => {
    delete (global as any).AutoGifterStorage;
    jest.restoreAllMocks();
  });

  describe('Lifecycle listeners (onInstalled, onStartup, onAlarm)', () => {
    it('onInstalled creates daily alarm, opens Google Calendar on fresh install, and skips silent background sync', async () => {
      env.chrome.tabs._mockTabs = [];
      env.chrome.runtime.onInstalled._trigger({ reason: 'install' });

      expect(env.chrome.alarms._alarms[bg.ALARM_NAME]).toEqual({
        name: bg.ALARM_NAME,
        periodInMinutes: 1440,
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(env.openedUrls).toContain('https://calendar.google.com/');
      expect(mockStorage.fetchCalendarEventsViaOAuth).not.toHaveBeenCalled();
    });

    it('onInstalled does NOT open a new calendar tab on extension update and skips sync when disconnected', async () => {
      mockStorage.getSettings = jest.fn().mockResolvedValue({ hasConnectedCalendar: false });
      env.chrome.tabs._mockTabs = [];
      env.chrome.runtime.onInstalled._trigger({ reason: 'update' });

      await new Promise((r) => setTimeout(r, 10));
      expect(env.openedUrls).toHaveLength(0);
      expect(mockStorage.fetchCalendarEventsViaOAuth).not.toHaveBeenCalled();
    });

    it('onInstalled runs silent background sync on extension update when account is connected', async () => {
      mockStorage.getSettings = jest.fn().mockResolvedValue({ hasConnectedCalendar: true });
      env.chrome.tabs._mockTabs = [];
      env.chrome.runtime.onInstalled._trigger({ reason: 'update' });

      await new Promise((r) => setTimeout(r, 10));
      expect(env.openedUrls).toHaveLength(0);
      expect(mockStorage.fetchCalendarEventsViaOAuth).toHaveBeenCalledWith(
        365,
        false,
        expect.objectContaining({ onProgress: expect.any(Function) })
      );
    });

    it('forwards selectAccount option through performBackgroundSync to fetchCalendarEventsViaOAuth', async () => {
      const res = await bg.performBackgroundSync({
        interactive: true,
        selectAccount: true,
      });
      expect(res.ok).toBe(true);
      expect(mockStorage.fetchCalendarEventsViaOAuth).toHaveBeenCalledWith(
        365,
        true,
        expect.objectContaining({
          selectAccount: true,
          onProgress: expect.any(Function),
        })
      );
    });

    it('onStartup recreates periodic alarm when missing and runs background sync', async () => {
      mockStorage.getSettings = jest.fn().mockResolvedValue({ hasConnectedCalendar: true });
      expect(env.chrome.alarms._alarms[bg.ALARM_NAME]).toBeUndefined();
      env.chrome.runtime.onStartup._trigger();

      expect(env.chrome.alarms._alarms[bg.ALARM_NAME]).toEqual({
        name: bg.ALARM_NAME,
        periodInMinutes: 1440,
      });
      await new Promise((r) => setTimeout(r, 10));
      expect(mockStorage.fetchCalendarEventsViaOAuth).toHaveBeenCalledWith(
        365,
        false,
        expect.objectContaining({ onProgress: expect.any(Function) })
      );
    });

    it('onStartup preserves existing periodic alarm without recreating it', async () => {
      env.chrome.alarms.create(bg.ALARM_NAME, { periodInMinutes: 720 });
      const createSpy = jest.spyOn(env.chrome.alarms, 'create');

      env.chrome.runtime.onStartup._trigger();
      expect(createSpy).not.toHaveBeenCalled();
    });

    it('onAlarm triggers background sync only for yearly_periodic_sync alarm', async () => {
      mockStorage.getSettings = jest.fn().mockResolvedValue({ hasConnectedCalendar: true });
      env.chrome.alarms.onAlarm._trigger({ name: 'other_alarm' });
      await new Promise((r) => setTimeout(r, 10));
      expect(mockStorage.fetchCalendarEventsViaOAuth).not.toHaveBeenCalled();

      env.chrome.alarms.onAlarm._trigger({ name: bg.ALARM_NAME });
      await new Promise((r) => setTimeout(r, 10));
      expect(mockStorage.fetchCalendarEventsViaOAuth).toHaveBeenCalledWith(
        365,
        false,
        expect.objectContaining({ onProgress: expect.any(Function) })
      );
    });
  });

  describe('performBackgroundSync & badge updates', () => {
    it('sets action badge count for events within 7 days, writes sync status, and saves hasConnectedCalendar', async () => {
      const res = await bg.performBackgroundSync({ interactive: true, openCalendar: true });

      expect(res.ok).toBe(true);
      expect(mockStorage.fetchCalendarEventsViaOAuth).toHaveBeenCalledWith(
        365,
        true,
        expect.objectContaining({ onProgress: expect.any(Function) })
      );
      expect(env.chrome.action._badgeText).toBe('2');
      expect(env.chrome.action._badgeColor).toBe('#e11d48');
      expect(env.chrome.storage._localMap.yearly_sync_status).toMatchObject({
        inProgress: false,
        celebrationCount: 3,
        lastError: null,
      });
      expect(mockStorage.saveSettings).toHaveBeenCalledWith({ hasConnectedCalendar: true });
      expect(env.chrome.windows._focusedWindowId).toBe(10);
    });

    it('clears action badge text when no events are within 7 days', async () => {
      mockStorage.fetchCalendarEventsViaOAuth.mockResolvedValueOnce({
        ok: true,
        data: {
          sync: {
            events: [{ id: 'far-1', recipientName: 'Far', daysUntil: 15 }],
          },
        },
      });

      const res = await bg.performBackgroundSync();
      expect(res.ok).toBe(true);
      expect(env.chrome.action._badgeText).toBe('');
    });

    it('reads saved syncWindowDays and selectedCalendarIds from storage.getSettings()', async () => {
      mockStorage.getSettings = jest.fn().mockResolvedValue({
        syncWindowDays: 90,
        selectedCalendarIds: ['primary', 'family@group.calendar.google.com'],
      });

      const res = await bg.performBackgroundSync({ force: true });
      expect(res.ok).toBe(true);
      expect(mockStorage.fetchCalendarEventsViaOAuth).toHaveBeenCalledWith(
        90,
        false,
        expect.objectContaining({
          selectedCalendarIds: ['primary', 'family@group.calendar.google.com'],
          onProgress: expect.any(Function),
        })
      );
    });

    it('broadcasts stage progress updates via chrome.runtime.sendMessage and updates yearly_sync_status', async () => {
      const broadcastMessages: any[] = [];
      const observedStatuses: any[] = [];
      env.chrome.runtime.sendMessage = jest.fn((msg: any, cb?: () => void) => {
        broadcastMessages.push(msg);
        if (typeof cb === 'function') cb();
      });

      mockStorage.fetchCalendarEventsViaOAuth.mockImplementationOnce(
        async (_days: number, _interactive: boolean, opts: any) => {
          opts.onProgress(null);
          opts.onProgress({ stage: 'auth', label: 'Authenticating...', indeterminate: true });
          observedStatuses.push({ ...env.chrome.storage._localMap.yearly_sync_status });
          opts.onProgress({
            stage: 'enriching',
            label: 'Enriching 1 of 2 celebrations',
            current: 1,
            total: 2,
            percent: 50,
            indeterminate: false,
          });
          observedStatuses.push({ ...env.chrome.storage._localMap.yearly_sync_status });
          return {
            ok: true,
            data: { status: 'ok', sync: { scanned: 2, enriched: 2, events: [] } },
          };
        }
      );

      const res = await bg.performBackgroundSync({ interactive: true, force: true });
      expect(res.ok).toBe(true);
      expect(broadcastMessages).toEqual([
        {
          action: 'sync_progress',
          progress: { stage: 'auth', label: 'Authenticating...', indeterminate: true },
        },
        {
          action: 'sync_progress',
          progress: {
            stage: 'enriching',
            label: 'Enriching 1 of 2 celebrations',
            current: 1,
            total: 2,
            percent: 50,
            indeterminate: false,
          },
        },
      ]);
      expect(observedStatuses[0]).toMatchObject({ inProgress: true, stage: 'auth' });
      expect(observedStatuses[1]).toMatchObject({ inProgress: true, stage: 'enriching' });
    });

    it('records error in yearly_sync_status when fetchCalendarEventsViaOAuth returns ok=false', async () => {
      mockStorage.fetchCalendarEventsViaOAuth.mockResolvedValueOnce({
        ok: false,
        error: 'OAuth consent cancelled',
      });

      const res = await bg.performBackgroundSync({ interactive: true });
      expect(res).toEqual({ ok: false, error: 'OAuth consent cancelled' });
      expect(env.chrome.storage._localMap.yearly_sync_status).toEqual({
        inProgress: false,
        lastError: 'OAuth consent cancelled',
      });
    });

    it('updates badge, LAST_SYNC_AT_KEY, yearly_sync_status, and logs WARN telemetry on partial OAuth sync', async () => {
      const telemetryMock = {
        log: jest.fn(),
        captureError: jest.fn(),
      };
      (global as any).AutoGifterTelemetry = telemetryMock;
      try {
        const failedCalendars = [
          {
            calendarId: 'shared@group.calendar.google.com',
            calendarName: 'Shared Team',
            status: 403,
            error: 'Google Calendar API error (HTTP 403)',
          },
        ];
        mockStorage.fetchCalendarEventsViaOAuth.mockResolvedValueOnce({
          ok: true,
          partialFailure: true,
          failedCalendars,
          calendarsSucceeded: 1,
          data: {
            status: 'ok',
            sync: {
              calendarsScanned: 2,
              calendarsSucceeded: 1,
              partialFailure: true,
              failedCalendars,
              events: [
                {
                  id: 'fresh-1',
                  recipientName: 'Elena',
                  celebrationType: 'birthday',
                  daysUntil: 2,
                },
                {
                  id: 'cached-sec-1',
                  calendarId: 'shared@group.calendar.google.com',
                  recipientName: 'Marcus',
                  celebrationType: 'birthday',
                  daysUntil: 5,
                },
              ],
            },
          },
        });

        const res = await bg.performBackgroundSync({ interactive: false, force: true });

        expect(res.ok).toBe(true);
        expect(res.partialFailure).toBe(true);
        expect(env.chrome.action._badgeText).toBe('2');
        expect(env.chrome.action._badgeColor).toBe('#e11d48');
        expect(typeof env.chrome.storage._localMap[bg.LAST_SYNC_AT_KEY]).toBe('number');
        expect(env.chrome.storage._localMap.yearly_sync_status).toMatchObject({
          inProgress: false,
          celebrationCount: 2,
          lastError: null,
          partialFailure: true,
          failedCalendars,
        });
        expect(typeof env.chrome.storage._localMap.yearly_sync_status.lastSyncTime).toBe('number');
        expect(telemetryMock.captureError).not.toHaveBeenCalled();
        expect(telemetryMock.log).toHaveBeenCalledWith(
          'WARN',
          'BackgroundWorker',
          'Background sync completed with partial calendar failures',
          expect.objectContaining({
            interactive: false,
            days: 365,
            failedCalendars,
            failedCount: 1,
          }),
          null,
          'extension_background'
        );
      } finally {
        delete (global as any).AutoGifterTelemetry;
      }
    });

    it('catches thrown exceptions and persists lastError', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      mockStorage.fetchCalendarEventsViaOAuth.mockRejectedValueOnce(new Error('Network offline'));

      const res = await bg.performBackgroundSync();
      expect(res).toEqual({ ok: false, error: 'Network offline' });
      expect(env.chrome.storage._localMap.yearly_sync_status).toEqual({
        inProgress: false,
        lastError: 'Network offline',
      });
      expect(warnSpy).toHaveBeenCalled();
    });

    it('returns error gracefully when storage module lacks fetchCalendarEventsViaOAuth', async () => {
      bg = loadBackground({});
      const res = await bg.performBackgroundSync();
      expect(res).toEqual({ ok: false, error: 'Storage module unavailable' });
    });

    it('falls back to requiring ./storage.js when AutoGifterStorage global is absent', async () => {
      delete (global as any).AutoGifterStorage;
      delete require.cache[require.resolve('../../extension/background.js')];
      const bgFallback = require('../../extension/background.js');
      (global as any).fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ items: [] }),
      });

      const res = await bgFallback.performBackgroundSync({ interactive: false });
      expect(res.ok).toBe(true);
      delete (global as any).fetch;
    });
  });

  describe('openOrFocusGoogleCalendar', () => {
    it('focuses an existing Google Calendar tab and its window', async () => {
      env.chrome.tabs._mockTabs = [
        { id: 42, windowId: 77, url: 'https://calendar.google.com/calendar/u/0/r' },
      ];
      const tab = await bg.openOrFocusGoogleCalendar();
      expect(tab).toEqual({ id: 42, active: true });
      expect(env.chrome.windows._focusedWindowId).toBe(77);
    });

    it('prioritizes the active Google Calendar tab in the current window before falling back to other tabs', async () => {
      const queryCalls: any[] = [];
      env.chrome.tabs.query = jest.fn((queryInfo: any, cb: (tabs: any[]) => void) => {
        queryCalls.push(queryInfo);
        if (queryInfo && queryInfo.active === true && queryInfo.currentWindow === true) {
          cb([
            {
              id: 88,
              windowId: 99,
              active: true,
              url: 'https://calendar.google.com/calendar/u/1/r',
            },
          ]);
          return;
        }
        cb([
          {
            id: 42,
            windowId: 77,
            active: false,
            url: 'https://calendar.google.com/calendar/u/0/r',
          },
          {
            id: 88,
            windowId: 99,
            active: true,
            url: 'https://calendar.google.com/calendar/u/1/r',
          },
        ]);
      });

      const tab = await bg.openOrFocusGoogleCalendar();
      expect(queryCalls[0]).toEqual({
        url: '*://calendar.google.com/*',
        active: true,
        currentWindow: true,
      });
      expect(tab).toEqual({ id: 88, active: true });
      expect(env.chrome.windows._focusedWindowId).toBe(99);
    });

    it('opens a new Google Calendar tab when none are open', async () => {
      env.chrome.tabs._mockTabs = [];
      const tab = await bg.openOrFocusGoogleCalendar();
      expect(tab).toMatchObject({ url: 'https://calendar.google.com/', active: true });
      expect(env.openedUrls).toContain('https://calendar.google.com/');
    });

    it('opens a new tab when chrome.tabs.query reports runtime.lastError', async () => {
      env.chrome.runtime.lastError = { message: 'Tab query failed' };
      const tab = await bg.openOrFocusGoogleCalendar();
      expect(tab).toMatchObject({ url: 'https://calendar.google.com/' });
      env.chrome.runtime.lastError = null;
    });

    it('returns null when chrome.tabs is unavailable', async () => {
      env.chrome.tabs = undefined;
      const tab = await bg.openOrFocusGoogleCalendar();
      expect(tab).toBeNull();
    });

    it('consumes chrome.runtime.lastError and resolves null when chrome.tabs.create fails', async () => {
      env.chrome.tabs._mockTabs = [];
      let lastErrorReadCount = 0;
      env.chrome.tabs.create = jest.fn((_opts: any, cb?: (tab?: any) => void) => {
        Object.defineProperty(env.chrome.runtime, 'lastError', {
          configurable: true,
          get() {
            lastErrorReadCount += 1;
            return { message: 'Tab creation blocked' };
          },
        });
        if (cb) cb(undefined);
        delete env.chrome.runtime.lastError;
        env.chrome.runtime.lastError = null;
      });

      const tab = await bg.openOrFocusGoogleCalendar();
      expect(tab).toBeNull();
      expect(lastErrorReadCount).toBeGreaterThan(0);
    });

    it('resolves null when chrome.tabs.create throws synchronously', async () => {
      env.chrome.tabs._mockTabs = [];
      env.chrome.tabs.create = jest.fn(() => {
        throw new Error('tabs.create sync throw');
      });

      const tab = await bg.openOrFocusGoogleCalendar();
      expect(tab).toBeNull();
    });

    it('consumes chrome.runtime.lastError, skips windows.update, and resolves null when chrome.tabs.update fails', async () => {
      env.chrome.tabs._mockTabs = [
        { id: 42, windowId: 77, url: 'https://calendar.google.com/calendar/u/0/r' },
      ];
      let lastErrorReadCount = 0;
      const winUpdateSpy = jest.spyOn(env.chrome.windows, 'update');
      env.chrome.tabs.update = jest.fn((_id: number, _props: any, cb?: (tab?: any) => void) => {
        Object.defineProperty(env.chrome.runtime, 'lastError', {
          configurable: true,
          get() {
            lastErrorReadCount += 1;
            return { message: 'No tab with id: 42' };
          },
        });
        if (cb) cb(undefined);
        delete env.chrome.runtime.lastError;
        env.chrome.runtime.lastError = null;
      });

      const tab = await bg.openOrFocusGoogleCalendar();
      expect(tab).toBeNull();
      expect(lastErrorReadCount).toBeGreaterThan(0);
      expect(winUpdateSpy).not.toHaveBeenCalled();
    });

    it('resolves null when chrome.tabs.update throws synchronously', async () => {
      env.chrome.tabs._mockTabs = [
        { id: 42, windowId: 77, url: 'https://calendar.google.com/calendar/u/0/r' },
      ];
      env.chrome.tabs.update = jest.fn(() => {
        throw new Error('tabs.update sync throw');
      });

      const tab = await bg.openOrFocusGoogleCalendar();
      expect(tab).toBeNull();
    });

    it('consumes chrome.runtime.lastError in chrome.windows.update callback without failing tab focus', async () => {
      env.chrome.tabs._mockTabs = [
        { id: 42, windowId: 77, url: 'https://calendar.google.com/calendar/u/0/r' },
      ];
      let lastErrorReadCount = 0;
      env.chrome.windows.update = jest.fn((_winId: number, _info: any, cb?: () => void) => {
        Object.defineProperty(env.chrome.runtime, 'lastError', {
          configurable: true,
          get() {
            lastErrorReadCount += 1;
            return { message: 'No window with id: 77' };
          },
        });
        if (cb) cb();
        delete env.chrome.runtime.lastError;
        env.chrome.runtime.lastError = null;
      });

      const tab = await bg.openOrFocusGoogleCalendar();
      expect(tab).toEqual({ id: 42, active: true });
      expect(lastErrorReadCount).toBeGreaterThan(0);
    });

    it('resolves with the updated tab when chrome.windows.update throws synchronously', async () => {
      env.chrome.tabs._mockTabs = [
        { id: 42, windowId: 77, url: 'https://calendar.google.com/calendar/u/0/r' },
      ];
      env.chrome.windows.update = jest.fn(() => {
        throw new Error('windows.update sync throw');
      });

      const tab = await bg.openOrFocusGoogleCalendar();
      expect(tab).toEqual({ id: 42, active: true });
    });
  });

  describe('chrome.runtime.onMessage bridge', () => {
    it('handles trigger_sync message asynchronously and responds with sync result', async () => {
      const sendResponse = jest.fn();
      const asyncFlag = env.chrome.runtime.onMessage._trigger(
        { action: 'trigger_sync', interactive: true, openCalendar: false },
        {},
        sendResponse
      );
      expect(asyncFlag).toBe(true);

      await new Promise((r) => setTimeout(r, 15));
      expect(sendResponse).toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
    });

    it('handles open_calendar message asynchronously', async () => {
      const sendResponse = jest.fn();
      const asyncFlag = env.chrome.runtime.onMessage._trigger(
        { action: 'open_calendar' },
        {},
        sendResponse
      );
      expect(asyncFlag).toBe(true);

      await new Promise((r) => setTimeout(r, 15));
      expect(sendResponse).toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
    });

    it('ignores non-object or unknown messages', () => {
      const sendResponse = jest.fn();
      expect(env.chrome.runtime.onMessage._trigger(null, {}, sendResponse)).toBe(false);
      expect(
        env.chrome.runtime.onMessage._trigger({ action: 'unknown_action' }, {}, sendResponse)
      ).toBe(false);
      expect(sendResponse).not.toHaveBeenCalled();
    });

    it('forwards explicit days and selectedCalendarIds from sync_calendar_events message', async () => {
      const sendResponse = jest.fn();
      const asyncFlag = env.chrome.runtime.onMessage._trigger(
        {
          action: 'sync_calendar_events',
          interactive: true,
          force: true,
          days: 90,
          selectedCalendarIds: ['primary', 'contacts@group.v.calendar.google.com'],
        },
        {},
        sendResponse
      );
      expect(asyncFlag).toBe(true);

      await new Promise((r) => setTimeout(r, 15));
      expect(mockStorage.fetchCalendarEventsViaOAuth).toHaveBeenCalledWith(
        90,
        true,
        expect.objectContaining({
          selectedCalendarIds: ['primary', 'contacts@group.v.calendar.google.com'],
          onProgress: expect.any(Function),
        })
      );
      expect(sendResponse).toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
    });

    it('handles SUPPRESS_EVENT_REMINDERS and RESTORE_EVENT_REMINDERS messages (success, error, and unavailable storage)', async () => {
      mockStorage.suppressEventReminders = jest.fn().mockResolvedValue({ ok: true });
      mockStorage.restoreEventReminders = jest.fn().mockResolvedValue({ ok: true });

      // 1. SUPPRESS_EVENT_REMINDERS success
      const suppressResp = await new Promise<any>((resolve) => {
        const keepAlive = env.chrome.runtime.onMessage._trigger(
          {
            type: 'SUPPRESS_EVENT_REMINDERS',
            event: { id: 'evt-bg-1', calendarId: 'primary' },
          },
          {},
          resolve
        );
        expect(keepAlive).toBe(true);
      });
      expect(suppressResp).toEqual({ ok: true });
      expect(mockStorage.suppressEventReminders).toHaveBeenCalledWith(
        { id: 'evt-bg-1', calendarId: 'primary' },
        { interactive: false }
      );

      // 2. RESTORE_EVENT_REMINDERS success
      const restoreResp = await new Promise<any>((resolve) => {
        const keepAlive = env.chrome.runtime.onMessage._trigger(
          {
            type: 'RESTORE_EVENT_REMINDERS',
            event: { id: 'evt-bg-1', calendarId: 'primary' },
          },
          {},
          resolve
        );
        expect(keepAlive).toBe(true);
      });
      expect(restoreResp).toEqual({ ok: true });
      expect(mockStorage.restoreEventReminders).toHaveBeenCalledWith(
        { id: 'evt-bg-1', calendarId: 'primary' },
        { interactive: false }
      );

      // 3. Rejection paths
      mockStorage.suppressEventReminders.mockRejectedValueOnce(new Error('Suppress failed'));
      const suppressErr = await new Promise<any>((resolve) => {
        env.chrome.runtime.onMessage._trigger(
          { type: 'SUPPRESS_EVENT_REMINDERS', event: { id: 'evt-bg-2' } },
          {},
          resolve
        );
      });
      expect(suppressErr).toEqual({ ok: false, error: 'Suppress failed' });

      mockStorage.restoreEventReminders.mockRejectedValueOnce(new Error('Restore failed'));
      const restoreErr = await new Promise<any>((resolve) => {
        env.chrome.runtime.onMessage._trigger(
          { type: 'RESTORE_EVENT_REMINDERS', event: { id: 'evt-bg-2' } },
          {},
          resolve
        );
      });
      expect(restoreErr).toEqual({ ok: false, error: 'Restore failed' });

      // 4. Storage helper unavailable fallback
      delete mockStorage.suppressEventReminders;
      delete mockStorage.restoreEventReminders;

      const suppressUnavailable = await new Promise<any>((resolve) => {
        env.chrome.runtime.onMessage._trigger(
          { type: 'SUPPRESS_EVENT_REMINDERS', event: { id: 'evt-bg-3' } },
          {},
          resolve
        );
      });
      expect(suppressUnavailable).toEqual(expect.objectContaining({ ok: false }));

      const restoreUnavailable = await new Promise<any>((resolve) => {
        env.chrome.runtime.onMessage._trigger(
          { type: 'RESTORE_EVENT_REMINDERS', event: { id: 'evt-bg-3' } },
          {},
          resolve
        );
      });
      expect(restoreUnavailable).toEqual(expect.objectContaining({ ok: false }));
    });
  });
});

describe('Background Service Worker sync locks and alarm error handling (extension/background.js)', () => {
  let sessionStore: Record<string, any>;
  let localStore: Record<string, any>;
  let listeners: {
    onInstalled: ((details: any) => void)[];
    onStartup: (() => void)[];
    onAlarm: ((alarm: any) => void)[];
  };
  let mockChrome: any;
  let mockStorage: any;
  let warnSpy: jest.SpyInstance;

  function loadBackground() {
    jest.resetModules();
    return require('../../extension/background.js');
  }

  beforeEach(() => {
    sessionStore = {};
    localStore = {};
    listeners = {
      onInstalled: [],
      onStartup: [],
      onAlarm: [],
    };

    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    mockStorage = {
      fetchCalendarEventsViaOAuth: jest.fn(async () => ({
        ok: true,
        data: { status: 'ok', sync: { scanned: 1, enriched: 1, events: [] } },
      })),
      saveSettings: jest.fn(async () => ({})),
    };
    (global as any).AutoGifterStorage = mockStorage;

    mockChrome = {
      runtime: {
        lastError: null as any,
        onInstalled: {
          addListener: jest.fn((fn: (details: any) => void) => listeners.onInstalled.push(fn)),
        },
        onStartup: {
          addListener: jest.fn((fn: () => void) => listeners.onStartup.push(fn)),
        },
        onMessage: {
          addListener: jest.fn(),
        },
      },
      alarms: {
        create: jest.fn((_name: string, _info: any, cb?: () => void) => {
          if (cb) cb();
        }),
        get: jest.fn((_name: string, cb: (alarm: any) => void) => {
          cb(null);
        }),
        onAlarm: {
          addListener: jest.fn((fn: (alarm: any) => void) => listeners.onAlarm.push(fn)),
        },
      },
      action: {
        setBadgeText: jest.fn(),
        setBadgeBackgroundColor: jest.fn(),
      },
      storage: {
        session: {
          get: jest.fn((keys: string[], cb: (res: Record<string, any>) => void) => {
            const out: Record<string, any> = {};
            for (const k of keys) {
              if (Object.prototype.hasOwnProperty.call(sessionStore, k)) out[k] = sessionStore[k];
            }
            cb(out);
          }),
          set: jest.fn((items: Record<string, any>, cb?: () => void) => {
            Object.assign(sessionStore, items);
            if (cb) cb();
          }),
          remove: jest.fn((keys: string[], cb?: () => void) => {
            for (const k of keys) delete sessionStore[k];
            if (cb) cb();
          }),
        },
        local: {
          set: jest.fn((items: Record<string, any>, cb?: () => void) => {
            Object.assign(localStore, items);
            if (cb) cb();
          }),
        },
      },
    };

    (global as any).chrome = mockChrome;
  });

  afterEach(() => {
    warnSpy.mockRestore();
    delete (global as any).chrome;
    delete (global as any).AutoGifterStorage;
  });

  it('prevents overlapping syncs when onInstalled, onStartup, and onAlarm fire close together', async () => {
    mockStorage.getSettings = jest.fn().mockResolvedValue({ hasConnectedCalendar: true });
    let resolveSync!: (value: any) => void;
    mockStorage.fetchCalendarEventsViaOAuth.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSync = resolve;
        })
    );

    const bg = loadBackground();

    // Fire all three lifecycle triggers back-to-back
    listeners.onInstalled[0]({ reason: 'update' });
    listeners.onStartup[0]();
    listeners.onAlarm[0]({ name: bg.ALARM_NAME });

    // Allow microtasks to settle
    await new Promise((r) => setTimeout(r, 10));

    expect(mockStorage.fetchCalendarEventsViaOAuth).toHaveBeenCalledTimes(1);
    expect(sessionStore[bg.SYNC_LOCK_KEY]).toBeDefined();
    expect(typeof sessionStore[bg.SYNC_LOCK_KEY].lockedAt).toBe('number');

    resolveSync({
      ok: true,
      data: {
        status: 'ok',
        sync: { scanned: 2, enriched: 1, events: [{ id: '1', daysUntil: 2 }] },
      },
    });

    await new Promise((r) => setTimeout(r, 10));

    // Lock should be released after completion
    expect(sessionStore[bg.SYNC_LOCK_KEY]).toBeUndefined();
    expect(mockChrome.action.setBadgeText).toHaveBeenCalledWith({ text: '1' });
  });

  it('skips sync when a fresh session lock exists and recovers when a stale lock timestamp exists', async () => {
    const bg = loadBackground();

    // Active (non-stale) session lock
    sessionStore[bg.SYNC_LOCK_KEY] = {
      lockedAt: Date.now() - 5000,
      lockId: 'other-worker-lock',
    };

    const skippedRes = await bg.performBackgroundSync();
    expect(skippedRes.ok).toBe(false);
    expect(skippedRes.skipped).toBe(true);
    expect(mockStorage.fetchCalendarEventsViaOAuth).not.toHaveBeenCalled();

    // Stale session lock (older than SYNC_LOCK_STALE_MS)
    sessionStore[bg.SYNC_LOCK_KEY] = {
      lockedAt: Date.now() - (bg.SYNC_LOCK_STALE_MS + 10000),
      lockId: 'stale-worker-lock',
    };

    const recoveredRes = await bg.performBackgroundSync();
    expect(recoveredRes.ok).toBe(true);
    expect(mockStorage.fetchCalendarEventsViaOAuth).toHaveBeenCalledTimes(1);
    expect(sessionStore[bg.SYNC_LOCK_KEY]).toBeUndefined();
  });

  it('releases the session lock even if sync throws an error', async () => {
    mockStorage.fetchCalendarEventsViaOAuth.mockRejectedValueOnce(new Error('Network down'));
    const bg = loadBackground();

    const failedRes = await bg.performBackgroundSync();
    expect(failedRes.ok).toBe(false);
    expect(sessionStore[bg.SYNC_LOCK_KEY]).toBeUndefined();

    // Subsequent sync can acquire the lock and succeed
    mockStorage.fetchCalendarEventsViaOAuth.mockResolvedValueOnce({
      ok: true,
      data: { status: 'ok', sync: { scanned: 0, enriched: 0, events: [] } },
    });
    const nextRes = await bg.performBackgroundSync();
    expect(nextRes.ok).toBe(true);
  });

  it('checks chrome.runtime.lastError inside all chrome.alarms callbacks and logs cleanly', async () => {
    mockChrome.alarms.create.mockImplementation((_name: string, _info: any, cb?: () => void) => {
      mockChrome.runtime.lastError = { message: 'Alarm quota exceeded' };
      if (cb) cb();
      mockChrome.runtime.lastError = null;
    });

    mockChrome.alarms.get.mockImplementation((_name: string, cb: (alarm: any) => void) => {
      mockChrome.runtime.lastError = { message: 'Alarm read error' };
      cb(null);
      mockChrome.runtime.lastError = null;
    });

    const bg = loadBackground();

    listeners.onInstalled[0]({ reason: 'update' });
    listeners.onStartup[0]();

    mockChrome.runtime.lastError = { message: 'Alarm dispatch error' };
    listeners.onAlarm[0]({ name: bg.ALARM_NAME });
    mockChrome.runtime.lastError = null;

    await new Promise((r) => setTimeout(r, 10));

    const warnMessages = warnSpy.mock.calls.map((args) => args.join(' '));
    expect(warnMessages.some((m) => m.includes('Alarm quota exceeded'))).toBe(true);
    expect(warnMessages.some((m) => m.includes('Alarm read error'))).toBe(true);
    expect(warnMessages.some((m) => m.includes('Alarm dispatch error'))).toBe(true);
  });

  it('imports core/piiRedactor.js and core/telemetry.js before core/CoreEngine.js and storage.js', () => {
    const importScriptsMock = jest.fn();
    (global as any).importScripts = importScriptsMock;
    try {
      loadBackground();
      expect(importScriptsMock).toHaveBeenCalledWith(
        'core/piiRedactor.js',
        'core/telemetry.js',
        'core/CoreEngine.js',
        'core/partnerConfig.js',
        'shared/chromeStorage.js',
        'shared/runtimeHelpers.js',
        'storage.js'
      );
    } finally {
      delete (global as any).importScripts;
    }
  });

  it('records structured telemetry with surface extension_background for sync lock, performBackgroundSync, and alarm failures', async () => {
    // Provide full chrome.storage.local.get so real telemetry persists locally
    mockChrome.storage.local.get = jest.fn(
      (keys: string[], cb: (res: Record<string, any>) => void) => {
        const out: Record<string, any> = {};
        for (const k of keys) {
          if (Object.prototype.hasOwnProperty.call(localStore, k)) out[k] = localStore[k];
        }
        cb(out);
      }
    );

    jest.resetModules();
    const Telemetry = require('../../extension/core/telemetry.js');
    await Telemetry.clearStoredLogs();
    (global as any).AutoGifterTelemetry = Telemetry;

    try {
      // 1. Alarm failures (onInstalled, onStartup get, onStartup create, onAlarm)
      mockChrome.alarms.create.mockImplementation((_name: string, _info: any, cb?: () => void) => {
        mockChrome.runtime.lastError = { message: 'Alarm create denied' };
        if (cb) cb();
        mockChrome.runtime.lastError = null;
      });
      mockChrome.alarms.get.mockImplementationOnce((_name: string, cb: (alarm: any) => void) => {
        mockChrome.runtime.lastError = { message: 'Alarm get denied' };
        cb(null);
        mockChrome.runtime.lastError = null;
      });

      const bg = loadBackground();

      // 2. Sync lock get/set/remove runtime.lastError & catch failures
      mockChrome.storage.session.get.mockImplementationOnce(
        (_keys: string[], cb: (r: any) => void) => {
          mockChrome.runtime.lastError = { message: 'Session get failed' };
          cb({});
          mockChrome.runtime.lastError = null;
        }
      );
      mockChrome.storage.session.remove.mockImplementationOnce(
        (_keys: string[], cb?: () => void) => {
          mockChrome.runtime.lastError = { message: 'Session remove failed' };
          if (cb) cb();
          mockChrome.runtime.lastError = null;
        }
      );

      // 3. performBackgroundSync non-ok result
      mockStorage.fetchCalendarEventsViaOAuth.mockResolvedValueOnce({
        ok: false,
        error: 'Calendar API 503',
      });
      await bg.performBackgroundSync({ force: true });

      // 4. Sync lock set lastError + performBackgroundSync thrown error
      mockChrome.storage.session.set.mockImplementationOnce((_items: any, cb?: () => void) => {
        mockChrome.runtime.lastError = { message: 'Session set failed' };
        if (cb) cb();
        mockChrome.runtime.lastError = null;
      });
      mockStorage.fetchCalendarEventsViaOAuth.mockRejectedValueOnce(
        new Error('OAuth network timeout')
      );
      await bg.performBackgroundSync({ force: true });

      // 5. Sync lock acquire & release catch errors
      mockChrome.storage.session.get.mockImplementationOnce(() => {
        throw new Error('Session get threw');
      });
      mockChrome.storage.session.remove.mockImplementationOnce(() => {
        throw new Error('Session remove threw');
      });
      await bg.performBackgroundSync({ force: true });

      // Trigger alarm hooks
      listeners.onInstalled[0]({ reason: 'update' });
      listeners.onStartup[0]();
      // Second startup call where alarms.get succeeds with null and alarms.create fails
      listeners.onStartup[0]();
      mockChrome.runtime.lastError = { message: 'Alarm dispatch failed' };
      listeners.onAlarm[0]({ name: bg.ALARM_NAME });
      mockChrome.runtime.lastError = null;

      await new Promise((r) => setTimeout(r, 15));
      await Telemetry.flush();

      const stored = await Telemetry.getStoredLogs();
      expect(stored.length).toBeGreaterThanOrEqual(8);
      expect(stored.every((entry: any) => entry.surface === 'extension_background')).toBe(true);
      const messages = stored.map((entry: any) => entry.message).join(' | ');
      expect(messages).toContain('Calendar API 503');
      expect(messages).toContain('OAuth network timeout');
      expect(messages).toContain('Session get failed');
      expect(messages).toContain('Session set failed');
      expect(messages).toContain('Session remove failed');
      expect(messages).toContain('Session get threw');
      expect(messages).toContain('Session remove threw');
      expect(messages).toContain('Alarm create denied');
      expect(messages).toContain('Alarm get denied');
      expect(messages).toContain('Alarm dispatch failed');
    } finally {
      delete (global as any).AutoGifterTelemetry;
    }
  });

  it('filters ignored events from background sync results and cooldown cache before updating toolbar badge', async () => {
    const ignoredList = [
      { id: 'evt-ignored', title: 'Ignored Birthday', normalizedTitle: 'ignored birthday' },
    ];
    const mockStorage = {
      getSettings: jest.fn().mockResolvedValue({ syncWindowDays: 365 }),
      saveSettings: jest.fn().mockResolvedValue(true),
      getIgnoredEvents: jest.fn().mockResolvedValue(ignoredList),
      isEventIgnored: jest.fn((ev: any, list: any[]) => list.some((entry) => entry.id === ev.id)),
      fetchCalendarEventsViaOAuth: jest.fn().mockResolvedValue({
        ok: true,
        data: {
          sync: {
            events: [
              { id: 'evt-ignored', recipientName: 'Ignored', daysUntil: 1 },
              { id: 'evt-keep', recipientName: 'Sarah', daysUntil: 2 },
            ],
          },
        },
      }),
    };

    const localStore: Record<string, any> = {
      autogifter_cached_celebrations: [
        { id: 'evt-ignored', recipientName: 'Ignored', daysUntil: 1 },
        { id: 'evt-keep', recipientName: 'Sarah', daysUntil: 2 },
      ],
    };
    const mockChrome: any = {
      runtime: {
        lastError: null,
        onMessage: { addListener: jest.fn() },
        onInstalled: { addListener: jest.fn() },
        onStartup: { addListener: jest.fn() },
        sendMessage: jest.fn(),
      },
      alarms: { create: jest.fn(), get: jest.fn(), onAlarm: { addListener: jest.fn() } },
      action: { setBadgeText: jest.fn(), setBadgeBackgroundColor: jest.fn() },
      tabs: { query: jest.fn(), create: jest.fn(), update: jest.fn() },
      storage: {
        local: {
          get: jest.fn((keys: string[], cb: (res: any) => void) => {
            const out: Record<string, any> = {};
            for (const k of keys) out[k] = localStore[k];
            cb(out);
          }),
          set: jest.fn((items: any, cb?: () => void) => {
            Object.assign(localStore, items);
            if (cb) cb();
          }),
        },
        session: {
          get: jest.fn((_k: string[], cb: (res: any) => void) => cb({})),
          set: jest.fn((_i: any, cb?: () => void) => {
            if (cb) cb();
          }),
          remove: jest.fn((_k: string[], cb?: () => void) => {
            if (cb) cb();
          }),
        },
      },
    };

    (global as any).chrome = mockChrome;
    (global as any).AutoGifterStorage = mockStorage;
    jest.resetModules();
    const bg = require('../../extension/background.js');

    // Live forced sync filters out ignored event
    const liveRes = await bg.performBackgroundSync({ force: true, interactive: false });
    expect(liveRes.ok).toBe(true);
    expect(liveRes.data.sync.events).toHaveLength(1);
    expect(liveRes.data.sync.events[0].id).toBe('evt-keep');
    expect(mockChrome.action.setBadgeText).toHaveBeenCalledWith({ text: '1' });

    // Non-forced cooldown cache path also filters out ignored event
    const cachedRes = await bg.performBackgroundSync({ force: false, interactive: false });
    expect(cachedRes.ok).toBe(true);
    expect(cachedRes.fromCache).toBe(true);
    expect(cachedRes.data.sync.events).toHaveLength(1);
    expect(cachedRes.data.sync.events[0].id).toBe('evt-keep');
  });

  it('clears toolbar badge when showBadge is false or remindersMuted is true and keeps it empty across background syncs', async () => {
    const bg = loadBackground();
    const urgentEvents = [{ id: 'ev-urgent', daysUntil: 2, recipientName: 'Sam' }];

    // 1. Direct updateToolbarBadge checks
    bg.updateToolbarBadge(urgentEvents, { showBadge: false, remindersMuted: false });
    expect(mockChrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: '' });

    bg.updateToolbarBadge(urgentEvents, { showBadge: true, remindersMuted: true });
    expect(mockChrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: '' });

    bg.updateToolbarBadge(urgentEvents, { showBadge: true, remindersMuted: false });
    expect(mockChrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: '1' });

    // 2. Live performBackgroundSync with showBadge: false keeps badge empty
    mockChrome.action.setBadgeText.mockClear();
    mockStorage.getSettings = jest.fn().mockResolvedValue({
      syncWindowDays: 365,
      autoEnrichCalendar: false,
      showBadge: false,
      remindersMuted: false,
    });
    mockStorage.fetchCalendarEventsViaOAuth.mockResolvedValue({
      ok: true,
      data: {
        status: 'ok',
        sync: { scanned: 1, enriched: 0, events: urgentEvents },
      },
    });

    const liveRes = await bg.performBackgroundSync({ interactive: false, force: true });
    expect(liveRes.ok).toBe(true);
    expect(mockChrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: '' });

    // 3. Cooldown cache-hit performBackgroundSync with remindersMuted: true keeps badge empty
    mockChrome.action.setBadgeText.mockClear();
    mockStorage.fetchCalendarEventsViaOAuth.mockClear();
    mockChrome.storage.local.get = jest.fn(
      (keys: string[], cb: (res: Record<string, any>) => void) => {
        const out: Record<string, any> = {};
        for (const k of keys) {
          if (Object.prototype.hasOwnProperty.call(localStore, k)) out[k] = localStore[k];
        }
        cb(out);
      }
    );
    mockStorage.getSettings = jest.fn().mockResolvedValue({
      syncWindowDays: 365,
      autoEnrichCalendar: false,
      showBadge: true,
      remindersMuted: true,
    });
    mockStorage.getCachedCelebrationsAsync = jest.fn().mockResolvedValue(urgentEvents);
    localStore[bg.LAST_SYNC_AT_KEY] = Date.now();

    const cachedRes = await bg.performBackgroundSync({ interactive: false, force: false });
    expect(cachedRes.ok).toBe(true);
    expect(cachedRes.fromCache).toBe(true);
    expect(mockStorage.fetchCalendarEventsViaOAuth).not.toHaveBeenCalled();
    expect(mockChrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: '' });
  });

  it('excludes sent and dismissed celebrations from updateToolbarBadge and recalculates on storage changes', async () => {
    const storageListeners: Array<(changes: Record<string, any>) => void> = [];
    mockChrome.storage.onChanged = {
      addListener: jest.fn((fn: (changes: Record<string, any>) => void) => {
        storageListeners.push(fn);
      }),
    };

    const bg = loadBackground();
    const events = [
      { id: 'ev-active', title: "Sarah's Birthday", daysUntil: 2, date: '2026-12-31' },
      {
        id: 'ev-sent-flag',
        title: "Alex's Birthday",
        daysUntil: 3,
        date: '2026-12-31',
        giftSent: true,
      },
      { id: 'ev-sent-hist', title: "Maya's Birthday", daysUntil: 4, date: '2026-12-31' },
      { id: 'ev-dismissed', title: 'Team Birthday', daysUntil: 1, date: '2026-12-31' },
      { id: 'ev-far', title: "Liam's Birthday", daysUntil: 20, date: '2027-01-19' },
    ];

    // Direct call with giftHistory & ignoredEvents (no storage helper needed)
    bg.updateToolbarBadge(
      events,
      { showBadge: true, remindersMuted: false },
      {
        storage: {},
        giftHistory: [{ eventId: 'ev-sent-hist', year: 2026, status: 'sent' }],
        ignoredEvents: [{ id: 'ev-dismissed', title: 'Team Birthday' }],
      }
    );
    expect(mockChrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: '1' });

    // Trigger recalculation via chrome.storage.onChanged when gift history updates
    mockChrome.action.setBadgeText.mockClear();
    localStore['autogifter_cached_celebrations'] = events;
    mockStorage.getSettings = jest
      .fn()
      .mockResolvedValue({ showBadge: true, remindersMuted: false });
    mockStorage.getCelebrationHistory = jest.fn().mockResolvedValue([
      { eventId: 'ev-sent-hist', year: 2026, status: 'sent' },
      { eventId: 'ev-active', year: 2026, status: 'sent' },
    ]);
    mockStorage.getIgnoredEvents = jest
      .fn()
      .mockResolvedValue([{ id: 'ev-dismissed', title: 'Team Birthday' }]);
    mockStorage.getGiftSentRecord = jest.fn(
      (ev: any, list: any[]) => list.find((r) => r.eventId === ev.id) || null
    );
    mockStorage.isEventIgnored = jest.fn((ev: any, list: any[]) =>
      list.some((i) => i.id === ev.id)
    );

    expect(storageListeners.length).toBeGreaterThan(0);
    storageListeners[0]({ autogifter_gift_history: { newValue: [] } });
    await new Promise((r) => setTimeout(r, 20));
    expect(mockChrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: '' });
  });

  it('uses prebuilt giftHistoryIndex and ignoredEventsIndex in updateToolbarBadge without per-event linear scans', () => {
    const realStorage = require('../../extension/storage.js');
    const buildHistorySpy = jest.spyOn(realStorage, 'buildGiftHistoryIndex');
    const lookupHistorySpy = jest.spyOn(realStorage, 'lookupGiftSentRecordInIndex');
    const linearHistorySpy = jest.spyOn(realStorage, 'getGiftSentRecord');
    const buildIgnoredSpy = jest.spyOn(realStorage, 'buildIgnoredEventsIndex');
    const lookupIgnoredSpy = jest.spyOn(realStorage, 'isEventIgnoredInIndex');
    const linearIgnoredSpy = jest.spyOn(realStorage, 'isEventIgnored');

    try {
      const bg = loadBackground();
      const events = [
        {
          id: 'ev-active-1',
          recipientName: 'Sarah',
          title: "Sarah's Birthday",
          daysUntil: 2,
          date: '2026-12-31',
        },
        {
          id: 'ev-sent-id',
          recipientName: 'Maya',
          title: "Maya's Birthday",
          daysUntil: 3,
          date: '2026-12-31',
        },
        {
          id: 'ev-sent-name',
          recipientName: 'Liam',
          title: "Liam's Birthday",
          daysUntil: 4,
          date: '2026-12-31',
        },
        {
          id: 'ev-undone',
          recipientName: 'Noah',
          title: "Noah's Birthday",
          daysUntil: 1,
          date: '2026-12-31',
        },
        {
          id: 'rec-ign_20261231',
          recipientName: 'Team',
          title: 'Standup Birthday',
          daysUntil: 2,
          date: '2026-12-31',
        },
        {
          id: 'ev-ign-title',
          recipientName: 'Office',
          title: 'Weekly\u200B Team Birthday',
          daysUntil: 1,
          date: '2026-12-31',
        },
      ];
      const giftHistory = [
        { eventId: 'ev-sent-id', recipientName: 'Maya', eventDate: '2026-12-31', year: 2026 },
        { eventId: '', recipientName: 'Liam', eventDate: '2026-12-31', year: 2026 },
        {
          eventId: 'ev-undone',
          recipientName: 'Noah',
          eventDate: '2026-12-31',
          year: 2026,
          status: 'undone',
        },
      ];
      const ignoredEvents = [
        { id: 'rec-ign', title: 'Recurring Ignored', normalizedTitle: 'recurring ignored' },
        { id: '', title: 'Weekly Team Birthday', normalizedTitle: 'weekly team birthday' },
      ];

      bg.updateToolbarBadge(
        events,
        { showBadge: true, remindersMuted: false },
        {
          storage: realStorage,
          giftHistory,
          ignoredEvents,
        }
      );

      // Active events remaining: ev-active-1 and ev-undone => count 2
      expect(mockChrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: '2' });
      expect(buildHistorySpy).toHaveBeenCalledTimes(1);
      expect(buildIgnoredSpy).toHaveBeenCalledTimes(1);
      expect(lookupHistorySpy).toHaveBeenCalledTimes(6);
      expect(lookupIgnoredSpy).toHaveBeenCalledTimes(4);
      expect(linearHistorySpy).toHaveBeenCalledTimes(0);
      expect(linearIgnoredSpy).toHaveBeenCalledTimes(0);
    } finally {
      buildHistorySpy.mockRestore();
      lookupHistorySpy.mockRestore();
      linearHistorySpy.mockRestore();
      buildIgnoredSpy.mockRestore();
      lookupIgnoredSpy.mockRestore();
      linearIgnoredSpy.mockRestore();
    }
  });

  it('skips redundant getIgnoredEvents read after fetchCalendarEventsViaOAuth and uses filterIgnoredCelebrations on cooldown cache', async () => {
    const ignoredList = [
      { id: 'evt-ignored', title: 'Ignored Birthday', normalizedTitle: 'ignored birthday' },
    ];
    const filterIgnoredCelebrations = jest.fn((events: any[], list: any[]) =>
      events.filter((ev) => !list.some((entry) => entry.id === ev.id))
    );
    const isEventIgnored = jest.fn((ev: any, list: any[]) =>
      list.some((entry) => entry.id === ev.id)
    );
    const getIgnoredEvents = jest.fn().mockResolvedValue(ignoredList);

    mockStorage.getSettings = jest.fn().mockResolvedValue({ syncWindowDays: 365 });
    mockStorage.getCelebrationHistory = jest.fn().mockResolvedValue([]);
    mockStorage.getIgnoredEvents = getIgnoredEvents;
    mockStorage.filterIgnoredCelebrations = filterIgnoredCelebrations;
    mockStorage.isEventIgnored = isEventIgnored;
    mockStorage.fetchCalendarEventsViaOAuth = jest.fn().mockResolvedValue({
      ok: true,
      source: 'oauth',
      ignoredFiltered: true,
      data: {
        sync: {
          source: 'oauth',
          ignoredFiltered: true,
          events: [{ id: 'evt-keep', recipientName: 'Sarah', daysUntil: 2 }],
        },
      },
    });
    localStore['autogifter_cached_celebrations'] = [
      { id: 'evt-ignored', recipientName: 'Ignored', daysUntil: 1 },
      { id: 'evt-keep', recipientName: 'Sarah', daysUntil: 2 },
    ];

    const bg = loadBackground();

    // Live forced OAuth sync should NOT call getIgnoredEvents or filterIgnoredCelebrations again
    const liveRes = await bg.performBackgroundSync({ force: true, interactive: false });
    expect(liveRes.ok).toBe(true);
    expect(liveRes.data.sync.events).toHaveLength(1);
    expect(liveRes.data.sync.events[0].id).toBe('evt-keep');
    expect(getIgnoredEvents).toHaveBeenCalledTimes(0);
    expect(filterIgnoredCelebrations).toHaveBeenCalledTimes(0);
    expect(isEventIgnored).toHaveBeenCalledTimes(0);

    // Non-forced cooldown cache path should filter via storage.filterIgnoredCelebrations (not linear isEventIgnored)
    mockChrome.storage.local.get = jest.fn(
      (keys: string[], cb: (res: Record<string, any>) => void) => {
        const out: Record<string, any> = {};
        for (const k of keys) {
          if (Object.prototype.hasOwnProperty.call(localStore, k)) out[k] = localStore[k];
        }
        cb(out);
      }
    );
    mockStorage.getCachedCelebrationsAsync = jest.fn().mockResolvedValue([
      { id: 'evt-ignored', recipientName: 'Ignored', daysUntil: 1 },
      { id: 'evt-keep', recipientName: 'Sarah', daysUntil: 2 },
    ]);
    localStore[bg.LAST_SYNC_AT_KEY] = Date.now();
    const cachedRes = await bg.performBackgroundSync({ force: false, interactive: false });
    expect(cachedRes.ok).toBe(true);
    expect(cachedRes.fromCache).toBe(true);
    expect(cachedRes.data.sync.events).toHaveLength(1);
    expect(cachedRes.data.sync.events[0].id).toBe('evt-keep');
    expect(getIgnoredEvents).toHaveBeenCalledTimes(1);
    expect(filterIgnoredCelebrations).toHaveBeenCalledTimes(1);
    expect(isEventIgnored).toHaveBeenCalledTimes(0);
  });

  it('writes yearly_sync_status only on stage transitions and coalesces rapid same-stage IPC broadcasts', async () => {
    const syncStatusWrites: any[] = [];
    const origSet = mockChrome.storage.local.set;
    mockChrome.storage.local.set = jest.fn((obj: Record<string, any>, cb?: () => void) => {
      if (obj && obj.yearly_sync_status) {
        syncStatusWrites.push({ ...obj.yearly_sync_status });
      }
      return origSet(obj, cb);
    });

    const broadcastMessages: any[] = [];
    mockChrome.runtime.sendMessage = jest.fn((msg: any, cb?: () => void) => {
      broadcastMessages.push(msg);
      if (typeof cb === 'function') cb();
    });

    mockStorage.fetchCalendarEventsViaOAuth.mockImplementationOnce(
      async (_days: number, _interactive: boolean, opts: any) => {
        opts.onProgress({ stage: 'auth', label: 'Authenticating...', indeterminate: true });
        opts.onProgress({ stage: 'fetching', label: 'Fetching...', indeterminate: true });
        for (let i = 1; i <= 100; i += 1) {
          opts.onProgress({
            stage: 'enriching',
            label: `Enriching ${i} of 100 celebrations`,
            indeterminate: false,
            current: i,
            total: 100,
            percent: i,
          });
        }
        opts.onProgress({
          stage: 'complete',
          label: 'Sync complete!',
          indeterminate: false,
          percent: 100,
        });
        return {
          ok: true,
          data: { status: 'ok', sync: { scanned: 100, enriched: 100, events: [] } },
        };
      }
    );

    const bg = loadBackground();
    const res = await bg.performBackgroundSync({ interactive: true, force: true });
    expect(res.ok).toBe(true);

    // Only 1 yearly_sync_status write for the 'enriching' stage across 100 callbacks
    const enrichingStorageWrites = syncStatusWrites.filter((s) => s.stage === 'enriching');
    expect(enrichingStorageWrites).toHaveLength(1);
    expect(syncStatusWrites.map((s) => s.stage).filter(Boolean)).toEqual([
      'auth',
      'fetching',
      'enriching',
      'complete',
    ]);

    // Stage transitions + 100% progress flush immediately; rapid intermediate updates are coalesced
    expect(broadcastMessages.map((m) => m.progress.stage)).toEqual([
      'auth',
      'fetching',
      'enriching',
      'enriching',
      'complete',
    ]);
    expect(broadcastMessages[2].progress.current).toBe(1);
    expect(broadcastMessages[3].progress.current).toBe(100);
  });

  it('delivers coalesced same-stage progress after the throttle window and cancels pending timers on failure or rejection', async () => {
    jest.useFakeTimers();
    try {
      const broadcastMessages: any[] = [];
      mockChrome.runtime.sendMessage = jest.fn((msg: any, cb?: () => void) => {
        broadcastMessages.push(msg);
        if (typeof cb === 'function') cb();
      });

      // 1. Coalesces rapid intermediate updates and flushes latest after 100ms, then cancels pending timer on ok:false
      mockStorage.fetchCalendarEventsViaOAuth.mockImplementationOnce(
        async (_days: number, _interactive: boolean, opts: any) => {
          opts.onProgress({
            stage: 'enriching',
            label: 'Enriching 1 of 10 celebrations',
            indeterminate: false,
            current: 1,
            total: 10,
            percent: 10,
          });
          opts.onProgress({
            stage: 'enriching',
            label: 'Enriching 2 of 10 celebrations',
            indeterminate: false,
            current: 2,
            total: 10,
            percent: 20,
          });
          opts.onProgress({
            stage: 'enriching',
            label: 'Enriching 3 of 10 celebrations',
            indeterminate: false,
            current: 3,
            total: 10,
            percent: 30,
          });
          // Only 1/10 sent immediately; 2/10 and 3/10 coalesced
          expect(broadcastMessages.map((m) => m.progress.current)).toEqual([1]);

          jest.advanceTimersByTime(100);
          // Latest coalesced update (3/10) flushed; 2/10 was skipped
          expect(broadcastMessages.map((m) => m.progress.current)).toEqual([1, 3]);

          // Queue another update and fail immediately before timer fires
          opts.onProgress({
            stage: 'enriching',
            label: 'Enriching 4 of 10 celebrations',
            indeterminate: false,
            current: 4,
            total: 10,
            percent: 40,
          });
          return { ok: false, error: 'Calendar quota exceeded' };
        }
      );

      const bg = loadBackground();
      const failRes = await bg.performBackgroundSync({ interactive: true, force: true });
      expect(failRes).toEqual({ ok: false, error: 'Calendar quota exceeded' });

      // Advancing timers after sync failure must NOT emit stale 4/10 progress
      jest.advanceTimersByTime(500);
      expect(broadcastMessages.map((m) => m.progress.current)).toEqual([1, 3]);

      // 2. Pending timer is also cancelled when fetchCalendarEventsViaOAuth rejects
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      broadcastMessages.length = 0;
      mockStorage.fetchCalendarEventsViaOAuth.mockImplementationOnce(
        async (_days: number, _interactive: boolean, opts: any) => {
          opts.onProgress({
            stage: 'enriching',
            label: 'Enriching 1 of 10 celebrations',
            indeterminate: false,
            current: 1,
            total: 10,
            percent: 10,
          });
          opts.onProgress({
            stage: 'enriching',
            label: 'Enriching 2 of 10 celebrations',
            indeterminate: false,
            current: 2,
            total: 10,
            percent: 20,
          });
          throw new Error('Network aborted');
        }
      );

      const errRes = await bg.performBackgroundSync({ interactive: true, force: true });
      expect(errRes).toEqual({ ok: false, error: 'Network aborted' });
      jest.advanceTimersByTime(500);
      expect(broadcastMessages.map((m) => m.progress.current)).toEqual([1]);
      warnSpy.mockRestore();
    } finally {
      jest.useRealTimers();
    }
  });

  it('performs O(1) yearly_sync_status writes and IPC broadcasts end-to-end for 100 already-enriched celebrations', async () => {
    const syncStatusWrites: any[] = [];
    const origSet = mockChrome.storage.local.set;
    mockChrome.storage.local.set = jest.fn((obj: Record<string, any>, cb?: () => void) => {
      if (obj && obj.yearly_sync_status) {
        syncStatusWrites.push({ ...obj.yearly_sync_status });
      }
      return origSet(obj, cb);
    });

    const broadcastMessages: any[] = [];
    mockChrome.runtime.sendMessage = jest.fn((msg: any, cb?: () => void) => {
      broadcastMessages.push(msg);
      if (typeof cb === 'function') cb();
    });

    mockChrome.storage.local.get = jest.fn((keys: any, cb: (res: Record<string, any>) => void) => {
      const keyList = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, any> = {};
      for (const k of keyList) {
        if (Object.prototype.hasOwnProperty.call(localStore, k)) out[k] = localStore[k];
      }
      cb(out);
    });
    mockChrome.identity = {
      getAuthToken: jest.fn((_opts: any, cb: (token: string | null) => void) => cb('valid-token')),
    };
    mockChrome.storage.sync = {
      get: jest.fn((_keys: any, cb: (res: any) => void) =>
        cb({ autoEnrichBackground: true, autoEnrichOnSync: true, reminders: [7, 3] })
      ),
      set: jest.fn((_obj: any, cb?: () => void) => cb && cb()),
      remove: jest.fn((_keys: any, cb?: () => void) => cb && cb()),
    };

    jest.resetModules();
    (global as any).AutoGifterCore = require('../../extension/core/CoreEngine.js');
    const realStorage = require('../../extension/storage.js');
    const now = new Date();
    const inFiveDays = realStorage.formatLocalDateString(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() + 5)
    );
    const items = Array.from({ length: 100 }, (_, idx) => ({
      id: `evt-e2e-${idx + 1}`,
      summary: `Guest${idx + 1}'s Birthday`,
      description: '<!-- autogifter:start -->\nYearly links\n<!-- autogifter:end -->',
      start: { date: inFiveDays },
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'popup', minutes: 9420 },
          { method: 'popup', minutes: 3660 },
        ],
      },
    }));

    (global as any).fetch = jest.fn(async (url: string) => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () =>
        url.includes('/users/me/calendarList')
          ? { items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }] }
          : { items },
    }));

    try {
      (global as any).AutoGifterStorage = realStorage;
      delete require.cache[require.resolve('../../extension/background.js')];
      const bg = require('../../extension/background.js');

      const res = await bg.performBackgroundSync({ interactive: true, force: true });
      expect(res.ok).toBe(true);
      expect(res.data.sync.alreadyEnrichedCount).toBe(100);

      // O(1) storage writes for enriching stage and O(1) IPC broadcasts
      const enrichingWrites = syncStatusWrites.filter((s) => s.stage === 'enriching');
      expect(enrichingWrites).toHaveLength(1);
      expect(broadcastMessages.map((m) => m.progress.stage)).toEqual([
        'auth',
        'fetching',
        'enriching',
        'complete',
      ]);
      expect(broadcastMessages[2].progress).toEqual({
        stage: 'enriching',
        label: 'Enriching 100 of 100 celebrations',
        indeterminate: false,
        current: 100,
        total: 100,
        percent: 100,
      });
    } finally {
      delete (global as any).fetch;
      delete (global as any).AutoGifterCore;
    }
  });
});

describe('Background sync failure cache preservation, cooldown bypass, and timeout settlement', () => {
  let env: ReturnType<typeof setupMockEnvironment>;
  let bg: any;
  let mockStorage: any;

  function loadBackground(storageOverride?: any) {
    jest.resetModules();
    delete (global as any).AutoGifterStorage;
    (global as any).AutoGifterStorage =
      storageOverride !== undefined ? storageOverride : mockStorage;
    return require('../../extension/background.js');
  }

  beforeEach(() => {
    env = setupMockEnvironment();
    mockStorage = {
      fetchCalendarEventsViaOAuth: jest.fn(),
      saveSettings: jest.fn().mockResolvedValue({}),
      getSettings: jest.fn().mockResolvedValue({ syncWindowDays: 365 }),
      getCelebrationHistory: jest.fn().mockResolvedValue([]),
      getIgnoredEvents: jest.fn().mockResolvedValue([]),
      isEventIgnored: jest.fn().mockReturnValue(false),
    };
    bg = loadBackground();
  });

  afterEach(() => {
    jest.useRealTimers();
    delete (global as any).fetch;
    delete (global as any).AutoGifterStorage;
    delete (global as any).AutoGifterCore;
    jest.restoreAllMocks();
  });

  it('preserves existing toolbar badge and cached celebrations and skips autogifter_last_sync_at on failure', async () => {
    const existingCached = [
      { id: 'c1', recipientName: 'Sarah', celebrationType: 'birthday', daysUntil: 2 },
      { id: 'c2', recipientName: 'Alex', celebrationType: 'anniversary', daysUntil: 5 },
    ];
    env.chrome.storage._localMap.autogifter_cached_celebrations = existingCached;
    env.chrome.action._badgeText = '2';

    mockStorage.fetchCalendarEventsViaOAuth.mockResolvedValueOnce({
      ok: false,
      error: 'Google Calendar API error (HTTP 500)',
    });

    const failedRes = await bg.performBackgroundSync({ interactive: false });

    expect(failedRes).toEqual({
      ok: false,
      error: 'Google Calendar API error (HTTP 500)',
    });
    expect(env.chrome.action._badgeText).toBe('2');
    expect(env.chrome.storage._localMap.autogifter_cached_celebrations).toEqual(existingCached);
    expect(env.chrome.storage._localMap[bg.LAST_SYNC_AT_KEY]).toBeUndefined();
    expect(env.chrome.storage._localMap.yearly_sync_status).toEqual({
      inProgress: false,
      lastError: 'Google Calendar API error (HTTP 500)',
    });
  });

  it('bypasses SYNC_COOLDOWN_MS immediately after a failed sync so non-forced retry runs fresh OAuth sync', async () => {
    const existingCached = [
      { id: 'c1', recipientName: 'Sarah', celebrationType: 'birthday', daysUntil: 2 },
    ];
    env.chrome.storage._localMap.autogifter_cached_celebrations = existingCached;
    env.chrome.action._badgeText = '1';

    mockStorage.fetchCalendarEventsViaOAuth
      .mockResolvedValueOnce({
        ok: false,
        error: 'Google Calendar API error: Failed to fetch',
      })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          status: 'ok',
          sync: {
            scanned: 2,
            enriched: 2,
            events: [
              { id: 'c1', recipientName: 'Sarah', celebrationType: 'birthday', daysUntil: 2 },
              { id: 'c2', recipientName: 'Jordan', celebrationType: 'birthday', daysUntil: 4 },
            ],
          },
        },
      });

    // 1. First non-forced sync fails -> does not write autogifter_last_sync_at
    const firstRes = await bg.performBackgroundSync({ interactive: false });
    expect(firstRes.ok).toBe(false);
    expect(env.chrome.storage._localMap[bg.LAST_SYNC_AT_KEY]).toBeUndefined();
    expect(env.chrome.action._badgeText).toBe('1');

    // 2. Immediate non-forced retry must NOT return fromCache: true; it calls OAuth again
    const secondRes = await bg.performBackgroundSync({ interactive: false });
    expect(secondRes.ok).toBe(true);
    expect(secondRes.fromCache).toBeUndefined();
    expect(mockStorage.fetchCalendarEventsViaOAuth).toHaveBeenCalledTimes(2);
    expect(env.chrome.action._badgeText).toBe('2');
    expect(typeof env.chrome.storage._localMap[bg.LAST_SYNC_AT_KEY]).toBe('number');
  });

  it('aborts a stalled Google Calendar fetch on timeout and settles inFlightSyncPromise cleanly', async () => {
    jest.useFakeTimers();
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    env.chrome.identity._mockToken = 'timeout-bg-token';
    const existingCached = [
      { id: 'cached-bg-1', recipientName: 'Maya', celebrationType: 'birthday', daysUntil: 3 },
    ];
    env.chrome.storage._localMap.autogifter_cached_celebrations = existingCached;
    env.chrome.action._badgeText = '1';

    jest.resetModules();
    (global as any).AutoGifterCore = require('../../extension/core/CoreEngine.js');
    const realStorage = require('../../extension/storage.js');
    (global as any).AutoGifterStorage = realStorage;
    const realBg = require('../../extension/background.js');

    let stalledAttempts = 0;
    (global as any).fetch = jest.fn((url: string, opts?: any) => {
      if (url.includes('/users/me/calendarList')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: async () => ({
            items: [
              { id: 'alice@example.com', primary: true, selected: true, accessRole: 'owner' },
            ],
          }),
        });
      }
      stalledAttempts += 1;
      return new Promise((_resolve, reject) => {
        if (opts && opts.signal) {
          opts.signal.addEventListener('abort', () => {
            const abortErr = new Error('The operation was aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        }
      });
    });

    const firstSyncPromise = realBg.performBackgroundSync({ interactive: false });
    await jest.runAllTimersAsync();
    const firstRes = await firstSyncPromise;

    expect(stalledAttempts).toBe(realStorage.MAX_BACKOFF_RETRIES + 1);
    expect(firstRes.ok).toBe(false);
    expect(firstRes.error).toContain('timed out');
    expect(env.chrome.action._badgeText).toBe('1');
    expect(env.chrome.storage._localMap.autogifter_cached_celebrations).toEqual(existingCached);
    expect(env.chrome.storage._localMap[realBg.LAST_SYNC_AT_KEY]).toBeUndefined();
    expect(warnSpy).toHaveBeenCalled();

    // Verify inFlightSyncPromise and sync lock were released so a subsequent non-forced sync runs
    const futureDate = realStorage.formatLocalDateString(
      new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
    );
    (global as any).fetch = jest.fn(async (url: string) => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () =>
        url.includes('/users/me/calendarList')
          ? {
              items: [
                { id: 'alice@example.com', primary: true, selected: true, accessRole: 'owner' },
              ],
            }
          : {
              items: [
                {
                  id: 'evt-after-timeout',
                  summary: "Maya's Birthday",
                  start: { date: futureDate },
                },
              ],
            },
    }));

    const recoveryRes = await realBg.performBackgroundSync({ interactive: false });
    expect(recoveryRes.ok).toBe(true);
    expect(recoveryRes.fromCache).toBeUndefined();
    expect(recoveryRes.data.sync.events).toHaveLength(1);
    expect(recoveryRes.data.sync.events[0].id).toBe('evt-after-timeout');
  });
});

describe('Overdue badge counts and snooze wake alarms (extension/background.js)', () => {
  let env: ReturnType<typeof setupMockEnvironment>;
  let bg: any;
  let mockStorage: any;

  function loadBackground(storageOverride?: any) {
    jest.resetModules();
    delete (global as any).AutoGifterStorage;
    (global as any).AutoGifterStorage =
      storageOverride !== undefined ? storageOverride : mockStorage;
    return require('../../extension/background.js');
  }

  beforeEach(() => {
    env = setupMockEnvironment();
    mockStorage = {
      fetchCalendarEventsViaOAuth: jest.fn().mockResolvedValue({
        ok: true,
        data: { status: 'ok', sync: { events: [] } },
      }),
      saveSettings: jest.fn().mockResolvedValue({}),
      clearExpiredSnoozes: jest.fn().mockResolvedValue({ active: {}, removedKeys: [] }),
    };
    bg = loadBackground();
  });

  afterEach(() => {
    delete (global as any).AutoGifterStorage;
    jest.restoreAllMocks();
  });

  it('includes overdue celebrations (-7..-1) and upcoming (0..7) in badge count while excluding <-7 and snoozed items', () => {
    const events = [
      { id: 'too-old', calendarId: 'primary', daysUntil: -8 },
      { id: 'overdue-3', calendarId: 'primary', daysUntil: -3 },
      { id: 'overdue-snoozed', calendarId: 'primary', daysUntil: -1 },
      { id: 'today', calendarId: 'primary', daysUntil: 0 },
      { id: 'upcoming-5', calendarId: 'primary', daysUntil: 5 },
      { id: 'upcoming-snoozed', calendarId: 'primary', daysUntil: 2 },
      { id: 'far-15', calendarId: 'primary', daysUntil: 15 },
    ];
    const snoozedMap = {
      'primary::overdue-snoozed': { wakeAt: Date.now() + 60_000 },
      'primary::upcoming-snoozed': { wakeAt: Date.now() + 60_000 },
    };

    bg.updateToolbarBadge(events, {}, { snoozedEvents: snoozedMap });
    // Counts: overdue-3, today, upcoming-5 => 3
    expect(env.chrome.action._badgeText).toBe('3');
  });

  it('handles yearly_snooze_wake_* alarms by pruning expired snoozes and recalculating badge', async () => {
    env.chrome.storage._localMap.autogifter_cached_celebrations = [
      { id: 'evt-woke', calendarId: 'primary', recipientName: 'Maya', daysUntil: -2 },
      { id: 'evt-still-snoozed', calendarId: 'primary', recipientName: 'Alex', daysUntil: 1 },
    ];
    env.chrome.storage._localMap[bg.SNOOZED_EVENTS_KEY] = {
      'primary::evt-woke': { wakeAt: Date.now() - 5000 },
      'primary::evt-still-snoozed': { wakeAt: Date.now() + 3600_000 },
    };
    mockStorage.clearExpiredSnoozes = jest.fn(async () => {
      const remaining = {
        'primary::evt-still-snoozed': { wakeAt: Date.now() + 3600_000 },
      };
      env.chrome.storage._localMap[bg.SNOOZED_EVENTS_KEY] = remaining;
      return { remaining, clearedKeys: ['primary::evt-woke'] };
    });

    env.chrome.alarms.onAlarm._trigger({
      name: `${bg.SNOOZE_ALARM_PREFIX}primary__evt-woke`,
    });
    await new Promise((r) => setTimeout(r, 20));

    expect(mockStorage.clearExpiredSnoozes).toHaveBeenCalled();
    expect(env.chrome.action._badgeText).toBe('1');
  });

  it('excludes active snoozed events from toolbar badge on fresh syncs and cooldown cache hits', async () => {
    const events = [
      { id: 'evt-active-1', calendarId: 'primary', recipientName: 'Maya', daysUntil: 2 },
      { id: 'evt-snoozed-1', calendarId: 'primary', recipientName: 'Alex', daysUntil: 3 },
      { id: 'evt-expired-snooze', calendarId: 'primary', recipientName: 'Sam', daysUntil: 1 },
    ];
    const futureWakeAt = Date.now() + 3600_000;
    const pastWakeAt = Date.now() - 5000;

    mockStorage.getSnoozedEvents = jest.fn().mockResolvedValue({
      'primary::evt-snoozed-1': { wakeAt: futureWakeAt },
      'primary::evt-expired-snooze': { wakeAt: pastWakeAt },
    });
    mockStorage.fetchCalendarEventsViaOAuth = jest.fn().mockResolvedValue({
      ok: true,
      data: { status: 'ok', sync: { events } },
    });
    env.chrome.storage._localMap.autogifter_cached_celebrations = events;

    const setBadgeSpy = jest.spyOn(env.chrome.action, 'setBadgeText');
    const localSetSpy = jest.spyOn(env.chrome.storage.local, 'set');

    // 1. Fresh sync should compute the exact badge count (2) on the first pass without flicker
    setBadgeSpy.mockClear();
    const freshRes = await bg.performBackgroundSync({ force: true, interactive: false });
    expect(freshRes.ok).toBe(true);
    expect(freshRes.fromCache).toBeUndefined();
    expect(mockStorage.getSnoozedEvents).toHaveBeenCalledTimes(1);
    expect(setBadgeSpy).toHaveBeenCalledTimes(1);
    expect(setBadgeSpy).toHaveBeenCalledWith({ text: '2' });
    expect(env.chrome.action._badgeText).toBe('2');

    // 2. Cooldown cache hit does not write to storage and must still exclude active snoozed events
    setBadgeSpy.mockClear();
    localSetSpy.mockClear();
    const cachedRes = await bg.performBackgroundSync({ force: false, interactive: false });
    expect(cachedRes.ok).toBe(true);
    expect(cachedRes.fromCache).toBe(true);
    expect(mockStorage.getSnoozedEvents).toHaveBeenCalledTimes(2);
    expect(localSetSpy).not.toHaveBeenCalled();
    expect(setBadgeSpy).toHaveBeenCalledTimes(1);
    expect(setBadgeSpy).toHaveBeenCalledWith({ text: '2' });
    expect(env.chrome.action._badgeText).toBe('2');
  });

  it('counts expired snoozes via chrome.storage.local fallback and falls back safely on snooze read failures', async () => {
    const events = [
      { id: 'evt-active-1', calendarId: 'primary', recipientName: 'Maya', daysUntil: 2 },
      { id: 'evt-snoozed-1', calendarId: 'primary', recipientName: 'Alex', daysUntil: 3 },
      { id: 'evt-expired-1', calendarId: 'primary', recipientName: 'Sam', daysUntil: 1 },
    ];
    env.chrome.storage._localMap.autogifter_cached_celebrations = events;
    env.chrome.storage._localMap[bg.SNOOZED_EVENTS_KEY] = {
      'primary::evt-snoozed-1': { wakeAt: Date.now() + 3600_000 },
      'primary::evt-expired-1': { wakeAt: Date.now() - 10_000 },
    };
    mockStorage.fetchCalendarEventsViaOAuth = jest.fn().mockResolvedValue({
      ok: true,
      data: { status: 'ok', sync: { events } },
    });

    // When storage.getSnoozedEvents is absent, fallback reads chrome.storage.local and counts expired snoozes
    const fallbackRes = await bg.performBackgroundSync({ force: true, interactive: false });
    expect(fallbackRes.ok).toBe(true);
    expect(env.chrome.action._badgeText).toBe('2');

    // When storage.getSnoozedEvents rejects, sync completes safely with an empty snooze map (all 3 counted)
    mockStorage.getSnoozedEvents = jest.fn().mockRejectedValue(new Error('storage read failed'));

    const freshFailRes = await bg.performBackgroundSync({ force: true, interactive: false });
    expect(freshFailRes.ok).toBe(true);
    expect(env.chrome.action._badgeText).toBe('3');

    const cachedFailRes = await bg.performBackgroundSync({ force: false, interactive: false });
    expect(cachedFailRes.ok).toBe(true);
    expect(cachedFailRes.fromCache).toBe(true);
    expect(env.chrome.action._badgeText).toBe('3');
  });
});

describe('Startup/alarm sync gating and stale sync state recovery (extension/background.js)', () => {
  let env: ReturnType<typeof setupMockEnvironment>;
  let sessionStore: Record<string, any>;
  let mockStorage: any;
  let telemetryLogSpy: jest.Mock;
  let telemetryCaptureErrorSpy: jest.Mock;

  function loadBackground(storageOverride?: any) {
    jest.resetModules();
    delete (global as any).AutoGifterStorage;
    (global as any).AutoGifterStorage =
      storageOverride !== undefined ? storageOverride : mockStorage;
    return require('../../extension/background.js');
  }

  beforeEach(() => {
    env = setupMockEnvironment();
    sessionStore = {};
    env.chrome.storage.session = {
      get: jest.fn((keys: string[], cb: (res: Record<string, any>) => void) => {
        const out: Record<string, any> = {};
        for (const k of keys) {
          if (Object.prototype.hasOwnProperty.call(sessionStore, k)) out[k] = sessionStore[k];
        }
        cb(out);
      }),
      set: jest.fn((items: Record<string, any>, cb?: () => void) => {
        Object.assign(sessionStore, items);
        if (cb) cb();
      }),
      remove: jest.fn((keys: string[], cb?: () => void) => {
        for (const k of keys) delete sessionStore[k];
        if (cb) cb();
      }),
    };
    telemetryLogSpy = jest.fn();
    telemetryCaptureErrorSpy = jest.fn();
    (global as any).AutoGifterTelemetry = {
      log: telemetryLogSpy,
      captureError: telemetryCaptureErrorSpy,
    };
    mockStorage = {
      getSettings: jest.fn().mockResolvedValue({}),
      fetchCalendarEventsViaOAuth: jest.fn().mockResolvedValue({
        ok: true,
        data: {
          status: 'ok',
          sync: {
            scanned: 1,
            enriched: 1,
            events: [
              { id: 'ev-1', recipientName: 'Taylor', celebrationType: 'birthday', daysUntil: 3 },
            ],
          },
        },
      }),
      saveSettings: jest.fn().mockResolvedValue({}),
    };
  });

  afterEach(() => {
    jest.useRealTimers();
    delete (global as any).AutoGifterStorage;
    delete (global as any).AutoGifterTelemetry;
    jest.restoreAllMocks();
  });

  it('skips silent background sync and emits zero ERROR telemetry on fresh installs during onStartup and onAlarm', async () => {
    mockStorage.getSettings = jest.fn().mockResolvedValue({});
    const bg = loadBackground();

    expect(await bg.shouldRunSilentBackgroundSync()).toBe(false);

    env.chrome.runtime.onStartup._trigger();
    env.chrome.alarms.onAlarm._trigger({ name: bg.ALARM_NAME });
    await new Promise((r) => setTimeout(r, 20));

    expect(mockStorage.fetchCalendarEventsViaOAuth).not.toHaveBeenCalled();
    expect(telemetryCaptureErrorSpy).not.toHaveBeenCalled();
    expect(telemetryLogSpy.mock.calls.filter((call) => call[0] === 'ERROR')).toHaveLength(0);
  });

  it('skips silent background sync and emits zero ERROR telemetry for disconnected profiles even if legacy consent key lingers', async () => {
    mockStorage.getSettings = jest.fn().mockResolvedValue({ hasConnectedCalendar: false });
    env.chrome.storage._localMap.yearly_oauth_consented = true;
    const bg = loadBackground();

    expect(await bg.shouldRunSilentBackgroundSync()).toBe(false);

    env.chrome.runtime.onStartup._trigger();
    env.chrome.alarms.onAlarm._trigger({ name: bg.ALARM_NAME });
    await new Promise((r) => setTimeout(r, 20));

    expect(mockStorage.fetchCalendarEventsViaOAuth).not.toHaveBeenCalled();
    expect(telemetryCaptureErrorSpy).not.toHaveBeenCalled();
    expect(telemetryLogSpy.mock.calls.filter((call) => call[0] === 'ERROR')).toHaveLength(0);
  });

  it('runs silent background sync for legacy connected profiles with OAUTH_CONSENTED_KEY when hasConnectedCalendar is undefined', async () => {
    mockStorage.getSettings = jest.fn().mockResolvedValue({});
    env.chrome.storage._localMap.yearly_oauth_consented = true;
    const bg = loadBackground();

    expect(await bg.shouldRunSilentBackgroundSync()).toBe(true);

    env.chrome.runtime.onStartup._trigger();
    await new Promise((r) => setTimeout(r, 20));

    expect(mockStorage.fetchCalendarEventsViaOAuth).toHaveBeenCalledTimes(1);

    // Clear cooldown so onAlarm also triggers a fresh sync
    delete env.chrome.storage._localMap[bg.LAST_SYNC_AT_KEY];
    env.chrome.alarms.onAlarm._trigger({ name: bg.ALARM_NAME });
    await new Promise((r) => setTimeout(r, 20));

    expect(mockStorage.fetchCalendarEventsViaOAuth).toHaveBeenCalledTimes(2);
  });

  it('recovers stuck yearly_sync_status and orphaned SYNC_LOCK_KEY on worker boot after simulated mid-sync termination and allows immediate manual sync', async () => {
    const crashedStartTime = Date.now() - 4000;
    env.chrome.storage._localMap.yearly_sync_status = {
      inProgress: true,
      startTime: crashedStartTime,
      stage: 'enriching',
      lastError: null,
    };
    sessionStore.yearly_sync_lock = {
      lockedAt: Date.now() - 1000,
      heartbeatAt: Date.now() - 1000,
      lockId: 'terminated-worker-lock',
    };

    // Simulate MV3 service worker cold boot after Chrome terminated the previous worker
    const bg = loadBackground();
    await new Promise((r) => setTimeout(r, 10));

    expect(env.chrome.storage._localMap.yearly_sync_status).toMatchObject({
      inProgress: false,
      stage: 'interrupted',
      startTime: crashedStartTime,
    });
    expect(typeof env.chrome.storage._localMap.yearly_sync_status.lastError).toBe('string');
    expect(sessionStore[bg.SYNC_LOCK_KEY]).toBeUndefined();

    // Immediate manual interactive sync from popup succeeds without waiting for lock timeout
    const sendResponse = jest.fn();
    env.chrome.runtime.onMessage._trigger(
      { action: 'sync_calendar_events', interactive: true, force: true },
      {},
      sendResponse
    );
    await new Promise((r) => setTimeout(r, 20));

    expect(sendResponse).toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
    expect(mockStorage.fetchCalendarEventsViaOAuth).toHaveBeenCalledTimes(1);
    expect(env.chrome.storage._localMap.yearly_sync_status).toMatchObject({
      inProgress: false,
      celebrationCount: 1,
      lastError: null,
    });
  });

  it('reconciles stale yearly_sync_status before lock acquisition in performBackgroundSync', async () => {
    const bg = loadBackground();

    // Simulate a stuck status persisted before lock acquisition
    env.chrome.storage._localMap.yearly_sync_status = {
      inProgress: true,
      startTime: Date.now() - 2000,
      stage: 'fetching',
      lastError: null,
    };

    const observedBeforeAcquire: any[] = [];
    const origSessionGet = env.chrome.storage.session.get;
    env.chrome.storage.session.get = jest.fn((keys: any, cb?: any) => {
      observedBeforeAcquire.push({ ...env.chrome.storage._localMap.yearly_sync_status });
      return origSessionGet(keys, cb);
    });

    const res = await bg.performBackgroundSync({ interactive: true, force: true });
    expect(res.ok).toBe(true);
    expect(observedBeforeAcquire[0]).toMatchObject({
      inProgress: false,
      stage: 'interrupted',
    });
  });

  it('refreshes SYNC_LOCK_KEY heartbeat during broadcastSyncProgress and uses reduced 30s stale lock threshold', async () => {
    jest.useFakeTimers();
    const bg = loadBackground();
    expect(bg.SYNC_LOCK_STALE_MS).toBe(30 * 1000);

    const observedLocks: Array<{ lockedAt: number; heartbeatAt: number; lockId: string }> = [];

    mockStorage.fetchCalendarEventsViaOAuth.mockImplementationOnce(
      async (_days: number, _interactive: boolean, opts: any) => {
        observedLocks.push({ ...sessionStore[bg.SYNC_LOCK_KEY] });

        // Advance past heartbeat interval and trigger stage progress
        jest.advanceTimersByTime(bg.SYNC_LOCK_HEARTBEAT_INTERVAL_MS + 1000);
        opts.onProgress({ stage: 'fetching', label: 'Fetching...', indeterminate: true });
        observedLocks.push({ ...sessionStore[bg.SYNC_LOCK_KEY] });

        // Advance again within same stage past heartbeat interval
        jest.advanceTimersByTime(bg.SYNC_LOCK_HEARTBEAT_INTERVAL_MS + 1000);
        opts.onProgress({
          stage: 'fetching',
          label: 'Still fetching...',
          current: 5,
          total: 10,
          percent: 50,
          indeterminate: false,
        });
        observedLocks.push({ ...sessionStore[bg.SYNC_LOCK_KEY] });

        return {
          ok: true,
          data: { status: 'ok', sync: { scanned: 10, enriched: 10, events: [] } },
        };
      }
    );

    const res = await bg.performBackgroundSync({ interactive: true, force: true });
    expect(res.ok).toBe(true);
    expect(observedLocks).toHaveLength(3);
    expect(observedLocks[1].lockId).toBe(observedLocks[0].lockId);
    expect(observedLocks[1].heartbeatAt).toBeGreaterThan(observedLocks[0].heartbeatAt);
    expect(observedLocks[2].heartbeatAt).toBeGreaterThan(observedLocks[1].heartbeatAt);
    expect(sessionStore[bg.SYNC_LOCK_KEY]).toBeUndefined();
  });

  describe('Serialized telemetry write queue (TELEMETRY_APPEND_LOGS / TELEMETRY_CLEAR_LOGS)', () => {
    it('serializes concurrent flushes from popup, content, and background contexts without losing entries', async () => {
      const env = setupMockEnvironment();
      const localStore: Record<string, any> = {};

      // Introduce asynchronous jitter to expose any unserialized read-modify-write races
      env.chrome.storage.local.get = jest.fn((keys: any, cb: (res: any) => void) => {
        const delay = Math.floor(Math.random() * 8) + 1;
        setTimeout(() => {
          const out: Record<string, any> = {};
          const keyList = Array.isArray(keys) ? keys : [keys];
          keyList.forEach((k: string) => {
            if (localStore[k] !== undefined) {
              out[k] = Array.isArray(localStore[k]) ? localStore[k].slice() : localStore[k];
            }
          });
          cb(out);
        }, delay);
      });
      env.chrome.storage.local.set = jest.fn((items: Record<string, any>, cb?: () => void) => {
        const delay = Math.floor(Math.random() * 8) + 1;
        setTimeout(() => {
          Object.assign(localStore, items);
          if (cb) cb();
        }, delay);
      });

      jest.resetModules();
      const piiRedactor = require('../../extension/core/piiRedactor.js');
      (global as any).AutoGifterPiiRedactor = piiRedactor;
      const bgTelemetry = require('../../extension/core/telemetry.js');
      (global as any).AutoGifterTelemetry = bgTelemetry;
      const bg = require('../../extension/background.js');

      const onMessageListener = env.chrome.runtime.onMessage._listeners[0];
      expect(typeof onMessageListener).toBe('function');

      function sendToBg(message: any): Promise<any> {
        return new Promise((resolve) => {
          const keepOpen = onMessageListener(message, {}, (res: any) => resolve(res));
          expect(keepOpen).toBe(true);
        });
      }

      try {
        // Fire 15 concurrent writes across popup, content, and background contexts
        const ops: Array<Promise<any>> = [];
        for (let i = 0; i < 5; i++) {
          ops.push(
            sendToBg({
              action: 'TELEMETRY_APPEND_LOGS',
              entries: [
                {
                  surface: 'extension_popup',
                  severity: 'ERROR',
                  component: 'Popup',
                  message: `popup-${i} for alice@example.com`,
                  meta: { recipientName: 'Alice Smith' },
                },
              ],
            })
          );
          ops.push(
            sendToBg({
              type: 'TELEMETRY_APPEND_LOGS',
              entries: [
                {
                  surface: 'extension_content',
                  severity: 'ERROR',
                  component: 'ContentScript',
                  message: `content-${i}`,
                  meta: {},
                },
              ],
            })
          );
          ops.push(
            bg.appendTelemetryLogs([
              {
                surface: 'extension_background',
                severity: 'ERROR',
                component: 'BackgroundWorker',
                message: `bg-${i}`,
                meta: {},
              },
            ])
          );
        }

        const results = await Promise.all(ops);
        results.forEach((r) => expect(r.ok).toBe(true));

        const stored = localStore.autogifter_telemetry_logs || [];
        expect(stored).toHaveLength(15);

        const serialized = JSON.stringify(stored);
        expect(serialized).not.toContain('alice@example.com');
        expect(serialized).not.toContain('Alice Smith');
        for (let i = 0; i < 5; i++) {
          expect(stored.some((e: any) => e.message.startsWith(`popup-${i}`))).toBe(true);
          expect(stored.some((e: any) => e.message === `content-${i}`)).toBe(true);
          expect(stored.some((e: any) => e.message === `bg-${i}`)).toBe(true);
        }

        // Verify TELEMETRY_CLEAR_LOGS clears stored logs cleanly
        const clearRes = await sendToBg({ action: 'TELEMETRY_CLEAR_LOGS' });
        expect(clearRes.ok).toBe(true);
        expect(localStore.autogifter_telemetry_logs).toEqual([]);
      } finally {
        bgTelemetry.setStorageWriter(null);
        delete (global as any).AutoGifterTelemetry;
        delete (global as any).AutoGifterPiiRedactor;
      }
    });

    it('enforces the 200-entry cap and recovers from storage errors without stalling the queue', async () => {
      const env = setupMockEnvironment();
      const localStore: Record<string, any> = {};
      let failOnce = true;

      env.chrome.storage.local.get = jest.fn((keys: any, cb: (res: any) => void) => {
        const keyList = Array.isArray(keys) ? keys : [keys];
        if (failOnce && keyList.includes('autogifter_telemetry_logs')) {
          failOnce = false;
          env.chrome.runtime.lastError = { message: 'Transient read error' };
          cb({});
          env.chrome.runtime.lastError = null;
          return;
        }
        const out: Record<string, any> = {};
        keyList.forEach((k: string) => {
          if (localStore[k] !== undefined) out[k] = localStore[k];
        });
        cb(out);
      });
      env.chrome.storage.local.set = jest.fn((items: Record<string, any>, cb?: () => void) => {
        Object.assign(localStore, items);
        if (cb) cb();
      });

      jest.resetModules();
      const bg = require('../../extension/background.js');

      const failedRes = await bg.appendTelemetryLogs([{ message: 'will-fail' }]);
      expect(failedRes.ok).toBe(false);

      // Subsequent write succeeds and caps at 200 entries
      const batch = Array.from({ length: 210 }, (_, idx) => ({
        severity: 'INFO',
        component: 'CapTest',
        message: `entry-${idx}`,
        meta: {},
      }));
      const okRes = await bg.appendTelemetryLogs(batch);
      expect(okRes.ok).toBe(true);
      expect(okRes.count).toBe(200);
      expect(localStore.autogifter_telemetry_logs).toHaveLength(200);
      expect(localStore.autogifter_telemetry_logs[0].message).toBe('entry-10');
      expect(localStore.autogifter_telemetry_logs[199].message).toBe('entry-209');
    });
  });

  describe('Telemetry boundaries for recalculateToolbarBadge and handleSnoozeWakeAlarm', () => {
    it('reports background telemetry on storage rejections in recalculateToolbarBadge while still updating the badge with fallbacks', async () => {
      const env = setupMockEnvironment();
      jest.resetModules();
      const telemetryMock = {
        log: jest.fn(),
        captureError: jest.fn(),
      };
      (global as any).AutoGifterTelemetry = telemetryMock;
      const setBadgeText = jest.fn();
      const setBadgeBackgroundColor = jest.fn();
      env.chrome.action = {
        setBadgeText,
        setBadgeBackgroundColor,
      };
      const bg = require('../../extension/background.js');

      const failingStorage = {
        getCachedCelebrationsAsync: jest.fn().mockResolvedValue([
          {
            id: 'ev-badge-1',
            rawTitle: "Alex's Birthday",
            daysUntil: 2,
          },
        ]),
        getSettings: jest.fn().mockRejectedValue(new Error('settings read crash')),
        getCelebrationHistory: jest.fn().mockRejectedValue(new Error('history read crash')),
        getIgnoredEvents: jest.fn().mockRejectedValue(new Error('ignored read crash')),
        clearExpiredSnoozes: jest.fn().mockRejectedValue(new Error('snooze prune crash')),
        getSnoozedEvents: jest.fn().mockResolvedValue({}),
      };

      try {
        await bg.recalculateToolbarBadge(failingStorage);

        expect(setBadgeText).toHaveBeenCalledWith({ text: '1' });
        const reportedOps = telemetryMock.captureError.mock.calls.map(
          (call: any[]) => call[2] && call[2].operation
        );
        expect(reportedOps).toEqual(
          expect.arrayContaining([
            'getSettings',
            'getCelebrationHistory',
            'getIgnoredEvents',
            'clearExpiredSnoozes',
          ])
        );
        for (const call of telemetryMock.captureError.mock.calls) {
          expect(call[0]).toBe('BackgroundWorker');
          expect(call[2].phase).toBe('recalculateToolbarBadge');
          expect(call[3]).toBe('extension_background');
        }
      } finally {
        delete (global as any).AutoGifterTelemetry;
      }
    });

    it('reports background telemetry when handleSnoozeWakeAlarm fails in storage.clearExpiredSnoozes or local storage write and still refreshes badge', async () => {
      const env = setupMockEnvironment();
      jest.resetModules();
      const telemetryMock = {
        log: jest.fn(),
        captureError: jest.fn(),
      };
      (global as any).AutoGifterTelemetry = telemetryMock;
      const setBadgeText = jest.fn();
      const setBadgeBackgroundColor = jest.fn();
      env.chrome.action = {
        setBadgeText,
        setBadgeBackgroundColor,
      };
      const bg = require('../../extension/background.js');

      const failingStorage = {
        getCachedCelebrationsAsync: jest.fn().mockResolvedValue([
          {
            id: 'ev-wake-1',
            rawTitle: "Sam's Birthday",
            daysUntil: 1,
          },
        ]),
        getSettings: jest.fn().mockResolvedValue({ showBadge: true }),
        getCelebrationHistory: jest.fn().mockResolvedValue([]),
        getIgnoredEvents: jest.fn().mockResolvedValue([]),
        clearExpiredSnoozes: jest.fn().mockRejectedValue(new Error('wake clear crash')),
        getSnoozedEvents: jest.fn().mockResolvedValue({}),
      };

      try {
        await bg.handleSnoozeWakeAlarm('yearly_snooze_wake_1', failingStorage);

        expect(setBadgeText).toHaveBeenCalledWith({ text: '1' });
        expect(
          telemetryMock.captureError.mock.calls.some(
            (call: any[]) =>
              call[0] === 'BackgroundWorker' &&
              call[2] &&
              call[2].phase === 'handleSnoozeWakeAlarm' &&
              call[2].operation === 'clearExpiredSnoozes' &&
              call[3] === 'extension_background'
          )
        ).toBe(true);
      } finally {
        delete (global as any).AutoGifterTelemetry;
      }
    });
  });

  describe('Background Bulk Import Coordinator (checkpoints, locks, recovery, messages)', () => {
    it('executes bulk import via start_bulk_import message, persists per-row checkpoints, updates cache incrementally, and recalculates toolbar badge', async () => {
      const createdInCalendar: Record<string, any> = {};
      const badgeTextCalls: string[] = [];
      env.chrome.action.setBadgeText = jest.fn((opts: { text: string }) => {
        badgeTextCalls.push(opts.text);
      });

      const realStorage = require('../../extension/storage.js');
      const batchSpy = jest
        .spyOn(realStorage, 'createCelebrationEventsBatch')
        .mockImplementation((async (inputs: any[], opts: any) => {
          expect(opts.incrementalCacheUpdate).toBe(true);
          expect(opts.skipCacheUpdate).toBe(false);
          const results: any[] = [];
          const createdCelebrations: any[] = [];
          for (let i = 0; i < inputs.length; i++) {
            const inp = inputs[i];
            const eventId = realStorage.buildDeterministicCalendarEventId(inp.idempotencyKey);
            const celebration = {
              id: eventId,
              calendarId: 'primary',
              recipientName: inp.recipientName,
              celebrationType: inp.occasion,
              daysUntil: 3,
              date: '2027-01-04',
            };
            createdInCalendar[eventId] = celebration;
            await realStorage.upsertCelebrationInCache(celebration);
            const rowRes = { ok: true, eventId, celebration };
            results.push(rowRes);
            createdCelebrations.push(celebration);
            if (typeof opts.onRowResult === 'function') {
              await opts.onRowResult(i, rowRes);
            }
          }
          return {
            ok: true,
            importedCount: createdCelebrations.length,
            failedCount: 0,
            createdCelebrations,
            results,
          };
        }) as any);

      const worker = loadBackground(realStorage);

      const startResponse = await new Promise<any>((resolve) => {
        env.chrome.runtime.onMessage._trigger(
          {
            action: 'start_bulk_import',
            format: 'csv',
            interactive: true,
            rows: [
              { recipientName: 'Elena Rostova', occasion: 'birthday', month: 5, day: 14 },
              { recipientName: 'Marcus Vance', occasion: 'anniversary', month: 6, day: 10 },
            ],
          },
          {},
          resolve
        );
      });

      expect(startResponse.ok).toBe(true);
      expect(startResponse.startedInBackground).toBe(true);
      expect(startResponse.job.jobId).toBeTruthy();

      // Wait for async background worker execution to complete
      await new Promise((r) => setTimeout(r, 40));

      const statusResponse = await new Promise<any>((resolve) => {
        env.chrome.runtime.onMessage._trigger({ action: 'get_bulk_import_status' }, {}, resolve);
      });
      expect(statusResponse.ok).toBe(true);
      expect(statusResponse.inProgress).toBe(false);
      expect(statusResponse.job.status).toBe('completed');
      expect(statusResponse.job.importedCount).toBe(2);
      expect(statusResponse.job.failedCount).toBe(0);
      expect(statusResponse.job.rows.every((r: any) => r.status === 'created' && r.eventId)).toBe(
        true
      );

      // Local cache contains both created celebrations
      const cachedRes: any = await new Promise((resolve) =>
        env.chrome.storage.local.get(['autogifter_cached_celebrations'], resolve)
      );
      expect(cachedRes.autogifter_cached_celebrations || []).toHaveLength(2);
      // Toolbar badge recalculated
      expect(badgeTextCalls).toContain('2');
      // Session lock released
      const lockRes: any = await new Promise((resolve) =>
        env.chrome.storage.session.get([worker.BULK_IMPORT_LOCK_KEY], resolve)
      );
      expect(lockRes[worker.BULK_IMPORT_LOCK_KEY]).toBeUndefined();

      // Clear job via message handler
      const clearResponse = await new Promise<any>((resolve) => {
        env.chrome.runtime.onMessage._trigger({ action: 'clear_bulk_import_job' }, {}, resolve);
      });
      expect(clearResponse.ok).toBe(true);
      const clearedJobRes: any = await new Promise((resolve) =>
        env.chrome.storage.local.get([worker.BULK_IMPORT_JOB_KEY], resolve)
      );
      expect(clearedJobRes[worker.BULK_IMPORT_JOB_KEY]).toBeUndefined();

      batchSpy.mockRestore();
    });

    it('prevents concurrent bulk import workers via session lock', async () => {
      let releaseFirstBatch: (() => void) | null = null;
      const slowStorage = {
        createCelebrationEventsBatch: jest.fn(
          () =>
            new Promise((resolve) => {
              releaseFirstBatch = () =>
                resolve({
                  ok: true,
                  importedCount: 1,
                  failedCount: 0,
                  createdCelebrations: [],
                  results: [{ ok: true, eventId: 'evt-lock-1' }],
                });
            })
        ),
        getSettings: jest.fn().mockResolvedValue({}),
      };

      const worker = loadBackground(slowStorage);

      const first = await worker.startBulkImportJob({
        format: 'csv',
        rows: [{ recipientName: 'First User', occasion: 'birthday', month: 5, day: 1 }],
      });
      expect(first.ok).toBe(true);
      const activeLock: any = await new Promise((resolve) =>
        env.chrome.storage.session.get([worker.BULK_IMPORT_LOCK_KEY], resolve)
      );
      expect(activeLock[worker.BULK_IMPORT_LOCK_KEY]).toBeDefined();

      const second = await worker.startBulkImportJob({
        format: 'csv',
        rows: [{ recipientName: 'Second User', occasion: 'birthday', month: 5, day: 2 }],
      });
      expect(second.ok).toBe(false);
      expect(second.inProgress).toBe(true);

      // Wait until the first batch enters createCelebrationEventsBatch, then release it
      await new Promise((r) => setTimeout(r, 15));
      expect(releaseFirstBatch).not.toBeNull();
      if (releaseFirstBatch) (releaseFirstBatch as () => void)();
      await new Promise((r) => setTimeout(r, 25));
      const releasedLock: any = await new Promise((resolve) =>
        env.chrome.storage.session.get([worker.BULK_IMPORT_LOCK_KEY], resolve)
      );
      expect(releasedLock[worker.BULK_IMPORT_LOCK_KEY]).toBeUndefined();
    });

    it('recovers interrupted bulk import on simulated service worker restart and resumes only pending rows with zero duplicates', async () => {
      // Seed an interrupted job left behind when the previous MV3 service worker was killed mid-batch
      const interruptedJob = {
        jobId: 'imp-crash-1',
        format: 'csv',
        status: 'running',
        createdAt: Date.now() - 5000,
        updatedAt: Date.now() - 2000,
        completedAt: null,
        totalRows: 3,
        importedCount: 1,
        failedCount: 0,
        pendingCount: 2,
        lastError: null,
        authFailed: false,
        rows: [
          {
            rowId: 'row-0',
            index: 0,
            rowNumber: 2,
            idempotencyKey: 'imp-crash-1:row-0:birthday:5:14',
            recipientName: 'Already Created',
            occasion: 'birthday',
            month: 5,
            day: 14,
            repeatYearly: true,
            includeGiftLinks: true,
            status: 'created',
            eventId: 'evimpexisting0',
            error: null,
          },
          {
            rowId: 'row-1',
            index: 1,
            rowNumber: 3,
            idempotencyKey: 'imp-crash-1:row-1:birthday:6:10',
            recipientName: 'Uncertain Row',
            occasion: 'birthday',
            month: 6,
            day: 10,
            repeatYearly: true,
            includeGiftLinks: true,
            status: 'pending',
            eventId: null,
            error: null,
          },
          {
            rowId: 'row-2',
            index: 2,
            rowNumber: 4,
            idempotencyKey: 'imp-crash-1:row-2:anniversary:7:20',
            recipientName: 'Remaining Row',
            occasion: 'anniversary',
            month: 7,
            day: 20,
            repeatYearly: true,
            includeGiftLinks: true,
            status: 'pending',
            eventId: null,
            error: null,
          },
        ],
      };

      await new Promise<void>((resolve) =>
        env.chrome.storage.local.set({ yearly_bulk_import_job: interruptedJob }, resolve)
      );
      await new Promise<void>((resolve) =>
        env.chrome.storage.session.set(
          {
            yearly_bulk_import_lock: {
              lockId: 'orphaned-lock',
              lockedAt: Date.now() - 4000,
              heartbeatAt: Date.now() - 4000,
            },
          },
          resolve
        )
      );

      const seenInputs: any[] = [];
      const resumeStorage = {
        createCelebrationEventsBatch: jest.fn(async (inputs: any[], opts: any) => {
          seenInputs.push(...inputs);
          const results: any[] = [];
          for (let i = 0; i < inputs.length; i++) {
            const rowRes = {
              ok: true,
              deduplicated: i === 0,
              eventId: `evimp-resumed-${i}`,
              celebration: { id: `evimp-resumed-${i}`, recipientName: inputs[i].recipientName },
            };
            results.push(rowRes);
            if (typeof opts.onRowResult === 'function') {
              await opts.onRowResult(i, rowRes);
            }
          }
          return {
            ok: true,
            importedCount: inputs.length,
            failedCount: 0,
            createdCelebrations: results.map((r) => r.celebration),
            results,
          };
        }),
        getSettings: jest.fn().mockResolvedValue({}),
      };

      // Simulate fresh service worker boot
      const worker = loadBackground(resumeStorage);
      const statusAfterBoot = await worker.getBulkImportStatus();

      // Orphaned lock cleared and stale running job marked interrupted
      const clearedLock: any = await new Promise((resolve) =>
        env.chrome.storage.session.get([worker.BULK_IMPORT_LOCK_KEY], resolve)
      );
      expect(clearedLock[worker.BULK_IMPORT_LOCK_KEY]).toBeUndefined();
      expect(statusAfterBoot.job.status).toBe('interrupted');
      expect(statusAfterBoot.job.pendingCount).toBe(2);

      // Resume job — should only process the 2 pending rows, skipping row-0
      const resumeRes = await worker.resumeBulkImportJob({
        interactive: false,
        awaitCompletion: true,
      });
      expect(resumeRes.ok).toBe(true);
      expect(seenInputs).toHaveLength(2);
      expect(seenInputs.map((r) => r.recipientName)).toEqual(['Uncertain Row', 'Remaining Row']);
      expect(seenInputs[0].idempotencyKey).toBe('imp-crash-1:row-1:birthday:6:10');
      expect(seenInputs[1].idempotencyKey).toBe('imp-crash-1:row-2:anniversary:7:20');
      expect(resumeRes.job.status).toBe('completed');
      expect(resumeRes.job.importedCount).toBe(3);
      expect(resumeRes.job.failedCount).toBe(0);
    });

    it('handles partial failures, retryFailed resume via message bridge, and clear_bulk_import_job', async () => {
      let attempt = 0;
      const retryStorage = {
        createCelebrationEventsBatch: jest.fn(async (inputs: any[], opts: any) => {
          attempt += 1;
          const results: any[] = [];
          const createdCelebrations: any[] = [];
          for (let i = 0; i < inputs.length; i++) {
            const shouldFail = attempt === 1 && inputs[i].recipientName === 'Bad Row';
            const rowRes = shouldFail
              ? { ok: false, error: 'HTTP 400 Invalid date' }
              : {
                  ok: true,
                  eventId: `evimp-retry-${attempt}-${i}`,
                  celebration: {
                    id: `evimp-retry-${attempt}-${i}`,
                    recipientName: inputs[i].recipientName,
                    daysUntil: 4,
                  },
                };
            results.push(rowRes);
            if (rowRes.ok && rowRes.celebration) {
              createdCelebrations.push(rowRes.celebration);
            }
            if (typeof opts.onRowResult === 'function') {
              await opts.onRowResult(i, rowRes);
            }
          }
          return {
            ok: true,
            importedCount: createdCelebrations.length,
            failedCount: results.filter((r) => !r.ok).length,
            createdCelebrations,
            results,
          };
        }),
        getSettings: jest.fn().mockResolvedValue({}),
      };

      const waitUntilSettled = async (w: any) => {
        for (let i = 0; i < 40; i++) {
          const st = await w.getBulkImportStatus();
          if (!st.job || st.job.status !== 'running') return st;
          await new Promise((r) => setTimeout(r, 10));
        }
        return w.getBulkImportStatus();
      };

      const worker = loadBackground(retryStorage);
      const startRes = await worker.startBulkImportJob({
        format: 'ics',
        rows: [
          { recipientName: 'Good Row', occasion: 'birthday', month: 4, day: 1, originYear: 1990 },
          { recipientName: 'Bad Row', occasion: 'anniversary', month: 5, day: 2, notes: 'Note' },
        ],
      });
      expect(startRes.ok).toBe(true);
      await waitUntilSettled(worker);

      // Query status via chrome.runtime.onMessage
      const statusMsg = await new Promise<any>((resolve) => {
        env.chrome.runtime.onMessage._trigger({ action: 'get_bulk_import_status' }, {}, resolve);
      });
      expect(statusMsg.ok).toBe(true);
      expect(statusMsg.job.status).toBe('completed_with_errors');
      expect(statusMsg.job.importedCount).toBe(1);
      expect(statusMsg.job.failedCount).toBe(1);

      // Retry failed row via chrome.runtime.onMessage
      const resumeMsg = await new Promise<any>((resolve) => {
        env.chrome.runtime.onMessage._trigger(
          { action: 'resume_bulk_import', retryFailed: true },
          {},
          resolve
        );
      });
      expect(resumeMsg.ok).toBe(true);
      const completedStatus = await waitUntilSettled(worker);
      expect(completedStatus.job.status).toBe('completed');
      expect(completedStatus.job.importedCount).toBe(2);
      expect(completedStatus.job.failedCount).toBe(0);

      // Calling resume on an already-completed job returns completed without re-running batch
      const callsBefore = retryStorage.createCelebrationEventsBatch.mock.calls.length;
      const alreadyDone = await worker.resumeBulkImportJob({ retryFailed: true });
      expect(alreadyDone.ok).toBe(true);
      expect(retryStorage.createCelebrationEventsBatch.mock.calls.length).toBe(callsBefore);

      // Clear job via runtime message
      const clearMsg = await new Promise<any>((resolve) => {
        env.chrome.runtime.onMessage._trigger({ action: 'clear_bulk_import_job' }, {}, resolve);
      });
      expect(clearMsg.ok).toBe(true);

      const emptyStatus = await worker.getBulkImportStatus();
      expect(emptyStatus.job).toBeNull();
    });

    it('handles validation errors, missing storage batch API, batch ok=false, and thrown exceptions gracefully', async () => {
      const waitUntilSettled = async (w: any) => {
        for (let i = 0; i < 40; i++) {
          const st = await w.getBulkImportStatus();
          if (!st.job || st.job.status !== 'running') return st;
          await new Promise((r) => setTimeout(r, 10));
        }
        return w.getBulkImportStatus();
      };

      // 1. Empty rows
      const worker1 = loadBackground({ getSettings: jest.fn().mockResolvedValue({}) });
      const emptyStart = await worker1.startBulkImportJob({ rows: [] });
      expect(emptyStart.ok).toBe(false);
      const noJobResume = await worker1.resumeBulkImportJob({});
      expect(noJobResume.ok).toBe(false);

      // 2. Missing createCelebrationEventsBatch on storage
      const worker2 = loadBackground({ getSettings: jest.fn().mockResolvedValue({}) });
      const noBatchRes = await worker2.startBulkImportJob({
        rows: [{ recipientName: 'Alice', occasion: 'birthday', month: 3, day: 15 }],
      });
      expect(noBatchRes.ok).toBe(true);
      const noBatchStatus = await waitUntilSettled(worker2);
      expect(noBatchStatus.job.status).toBe('failed');
      expect(noBatchStatus.job.lastError).toMatch(/unavailable/i);

      // 3. Batch returns ok: false with authFailed: true (e.g. OAuth failure)
      const authFailStorage = {
        getSettings: jest.fn().mockResolvedValue({}),
        createCelebrationEventsBatch: jest.fn().mockResolvedValue({
          ok: false,
          authFailed: true,
          error: 'OAuth token expired',
        }),
      };
      const worker3 = loadBackground(authFailStorage);
      await worker3.startBulkImportJob({
        rows: [{ recipientName: 'Bob', occasion: 'birthday', month: 7, day: 4 }],
      });
      const authFailStatus = await waitUntilSettled(worker3);
      expect(authFailStatus.job.status).toBe('failed');
      expect(authFailStatus.job.lastError).toContain('OAuth token expired');

      // 4. Batch throws an exception
      const throwStorage = {
        getSettings: jest.fn().mockResolvedValue({}),
        createCelebrationEventsBatch: jest.fn().mockRejectedValue(new Error('Network crash')),
      };
      const worker4 = loadBackground(throwStorage);
      await worker4.startBulkImportJob({
        rows: [{ recipientName: 'Cara', occasion: 'birthday', month: 8, day: 9 }],
      });
      const throwStatus = await waitUntilSettled(worker4);
      expect(throwStatus.job.status).toBe('failed');
      expect(throwStatus.job.lastError).toContain('Network crash');
    });

    it('reconciles stale running job with zero pending rows to completed on startup and takes over stale session locks', async () => {
      // Seed a running job where all rows were already created before crash
      const alreadyDoneJob = {
        jobId: 'imp-all-created',
        format: 'vcard',
        status: 'running',
        totalRows: 1,
        importedCount: 1,
        failedCount: 0,
        pendingCount: 0,
        createdAt: Date.now() - 40000,
        updatedAt: Date.now() - 35000,
        completedAt: null,
        lastError: null,
        rows: [
          {
            rowIndex: 0,
            idempotencyKey: 'imp-all-created:row-0:birthday:9:1',
            recipientName: 'Done Person',
            occasion: 'birthday',
            month: 9,
            day: 1,
            status: 'created',
            eventId: 'evimp-done-0',
            error: null,
          },
        ],
      };
      await new Promise<void>((resolve) =>
        env.chrome.storage.local.set({ yearly_bulk_import_job: alreadyDoneJob }, resolve)
      );

      const staleLockStorage = {
        getSettings: jest.fn().mockResolvedValue({}),
        createCelebrationEventsBatch: jest.fn(async (inputs: any[], opts: any) => {
          const rowRes = {
            ok: true,
            eventId: 'evimp-stale-0',
            celebration: { id: 'evimp-stale-0', recipientName: inputs[0].recipientName },
          };
          if (typeof opts.onRowResult === 'function') await opts.onRowResult(0, rowRes);
          return {
            ok: true,
            importedCount: 1,
            failedCount: 0,
            createdCelebrations: [rowRes.celebration],
            results: [rowRes],
          };
        }),
      };
      const worker = loadBackground(staleLockStorage);
      const status = await worker.getBulkImportStatus();
      expect(status.job.status).toBe('completed');
      expect(status.job.completedAt).toBeTruthy();

      // Seed a stale lock (>30s old) and verify startBulkImportJob takes it over
      await new Promise<void>((resolve) =>
        env.chrome.storage.session.set(
          {
            [worker.BULK_IMPORT_LOCK_KEY]: {
              ownerId: 'dead-worker',
              jobId: 'old-job',
              acquiredAt: Date.now() - 60000,
              heartbeatAt: Date.now() - 60000,
            },
          },
          resolve
        )
      );
      const startAfterStale = await worker.startBulkImportJob({
        rows: [{ recipientName: 'Fresh Row', occasion: 'birthday', month: 10, day: 10 }],
      });
      expect(startAfterStale.ok).toBe(true);
      let finalStatus = await worker.getBulkImportStatus();
      for (let i = 0; i < 40 && finalStatus.job && finalStatus.job.status === 'running'; i++) {
        await new Promise((r) => setTimeout(r, 10));
        finalStatus = await worker.getBulkImportStatus();
      }
      expect(finalStatus.job.status).toBe('completed');
    });

    it('supports selective rowIds retry, awaitCompletion option, fresh session lock rejection, and in-flight resume/clear guards', async () => {
      // 1. Fresh external session lock rejects runBulkImportJob
      const lockedStorage = {
        getSettings: jest.fn().mockResolvedValue({}),
        createCelebrationEventsBatch: jest.fn(),
      };
      const lockedWorker = loadBackground(lockedStorage);
      await new Promise<void>((resolve) =>
        env.chrome.storage.session.set(
          {
            [lockedWorker.BULK_IMPORT_LOCK_KEY]: {
              lockId: 'other-worker-lock',
              lockedAt: Date.now(),
              heartbeatAt: Date.now(),
            },
          },
          resolve
        )
      );
      const lockedRes = await lockedWorker.startBulkImportJob(
        {
          rows: [{ recipientName: 'Blocked', occasion: 'birthday', month: 1, day: 1 }],
        },
        { awaitCompletion: true }
      );
      expect(lockedRes.ok).toBe(false);
      expect(lockedStorage.createCelebrationEventsBatch).not.toHaveBeenCalled();

      // Clear fresh lock for next scenario
      await new Promise<void>((resolve) =>
        env.chrome.storage.session.remove([lockedWorker.BULK_IMPORT_LOCK_KEY], resolve)
      );

      // 2. Selective rowIds retry: 2 failed rows, user selects only row-1 (row-2 becomes skipped)
      let releaseSecond: (() => void) | null = null;
      let runCount = 0;
      const selectiveStorage = {
        getSettings: jest.fn().mockResolvedValue({}),
        createCelebrationEventsBatch: jest.fn(async (inputs: any[], opts: any) => {
          runCount += 1;
          if (runCount === 1) {
            const results = inputs.map(() => ({ ok: false, error: 'HTTP 400' }));
            for (let i = 0; i < results.length; i++) {
              await opts.onRowResult(i, results[i]);
            }
            return { ok: false, importedCount: 0, failedCount: inputs.length, results };
          }
          // Second run: pause briefly to test in-flight resumeBulkImportJob & clearBulkImportJob guards
          await new Promise<void>((r) => {
            releaseSecond = r;
          });
          const results = inputs.map((inp, i) => ({
            ok: true,
            eventId: `evimp-sel-${i}`,
            celebration: { id: `evimp-sel-${i}`, recipientName: inp.recipientName },
          }));
          for (let i = 0; i < results.length; i++) {
            await opts.onRowResult(i, results[i]);
          }
          return {
            ok: true,
            importedCount: results.length,
            failedCount: 0,
            createdCelebrations: results.map((r) => r.celebration),
            results,
          };
        }),
      };

      const worker = loadBackground(selectiveStorage);
      const firstPass = await worker.startBulkImportJob(
        {
          format: 'csv',
          rows: [
            { rowId: 'row-a', recipientName: 'Row A', occasion: 'birthday', month: 2, day: 2 },
            { rowId: 'row-b', recipientName: 'Row B', occasion: 'birthday', month: 3, day: 3 },
          ],
        },
        { awaitCompletion: true }
      );
      expect(firstPass.job.status).toBe('failed');

      // Resume with only row-a selected
      const resumePromise = worker.resumeBulkImportJob({
        retryFailed: true,
        rowIds: ['row-a'],
        awaitCompletion: true,
      });
      for (let i = 0; i < 20 && !releaseSecond; i++) {
        await new Promise((r) => setTimeout(r, 10));
      }

      // While running: resumeBulkImportJob returns inProgress and clearBulkImportJob is rejected
      const inFlightResume = await worker.resumeBulkImportJob({ retryFailed: true });
      expect(inFlightResume.inProgress).toBe(true);
      const inFlightClear = await worker.clearBulkImportJob();
      expect(inFlightClear.ok).toBe(false);
      expect(inFlightClear.inProgress).toBe(true);

      if (releaseSecond) (releaseSecond as () => void)();
      const resumed = await resumePromise;
      expect(resumed.ok).toBe(true);
      expect(resumed.job.status).toBe('completed');
      expect(resumed.job.importedCount).toBe(1);
      expect(resumed.job.rows.find((r: any) => r.rowId === 'row-b').status).toBe('skipped');
    });

    it('reconciles batch results when onRowResult is omitted and handles unavailable session/local storage gracefully', async () => {
      // 1. Batch returns results array without calling onRowResult (both ok and failed rows)
      const noCallbackStorage = {
        getSettings: jest.fn().mockResolvedValue({}),
        createCelebrationEventsBatch: jest.fn().mockResolvedValue({
          ok: true,
          importedCount: 1,
          failedCount: 1,
          createdCelebrations: [{ id: 'evimp-nc-0', recipientName: 'Ok Row' }],
          results: [
            { ok: true, eventId: 'evimp-nc-0', celebration: { id: 'evimp-nc-0' } },
            { ok: false, error: 'Calendar quota exceeded' },
          ],
        }),
      };

      // Simulate chrome.storage.session unavailable so lock falls back to in-memory
      const savedSession = env.chrome.storage.session;
      delete (env.chrome.storage as any).session;
      try {
        const worker = loadBackground(noCallbackStorage);
        const res = await worker.startBulkImportJob(
          {
            format: 'csv',
            rows: [
              { recipientName: 'Ok Row', occasion: 'birthday', month: 4, day: 10 },
              { recipientName: 'Quota Row', occasion: 'birthday', month: 4, day: 11 },
            ],
          },
          { awaitCompletion: true }
        );
        expect(res.ok).toBe(true);
        expect(res.job.status).toBe('completed_with_errors');
        expect(res.job.importedCount).toBe(1);
        expect(res.job.failedCount).toBe(1);
        expect(res.job.rows[1].error).toBe('Calendar quota exceeded');
      } finally {
        (env.chrome.storage as any).session = savedSession;
      }

      // 2. Storage write failure in saveBulkImportJob returns ok: false cleanly
      const workerErr = loadBackground({ getSettings: jest.fn().mockResolvedValue({}) });
      const origSet = env.chrome.storage.local.set;
      env.chrome.storage.local.set = jest.fn((_items: any, cb?: () => void) => {
        env.chrome.runtime.lastError = { message: 'Quota exceeded' };
        if (cb) cb();
        env.chrome.runtime.lastError = null;
      }) as any;
      try {
        const saveFailRes = await workerErr.startBulkImportJob({
          rows: [{ recipientName: 'Fail Save', occasion: 'birthday', month: 5, day: 5 }],
        });
        expect(saveFailRes.ok).toBe(false);
      } finally {
        env.chrome.storage.local.set = origSet;
      }

      // 3. Clear job storage error + heartbeat refresh (>5s elapsed between rows)
      const origRemove = env.chrome.storage.local.remove;
      env.chrome.storage.local.remove = jest.fn((_keys: any, cb?: () => void) => {
        env.chrome.runtime.lastError = { message: 'Remove failed' };
        if (cb) cb();
        env.chrome.runtime.lastError = null;
      }) as any;
      try {
        const clearFail = await workerErr.clearBulkImportJob();
        expect(clearFail.ok).toBe(false);
      } finally {
        env.chrome.storage.local.remove = origRemove;
      }

      // 4. Heartbeat refresh fires when >= 5000ms elapse between onRowResult calls
      let fakeNow = Date.now();
      const nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => fakeNow);
      try {
        const hbStorage = {
          getSettings: jest.fn().mockResolvedValue({}),
          createCelebrationEventsBatch: jest.fn(async (inputs: any[], opts: any) => {
            const results: any[] = [];
            for (let i = 0; i < inputs.length; i++) {
              fakeNow += 6000;
              const r = {
                ok: true,
                eventId: `evimp-hb-${i}`,
                celebration: { id: `evimp-hb-${i}` },
              };
              results.push(r);
              await opts.onRowResult(i, r);
            }
            return { ok: true, importedCount: results.length, failedCount: 0, results };
          }),
        };
        const hbWorker = loadBackground(hbStorage);
        const hbRes = await hbWorker.startBulkImportJob(
          {
            rows: [
              { recipientName: 'HB 1', occasion: 'birthday', month: 6, day: 1 },
              { recipientName: 'HB 2', occasion: 'birthday', month: 6, day: 2 },
            ],
          },
          { awaitCompletion: true }
        );
        expect(hbRes.ok).toBe(true);
      } finally {
        nowSpy.mockRestore();
      }
    });

    it('coalesces 50-row bulk import job checkpoints into bounded storage writes while preserving intermediate progress', async () => {
      const jobWrites: Array<{ status: string; importedCount: number; pendingCount: number }> = [];
      const origSet = env.chrome.storage.local.set.bind(env.chrome.storage.local);
      env.chrome.storage.local.set = jest.fn((items: any, cb?: any) => {
        if (items && items.yearly_bulk_import_job) {
          const snapshot = items.yearly_bulk_import_job;
          jobWrites.push({
            status: snapshot.status,
            importedCount: snapshot.importedCount,
            pendingCount: snapshot.pendingCount,
          });
        }
        return origSet(items, cb);
      });

      const bulkStorage = {
        getSettings: jest.fn().mockResolvedValue({}),
        createCelebrationEventsBatch: jest.fn(async (inputs: any[], opts: any) => {
          const results: any[] = [];
          const createdCelebrations: any[] = [];
          for (let i = 0; i < inputs.length; i++) {
            const celebration = {
              id: `evt-bulk50-${i}`,
              recipientName: inputs[i].recipientName,
              daysUntil: i + 1,
            };
            const rowRes = { ok: true, eventId: celebration.id, celebration };
            results.push(rowRes);
            createdCelebrations.push(celebration);
            if (typeof opts.onRowResult === 'function') {
              await opts.onRowResult(i, rowRes);
            }
          }
          return {
            ok: true,
            importedCount: createdCelebrations.length,
            failedCount: 0,
            createdCelebrations,
            results,
          };
        }),
      };

      try {
        const worker = loadBackground(bulkStorage);
        const rows = Array.from({ length: 50 }, (_, i) => ({
          recipientName: `Import User ${i + 1}`,
          occasion: 'birthday',
          month: 6,
          day: (i % 28) + 1,
        }));

        const res = await worker.startBulkImportJob(
          { format: 'csv', rows },
          { awaitCompletion: true, interactive: false }
        );

        expect(res.ok).toBe(true);
        expect(res.job.status).toBe('completed');
        expect(res.job.importedCount).toBe(50);
        expect(res.job.pendingCount).toBe(0);

        // Initial start + running + intermediate checkpoints (15, 30, 45) + final completed = 6 writes (vs 52 previously)
        expect(jobWrites.length).toBeLessThanOrEqual(8);
        expect(jobWrites.length).toBeGreaterThanOrEqual(4);

        const intermediateRunningWrites = jobWrites.filter(
          (w) => w.status === 'running' && w.importedCount > 0 && w.pendingCount > 0
        );
        expect(intermediateRunningWrites.length).toBeGreaterThanOrEqual(2);
        expect(jobWrites[jobWrites.length - 1]).toMatchObject({
          status: 'completed',
          importedCount: 50,
          pendingCount: 0,
        });
      } finally {
        env.chrome.storage.local.set = origSet;
      }
    });

    it('preserves uncheckpointed in-memory row completions and persists terminal state when batch throws mid-import', async () => {
      const crashingStorage = {
        getSettings: jest.fn().mockResolvedValue({}),
        createCelebrationEventsBatch: jest.fn(async (inputs: any[], opts: any) => {
          // Complete 4 rows (below the 15-row checkpoint threshold), then throw unexpectedly
          for (let i = 0; i < 4; i++) {
            await opts.onRowResult(i, {
              ok: true,
              eventId: `evt-before-crash-${i}`,
              celebration: { id: `evt-before-crash-${i}`, recipientName: inputs[i].recipientName },
            });
          }
          throw new Error('Unexpected mid-batch crash');
        }),
      };

      const worker = loadBackground(crashingStorage);
      const rows = Array.from({ length: 8 }, (_, i) => ({
        recipientName: `Crash Row ${i + 1}`,
        occasion: 'birthday',
        month: 7,
        day: i + 1,
      }));

      const res = await worker.startBulkImportJob(
        { format: 'csv', rows },
        { awaitCompletion: true, interactive: false }
      );

      expect(res.ok).toBe(false);
      expect(res.error).toContain('Unexpected mid-batch crash');

      const status = await worker.getBulkImportStatus();
      expect(status.job.status).toBe('completed_with_errors');
      expect(status.job.importedCount).toBe(4);
      expect(status.job.failedCount).toBe(4);
      expect(status.job.pendingCount).toBe(0);
      expect(status.job.rows.slice(0, 4).every((r: any) => r.status === 'created')).toBe(true);
      expect(status.job.rows.slice(4).every((r: any) => r.status === 'failed')).toBe(true);
    });
  });

  describe('Single-flight coalesced badge scheduler with area filtering', () => {
    function installStorageOnChangedCapture(chromeMock: any) {
      const listeners: Array<(changes: Record<string, any>, areaName?: string) => void> = [];
      chromeMock.storage.onChanged = {
        addListener: jest.fn((fn: (changes: Record<string, any>, areaName?: string) => void) => {
          listeners.push(fn);
        }),
      };
      return {
        listeners,
        emit(changes: Record<string, any>, areaName?: string) {
          for (const fn of listeners) {
            if (arguments.length >= 2) {
              fn(changes, areaName);
            } else {
              fn(changes);
            }
          }
        },
      };
    }

    it('benchmarks 5-event restoreBackupData storage burst: collapses 30-35 baseline IPC calls into 6-7 calls across 1 coalesced run', async () => {
      const localStore: Record<string, any> = {
        autogifter_cached_celebrations: [
          { id: 'ev-1', recipientName: 'Sarah', daysUntil: 2, date: '2026-12-31' },
          { id: 'ev-2', recipientName: 'Alex', daysUntil: 4, date: '2026-12-31' },
          { id: 'ev-3', recipientName: 'Maya', daysUntil: 5, date: '2026-12-31' },
        ],
        autogifter_settings: { showBadge: true, remindersMuted: false },
        autogifter_gift_history: [{ eventId: 'ev-2', year: 2026, status: 'sent' }],
        autogifter_ignored_events: [{ id: 'ev-3', title: "Maya's Birthday" }],
        autogifter_snoozed_events: {},
      };
      const syncStore: Record<string, any> = {
        autogifter_settings: { showBadge: true, remindersMuted: false },
      };

      const ipcCounts = {
        localGet: 0,
        syncGet: 0,
        localSet: 0,
        setBadgeText: 0,
      };

      const readKeys = (store: Record<string, any>, keys: any) => {
        if (!keys) return { ...store };
        const keyList = Array.isArray(keys)
          ? keys
          : typeof keys === 'string'
            ? [keys]
            : Object.keys(keys);
        const out: Record<string, any> = {};
        for (const k of keyList) {
          if (Object.prototype.hasOwnProperty.call(store, k)) {
            out[k] = store[k];
          }
        }
        return out;
      };

      env.chrome.storage.local.get = jest.fn((keys: any, cb?: (res: any) => void) => {
        ipcCounts.localGet += 1;
        const result = readKeys(localStore, keys);
        if (typeof cb === 'function') {
          cb(result);
          return undefined;
        }
        return Promise.resolve(result);
      }) as any;

      env.chrome.storage.local.set = jest.fn((items: Record<string, any>, cb?: () => void) => {
        ipcCounts.localSet += 1;
        Object.assign(localStore, items);
        if (typeof cb === 'function') {
          cb();
          return undefined;
        }
        return Promise.resolve();
      }) as any;

      env.chrome.storage.sync.get = jest.fn((keys: any, cb?: (res: any) => void) => {
        ipcCounts.syncGet += 1;
        const result = readKeys(syncStore, keys);
        if (typeof cb === 'function') {
          cb(result);
          return undefined;
        }
        return Promise.resolve(result);
      }) as any;

      const setBadgeText = jest.fn((details: any) => {
        ipcCounts.setBadgeText += 1;
        return details;
      });
      env.chrome.action = {
        setBadgeText,
        setBadgeBackgroundColor: jest.fn(),
      };

      const onChanged = installStorageOnChangedCapture(env.chrome);

      // Load real chromeStorage + storage modules so recalculateToolbarBadge executes real storage IPC paths
      jest.resetModules();
      const chromeStorage = require('../../extension/shared/chromeStorage.js');
      (global as any).AutoGifterChromeStorage = chromeStorage;
      const realStorage = require('../../extension/storage.js');
      (global as any).AutoGifterStorage = realStorage;
      require('../../extension/background.js');

      // Allow startup recovery reads to finish before measuring the restoreBackupData burst
      await new Promise((r) => setTimeout(r, 5));
      ipcCounts.localGet = 0;
      ipcCounts.syncGet = 0;
      ipcCounts.localSet = 0;
      ipcCounts.setBadgeText = 0;
      setBadgeText.mockClear();

      expect(onChanged.listeners.length).toBeGreaterThan(0);

      // Simulate the 5-event restoreBackupData burst:
      // 1-2: saveGiftHistoryList (local + sync)
      // 3-4: persistIgnoredEvents (local + sync)
      // 5:   saveCachedCelebrations (local)
      onChanged.emit(
        { autogifter_gift_history: { newValue: localStore.autogifter_gift_history } },
        'local'
      );
      onChanged.emit(
        { autogifter_gift_history: { newValue: localStore.autogifter_gift_history } },
        'sync'
      );
      onChanged.emit(
        { autogifter_ignored_events: { newValue: localStore.autogifter_ignored_events } },
        'local'
      );
      onChanged.emit(
        { autogifter_ignored_events: { newValue: localStore.autogifter_ignored_events } },
        'sync'
      );
      onChanged.emit(
        { autogifter_cached_celebrations: { newValue: localStore.autogifter_cached_celebrations } },
        'local'
      );

      await new Promise((r) => setTimeout(r, 35));

      const totalStorageIpcCalls = ipcCounts.localGet + ipcCounts.syncGet + ipcCounts.localSet;
      // Baseline (5 overlapping runs without coalescing/area filtering): 30-35 storage IPC calls & 5 badge writes
      // Post-fix (1 coalesced run): 6-7 storage IPC calls & 1 badge write
      expect(ipcCounts.setBadgeText).toBe(1);
      expect(totalStorageIpcCalls).toBeGreaterThanOrEqual(6);
      expect(totalStorageIpcCalls).toBeLessThanOrEqual(7);
      expect(setBadgeText).toHaveBeenLastCalledWith({ text: '1' });

      delete (global as any).AutoGifterChromeStorage;
    });

    it('filters non-local chrome.storage.onChanged events while preserving compatibility when areaName is omitted', async () => {
      const setBadgeText = jest.fn();
      env.chrome.action = {
        setBadgeText,
        setBadgeBackgroundColor: jest.fn(),
      };
      const onChanged = installStorageOnChangedCapture(env.chrome);
      const storageSpy = {
        getCachedCelebrationsAsync: jest
          .fn()
          .mockResolvedValue([{ id: 'ev-1', recipientName: 'Sam', daysUntil: 1 }]),
        getSettings: jest.fn().mockResolvedValue({ showBadge: true, remindersMuted: false }),
        getCelebrationHistory: jest.fn().mockResolvedValue([]),
        getIgnoredEvents: jest.fn().mockResolvedValue([]),
        clearExpiredSnoozes: jest.fn().mockResolvedValue({ remaining: {} }),
      };

      loadBackground(storageSpy);

      // 1. Dual-area write (local + sync) on gift history triggers only 1 recalculation
      onChanged.emit({ autogifter_gift_history: { newValue: [] } }, 'local');
      onChanged.emit({ autogifter_gift_history: { newValue: [] } }, 'sync');
      await new Promise((r) => setTimeout(r, 30));
      expect(storageSpy.getSettings).toHaveBeenCalledTimes(1);
      expect(setBadgeText).toHaveBeenCalledTimes(1);

      // 2. Sync-only and session-only events are ignored completely
      storageSpy.getSettings.mockClear();
      setBadgeText.mockClear();
      onChanged.emit({ autogifter_ignored_events: { newValue: [] } }, 'sync');
      onChanged.emit({ autogifter_gift_history: { newValue: [] } }, 'session');
      await new Promise((r) => setTimeout(r, 30));
      expect(storageSpy.getSettings).not.toHaveBeenCalled();
      expect(setBadgeText).not.toHaveBeenCalled();

      // 3. Dual-area write on ignored events triggers only 1 recalculation
      onChanged.emit({ autogifter_ignored_events: { newValue: [] } }, 'local');
      onChanged.emit({ autogifter_ignored_events: { newValue: [] } }, 'sync');
      await new Promise((r) => setTimeout(r, 30));
      expect(storageSpy.getSettings).toHaveBeenCalledTimes(1);

      // 4. Omitting areaName (legacy unit test mocks) still triggers recalculation
      storageSpy.getSettings.mockClear();
      onChanged.emit({ autogifter_gift_history: { newValue: [] } });
      await new Promise((r) => setTimeout(r, 30));
      expect(storageSpy.getSettings).toHaveBeenCalledTimes(1);
    });

    it('coalesces concurrent recalculations into at most 1 active run plus 1 trailing pass and merges explicit calls with pending onChanged timers', async () => {
      const setBadgeText = jest.fn();
      env.chrome.action = {
        setBadgeText,
        setBadgeBackgroundColor: jest.fn(),
      };
      const onChanged = installStorageOnChangedCapture(env.chrome);

      let resolveFirstRun!: (val: any) => void;
      let blockFirstRun = true;
      let runCount = 0;
      const storageSpy = {
        getCachedCelebrationsAsync: jest.fn(() => {
          if (runCount === 1 && blockFirstRun) {
            return Promise.resolve([
              { id: 'ev-old-1', recipientName: 'A', daysUntil: 1 },
              { id: 'ev-old-2', recipientName: 'B', daysUntil: 2 },
            ]);
          }
          return Promise.resolve([{ id: 'ev-latest', recipientName: 'Taylor', daysUntil: 1 }]);
        }),
        getSettings: jest.fn(() => {
          runCount += 1;
          if (runCount === 1 && blockFirstRun) {
            return new Promise((resolve) => {
              resolveFirstRun = resolve;
            });
          }
          return Promise.resolve({ showBadge: true, remindersMuted: false });
        }),
        getCelebrationHistory: jest.fn().mockResolvedValue([]),
        getIgnoredEvents: jest.fn().mockResolvedValue([]),
        clearExpiredSnoozes: jest.fn().mockResolvedValue({ remaining: {} }),
      };

      const worker = loadBackground(storageSpy);

      // Start first run explicitly
      const firstPromise = worker.recalculateToolbarBadge(storageSpy);
      expect(runCount).toBe(1);

      // While first run is in flight, fire multiple onChanged events and explicit calls
      onChanged.emit({ autogifter_gift_history: { newValue: [] } }, 'local');
      onChanged.emit({ autogifter_ignored_events: { newValue: [] } }, 'local');
      const secondPromise = worker.recalculateToolbarBadge(storageSpy);
      const thirdPromise = worker.recalculateToolbarBadge(storageSpy);

      // Still only 1 active run while first is blocked
      expect(runCount).toBe(1);

      // Release first run -> should run exactly 1 trailing pass
      resolveFirstRun({ showBadge: true, remindersMuted: false });
      await Promise.all([firstPromise, secondPromise, thirdPromise]);

      expect(runCount).toBe(2);
      expect(setBadgeText).toHaveBeenLastCalledWith({ text: '1' });

      // Now test explicit call cancelling/merging a pending onChanged coalescing timer
      blockFirstRun = false;
      runCount = 0;
      setBadgeText.mockClear();
      onChanged.emit({ autogifter_snoozed_events: { newValue: {} } }, 'local');
      await worker.recalculateToolbarBadge(storageSpy);
      await new Promise((r) => setTimeout(r, 30));

      expect(runCount).toBe(1);
      expect(setBadgeText).toHaveBeenCalledTimes(1);
    });

    it('prevents stale recalculation results from overwriting a newer direct updateToolbarBadge call', async () => {
      const setBadgeText = jest.fn();
      env.chrome.action = {
        setBadgeText,
        setBadgeBackgroundColor: jest.fn(),
      };

      let resolveSlowSettings!: (val: any) => void;
      const slowStorage = {
        getCachedCelebrationsAsync: jest.fn().mockResolvedValue([
          { id: 'ev-s1', recipientName: 'Stale 1', daysUntil: 1 },
          { id: 'ev-s2', recipientName: 'Stale 2', daysUntil: 2 },
          { id: 'ev-s3', recipientName: 'Stale 3', daysUntil: 3 },
        ]),
        getSettings: jest.fn(
          () =>
            new Promise((resolve) => {
              resolveSlowSettings = resolve;
            })
        ),
        getCelebrationHistory: jest.fn().mockResolvedValue([]),
        getIgnoredEvents: jest.fn().mockResolvedValue([]),
        clearExpiredSnoozes: jest.fn().mockResolvedValue({ remaining: {} }),
      };

      const worker = loadBackground(slowStorage);
      setBadgeText.mockClear();

      // 1. Start a slow recalculation (will eventually resolve with 3 events)
      const slowRecalcPromise = worker.recalculateToolbarBadge(slowStorage);

      // 2. While slow recalc is in flight, a newer direct updateToolbarBadge call (e.g. performBackgroundSync) writes count '1'
      worker.updateToolbarBadge(
        [{ id: 'ev-fresh', recipientName: 'Fresh', daysUntil: 1 }],
        { showBadge: true, remindersMuted: false },
        { storage: slowStorage }
      );
      expect(setBadgeText).toHaveBeenCalledTimes(1);
      expect(setBadgeText).toHaveBeenLastCalledWith({ text: '1' });

      // 3. Slow recalculation resolves late with stale 3 events -> must be discarded!
      resolveSlowSettings({ showBadge: true, remindersMuted: false });
      await slowRecalcPromise;

      expect(setBadgeText).toHaveBeenCalledTimes(1);
      expect(setBadgeText).toHaveBeenLastCalledWith({ text: '1' });

      // 4. Direct call with showBadge: false also invalidates any older slow recalculation
      let resolveSlowSettings2!: (val: any) => void;
      slowStorage.getSettings = jest.fn(
        () =>
          new Promise((resolve) => {
            resolveSlowSettings2 = resolve;
          })
      );
      setBadgeText.mockClear();

      const slowRecalcPromise2 = worker.recalculateToolbarBadge(slowStorage);
      worker.updateToolbarBadge(
        [{ id: 'ev-muted', recipientName: 'Muted', daysUntil: 1 }],
        { showBadge: false, remindersMuted: false },
        { storage: slowStorage }
      );
      expect(setBadgeText).toHaveBeenCalledTimes(1);
      expect(setBadgeText).toHaveBeenLastCalledWith({ text: '' });

      resolveSlowSettings2({ showBadge: true, remindersMuted: false });
      await slowRecalcPromise2;

      expect(setBadgeText).toHaveBeenCalledTimes(1);
      expect(setBadgeText).toHaveBeenLastCalledWith({ text: '' });
    });
  });

  describe('Settings-gated badge refresh and parallel storage reads', () => {
    let bg: any;

    beforeEach(() => {
      bg = loadBackground();
    });

    it.each([
      { label: 'showBadge === false', settings: { showBadge: false, remindersMuted: false } },
      { label: 'remindersMuted === true', settings: { showBadge: true, remindersMuted: true } },
    ])(
      'returns early after getSettings and clears badge without extra storage reads when $label',
      async ({ settings }) => {
        env.chrome.action._badgeText = '3';
        env.chrome.storage._localMap.autogifter_cached_celebrations = [
          { id: 'ev-muted-1', calendarId: 'primary', daysUntil: 1 },
        ];
        const localGetSpy = jest.spyOn(env.chrome.storage.local, 'get');
        const setBadgeTextSpy = jest.spyOn(env.chrome.action, 'setBadgeText');

        const gatedStorage = {
          getSettings: jest.fn().mockResolvedValue(settings),
          getCachedCelebrationsAsync: jest.fn().mockResolvedValue([]),
          getCelebrationHistory: jest.fn().mockResolvedValue([]),
          getIgnoredEvents: jest.fn().mockResolvedValue([]),
          clearExpiredSnoozes: jest.fn().mockResolvedValue({ remaining: {} }),
          getSnoozedEvents: jest.fn().mockResolvedValue({}),
        };

        await bg.recalculateToolbarBadge(gatedStorage);

        expect(gatedStorage.getSettings).toHaveBeenCalledTimes(1);
        expect(setBadgeTextSpy).toHaveBeenCalledWith({ text: '' });
        expect(env.chrome.action._badgeText).toBe('');
        expect(localGetSpy).not.toHaveBeenCalled();
        expect(gatedStorage.getCachedCelebrationsAsync).not.toHaveBeenCalled();
        expect(gatedStorage.getCelebrationHistory).not.toHaveBeenCalled();
        expect(gatedStorage.getIgnoredEvents).not.toHaveBeenCalled();
        expect(gatedStorage.clearExpiredSnoozes).not.toHaveBeenCalled();
        expect(gatedStorage.getSnoozedEvents).not.toHaveBeenCalled();
      }
    );

    it('starts celebrations, gift history, ignored events, and clearExpiredSnoozes in the same event-loop turn via Promise.all', async () => {
      type Deferred<T> = { promise: Promise<T>; resolve: (val: T) => void };
      const createDeferred = <T>(): Deferred<T> => {
        let resolve!: (val: T) => void;
        const promise = new Promise<T>((r) => {
          resolve = r;
        });
        return { promise, resolve };
      };

      const settingsDeferred = createDeferred<any>();
      const historyDeferred = createDeferred<any[]>();
      const ignoredDeferred = createDeferred<any[]>();
      const snoozeDeferred = createDeferred<any>();
      let localGetCallback: ((res: any) => void) | null = null;

      env.chrome.storage.local.get = jest.fn((_keys: any, cb?: (res: any) => void) => {
        localGetCallback = cb || null;
      }) as any;

      const parallelStorage = {
        getSettings: jest.fn(() => settingsDeferred.promise),
        getCelebrationHistory: jest.fn(() => historyDeferred.promise),
        getIgnoredEvents: jest.fn(() => ignoredDeferred.promise),
        clearExpiredSnoozes: jest.fn(() => snoozeDeferred.promise),
      };

      const refreshPromise = bg.recalculateToolbarBadge(parallelStorage);

      // Before settings resolve, none of the four post-settings reads should have started.
      expect(parallelStorage.getSettings).toHaveBeenCalledTimes(1);
      expect(env.chrome.storage.local.get).not.toHaveBeenCalled();
      expect(parallelStorage.getCelebrationHistory).not.toHaveBeenCalled();
      expect(parallelStorage.getIgnoredEvents).not.toHaveBeenCalled();
      expect(parallelStorage.clearExpiredSnoozes).not.toHaveBeenCalled();

      // Resolve settings and flush a single microtask tick.
      settingsDeferred.resolve({ showBadge: true, remindersMuted: false });
      await Promise.resolve();
      await Promise.resolve();

      // All four reads must be initiated before any of them resolves (fails if sequential).
      expect(env.chrome.storage.local.get).toHaveBeenCalledTimes(1);
      expect(parallelStorage.getCelebrationHistory).toHaveBeenCalledTimes(1);
      expect(parallelStorage.getIgnoredEvents).toHaveBeenCalledTimes(1);
      expect(parallelStorage.clearExpiredSnoozes).toHaveBeenCalledTimes(1);

      // Now resolve all four concurrently-started reads.
      if (localGetCallback) {
        (localGetCallback as (res: any) => void)({
          autogifter_cached_celebrations: [
            { id: 'ev-1', calendarId: 'primary', daysUntil: 1 },
            { id: 'ev-2', calendarId: 'primary', daysUntil: 2 },
            { id: 'ev-3', calendarId: 'primary', daysUntil: 3 },
            { id: 'ev-4', calendarId: 'primary', daysUntil: 4 },
          ],
        });
      }
      historyDeferred.resolve([{ eventId: 'ev-2', year: new Date().getFullYear() }]);
      ignoredDeferred.resolve([{ id: 'ev-3' }]);
      snoozeDeferred.resolve({
        remaining: { 'primary::ev-4': { wakeAt: Date.now() + 3600_000 } },
      });

      await refreshPromise;
      // Only ev-1 remains active after ev-2 (sent), ev-3 (ignored), ev-4 (snoozed).
      expect(env.chrome.action._badgeText).toBe('1');
      expect(env.chrome.action._badgeColor).toBe('#e11d48');
    });

    it('invokes storage.clearExpiredSnoozes only once in handleSnoozeWakeAlarm when a valid remaining map is returned', async () => {
      const futureWake = Date.now() + 3600_000;
      env.chrome.storage._localMap.autogifter_cached_celebrations = [
        { id: 'ev-woke', calendarId: 'primary', daysUntil: 1 },
        { id: 'ev-still-snoozed', calendarId: 'primary', daysUntil: 2 },
      ];

      const wakeStorage = {
        getSettings: jest.fn().mockResolvedValue({
          showBadge: true,
          remindersMuted: false,
          desktopNotificationsEnabled: false,
        }),
        getCelebrationHistory: jest.fn().mockResolvedValue([]),
        getIgnoredEvents: jest.fn().mockResolvedValue([]),
        clearExpiredSnoozes: jest.fn().mockResolvedValue({
          clearedKeys: ['primary::ev-woke'],
          clearedRecords: [],
          remaining: {
            'primary::ev-still-snoozed': { wakeAt: futureWake },
          },
        }),
        getSnoozedEvents: jest.fn().mockResolvedValue({}),
      };

      await bg.handleSnoozeWakeAlarm('yearly_snooze_wake_ev_woke', wakeStorage);

      expect(wakeStorage.clearExpiredSnoozes).toHaveBeenCalledTimes(1);
      expect(wakeStorage.getSnoozedEvents).not.toHaveBeenCalled();
      expect(env.chrome.action._badgeText).toBe('1');

      // Also verify empty remaining map {} still avoids a second clearExpiredSnoozes call.
      wakeStorage.clearExpiredSnoozes.mockClear();
      wakeStorage.clearExpiredSnoozes.mockResolvedValueOnce({
        clearedKeys: ['primary::ev-still-snoozed'],
        clearedRecords: [],
        remaining: {},
      });

      await bg.handleSnoozeWakeAlarm('yearly_snooze_wake_ev_still', wakeStorage);

      expect(wakeStorage.clearExpiredSnoozes).toHaveBeenCalledTimes(1);
      expect(env.chrome.action._badgeText).toBe('2');
    });

    it('keeps snooze pruning active in handleSnoozeWakeAlarm when badge is hidden or muted while skipping post-settings badge reads', async () => {
      env.chrome.action._badgeText = '2';
      const localGetSpy = jest.spyOn(env.chrome.storage.local, 'get');
      const mutedWakeStorage = {
        getSettings: jest.fn().mockResolvedValue({
          showBadge: false,
          remindersMuted: true,
          desktopNotificationsEnabled: false,
        }),
        getCelebrationHistory: jest.fn().mockResolvedValue([]),
        getIgnoredEvents: jest.fn().mockResolvedValue([]),
        clearExpiredSnoozes: jest.fn().mockResolvedValue({
          clearedKeys: ['primary::ev-1'],
          clearedRecords: [],
          remaining: {},
        }),
      };

      await bg.handleSnoozeWakeAlarm('yearly_snooze_wake_ev_1', mutedWakeStorage);

      expect(mutedWakeStorage.clearExpiredSnoozes).toHaveBeenCalledTimes(1);
      expect(mutedWakeStorage.getSettings).toHaveBeenCalledTimes(1);
      expect(env.chrome.action._badgeText).toBe('');
      expect(localGetSpy).not.toHaveBeenCalled();
      expect(mutedWakeStorage.getCelebrationHistory).not.toHaveBeenCalled();
      expect(mutedWakeStorage.getIgnoredEvents).not.toHaveBeenCalled();
    });

    it('falls back to getSnoozedEventsFromLocal when clearExpiredSnoozes is missing, throws, or omits a valid remaining map', async () => {
      const futureWake = Date.now() + 3600_000;
      env.chrome.storage._localMap.autogifter_cached_celebrations = [
        { id: 'ev-a', calendarId: 'primary', daysUntil: 1 },
        { id: 'ev-b', calendarId: 'primary', daysUntil: 2 },
      ];

      // 1. Missing clearExpiredSnoozes in recalculateToolbarBadge
      const missingPrunerStorage = {
        getSettings: jest.fn().mockResolvedValue({ showBadge: true, remindersMuted: false }),
        getCelebrationHistory: jest.fn().mockResolvedValue([]),
        getIgnoredEvents: jest.fn().mockResolvedValue([]),
        getSnoozedEvents: jest.fn().mockResolvedValue({
          'primary::ev-b': { wakeAt: futureWake },
        }),
      };
      await bg.recalculateToolbarBadge(missingPrunerStorage);
      expect(missingPrunerStorage.getSnoozedEvents).toHaveBeenCalledTimes(1);
      expect(env.chrome.action._badgeText).toBe('1');

      // 2. handleSnoozeWakeAlarm receives a result without a valid remaining map
      const malformedPruneStorage = {
        getSettings: jest.fn().mockResolvedValue({
          showBadge: true,
          remindersMuted: false,
          desktopNotificationsEnabled: false,
        }),
        getCelebrationHistory: jest.fn().mockResolvedValue([]),
        getIgnoredEvents: jest.fn().mockResolvedValue([]),
        clearExpiredSnoozes: jest.fn().mockResolvedValue({
          clearedKeys: [],
          clearedRecords: [],
          remaining: null,
        }),
        getSnoozedEvents: jest.fn().mockResolvedValue({
          'primary::ev-b': { wakeAt: futureWake },
        }),
      };
      await bg.handleSnoozeWakeAlarm('yearly_snooze_wake_ev_a', malformedPruneStorage);
      expect(malformedPruneStorage.getSnoozedEvents).toHaveBeenCalledTimes(1);
      expect(env.chrome.action._badgeText).toBe('1');
    });

    it('cuts synthetic 20 ms storage IPC latency from 5 sequential hops (>= 100 ms) down to 2 hops (< 65 ms) active and 1 hop (< 35 ms) muted', async () => {
      const IPC_DELAY_MS = 20;
      const now = Date.now();

      env.chrome.storage._localMap.autogifter_cached_celebrations = [
        { id: 'bench-1', calendarId: 'primary', daysUntil: 1 },
        { id: 'bench-2', calendarId: 'primary', daysUntil: 3 },
      ];
      env.chrome.storage._localMap.autogifter_settings = {
        showBadge: true,
        remindersMuted: false,
      };
      env.chrome.storage._localMap.autogifter_gift_history = [];
      env.chrome.storage._localMap.autogifter_ignored_events = [];
      env.chrome.storage._localMap.autogifter_snoozed_events = {
        'primary::bench-2': { wakeAt: now + 3600_000 },
      };

      let localGetCount = 0;
      const origLocalGet = env.chrome.storage.local.get.bind(env.chrome.storage.local);
      env.chrome.storage.local.get = jest.fn((keys: any, cb?: (res: any) => void) => {
        localGetCount += 1;
        setTimeout(() => {
          origLocalGet(keys, cb);
        }, IPC_DELAY_MS);
      }) as any;

      const readLocalKey = (key: string): Promise<any> =>
        new Promise((resolve) => {
          env.chrome.storage.local.get([key], (res: any) => {
            resolve(res ? res[key] : undefined);
          });
        });

      const delayedStorage = {
        getSettings: jest.fn(() => readLocalKey('autogifter_settings')),
        getCelebrationHistory: jest.fn(() => readLocalKey('autogifter_gift_history')),
        getIgnoredEvents: jest.fn(() => readLocalKey('autogifter_ignored_events')),
        clearExpiredSnoozes: jest.fn(async () => {
          const remaining = (await readLocalKey('autogifter_snoozed_events')) || {};
          return { remaining, clearedKeys: [], clearedRecords: [] };
        }),
      };

      // Baseline: 5 strictly sequential storage IPC hops (previous implementation behavior)
      const baselineStart = Date.now();
      await readLocalKey('autogifter_cached_celebrations');
      await delayedStorage.getSettings();
      await delayedStorage.getCelebrationHistory();
      await delayedStorage.getIgnoredEvents();
      await delayedStorage.clearExpiredSnoozes();
      const baselineMs = Date.now() - baselineStart;

      // Active post-fix refresh: 1 hop (getSettings) + 1 parallel hop (4 concurrent reads) = 2 hops
      localGetCount = 0;
      const activeStart = Date.now();
      await bg.recalculateToolbarBadge(delayedStorage);
      const activeMs = Date.now() - activeStart;

      expect(env.chrome.action._badgeText).toBe('1');
      expect(localGetCount).toBe(5);
      expect(baselineMs).toBeGreaterThanOrEqual(100);
      expect(activeMs).toBeLessThan(65);

      // Muted post-fix refresh: 1 hop (getSettings only), 0 extra reads
      env.chrome.storage._localMap.autogifter_settings = {
        showBadge: true,
        remindersMuted: true,
      };
      localGetCount = 0;
      const mutedStart = Date.now();
      await bg.recalculateToolbarBadge(delayedStorage);
      const mutedMs = Date.now() - mutedStart;

      expect(env.chrome.action._badgeText).toBe('');
      expect(localGetCount).toBe(1);
      expect(mutedMs).toBeLessThan(35);
    });
  });
});
