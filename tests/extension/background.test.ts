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
});
