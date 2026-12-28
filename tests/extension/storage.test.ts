import { setupMockEnvironment } from './helpers/domMock';

describe('Extension Storage & OAuth Calendar Integration (extension/storage.js)', () => {
  let env: ReturnType<typeof setupMockEnvironment>;
  let storage: any;
  let core: any;

  function reloadStorageModule() {
    jest.resetModules();
    const mod = require('../../extension/storage.js');
    (global as any).AutoGifterStorage = mod;
    return mod;
  }

  beforeEach(() => {
    env = setupMockEnvironment();
    core = require('../../extension/core/CoreEngine.js');
    (global as any).AutoGifterCore = core;
    storage = reloadStorageModule();
  });

  afterEach(() => {
    delete (global as any).fetch;
    delete (global as any).AutoGifterStorage;
    jest.restoreAllMocks();
  });

  describe('Settings & gchatWebhookUrl reload persistence', () => {
    it('persists gchatWebhookUrl and reminders across fresh module reload (chrome.storage.local & sync)', async () => {
      const webhook = 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=test&token=xyz';
      await storage.saveSettings({
        reminders: [14, 1],
        gchatWebhookUrl: webhook,
        hasConnectedCalendar: true
      });

      // Reload extension/storage.js to wipe in-memory memoryStorage cache
      const freshStorage = reloadStorageModule();
      const loaded = await freshStorage.getSettings();

      expect(loaded.gchatWebhookUrl).toBe(webhook);
      expect(loaded.reminders).toEqual([14, 1]);
      expect(loaded.hasConnectedCalendar).toBe(true);
    });

    it('clears persisted settings and cached celebrations via clearSettings()', async () => {
      await storage.saveSettings({
        reminders: [14],
        gchatWebhookUrl: 'https://chat.googleapis.com/v1/spaces/BBB/messages'
      });
      storage.saveCachedCelebrations([{ id: 'c1', recipientName: 'Sarah' }]);

      await storage.clearSettings();
      const freshStorage = reloadStorageModule();
      const loaded = await freshStorage.getSettings();

      expect(loaded.gchatWebhookUrl).toBeUndefined();
      expect(loaded.reminders).toEqual([7, 3]);
      expect(await freshStorage.getCachedCelebrationsAsync()).toEqual([]);
    });
  });

  describe('getGoogleAuthToken native & launchWebAuthFlow fallback', () => {
    it('returns native token when chrome.identity.getAuthToken succeeds', async () => {
      env.chrome.identity._mockToken = 'native-oauth-token-123';
      const res = await storage.getGoogleAuthToken(true);
      expect(res).toEqual({ ok: true, token: 'native-oauth-token-123' });
    });

    it('falls back to launchWebAuthFlow and parses #access_token when getAuthToken fails', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      env.chrome.identity._authError = { message: 'OAuth2 not granted' };
      env.chrome.identity._webAuthResponseUrl =
        'https://lhifmijfheppabhbjphipdeafeklnpnn.chromiumapp.org/#access_token=web-flow-token-456&token_type=Bearer';

      const res = await storage.getGoogleAuthToken(true);
      expect(res).toEqual({ ok: true, token: 'web-flow-token-456' });
      expect(warnSpy).toHaveBeenCalled();
    });

    it('falls back to launchWebAuthFlow and parses ?access_token query string', async () => {
      env.chrome.identity._mockToken = null;
      env.chrome.identity._webAuthResponseUrl =
        'https://lhifmijfheppabhbjphipdeafeklnpnn.chromiumapp.org/?access_token=query-token-789';

      const res = await storage.getGoogleAuthToken(true);
      expect(res).toEqual({ ok: true, token: 'query-token-789' });
    });

    it('does not invoke launchWebAuthFlow in non-interactive mode', async () => {
      const launchSpy = jest.spyOn(env.chrome.identity, 'launchWebAuthFlow');
      env.chrome.identity._mockToken = null;
      env.chrome.identity._authError = { message: 'User interaction required' };

      const res = await storage.getGoogleAuthToken(false);
      expect(res.ok).toBe(false);
      expect(res.error).toContain('User interaction required');
      expect(launchSpy).not.toHaveBeenCalled();
    });

    it('returns error when both getAuthToken and launchWebAuthFlow fail', async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      env.chrome.identity._authError = { message: 'Native failed' };
      env.chrome.identity._webAuthError = { message: 'Web auth cancelled' };

      const res = await storage.getGoogleAuthToken(true);
      expect(res.ok).toBe(false);
      expect(res.error).toContain('Web auth cancelled');
    });
  });

  describe('fetchCalendarEventsViaOAuth: HTTP 401 token removal & Calendar API pagination', () => {
    it('removes cached auth token via removeCachedAuthToken on HTTP 401 and returns error', async () => {
      env.chrome.identity._mockToken = 'expired-token-401';
      (global as any).fetch = jest.fn().mockImplementation((url: string) => {
        if (url.includes('/calendarList')) {
          return Promise.resolve({ ok: false, status: 401, json: async () => ({}) });
        }
        return Promise.resolve({ ok: false, status: 401, json: async () => ({}) });
      });

      const res = await storage.fetchCalendarEventsViaOAuth(30, false);
      expect(res.ok).toBe(false);
      expect(res.error).toContain('HTTP 401');
      expect(env.chrome.identity._removedTokens).toContain('expired-token-401');
    });

    it('paginates through Calendar API nextPageToken pages and enriches all celebrations', async () => {
      const futureDate = new Date(Date.now() + 4 * 86400000).toISOString().split('T')[0];
      const fetchedUrls: string[] = [];

      (global as any).fetch = jest.fn().mockImplementation((url: string, opts?: any) => {
        fetchedUrls.push(`${opts?.method || 'GET'} ${url}`);
        if (opts?.method === 'PATCH') {
          return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
        }
        if (url.includes('/calendarList')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              items: [{ id: 'primary' }, { id: 'PRIMARY' }] // tests deduplication
            })
          });
        }
        if (url.includes('pageToken=page-2-token')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              items: [
                {
                  id: 'evt-page-2',
                  summary: 'Cumpleaños de Valentina 🎂',
                  start: { date: futureDate }
                }
              ]
            })
          });
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            nextPageToken: 'page-2-token',
            items: [
              {
                id: 'evt-page-1',
                summary: "Sarah's Birthday 🎂",
                start: { date: futureDate }
              },
              {
                id: 'evt-work-1',
                summary: 'Team Standup',
                start: { dateTime: `${futureDate}T10:00:00Z` }
              }
            ]
          })
        });
      });

      const res = await storage.fetchCalendarEventsViaOAuth(30, true);
      expect(res.ok).toBe(true);
      expect(res.data.sync.scanned).toBe(3);
      expect(res.data.sync.enriched).toBe(2);

      const names = res.data.sync.events.map((e: any) => e.recipientName);
      expect(names).toContain('Sarah');
      expect(names).toContain('Valentina');

      // Verify pagination token was requested and PATCH enrichment ran for both celebrations
      expect(fetchedUrls.some((u) => u.includes('pageToken=page-2-token'))).toBe(true);
      expect(fetchedUrls.filter((u) => u.startsWith('PATCH ')).length).toBe(2);
    });
  });

  describe('syncAllCelebrations fallback chain & parseJsonResponse', () => {
    it('falls back to cached celebrations when OAuth and active tab scan are unavailable', async () => {
      env.chrome.identity._mockToken = null;
      env.chrome.tabs._mockTabs = [];
      storage.saveCachedCelebrations([
        { id: 'cached-1', recipientName: 'CachedFriend', celebrationType: 'birthday', daysUntil: 3 }
      ]);

      const res = await storage.syncAllCelebrations(30);
      expect(res.ok).toBe(true);
      expect(res.data.sync.fromCache).toBe(true);
      expect(res.data.sync.events[0].recipientName).toBe('CachedFriend');
    });

    it('returns clear error when OAuth, tab scan, and cache are all unavailable', async () => {
      env.chrome.identity._mockToken = null;
      env.chrome.tabs._mockTabs = [];

      const res = await storage.syncAllCelebrations(30);
      expect(res.ok).toBe(false);
      expect(res.error).toBeTruthy();
    });

    it('parseJsonResponse rejects generic HTML and invalid JSON', async () => {
      await expect(
        storage.parseJsonResponse({ text: async () => '<html><body>Error 500</body></html>' })
      ).rejects.toThrow('HTML page instead of JSON');

      await expect(
        storage.parseJsonResponse({ text: async () => '{broken json' })
      ).rejects.toThrow('Invalid JSON response');

      await expect(
        storage.parseJsonResponse({ json: async () => ({ ok: true }) })
      ).resolves.toEqual({ ok: true });
    });
  });
});
