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
              { id: 'e3', recipientName: 'Later', celebrationType: 'birthday', daysUntil: 20 }
            ]
          }
        }
      }),
      saveSettings: jest.fn().mockResolvedValue({})
    };
    bg = loadBackground();
  });

  afterEach(() => {
    delete (global as any).AutoGifterStorage;
    jest.restoreAllMocks();
  });

  describe('Lifecycle listeners (onInstalled, onStartup, onAlarm)', () => {
    it('onInstalled creates daily alarm, opens Google Calendar on fresh install, and triggers background sync', async () => {
      env.chrome.tabs._mockTabs = [];
      env.chrome.runtime.onInstalled._trigger({ reason: 'install' });

      expect(env.chrome.alarms._alarms[bg.ALARM_NAME]).toEqual({
        name: bg.ALARM_NAME,
        periodInMinutes: 1440
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(env.openedUrls).toContain('https://calendar.google.com/');
      expect(mockStorage.fetchCalendarEventsViaOAuth).toHaveBeenCalledWith(30, false);
    });

    it('onInstalled does NOT open a new calendar tab on extension update', async () => {
      env.chrome.tabs._mockTabs = [];
      env.chrome.runtime.onInstalled._trigger({ reason: 'update' });

      await new Promise((r) => setTimeout(r, 10));
      expect(env.openedUrls).toHaveLength(0);
      expect(mockStorage.fetchCalendarEventsViaOAuth).toHaveBeenCalledWith(30, false);
    });

    it('onStartup recreates periodic alarm when missing and runs background sync', async () => {
      expect(env.chrome.alarms._alarms[bg.ALARM_NAME]).toBeUndefined();
      env.chrome.runtime.onStartup._trigger();

      expect(env.chrome.alarms._alarms[bg.ALARM_NAME]).toEqual({
        name: bg.ALARM_NAME,
        periodInMinutes: 1440
      });
      await new Promise((r) => setTimeout(r, 10));
      expect(mockStorage.fetchCalendarEventsViaOAuth).toHaveBeenCalledWith(30, false);
    });

    it('onStartup preserves existing periodic alarm without recreating it', async () => {
      env.chrome.alarms.create(bg.ALARM_NAME, { periodInMinutes: 720 });
      const createSpy = jest.spyOn(env.chrome.alarms, 'create');

      env.chrome.runtime.onStartup._trigger();
      expect(createSpy).not.toHaveBeenCalled();
    });

    it('onAlarm triggers background sync only for yearly_periodic_sync alarm', async () => {
      env.chrome.alarms.onAlarm._trigger({ name: 'other_alarm' });
      await new Promise((r) => setTimeout(r, 10));
      expect(mockStorage.fetchCalendarEventsViaOAuth).not.toHaveBeenCalled();

      env.chrome.alarms.onAlarm._trigger({ name: bg.ALARM_NAME });
      await new Promise((r) => setTimeout(r, 10));
      expect(mockStorage.fetchCalendarEventsViaOAuth).toHaveBeenCalledWith(30, false);
    });
  });

  describe('performBackgroundSync & badge updates', () => {
    it('sets action badge count for events within 7 days, writes sync status, and saves hasConnectedCalendar', async () => {
      const res = await bg.performBackgroundSync({ interactive: true, openCalendar: true });

      expect(res.ok).toBe(true);
      expect(mockStorage.fetchCalendarEventsViaOAuth).toHaveBeenCalledWith(30, true);
      expect(env.chrome.action._badgeText).toBe('2');
      expect(env.chrome.action._badgeColor).toBe('#e11d48');
      expect(env.chrome.storage._localMap.yearly_sync_status).toMatchObject({
        inProgress: false,
        celebrationCount: 3,
        lastError: null
      });
      expect(mockStorage.saveSettings).toHaveBeenCalledWith({ hasConnectedCalendar: true });
      expect(env.chrome.windows._focusedWindowId).toBe(10);
    });

    it('clears action badge text when no events are within 7 days', async () => {
      mockStorage.fetchCalendarEventsViaOAuth.mockResolvedValueOnce({
        ok: true,
        data: {
          sync: {
            events: [{ id: 'far-1', recipientName: 'Far', daysUntil: 15 }]
          }
        }
      });

      const res = await bg.performBackgroundSync();
      expect(res.ok).toBe(true);
      expect(env.chrome.action._badgeText).toBe('');
    });

    it('records error in yearly_sync_status when fetchCalendarEventsViaOAuth returns ok=false', async () => {
      mockStorage.fetchCalendarEventsViaOAuth.mockResolvedValueOnce({
        ok: false,
        error: 'OAuth consent cancelled'
      });

      const res = await bg.performBackgroundSync({ interactive: true });
      expect(res).toEqual({ ok: false, error: 'OAuth consent cancelled' });
      expect(env.chrome.storage._localMap.yearly_sync_status).toEqual({
        inProgress: false,
        lastError: 'OAuth consent cancelled'
      });
    });

    it('catches thrown exceptions and persists lastError', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      mockStorage.fetchCalendarEventsViaOAuth.mockRejectedValueOnce(new Error('Network offline'));

      const res = await bg.performBackgroundSync();
      expect(res).toEqual({ ok: false, error: 'Network offline' });
      expect(env.chrome.storage._localMap.yearly_sync_status).toEqual({
        inProgress: false,
        lastError: 'Network offline'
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
        json: async () => ({ items: [] })
      });

      const res = await bgFallback.performBackgroundSync({ interactive: false });
      expect(res.ok).toBe(true);
      delete (global as any).fetch;
    });
  });

  describe('openOrFocusGoogleCalendar', () => {
    it('focuses an existing Google Calendar tab and its window', async () => {
      env.chrome.tabs._mockTabs = [{ id: 42, windowId: 77, url: 'https://calendar.google.com/calendar/u/0/r' }];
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
      expect(env.chrome.runtime.onMessage._trigger({ action: 'unknown_action' }, {}, sendResponse)).toBe(false);
      expect(sendResponse).not.toHaveBeenCalled();
    });
  });
});
