import * as fs from 'fs';
import * as path from 'path';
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
        hasConnectedCalendar: true,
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
        gchatWebhookUrl: 'https://chat.googleapis.com/v1/spaces/BBB/messages',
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
      expect(res).toMatchObject({ ok: true, token: 'native-oauth-token-123', source: 'identity' });
    });

    it('falls back to launchWebAuthFlow and parses #access_token when getAuthToken fails', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      env.chrome.identity._authError = { message: 'OAuth2 not granted' };
      env.chrome.identity._webAuthResponseUrl =
        'https://lhifmijfheppabhbjphipdeafeklnpnn.chromiumapp.org/#access_token=web-flow-token-456&token_type=Bearer';

      const res = await storage.getGoogleAuthToken(true);
      expect(res).toMatchObject({ ok: true, token: 'web-flow-token-456', source: 'webAuthFlow' });
      expect(warnSpy).toHaveBeenCalled();
    });

    it('falls back to launchWebAuthFlow and parses ?access_token query string', async () => {
      env.chrome.identity._mockToken = null;
      env.chrome.identity._webAuthResponseUrl =
        'https://lhifmijfheppabhbjphipdeafeklnpnn.chromiumapp.org/?access_token=query-token-789';

      const res = await storage.getGoogleAuthToken(true);
      expect(res).toMatchObject({ ok: true, token: 'query-token-789', source: 'webAuthFlow' });
    });

    it('uses silent non-interactive launchWebAuthFlow without prompt=consent in non-interactive mode', async () => {
      const launchSpy = jest.spyOn(env.chrome.identity, 'launchWebAuthFlow');
      env.chrome.identity._mockToken = null;
      env.chrome.identity._authError = { message: 'User interaction required' };

      const res = await storage.getGoogleAuthToken(false);
      expect(res.ok).toBe(false);
      expect(res.error).toContain('User interaction required');
      expect(launchSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          interactive: false,
          url: expect.not.stringContaining('prompt=consent'),
        }),
        expect.any(Function)
      );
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
              items: [{ id: 'primary' }, { id: 'PRIMARY' }], // tests deduplication
            }),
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
                  start: { date: futureDate },
                },
              ],
            }),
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
                start: { date: futureDate },
              },
              {
                id: 'evt-work-1',
                summary: 'Team Standup',
                start: { dateTime: `${futureDate}T10:00:00Z` },
              },
            ],
          }),
        });
      });

      // Default sync is read-only (zero PATCH requests)
      const defaultRes = await storage.fetchCalendarEventsViaOAuth(30, true);
      expect(defaultRes.ok).toBe(true);
      expect(defaultRes.data.sync.scanned).toBe(3);
      expect(defaultRes.data.sync.enriched).toBe(2);
      expect(fetchedUrls.some((u) => u.includes('pageToken=page-2-token'))).toBe(true);
      expect(fetchedUrls.filter((u) => u.startsWith('PATCH ')).length).toBe(0);

      // Opt-in enrichment runs PATCH for both celebrations
      fetchedUrls.length = 0;
      const res = await storage.fetchCalendarEventsViaOAuth(30, true, { enrichEvents: true });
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

  describe('syncAllCelebrations fallback chain', () => {
    it('falls back to cached celebrations when OAuth and active tab scan are unavailable', async () => {
      env.chrome.identity._mockToken = null;
      env.chrome.tabs._mockTabs = [];
      storage.saveCachedCelebrations([
        {
          id: 'cached-1',
          recipientName: 'CachedFriend',
          celebrationType: 'birthday',
          daysUntil: 3,
        },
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
      expect(res.noCalendarTabOpen).toBe(true);
      expect(res.error).toBeTruthy();
    });

    it('prioritizes the active Google Calendar tab in currentWindow before falling back to tabs[0]', async () => {
      env.chrome.identity._mockToken = null;
      const queryCalls: any[] = [];
      const scannedTabIds: number[] = [];

      env.chrome.tabs.query = jest.fn((queryInfo: any, cb: (tabs: any[]) => void) => {
        queryCalls.push(queryInfo);
        if (queryInfo && queryInfo.active === true && queryInfo.currentWindow === true) {
          cb([
            {
              id: 22,
              windowId: 10,
              active: true,
              url: 'https://calendar.google.com/calendar/u/1/r',
            },
          ]);
          return;
        }
        cb([
          {
            id: 11,
            windowId: 10,
            active: false,
            url: 'https://calendar.google.com/calendar/u/0/r',
          },
          {
            id: 22,
            windowId: 10,
            active: true,
            url: 'https://calendar.google.com/calendar/u/1/r',
          },
        ]);
      });

      env.chrome.tabs._messageHandler = (tabId: number) => {
        scannedTabIds.push(tabId);
        return {
          ok: true,
          celebrations: [
            {
              id: 'evt-active-tab-1',
              recipientName: 'ActiveTabPerson',
              celebrationType: 'birthday',
              date: '2027-03-10',
              daysUntil: 68,
              dateSource: 'dom_parsed',
              source: 'dom',
            },
          ],
        };
      };

      const res = await storage.syncAllCelebrations(30, { interactive: false });
      expect(res.ok).toBe(true);
      expect(res.source).toBe('dom_tab');
      expect(res.usedActiveTab).toBe(true);
      expect(queryCalls[0]).toEqual({
        url: '*://calendar.google.com/*',
        active: true,
        currentWindow: true,
      });
      expect(scannedTabIds).toEqual([22]);
      expect(res.data.sync.events.map((e: any) => e.recipientName)).toContain('ActiveTabPerson');
    });

    it('merges DOM-scanned celebrations with dated OAuth cache without overwriting valid OAuth dates with dom_unknown', async () => {
      env.chrome.identity._mockToken = null;
      await storage.saveCachedCelebrations([
        {
          id: 'evt-alice-oauth',
          recipientName: 'Alice',
          celebrationType: 'birthday',
          date: '2027-02-14',
          daysUntil: 44,
          source: 'oauth',
          calendarId: 'primary',
          hasYearlyLinks: true,
        },
        {
          id: 'evt-sarah-oauth',
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          date: '2027-01-15',
          daysUntil: 14,
          source: 'oauth',
          calendarId: 'primary',
          hasYearlyLinks: true,
        },
      ]);

      env.chrome.tabs._mockTabs = [
        { id: 5, windowId: 10, active: true, url: 'https://calendar.google.com/calendar/u/0/r' },
      ];
      env.chrome.tabs._messageHandler = () => ({
        ok: true,
        celebrations: [
          {
            id: 'evt-sarah-oauth',
            recipientName: 'Sarah',
            celebrationType: 'birthday',
            rawTitle: "Sarah's Birthday 🎂",
            date: null,
            daysUntil: null,
            dateSource: 'dom_unknown',
            source: 'dom',
          },
          {
            id: 'evt-maya-dom',
            recipientName: 'Maya',
            celebrationType: 'birthday',
            rawTitle: "Maya's Birthday 🎂",
            date: null,
            daysUntil: null,
            dateSource: 'dom_unknown',
            source: 'dom',
          },
        ],
      });

      const res = await storage.syncAllCelebrations(30, { interactive: false });
      expect(res.ok).toBe(true);
      expect(res.source).toBe('dom_tab');
      expect(res.data.sync.addedCount).toBe(1);
      expect(res.data.sync.mergedWithCache).toBe(true);

      const events = res.data.sync.events;
      expect(events).toHaveLength(3);
      const alice = events.find((e: any) => e.id === 'evt-alice-oauth');
      const sarah = events.find((e: any) => e.id === 'evt-sarah-oauth');
      const maya = events.find((e: any) => e.id === 'evt-maya-dom');

      expect(alice).toMatchObject({ date: '2027-02-14', source: 'oauth' });
      expect(sarah).toMatchObject({ date: '2027-01-15', daysUntil: 14, source: 'oauth' });
      expect(sarah.dateSource).not.toBe('dom_unknown');
      expect(maya).toMatchObject({
        recipientName: 'Maya',
        date: null,
        dateSource: 'dom_unknown',
        source: 'dom',
      });

      const persisted = await storage.getCachedCelebrationsAsync();
      expect(persisted).toHaveLength(3);
      expect(persisted.map((e: any) => e.id)).toEqual(
        expect.arrayContaining(['evt-alice-oauth', 'evt-sarah-oauth', 'evt-maya-dom'])
      );
    });
  });
});

describe('AutoGifterStorage OAuth recovery, pagination, and PATCH backoff (extension/storage.js)', () => {
  let sessionStore: Record<string, any>;
  let localStore: Record<string, any>;
  let syncStore: Record<string, any>;
  let localStorageMap: Record<string, string>;
  let mockChrome: any;
  let storage: any;
  let core: any;
  let warnSpy: jest.SpyInstance;

  function loadFreshStorage() {
    jest.resetModules();
    storage = require('../../extension/storage.js');
    return storage;
  }

  function makeResponse(status: number, body: any, headers: Record<string, string> = {}) {
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: {
        get: (name: string) => headers[name] || headers[name.toLowerCase()] || null,
      },
      json: async () => body,
      text: async () => JSON.stringify(body),
    };
  }

  beforeEach(() => {
    sessionStore = {};
    localStore = {};
    syncStore = {};
    localStorageMap = {};

    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    (global as any).localStorage = {
      getItem: (k: string) =>
        Object.prototype.hasOwnProperty.call(localStorageMap, k) ? localStorageMap[k] : null,
      setItem: (k: string, v: string) => {
        localStorageMap[k] = String(v);
      },
      removeItem: (k: string) => {
        delete localStorageMap[k];
      },
      clear: () => {
        localStorageMap = {};
      },
    };

    const manifestJson = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../extension/manifest.json'), 'utf8')
    );

    mockChrome = {
      runtime: {
        id: 'unknown-dev-extension-id',
        lastError: null as any,
        getManifest: jest.fn(() => manifestJson),
      },
      identity: {
        getAuthToken: jest.fn((_opts: any, cb: (token: string | null) => void) => cb(null)),
        removeCachedAuthToken: jest.fn((_opts: any, cb: () => void) => cb()),
        launchWebAuthFlow: jest.fn((_opts: any, cb: (url: string | null) => void) => cb(null)),
        getRedirectURL: jest.fn(() => 'https://unknown-dev-extension-id.chromiumapp.org/'),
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
          get: jest.fn((keys: string[], cb: (res: Record<string, any>) => void) => {
            const out: Record<string, any> = {};
            for (const k of keys) {
              if (Object.prototype.hasOwnProperty.call(localStore, k)) out[k] = localStore[k];
            }
            cb(out);
          }),
          set: jest.fn((items: Record<string, any>, cb?: () => void) => {
            Object.assign(localStore, items);
            if (cb) cb();
          }),
          clear: jest.fn((cb?: () => void) => {
            localStore = {};
            if (cb) cb();
          }),
        },
        sync: {
          get: jest.fn((keys: string[], cb: (res: Record<string, any>) => void) => {
            const out: Record<string, any> = {};
            for (const k of keys) {
              if (Object.prototype.hasOwnProperty.call(syncStore, k)) out[k] = syncStore[k];
            }
            cb(out);
          }),
          set: jest.fn((items: Record<string, any>, cb?: () => void) => {
            Object.assign(syncStore, items);
            if (cb) cb();
          }),
          clear: jest.fn((cb?: () => void) => {
            syncStore = {};
            if (cb) cb();
          }),
        },
      },
    };

    (global as any).chrome = mockChrome;
    core = require('../../extension/core/CoreEngine.js');
    (global as any).AutoGifterCore = core;

    loadFreshStorage();
  });

  afterEach(() => {
    warnSpy.mockRestore();
    delete (global as any).fetch;
    delete (global as any).chrome;
    delete (global as any).localStorage;
    delete (global as any).AutoGifterCore;
  });

  it('resolves fallback OAuth client ID from chrome.runtime.getManifest().oauth2.client_id', () => {
    const manifestJson = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../extension/manifest.json'), 'utf8')
    );
    expect(storage.getOAuthClientId()).toBe(manifestJson.oauth2.client_id);

    mockChrome.runtime.getManifest.mockReturnValue({
      oauth2: { client_id: 'custom-manifest-client-id.apps.googleusercontent.com' },
    });
    expect(storage.getOAuthClientId()).toBe('custom-manifest-client-id.apps.googleusercontent.com');
  });

  it('caches launchWebAuthFlow token with expires_in in chrome.storage.session and reuses it during non-interactive syncs without prompt=consent', async () => {
    const authUrls: string[] = [];
    mockChrome.identity.launchWebAuthFlow.mockImplementation(
      (opts: any, cb: (url: string | null) => void) => {
        authUrls.push(opts.url);
        cb(
          'https://unknown-dev-extension-id.chromiumapp.org/#access_token=web-token-1&expires_in=3600'
        );
      }
    );

    // 1. Initial interactive login prompts consent and caches token in session storage
    const first = await storage.getGoogleAuthToken(true);
    expect(first.ok).toBe(true);
    expect(first.token).toBe('web-token-1');
    expect(authUrls[0]).toContain('prompt=consent');
    expect(sessionStore.yearly_oauth_session_token).toBeDefined();
    expect(sessionStore.yearly_oauth_session_token.token).toBe('web-token-1');
    expect(sessionStore.yearly_oauth_session_token.expiresAt).toBeGreaterThan(
      Date.now() + 3500 * 1000
    );
    // Must not leak raw token into localStorage
    expect(JSON.stringify(localStorageMap)).not.toContain('web-token-1');

    // 2. Subsequent non-interactive call reuses cached session token without calling launchWebAuthFlow
    mockChrome.identity.launchWebAuthFlow.mockClear();
    const second = await storage.getGoogleAuthToken(false);
    expect(second.ok).toBe(true);
    expect(second.token).toBe('web-token-1');
    expect(mockChrome.identity.launchWebAuthFlow).not.toHaveBeenCalled();

    // 3. When cached token is near expiry (within 60s margin), silent refresh runs without prompt=consent
    sessionStore.yearly_oauth_session_token.expiresAt = Date.now() + 30 * 1000;
    mockChrome.identity.launchWebAuthFlow.mockImplementation(
      (opts: any, cb: (url: string | null) => void) => {
        authUrls.push(opts.url);
        expect(opts.interactive).toBe(false);
        cb(
          'https://unknown-dev-extension-id.chromiumapp.org/#access_token=web-token-2&expires_in=3600'
        );
      }
    );

    const third = await storage.getGoogleAuthToken(false);
    expect(third.ok).toBe(true);
    expect(third.token).toBe('web-token-2');
    expect(authUrls[1]).not.toContain('prompt=consent');

    // 4. Interactive call after prior consent also omits prompt=consent
    sessionStore.yearly_oauth_session_token.expiresAt = Date.now() - 1000;
    mockChrome.identity.launchWebAuthFlow.mockImplementation(
      (opts: any, cb: (url: string | null) => void) => {
        authUrls.push(opts.url);
        cb(
          'https://unknown-dev-extension-id.chromiumapp.org/#access_token=web-token-3&expires_in=3600'
        );
      }
    );
    const fourth = await storage.getGoogleAuthToken(true);
    expect(fourth.ok).toBe(true);
    expect(fourth.token).toBe('web-token-3');
    expect(authUrls[2]).not.toContain('prompt=consent');
  });

  it('awaits removeCachedAuthToken on HTTP 401, acquires a fresh token, and succeeds on the single retry', async () => {
    let tokenCallCount = 0;
    let removalCompleted = false;

    mockChrome.identity.getAuthToken.mockImplementation(
      (_opts: any, cb: (token: string | null) => void) => {
        tokenCallCount += 1;
        if (tokenCallCount === 1) {
          cb('expired-token');
        } else {
          // Fresh token must only be requested AFTER removeCachedAuthToken finished
          expect(removalCompleted).toBe(true);
          cb('fresh-token');
        }
      }
    );

    mockChrome.identity.removeCachedAuthToken.mockImplementation((opts: any, cb: () => void) => {
      expect(opts.token).toBe('expired-token');
      setTimeout(() => {
        removalCompleted = true;
        cb();
      }, 15);
    });

    const futureDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    (global as any).fetch = jest.fn(async (url: string, opts: any) => {
      const authHeader = opts?.headers?.Authorization;
      if (url.includes('/users/me/calendarList')) {
        if (authHeader === 'Bearer expired-token') {
          return makeResponse(401, { error: { code: 401 } });
        }
        return makeResponse(200, {
          items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
        });
      }
      if (url.includes('/calendars/primary/events') && (!opts?.method || opts.method === 'GET')) {
        expect(authHeader).toBe('Bearer fresh-token');
        return makeResponse(200, {
          items: [
            {
              id: 'evt-401-recovery',
              summary: "Maya's Birthday",
              start: { date: futureDate },
            },
          ],
        });
      }
      if (opts?.method === 'PATCH') {
        expect(authHeader).toBe('Bearer fresh-token');
        return makeResponse(200, { id: 'evt-401-recovery' });
      }
      return makeResponse(404, {});
    });

    const res = await storage.fetchCalendarEventsViaOAuth(30, false);
    expect(res.ok).toBe(true);
    expect(mockChrome.identity.removeCachedAuthToken).toHaveBeenCalledTimes(1);
    expect(tokenCallCount).toBe(2);
    expect(res.data.sync.events).toHaveLength(1);
    expect(res.data.sync.events[0].recipientName).toBe('Maya');
  });

  it('enumerates selected secondary calendars, paginates past 250 events via nextPageToken without duplicates, and falls back to primary on 403', async () => {
    mockChrome.identity.getAuthToken.mockImplementation(
      (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
    );
    const futureDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const page1Events = Array.from({ length: 250 }, (_, idx) => ({
      id: `filler-${idx}`,
      summary: `Standup ${idx}`,
      start: { date: futureDate },
    }));
    page1Events.push({
      id: 'bday-page1',
      summary: "Alice's Birthday",
      start: { date: futureDate },
    });

    const page2Events = [
      {
        id: 'bday-page1', // duplicate across pages should be deduplicated
        summary: "Alice's Birthday",
        start: { date: futureDate },
      },
      {
        id: 'bday-page2',
        summary: "Bob's Birthday",
        start: { date: futureDate },
      },
    ];

    const fetchedCalendars: string[] = [];

    (global as any).fetch = jest.fn(async (url: string, opts: any) => {
      if (url.includes('/users/me/calendarList')) {
        return makeResponse(200, {
          items: [
            { id: 'primary', primary: true, selected: true, accessRole: 'owner' },
            { id: 'family@group.calendar.google.com', selected: true, accessRole: 'writer' },
            { id: 'hidden@group.calendar.google.com', selected: false, accessRole: 'reader' },
          ],
        });
      }
      if (url.includes('/calendars/primary/events') && (!opts?.method || opts.method === 'GET')) {
        fetchedCalendars.push('primary');
        if (url.includes('pageToken=token-page-2')) {
          return makeResponse(200, { items: page2Events });
        }
        return makeResponse(200, { items: page1Events, nextPageToken: 'token-page-2' });
      }
      if (
        url.includes(encodeURIComponent('family@group.calendar.google.com')) &&
        (!opts?.method || opts.method === 'GET')
      ) {
        fetchedCalendars.push('family');
        return makeResponse(200, {
          items: [
            {
              id: 'anniv-family',
              summary: 'Mom & Dad Anniversary',
              start: { date: futureDate },
            },
          ],
        });
      }
      if (opts?.method === 'PATCH') {
        return makeResponse(200, { ok: true });
      }
      return makeResponse(404, {});
    });

    const res = await storage.fetchCalendarEventsViaOAuth(30, true);
    expect(res.ok).toBe(true);
    expect(res.data.sync.scanned).toBe(254);
    expect(res.data.sync.events).toHaveLength(3);
    const ids = res.data.sync.events.map((e: any) => e.id).sort();
    expect(ids).toEqual(['anniv-family', 'bday-page1', 'bday-page2']);
    expect(fetchedCalendars).toContain('primary');
    expect(fetchedCalendars).toContain('family');
    expect(fetchedCalendars).not.toContain('hidden@group.calendar.google.com');

    // Now test HTTP 403 fallback to primary
    (global as any).fetch = jest.fn(async (url: string, opts: any) => {
      if (url.includes('/users/me/calendarList')) {
        return makeResponse(403, { error: { code: 403, message: 'Insufficient Permission' } });
      }
      if (url.includes('/calendars/primary/events') && (!opts?.method || opts.method === 'GET')) {
        return makeResponse(200, {
          items: [{ id: 'primary-only', summary: "Dan's Birthday", start: { date: futureDate } }],
        });
      }
      if (opts?.method === 'PATCH') {
        return makeResponse(200, { ok: true });
      }
      return makeResponse(404, {});
    });

    const fallbackRes = await storage.fetchCalendarEventsViaOAuth(30, false);
    expect(fallbackRes.ok).toBe(true);
    expect(fallbackRes.data.sync.events).toHaveLength(1);
    expect(fallbackRes.data.sync.events[0].id).toBe('primary-only');
  });

  it('skips PATCH when event already has autogifter:start marker and matching reminders, and retries PATCH with exponential backoff on 429/503', async () => {
    mockChrome.identity.getAuthToken.mockImplementation(
      (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
    );
    const futureDate = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    // Default reminders [7, 3] for all-day events => ((7*24-11)*60)=9420 and ((3*24-11)*60)=3660
    const alreadyEnrichedEvent = {
      id: 'evt-already-enriched',
      summary: "Sarah's Birthday",
      description:
        'Personal note\n\n<!-- autogifter:start -->\nFloristOne...\n<!-- autogifter:end -->',
      start: { date: futureDate },
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'popup', minutes: 3660 },
          { method: 'popup', minutes: 9420 },
        ],
      },
    };

    const retryThenSucceedEvent = {
      id: 'evt-retry-ok',
      summary: "Liam's Birthday",
      description: '',
      start: { date: futureDate },
    };

    const always503Event = {
      id: 'evt-always-503',
      summary: "Noah's Birthday",
      description: '',
      start: { date: futureDate },
    };

    const patchAttempts: Record<string, number> = {};

    (global as any).fetch = jest.fn(async (url: string, opts: any) => {
      if (url.includes('/users/me/calendarList')) {
        return makeResponse(200, {
          items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
        });
      }
      if (url.includes('/calendars/primary/events') && (!opts?.method || opts.method === 'GET')) {
        return makeResponse(200, {
          items: [alreadyEnrichedEvent, retryThenSucceedEvent, always503Event],
        });
      }
      if (opts?.method === 'PATCH') {
        if (url.includes('evt-already-enriched')) {
          patchAttempts['evt-already-enriched'] = (patchAttempts['evt-already-enriched'] || 0) + 1;
          return makeResponse(200, { ok: true });
        }
        if (url.includes('evt-retry-ok')) {
          patchAttempts['evt-retry-ok'] = (patchAttempts['evt-retry-ok'] || 0) + 1;
          if (patchAttempts['evt-retry-ok'] === 1) {
            return makeResponse(429, { error: 'Rate limit exceeded' });
          }
          return makeResponse(200, { ok: true });
        }
        if (url.includes('evt-always-503')) {
          patchAttempts['evt-always-503'] = (patchAttempts['evt-always-503'] || 0) + 1;
          return makeResponse(503, { error: 'Service unavailable' });
        }
      }
      return makeResponse(404, {});
    });

    const res = await storage.fetchCalendarEventsViaOAuth(30, false, { enrichEvents: true });
    expect(res.ok).toBe(true);
    // Already enriched event produced ZERO PATCH calls
    expect(patchAttempts['evt-already-enriched']).toBeUndefined();
    expect(res.data.sync.skipped).toBe(1);
    // 429 retried and succeeded on 2nd attempt
    expect(patchAttempts['evt-retry-ok']).toBe(2);
    expect(res.data.sync.patched).toBe(1);
    // 503 retried 3 times (1 initial + 3 retries = 4 total) and reported in patchFailures
    expect(patchAttempts['evt-always-503']).toBe(4);
    expect(res.data.sync.patchFailures).toEqual([
      expect.objectContaining({ eventId: 'evt-always-503', status: 503 }),
    ]);
  }, 15000);

  it('additively merges Yearly reminders while preserving existing email/SMS/popup alerts and respecting the 5-override cap', () => {
    const existing = {
      useDefault: false,
      overrides: [
        { method: 'email', minutes: 30 },
        { method: 'sms', minutes: 60 },
        { method: 'popup', minutes: 15 },
        { method: 'email', minutes: 1440 },
      ],
    };
    const desired = [
      { method: 'popup', minutes: 9420 },
      { method: 'popup', minutes: 3660 },
    ];

    const merged = storage.mergeEventReminders(existing, desired);
    expect(merged).toEqual({
      useDefault: false,
      overrides: [
        { method: 'email', minutes: 30 },
        { method: 'sms', minutes: 60 },
        { method: 'popup', minutes: 15 },
        { method: 'email', minutes: 1440 },
        { method: 'popup', minutes: 9420 }, // 5th slot; 6th capped per Google Calendar API limit
      ],
    });

    // Empty desired list returns null so PATCH omits reminders completely
    expect(storage.mergeEventReminders(existing, [])).toBeNull();
  });

  it('supports explicit enrichCalendarEvent, removeYearlyLinksFromEvent, and createEditableReminderCopy while respecting zero reminders', async () => {
    mockChrome.identity.getAuthToken.mockImplementation(
      (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
    );
    await storage.saveSettings({ reminders: [] });

    const requests: Array<{ method: string; url: string; body: any }> = [];
    (global as any).fetch = jest.fn(async (url: string, opts: any) => {
      const method = (opts && opts.method) || 'GET';
      requests.push({ method, url, body: opts && opts.body ? JSON.parse(opts.body) : null });
      if (method === 'POST') {
        return makeResponse(200, { id: 'created-copy-1', summary: 'Holiday Copy' });
      }
      return makeResponse(200, { ok: true });
    });

    const editableEvt = {
      id: 'evt-edit-1',
      calendarId: 'primary',
      isReadOnly: false,
      isAllDay: true,
      recipientName: 'Alex',
      celebrationType: 'birthday',
      occasionCategory: 'birthday',
      description: 'Bring chocolate cake',
      reminders: { useDefault: false, overrides: [{ method: 'email', minutes: 30 }] },
    };

    // 1. Enrich with reminders: [] omits `reminders` from PATCH body
    const enrichRes = await storage.enrichCalendarEvent(editableEvt, { interactive: true });
    expect(enrichRes.ok).toBe(true);
    expect(requests[0].method).toBe('PATCH');
    expect(requests[0].body.description).toContain('Bring chocolate cake');
    expect(requests[0].body.description).toContain('autogifter:start');
    expect(requests[0].body.reminders).toBeUndefined();

    // 2. Remove Gift Links strips only the Yearly marker block and preserves user notes
    const removeRes = await storage.removeYearlyLinksFromEvent({
      ...editableEvt,
      description: requests[0].body.description,
    });
    expect(removeRes.ok).toBe(true);
    expect(requests[1].method).toBe('PATCH');
    expect(requests[1].body.description).toBe('Bring chocolate cake');
    expect(requests[1].body.reminders).toBeUndefined();

    // 3. Read-only event rejects direct enrich and supports explicit createEditableReminderCopy
    const readOnlyEvt = {
      id: 'evt-ro-1',
      calendarId: 'en.usa#holiday@group.v.calendar.google.com',
      isReadOnly: true,
      isAllDay: true,
      rawTitle: "Mother's Day",
      recipientName: 'Mom',
      celebrationType: 'mothers_day',
      date: '2026-05-10',
      start: { date: '2026-05-10' },
      end: { date: '2026-05-11' },
    };
    const roReject = await storage.enrichCalendarEvent(readOnlyEvt);
    expect(roReject.ok).toBe(false);

    const copyRes = await storage.createEditableReminderCopy(readOnlyEvt);
    expect(copyRes.ok).toBe(true);
    expect(copyRes.eventId).toBe('created-copy-1');
    expect(requests[2].method).toBe('POST');
    expect(requests[2].url).toContain('/calendars/primary/events');
    expect(requests[2].body.start).toEqual({ date: '2026-05-10' });
    expect(requests[2].body.reminders).toBeUndefined();
  });

  it('computes exact local calendar-day countdowns across midnight and DST transitions without UTC drift', () => {
    expect(storage.parseLocalDateString('2026-03-08')).toEqual({ year: 2026, month: 3, day: 8 });
    expect(storage.parseLocalDateString('2026-02-30')).toBeNull();
    expect(storage.parseLocalDateString('not-a-date')).toBeNull();

    // Spring-forward DST boundary (Mar 8, 2026 in US): local 23:30 on Mar 7 -> Mar 8 is 1 day, Mar 9 is 2 days
    const lateBeforeDst = new Date(2026, 2, 7, 23, 30, 0);
    expect(storage.computeDaysUntilLocalDate('2026-03-07', lateBeforeDst)).toBe(0);
    expect(storage.computeDaysUntilLocalDate('2026-03-08', lateBeforeDst)).toBe(1);
    expect(storage.computeDaysUntilLocalDate('2026-03-09', lateBeforeDst)).toBe(2);
    expect(storage.computeDaysUntilLocalDate('2026-03-06', lateBeforeDst)).toBe(-1);

    // Fall-back DST boundary (Nov 1, 2026 in US): local 00:15 on Nov 1 -> Nov 2 is 1 day
    const earlyFallBack = new Date(2026, 10, 1, 0, 15, 0);
    expect(storage.computeDaysUntilLocalDate('2026-11-01', earlyFallBack)).toBe(0);
    expect(storage.computeDaysUntilLocalDate('2026-11-02', earlyFallBack)).toBe(1);
  });

  it('retains overdue events within 7 days, excludes events older than 7 days, and emits stage-based onProgress callbacks', async () => {
    mockChrome.identity.getAuthToken.mockImplementation(
      (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
    );
    const now = new Date();
    const eightDaysAgo = storage.formatLocalDateString(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() - 8)
    );
    const yesterday = storage.formatLocalDateString(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
    );
    const today = storage.formatLocalDateString(
      new Date(now.getFullYear(), now.getMonth(), now.getDate())
    );
    const inThreeDays = storage.formatLocalDateString(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() + 3)
    );

    const progressUpdates: any[] = [];
    (global as any).fetch = jest.fn(async (url: string, opts?: any) => {
      if (url.includes('/users/me/calendarList')) {
        return makeResponse(200, {
          items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
        });
      }
      if (url.includes('/calendars/primary/events?') && (!opts?.method || opts.method === 'GET')) {
        return makeResponse(200, {
          items: [
            { id: 'evt-too-old', summary: "Old's Birthday", start: { date: eightDaysAgo } },
            { id: 'evt-yesterday', summary: "Past's Birthday", start: { date: yesterday } },
            { id: 'evt-today', summary: "Today's Birthday", start: { date: today } },
            { id: 'evt-future', summary: "Future's Anniversary", start: { date: inThreeDays } },
          ],
        });
      }
      if (opts?.method === 'PATCH') {
        return makeResponse(200, { ok: true });
      }
      return makeResponse(404, {});
    });

    const res = await storage.fetchCalendarEventsViaOAuth(30, true, {
      enrichEvents: true,
      includeOverdueLookback: true,
      onProgress: (p: any) => progressUpdates.push(p),
    });

    expect(res.ok).toBe(true);
    expect(res.source).toBe('oauth');
    expect(res.stale).toBe(false);
    expect(typeof res.lastSyncedAt).toBe('number');
    // Events older than 7 days must be excluded; yesterday (-1, overdue), today (0), and future (3) retained
    expect(res.data.sync.events.map((e: any) => e.id)).toEqual([
      'evt-yesterday',
      'evt-today',
      'evt-future',
    ]);
    expect(res.data.sync.events[0].daysUntil).toBe(-1);
    expect(res.data.sync.events[0].isOverdue).toBe(true);
    expect(res.data.sync.events[0].overdueDays).toBe(1);
    expect(res.data.sync.events[1].daysUntil).toBe(0);
    expect(res.data.sync.events[2].daysUntil).toBe(3);

    // Verify stage-based progress sequence: auth -> fetching -> enriching (1/3, 2/3, 3/3) -> complete
    const stages = progressUpdates.map((p) => p.stage);
    expect(stages).toContain('auth');
    expect(stages).toContain('fetching');
    expect(stages).toContain('enriching');
    expect(stages[stages.length - 1]).toBe('complete');

    const enrichingSteps = progressUpdates.filter((p) => p.stage === 'enriching');
    expect(enrichingSteps).toHaveLength(2);
    expect(enrichingSteps[0]).toMatchObject({
      current: 1,
      total: 3,
      indeterminate: false,
      label: 'Enriching 1 of 3 celebrations',
    });
    expect(enrichingSteps[1]).toMatchObject({
      current: 3,
      total: 3,
      indeterminate: false,
      label: 'Enriching 3 of 3 celebrations',
    });
  });

  it('forwards background sync_progress runtime messages to opts.onProgress and cleans up the listener', async () => {
    const registeredListeners: Array<(msg: any) => void> = [];
    const removeListener = jest.fn((fn: (msg: any) => void) => {
      const idx = registeredListeners.indexOf(fn);
      if (idx !== -1) registeredListeners.splice(idx, 1);
    });
    mockChrome.runtime.onMessage = {
      addListener: jest.fn((fn: (msg: any) => void) => {
        registeredListeners.push(fn);
      }),
      removeListener,
    };
    mockChrome.runtime.sendMessage = jest.fn((_msg: any, cb: (resp: any) => void) => {
      registeredListeners.forEach((fn) =>
        fn({
          action: 'sync_progress',
          progress: {
            stage: 'enriching',
            label: 'Enriching 1 of 3 celebrations',
            current: 1,
            total: 3,
            percent: 33,
            indeterminate: false,
          },
        })
      );
      cb({
        ok: true,
        data: { status: 'ok', sync: { scanned: 3, enriched: 3, events: [] } },
      });
    });

    const received: any[] = [];
    const res = await storage.syncAllCelebrations(30, {
      interactive: true,
      onProgress: (p: any) => received.push(p),
    });

    expect(res.ok).toBe(true);
    expect(received.some((p) => p.stage === 'enriching' && p.current === 1 && p.total === 3)).toBe(
      true
    );
    expect(removeListener).toHaveBeenCalledTimes(1);
    expect(registeredListeners).toHaveLength(0);
  });

  it('preserves oauthError and returns structured cache fallback metadata when live sync fails', async () => {
    const futureDate = storage.formatLocalDateString(
      new Date(Date.now() + 4 * 24 * 60 * 60 * 1000)
    );
    await storage.saveCachedCelebrations([
      {
        id: 'cached-1',
        recipientName: 'Elena',
        celebrationType: 'birthday',
        date: futureDate,
        daysUntil: 4,
      },
    ]);
    const syncedAt = Date.now() - 60000;
    const mockChrome = (global as any).chrome;
    await new Promise<void>((resolve) =>
      mockChrome.storage.local.set({ autogifter_last_sync_at: syncedAt }, () => resolve())
    );

    mockChrome.runtime.sendMessage = undefined;
    mockChrome.tabs = {
      query: (_q: any, cb: (tabs: any[]) => void) => cb([]),
    };
    mockChrome.identity.getAuthToken = (_opts: any, cb: (token: string | null) => void) => {
      mockChrome.runtime.lastError = { message: 'OAuth2 not granted or revoked' };
      cb(null);
      mockChrome.runtime.lastError = null;
    };

    const res = await storage.syncAllCelebrations(30, { interactive: false });
    expect(res.ok).toBe(true);
    expect(res.source).toBe('cache');
    expect(res.fromCache).toBe(true);
    expect(res.stale).toBe(true);
    expect(res.error).toContain('OAuth2 not granted');
    expect(res.lastSyncedAt).toBe(syncedAt);
    expect(res.data.sync.fromCache).toBe(true);
    expect(res.data.sync.stale).toBe(true);
    expect(res.data.sync.error).toContain('OAuth2 not granted');
    expect(res.data.sync.events).toHaveLength(1);
    expect(res.data.sync.events[0].recipientName).toBe('Elena');
  });

  it('defaults syncWindowDays to 365, discovers multi-calendar list, follows nextPageToken, deduplicates across calendars, skips PATCH on read-only calendars, and reports exact counts', async () => {
    mockChrome.identity.getAuthToken.mockImplementation(
      (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
    );

    const futureDate = (offsetDays: number) =>
      new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const alexDate = futureDate(20);
    const samDate = futureDate(200);
    const mayaDate = futureDate(310);
    const momDate = futureDate(120);

    const createMockResponse = (status: number, body: any) => ({
      ok: status >= 200 && status < 300,
      status,
      headers: { get: () => null },
      json: async () => body,
    });

    const defaults = await storage.getSettings();
    expect(defaults.syncWindowDays).toBe(365);
    expect(defaults.selectedCalendarIds).toBeNull();

    const fetchCalls: Array<{ url: string; method: string }> = [];
    (global as any).fetch = jest.fn().mockImplementation(async (url: string, init?: any) => {
      const method = (init && init.method) || 'GET';
      fetchCalls.push({ url: String(url), method });

      if (String(url).includes('/users/me/calendarList')) {
        return createMockResponse(200, {
          items: [
            {
              id: 'primary',
              summary: 'Primary Calendar',
              primary: true,
              accessRole: 'owner',
              selected: true,
            },
            {
              id: 'addressbook#contacts@group.v.calendar.google.com',
              summary: 'Contacts Birthdays',
              accessRole: 'reader',
              selected: true,
            },
            {
              id: 'family@group.calendar.google.com',
              summary: 'Family Shared Calendar',
              accessRole: 'writer',
              selected: true,
            },
          ],
        });
      }

      if (method === 'PATCH') {
        return createMockResponse(200, { id: 'patched' });
      }

      if (String(url).includes('/calendars/primary/events')) {
        if (!String(url).includes('pageToken=')) {
          return createMockResponse(200, {
            nextPageToken: 'page-2',
            items: [
              {
                id: 'evt-p1',
                summary: "Alex's Birthday 🎂",
                description: '',
                start: { date: alexDate },
              },
            ],
          });
        }
        return createMockResponse(200, {
          items: [
            {
              id: 'evt-p2',
              summary: "Sam's Anniversary 💍",
              description: '<!-- autogifter:start -->already<!-- autogifter:end -->',
              start: { date: samDate },
              reminders: {
                useDefault: false,
                overrides: [
                  { method: 'popup', minutes: 9420 },
                  { method: 'popup', minutes: 3660 },
                ],
              },
            },
          ],
        });
      }

      if (String(url).includes('addressbook%23contacts')) {
        return createMockResponse(200, {
          items: [
            {
              id: 'evt-ro-dup',
              summary: "Alex's Birthday",
              description: '',
              start: { date: alexDate },
            },
            {
              id: 'evt-ro-maya',
              summary: "Maya Chen's Birthday",
              description: '',
              start: { date: mayaDate },
            },
          ],
        });
      }

      if (String(url).includes('family%40group.calendar.google.com')) {
        return createMockResponse(200, {
          items: [
            {
              id: 'evt-fam-1',
              summary: "Mom's Birthday",
              description: '',
              start: { date: momDate },
            },
          ],
        });
      }

      return createMockResponse(200, { items: [] });
    });

    const res = await storage.fetchCalendarEventsViaOAuth(undefined, true, { enrichEvents: true });
    expect(res.ok).toBe(true);
    expect(res.data.sync.syncWindowDays).toBe(365);
    expect(res.data.sync.calendarsScanned).toBe(3);
    // 4 unique celebrations (Alex deduped across primary & contacts, Sam, Maya, Mom)
    expect(res.data.sync.events).toHaveLength(4);
    expect(res.data.sync.readOnlyCount).toBe(1);
    expect(res.data.sync.patched).toBe(2); // Alex + Mom
    expect(res.data.sync.alreadyEnrichedCount).toBe(1); // Sam
    expect(res.data.sync.enrichedCount).toBe(3); // Alex + Mom + Sam

    // Verify Maya is tagged with Contacts Birthdays and isReadOnly, and zero PATCH was sent for read-only calendar
    const maya = res.data.sync.events.find((e: any) => e.id === 'evt-ro-maya');
    expect(maya).toBeDefined();
    expect(maya.isReadOnly).toBe(true);
    expect(maya.calendarName).toBe('Contacts Birthdays');

    const patchCalls = fetchCalls.filter((c) => c.method === 'PATCH');
    expect(patchCalls).toHaveLength(2);
    expect(patchCalls.some((c) => c.url.includes('addressbook%23contacts'))).toBe(false);

    // Discovered calendars are cached for Settings Drawer
    const cachedCals = await storage.getCachedCalendarsAsync();
    expect(cachedCals).toHaveLength(3);
    expect(cachedCals.find((c: any) => c.summary === 'Contacts Birthdays')?.isReadOnly).toBe(true);

    // Respect selectedCalendarIds when user excludes a calendar and sets 90-day window
    await storage.saveSettings({
      syncWindowDays: 90,
      selectedCalendarIds: ['primary'],
    });
    fetchCalls.length = 0;
    const filteredRes = await storage.fetchCalendarEventsViaOAuth(undefined, true);
    expect(filteredRes.ok).toBe(true);
    expect(filteredRes.data.sync.syncWindowDays).toBe(90);
    expect(filteredRes.data.sync.calendarsScanned).toBe(1);
    expect(fetchCalls.some((c) => c.url.includes('family%40group.calendar.google.com'))).toBe(
      false
    );
  });

  it('parses valid localStorage celebration cache and handles invalid JSON safely on init and lookup', () => {
    const store: Record<string, string> = {};
    const originalLocalStorage = (global as any).localStorage;
    (global as any).localStorage = {
      getItem: (key: string) =>
        Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null,
      setItem: (key: string, val: string) => {
        store[key] = String(val);
      },
      removeItem: (key: string) => {
        delete store[key];
      },
    };

    try {
      // Invalid JSON on module init and subsequent getCachedCelebrations
      store['autogifter_cached_celebrations'] = '{invalid-json';
      jest.resetModules();
      let fresh = require('../../extension/storage.js');
      expect(fresh.getCachedCelebrations()).toBeNull();

      // Valid JSON written after init is picked up by getCachedCelebrations
      const cachedItems = [{ id: 'ls-1', recipientName: 'Maya', celebrationType: 'birthday' }];
      store['autogifter_cached_celebrations'] = JSON.stringify(cachedItems);
      expect(fresh.getCachedCelebrations()).toEqual(cachedItems);

      // Valid JSON present during module init is pre-loaded
      jest.resetModules();
      fresh = require('../../extension/storage.js');
      expect(fresh.getCachedCelebrations()).toEqual(cachedItems);
    } finally {
      if (originalLocalStorage === undefined) {
        delete (global as any).localStorage;
      } else {
        (global as any).localStorage = originalLocalStorage;
      }
    }
  });

  it('skips PATCH for already-enriched events and runs remaining PATCH writes in bounded parallel waves of max 5', async () => {
    mockChrome.identity.getAuthToken.mockImplementation(
      (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
    );
    const futureDate = new Date(Date.now() + 6 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    // 20 celebrations: 10 already enriched (order-insensitive reminders) + 10 unenriched
    const items = Array.from({ length: 20 }, (_, idx) => {
      const recipient = `Guest${idx}`;
      const isEnriched = idx < 10;
      const desc = isEnriched
        ? core.buildEnrichedEventDescription({
            recipientName: recipient,
            celebrationType: 'birthday',
            occasionCategory: 'birthday',
            existingNotes: '',
            affiliateId: '2026097209',
            surface: 'ext_cal_desc',
            deliveryDate: futureDate,
          })
        : '';
      return {
        id: `evt-par-${idx}`,
        summary: `${recipient}'s Birthday 🎂`,
        description: desc,
        start: { date: futureDate },
        reminders: isEnriched
          ? {
              useDefault: false,
              overrides: [
                { method: 'popup', minutes: 3660 },
                { method: 'popup', minutes: 9420 },
              ],
            }
          : { useDefault: true },
      };
    });

    let inFlightPatch = 0;
    let maxInFlightPatch = 0;
    const patchedIds: string[] = [];
    const patchRequests: Array<{ url: string; headers: any; body: any }> = [];

    (global as any).fetch = jest.fn(async (url: string, opts?: any) => {
      const method = (opts && opts.method) || 'GET';
      if (url.includes('/users/me/calendarList')) {
        return makeResponse(200, {
          items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
        });
      }
      if (method === 'GET') {
        return makeResponse(200, { items });
      }
      if (method === 'PATCH') {
        inFlightPatch += 1;
        if (inFlightPatch > maxInFlightPatch) {
          maxInFlightPatch = inFlightPatch;
        }
        const idMatch = url.match(/evt-par-\d+/);
        if (idMatch) patchedIds.push(idMatch[0]);
        patchRequests.push({
          url,
          headers: opts.headers,
          body: JSON.parse(opts.body),
        });
        await new Promise((resolve) => setTimeout(resolve, 15));
        inFlightPatch -= 1;
        return makeResponse(200, { ok: true });
      }
      return makeResponse(404, {});
    });

    const res = await storage.fetchCalendarEventsViaOAuth(30, false, { enrichEvents: true });

    expect(res.ok).toBe(true);
    expect(res.data.sync.scanned).toBe(20);
    expect(res.data.sync.enriched).toBe(20);
    expect(res.data.sync.skipped).toBe(10);
    expect(res.data.sync.alreadyEnrichedCount).toBe(10);
    expect(res.data.sync.patched).toBe(10);
    expect(res.data.sync.patchFailures).toEqual([]);
    expect(res.data.sync.events).toHaveLength(20);

    // Zero redundant PATCHes for the 10 already-enriched events
    expect(patchedIds).toHaveLength(10);
    for (let i = 0; i < 10; i++) {
      expect(patchedIds).not.toContain(`evt-par-${i}`);
    }
    for (let i = 10; i < 20; i++) {
      expect(patchedIds).toContain(`evt-par-${i}`);
    }

    // Bounded parallelism: strictly capped at 5 and genuinely parallel (> 1)
    expect(maxInFlightPatch).toBe(5);

    // Verify PATCH request shape (URL, headers, JSON body)
    expect(patchRequests[0].url).toContain('/calendars/primary/events/evt-par-');
    expect(patchRequests[0].headers['Content-Type']).toBe('application/json');
    expect(patchRequests[0].headers.Authorization).toBe('Bearer valid-token');
    expect(patchRequests[0].body.description).toContain('autogifter:start');
    expect(patchRequests[0].body.reminders).toEqual({
      useDefault: false,
      overrides: [
        { method: 'popup', minutes: 9420 },
        { method: 'popup', minutes: 3660 },
      ],
    });
  });

  it('sends zero PATCH requests on repeat sync of 50 already-enriched celebrations', async () => {
    mockChrome.identity.getAuthToken.mockImplementation(
      (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
    );
    const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const items = Array.from({ length: 50 }, (_, idx) => {
      const recipient = `Friend${idx}`;
      return {
        id: `evt-repeat-${idx}`,
        summary: `${recipient}'s Birthday 🎂`,
        description: core.buildEnrichedEventDescription({
          recipientName: recipient,
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          existingNotes: '',
          affiliateId: '2026097209',
          surface: 'ext_cal_desc',
          deliveryDate: futureDate,
        }),
        start: { date: futureDate },
        reminders: {
          useDefault: false,
          overrides: [
            { method: 'popup', minutes: 3660 },
            { method: 'popup', minutes: 9420 },
          ],
        },
      };
    });

    let patchCalls = 0;
    let eventsGetCalls = 0;
    (global as any).fetch = jest.fn(async (url: string, opts?: any) => {
      const method = (opts && opts.method) || 'GET';
      if (url.includes('/users/me/calendarList')) {
        return makeResponse(200, {
          items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
        });
      }
      if (method === 'PATCH') {
        patchCalls += 1;
        return makeResponse(200, { ok: true });
      }
      eventsGetCalls += 1;
      return makeResponse(200, { items });
    });

    const res = await storage.fetchCalendarEventsViaOAuth(30, false, { enrichEvents: true });

    expect(res.ok).toBe(true);
    expect(eventsGetCalls).toBe(1);
    expect(patchCalls).toBe(0);
    expect(res.data.sync.scanned).toBe(50);
    expect(res.data.sync.skipped).toBe(50);
    expect(res.data.sync.patched).toBe(0);
    expect(res.data.sync.events).toHaveLength(50);
  });

  it('isolates per-event PATCH errors during parallel enrichment without aborting remaining writes or caching', async () => {
    mockChrome.identity.getAuthToken.mockImplementation(
      (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
    );
    const futureDate = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const items = Array.from({ length: 8 }, (_, idx) => ({
      id: `evt-iso-${idx}`,
      summary: `Person${idx}'s Birthday 🎂`,
      description: '',
      start: { date: futureDate },
    }));

    (global as any).fetch = jest.fn(async (url: string, opts?: any) => {
      const method = (opts && opts.method) || 'GET';
      if (url.includes('/users/me/calendarList')) {
        return makeResponse(200, {
          items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
        });
      }
      if (method === 'GET') {
        return makeResponse(200, { items });
      }
      if (method === 'PATCH') {
        if (url.includes('evt-iso-2')) {
          throw new Error('Simulated network failure');
        }
        if (url.includes('evt-iso-5')) {
          return makeResponse(400, { error: 'Bad Request' });
        }
        return makeResponse(200, { ok: true });
      }
      return makeResponse(404, {});
    });

    const res = await storage.fetchCalendarEventsViaOAuth(30, false, { enrichEvents: true });

    expect(res.ok).toBe(true);
    expect(res.data.sync.patched).toBe(6);
    expect(res.data.sync.patchFailures).toHaveLength(2);
    expect(res.data.sync.patchFailures).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ eventId: 'evt-iso-2', status: 0 }),
        expect.objectContaining({ eventId: 'evt-iso-5', status: 400 }),
      ])
    );
    expect(res.data.sync.events).toHaveLength(8);
    // Caching still persisted all 8 celebrations
    const cached = await storage.getCachedCelebrationsAsync();
    expect(cached).toHaveLength(8);
  });

  it('persists, restores, and checks ignored events in chrome.storage.sync and skips them during OAuth sync without patching', async () => {
    expect(await storage.getIgnoredEvents()).toEqual([]);

    const afterIgnore1 = await storage.ignoreEvent({
      id: 'evt-ign-1',
      title: 'Team Milestone Lunch',
    });
    expect(afterIgnore1).toHaveLength(1);
    expect(afterIgnore1[0]).toMatchObject({
      id: 'evt-ign-1',
      title: 'Team Milestone Lunch',
      normalizedTitle: 'team milestone lunch',
    });

    // Adding duplicate ID or normalized title does not duplicate entries
    const afterDup = await storage.ignoreEvent({
      id: 'evt-ign-1',
      title: '  team   milestone lunch ',
    });
    expect(afterDup).toHaveLength(1);

    await storage.ignoreEvent({ id: '', title: "Bob's Birthday" });
    const ignored = await storage.getIgnoredEvents();
    expect(ignored).toHaveLength(2);
    expect(storage.isEventIgnored({ id: 'evt-ign-1', title: 'Other' }, ignored)).toBe(true);
    expect(storage.isEventIgnored({ id: 'different-id', title: "bob's birthday" }, ignored)).toBe(
      true
    );
    expect(storage.isEventIgnored({ id: 'evt-keep', title: "Sarah's Birthday" }, ignored)).toBe(
      false
    );

    // OAuth sync skips ignored ID and normalized title and never PATCHes them
    mockChrome.identity.getAuthToken.mockImplementation(
      (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
    );
    const futureDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    const patchUrls: string[] = [];

    (global as any).fetch = jest.fn(async (url: string, opts?: any) => {
      const method = (opts && opts.method) || 'GET';
      if (url.includes('/users/me/calendarList')) {
        return makeResponse(200, {
          items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
        });
      }
      if (method === 'GET') {
        return makeResponse(200, {
          items: [
            {
              id: 'evt-ign-1',
              summary: "Alice's Birthday",
              description: '',
              start: { date: futureDate },
            },
            {
              id: 'evt-ign-by-title',
              summary: "Bob's Birthday",
              description: '',
              start: { date: futureDate },
            },
            {
              id: 'evt-keep-1',
              summary: "Sarah's Birthday",
              description: '',
              start: { date: futureDate },
            },
          ],
        });
      }
      if (method === 'PATCH') {
        patchUrls.push(url);
        return makeResponse(200, { ok: true });
      }
      return makeResponse(404, {});
    });

    const syncRes = await storage.fetchCalendarEventsViaOAuth(30, false, { enrichEvents: true });
    expect(syncRes.ok).toBe(true);
    expect(syncRes.data.sync.events).toHaveLength(1);
    expect(syncRes.data.sync.events[0].id).toBe('evt-keep-1');
    expect(patchUrls).toHaveLength(1);
    expect(patchUrls[0]).toContain('evt-keep-1');

    // Restore removes entry from ignore list
    const afterRestore = await storage.restoreIgnoredEvent({ id: 'evt-ign-1' });
    expect(afterRestore).toHaveLength(1);
    expect(storage.isEventIgnored({ id: 'evt-ign-1', title: 'Other' }, afterRestore)).toBe(false);
  });

  it('falls back to localStorage for ignored events when chrome.storage.sync is unavailable', async () => {
    const store: Record<string, string> = {};
    const origChrome = (global as any).chrome;
    const origLS = (global as any).localStorage;
    delete (global as any).chrome;
    (global as any).localStorage = {
      getItem: (k: string) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k: string, v: string) => {
        store[k] = String(v);
      },
      removeItem: (k: string) => {
        delete store[k];
      },
    };
    try {
      jest.resetModules();
      const freshStorage = require('../../extension/storage.js');
      await freshStorage.ignoreEvent({ id: 'ls-ign-1', title: 'Noisy Event' });
      const list = await freshStorage.getIgnoredEvents();
      expect(list).toHaveLength(1);
      expect(list[0].id).toBe('ls-ign-1');
      await freshStorage.restoreIgnoredEvent({ id: 'ls-ign-1' });
      expect(await freshStorage.getIgnoredEvents()).toEqual([]);
    } finally {
      (global as any).chrome = origChrome;
      if (origLS === undefined) {
        delete (global as any).localStorage;
      } else {
        (global as any).localStorage = origLS;
      }
    }
  });

  describe('Opt-In Auto-Enrich, Pre-Enrichment Snapshots (LRU-50) & Undo Enrichment', () => {
    it('defaults autoEnrichOnSync to false and syncs it with autoEnrichBackground', async () => {
      const defaults = await storage.getSettings();
      expect(defaults.autoEnrichOnSync).toBe(false);
      expect(defaults.autoEnrichBackground).toBe(false);

      await storage.saveSettings({ autoEnrichOnSync: true });
      const updated = await storage.getSettings();
      expect(updated.autoEnrichOnSync).toBe(true);
      expect(updated.autoEnrichBackground).toBe(true);
    });

    it('caps pre-enrichment snapshots at 50 entries with LRU eviction', async () => {
      for (let i = 1; i <= 55; i++) {
        await storage.saveEnrichmentSnapshot('primary', `evt-lru-${i}`, {
          originalDescription: `Original notes ${i}`,
          originalReminders: null,
          enrichedAt: 1000 + i,
        });
      }

      const snaps = await storage.getEnrichmentSnapshots();
      expect(snaps).toHaveLength(50);
      // Oldest 5 evicted
      for (let i = 1; i <= 5; i++) {
        expect(await storage.getEnrichmentSnapshot('primary', `evt-lru-${i}`)).toBeNull();
      }
      // Newest 50 retained
      expect(await storage.getEnrichmentSnapshot('primary', 'evt-lru-6')).not.toBeNull();
      expect(
        (await storage.getEnrichmentSnapshot('primary', 'evt-lru-55')).originalDescription
      ).toBe('Original notes 55');
    });

    it('captures snapshot on enrichCalendarEvent and restores exact description & reminders on undoEventEnrichment', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
      );
      const originalDesc = 'Reservation at 7pm\n--------------------\nBring cake';
      const originalReminders = {
        useDefault: false,
        overrides: [{ method: 'email', minutes: 1440 }],
      };
      const patchBodies: any[] = [];
      (global as any).fetch = jest.fn(async (_url: string, opts?: any) => {
        if (opts && opts.method === 'PATCH') {
          patchBodies.push(JSON.parse(opts.body));
          return makeResponse(200, { ok: true });
        }
        return makeResponse(404, {});
      });

      const eventItem = {
        id: 'evt-undo-1',
        calendarId: 'primary',
        recipientName: 'Elena',
        celebrationType: 'birthday',
        description: originalDesc,
        reminders: originalReminders,
        isAllDay: true,
        isReadOnly: false,
      };

      const enrichRes = await storage.enrichCalendarEvent(eventItem, { interactive: false });
      expect(enrichRes.ok).toBe(true);
      expect(patchBodies).toHaveLength(1);
      expect(patchBodies[0].description).toContain('<!-- autogifter:start -->');
      expect(patchBodies[0].description).toContain('Bring cake');
      expect(patchBodies[0].reminders.overrides).toHaveLength(3); // 1 email + 2 popup

      const snap = await storage.getEnrichmentSnapshot('primary', 'evt-undo-1');
      expect(snap).not.toBeNull();
      expect(snap.originalDescription).toBe(originalDesc);
      expect(snap.originalReminders).toEqual(originalReminders);

      const undoRes = await storage.undoEventEnrichment(
        { ...eventItem, description: enrichRes.description, reminders: enrichRes.reminders },
        { interactive: false }
      );
      expect(undoRes.ok).toBe(true);
      expect(undoRes.mode).toBe('snapshot_restored');
      expect(patchBodies).toHaveLength(2);
      expect(patchBodies[1].description).toBe(originalDesc);
      expect(patchBodies[1].reminders).toEqual(originalReminders);
      expect(await storage.getEnrichmentSnapshot('primary', 'evt-undo-1')).toBeNull();
    });

    it('deletes ONLY the Yearly-created companion event when undoing a read-only calendar copy', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
      );
      const calls: Array<{ method: string; url: string }> = [];
      (global as any).fetch = jest.fn(async (url: string, opts?: any) => {
        const method = (opts && opts.method) || 'GET';
        calls.push({ method, url });
        if (method === 'POST') {
          return makeResponse(200, { id: 'evt-companion-99' });
        }
        if (method === 'DELETE') {
          return makeResponse(204, {});
        }
        return makeResponse(404, {});
      });

      const roItem = {
        id: 'evt-ro-source-1',
        calendarId: 'addressbook#contacts@group.v.calendar.google.com',
        recipientName: 'Sofia',
        celebrationType: 'birthday',
        date: '2026-11-12',
        isReadOnly: true,
        isAllDay: true,
      };

      const copyRes = await storage.createEditableReminderCopy(roItem, { interactive: false });
      expect(copyRes.ok).toBe(true);
      expect(copyRes.eventId).toBe('evt-companion-99');

      const snap = await storage.getEnrichmentSnapshot(roItem.calendarId, roItem.id);
      expect(snap).not.toBeNull();
      expect(snap.companionEventId).toBe('evt-companion-99');

      const undoRes = await storage.undoEventEnrichment(roItem, { interactive: false });
      expect(undoRes.ok).toBe(true);
      expect(undoRes.mode).toBe('companion_deleted');
      expect(calls).toContainEqual({
        method: 'DELETE',
        url: 'https://www.googleapis.com/calendar/v3/calendars/primary/events/evt-companion-99',
      });
      expect(await storage.getEnrichmentSnapshot(roItem.calendarId, roItem.id)).toBeNull();
    });

    it('falls back to revertEnrichedEventDescription when undoing an event with no snapshot and supports undoAllRecentEdits', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
      );
      const methods: string[] = [];
      (global as any).fetch = jest.fn(async (_url: string, opts?: any) => {
        methods.push((opts && opts.method) || 'GET');
        return makeResponse(200, { ok: true });
      });

      // Fallback undo without snapshot
      const fallbackRes = await storage.undoEventEnrichment(
        {
          id: 'evt-no-snap',
          calendarId: 'primary',
          description:
            'Keep me\n\n<!-- autogifter:start -->\n🌸 FloristOne\n<!-- autogifter:end -->',
        },
        { interactive: false }
      );
      expect(fallbackRes.ok).toBe(true);
      expect(fallbackRes.mode).toBe('marker_stripped');
      expect(fallbackRes.description).toBe('Keep me');

      // Batch undoAllRecentEdits across 2 snapshots (1 editable + 1 companion)
      await storage.saveEnrichmentSnapshot('primary', 'evt-batch-1', {
        originalDescription: 'Orig 1',
        originalReminders: { useDefault: true },
        enrichedAt: 2001,
      });
      await storage.saveEnrichmentSnapshot('ro-cal', 'evt-batch-2', {
        originalDescription: '',
        originalReminders: null,
        companionEventId: 'evt-comp-2',
        companionCalendarId: 'primary',
        isReadOnlySource: true,
        enrichedAt: 2002,
      });

      methods.length = 0;
      const undoAllRes = await storage.undoAllRecentEdits({ interactive: false });
      expect(undoAllRes.ok).toBe(true);
      expect(undoAllRes.total).toBe(2);
      expect(undoAllRes.undoneCount).toBe(2);
      expect(undoAllRes.failedCount).toBe(0);
      expect(methods).toContain('PATCH');
      expect(methods).toContain('DELETE');
      expect(await storage.getEnrichmentSnapshots()).toHaveLength(0);
    });

    it('benchmarks undoAllRecentEdits with 20 snapshots, bounded concurrency (<=5), and single deferred storage flush', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
      );

      const cachedEvents: any[] = [];
      for (let i = 1; i <= 20; i++) {
        const isCompanion = i % 5 === 0;
        const calId = isCompanion ? 'ro-cal' : 'primary';
        const eventId = `evt-bench-${i}`;
        await storage.saveEnrichmentSnapshot(calId, eventId, {
          originalDescription: isCompanion ? '' : `Original note ${i}`,
          originalReminders: isCompanion
            ? null
            : { useDefault: false, overrides: [{ method: 'email', minutes: 1440 }] },
          companionEventId: isCompanion ? `comp-${i}` : null,
          companionCalendarId: isCompanion ? 'primary' : null,
          isReadOnlySource: isCompanion,
          enrichedAt: 3000 + i,
        });
        cachedEvents.push({
          id: eventId,
          calendarId: calId,
          recipientName: `Person ${i}`,
          hasYearlyLinks: true,
          description: `Enriched note ${i}`,
          reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 60 }] },
          companionEventId: isCompanion ? `comp-${i}` : null,
        });
      }
      // Seed cached celebrations directly in chrome.storage.local (cold start without localStorage)
      const origLocalStorage = (global as any).localStorage;
      delete (global as any).localStorage;
      try {
        await new Promise<void>((resolve) => {
          mockChrome.storage.local.set({ autogifter_cached_celebrations: cachedEvents }, () =>
            resolve()
          );
        });
        jest.resetModules();
        const freshStorage = require('../../extension/storage.js');
        mockChrome.storage.local.get.mockClear();
        mockChrome.storage.local.set.mockClear();

        let inFlight = 0;
        let peakInFlight = 0;
        (global as any).fetch = jest.fn(async (_url: string, opts?: any) => {
          inFlight += 1;
          if (inFlight > peakInFlight) peakInFlight = inFlight;
          await new Promise((resolve) => setTimeout(resolve, 50));
          inFlight -= 1;
          if (opts && opts.method === 'DELETE') {
            return makeResponse(204, {});
          }
          return makeResponse(200, { ok: true });
        });

        const startMs = Date.now();
        const undoAllRes = await freshStorage.undoAllRecentEdits({ interactive: false });
        const elapsedMs = Date.now() - startMs;

        expect(undoAllRes).toEqual({
          ok: true,
          total: 20,
          undoneCount: 20,
          failedCount: 0,
          failures: [],
        });
        // Peak concurrency must exceed 1 and stay capped at MAX_PATCH_CONCURRENCY (5)
        expect(peakInFlight).toBeGreaterThan(1);
        expect(peakInFlight).toBeLessThanOrEqual(5);
        // 20 items at 50ms with concurrency 5 ~= 200ms (vs ~1000ms sequential)
        expect(elapsedMs).toBeLessThan(650);

        // Storage reads: 1 snapshot map read + 1 cached celebrations read
        const snapshotGets = mockChrome.storage.local.get.mock.calls.filter(
          (call: any[]) =>
            Array.isArray(call[0]) && call[0].includes('autogifter_enrichment_snapshots')
        );
        const cachedGets = mockChrome.storage.local.get.mock.calls.filter(
          (call: any[]) =>
            Array.isArray(call[0]) && call[0].includes('autogifter_cached_celebrations')
        );
        expect(snapshotGets).toHaveLength(1);
        expect(cachedGets).toHaveLength(1);

        // Storage writes: 1 snapshot map write + 1 cached celebrations write (2 total, not 40)
        const snapshotSets = mockChrome.storage.local.set.mock.calls.filter(
          (call: any[]) =>
            call[0] &&
            Object.prototype.hasOwnProperty.call(call[0], 'autogifter_enrichment_snapshots')
        );
        const cachedSets = mockChrome.storage.local.set.mock.calls.filter(
          (call: any[]) =>
            call[0] &&
            Object.prototype.hasOwnProperty.call(call[0], 'autogifter_cached_celebrations')
        );
        expect(snapshotSets).toHaveLength(1);
        expect(cachedSets).toHaveLength(1);
        expect(snapshotSets.length + cachedSets.length).toBe(2);

        // Verify all snapshots removed and all cached celebrations patched
        expect(await freshStorage.getEnrichmentSnapshots()).toHaveLength(0);
        const updatedCached = await freshStorage.getCachedCelebrationsAsync();
        expect(updatedCached).toHaveLength(20);
        for (let i = 1; i <= 20; i++) {
          const ev = updatedCached.find((item: any) => item.id === `evt-bench-${i}`);
          expect(ev.hasYearlyLinks).toBe(false);
          if (i % 5 === 0) {
            expect(ev.companionEventId).toBeNull();
          } else {
            expect(ev.description).toBe(`Original note ${i}`);
            expect(ev.reminders).toEqual({
              useDefault: false,
              overrides: [{ method: 'email', minutes: 1440 }],
            });
          }
        }
      } finally {
        (global as any).localStorage = origLocalStorage;
      }
    });

    it('retains failed snapshots and flushes succeeded ones in a single write on partial failure', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
      );

      const cachedEvents: any[] = [];
      for (let i = 1; i <= 20; i++) {
        const isCompanion = i === 10;
        const calId = isCompanion ? 'ro-cal' : 'primary';
        const eventId = `evt-partial-${i}`;
        await storage.saveEnrichmentSnapshot(calId, eventId, {
          originalDescription: isCompanion ? '' : `Orig partial ${i}`,
          originalReminders: isCompanion ? null : { useDefault: true },
          companionEventId: isCompanion ? 'comp-gone-10' : null,
          companionCalendarId: isCompanion ? 'primary' : null,
          isReadOnlySource: isCompanion,
          enrichedAt: 4000 + i,
        });
        cachedEvents.push({
          id: eventId,
          calendarId: calId,
          recipientName: `Partial ${i}`,
          hasYearlyLinks: true,
          description: `Enriched partial ${i}`,
          companionEventId: isCompanion ? 'comp-gone-10' : null,
        });
      }
      await storage.saveCachedCelebrations(cachedEvents);

      mockChrome.storage.local.set.mockClear();

      (global as any).fetch = jest.fn(async (url: string, opts?: any) => {
        if (url.includes('evt-partial-5') || url.includes('evt-partial-17')) {
          return makeResponse(400, { error: 'Bad request' });
        }
        // Verify 404/410 tolerance on companion DELETE is preserved
        if (opts && opts.method === 'DELETE' && url.includes('comp-gone-10')) {
          return makeResponse(410, {});
        }
        return makeResponse(200, { ok: true });
      });

      const res = await storage.undoAllRecentEdits({ interactive: false });
      expect(res.ok).toBe(false);
      expect(res.total).toBe(20);
      expect(res.undoneCount).toBe(18);
      expect(res.failedCount).toBe(2);
      expect(res.failures.map((f: any) => f.eventId).sort()).toEqual([
        'evt-partial-17',
        'evt-partial-5',
      ]);

      // Single flush for snapshots and single flush for cached celebrations
      const snapshotSets = mockChrome.storage.local.set.mock.calls.filter(
        (call: any[]) =>
          call[0] &&
          Object.prototype.hasOwnProperty.call(call[0], 'autogifter_enrichment_snapshots')
      );
      const cachedSets = mockChrome.storage.local.set.mock.calls.filter(
        (call: any[]) =>
          call[0] && Object.prototype.hasOwnProperty.call(call[0], 'autogifter_cached_celebrations')
      );
      expect(snapshotSets).toHaveLength(1);
      expect(cachedSets).toHaveLength(1);

      // Only the 2 failed snapshots remain stored for retry
      const remaining = await storage.getEnrichmentSnapshots();
      expect(remaining.map((s: any) => s.eventId).sort()).toEqual([
        'evt-partial-17',
        'evt-partial-5',
      ]);

      // Succeeded events are patched in cache, failed events stay unpatched
      const updatedCached = await storage.getCachedCelebrationsAsync();
      const failed5 = updatedCached.find((ev: any) => ev.id === 'evt-partial-5');
      const failed17 = updatedCached.find((ev: any) => ev.id === 'evt-partial-17');
      const succeeded1 = updatedCached.find((ev: any) => ev.id === 'evt-partial-1');
      const companion10 = updatedCached.find((ev: any) => ev.id === 'evt-partial-10');
      expect(failed5.hasYearlyLinks).toBe(true);
      expect(failed17.hasYearlyLinks).toBe(true);
      expect(succeeded1.hasYearlyLinks).toBe(false);
      expect(succeeded1.description).toBe('Orig partial 1');
      expect(companion10.hasYearlyLinks).toBe(false);
      expect(companion10.companionEventId).toBeNull();
    });

    it('supports preloaded snapshot and deferStorageWrite in undoEventEnrichment while preserving default single-event behavior', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
      );
      (global as any).fetch = jest.fn(async (_url: string, opts?: any) => {
        if (opts && opts.method === 'DELETE') {
          return makeResponse(404, {});
        }
        return makeResponse(200, { ok: true });
      });

      const preloadedEditableSnap = {
        key: 'primary::evt-defer-b',
        calendarId: 'primary',
        eventId: 'evt-defer-b',
        originalDescription: 'Clean original',
        originalReminders: { useDefault: true },
        enrichedAt: 5001,
      };
      const preloadedCompanionSnap = {
        key: 'ro-cal::evt-defer-a',
        calendarId: 'ro-cal',
        eventId: 'evt-defer-a',
        originalDescription: '',
        originalReminders: null,
        companionEventId: 'comp-defer-a',
        companionCalendarId: 'primary',
        isReadOnlySource: true,
        enrichedAt: 5002,
      };

      mockChrome.storage.local.get.mockClear();
      mockChrome.storage.local.set.mockClear();

      // Case A deferred
      const resA = await storage.undoEventEnrichment(
        {
          id: 'evt-defer-a',
          calendarId: 'ro-cal',
          isReadOnly: true,
          companionEventId: 'comp-defer-a',
        },
        { interactive: false, snapshot: preloadedCompanionSnap, deferStorageWrite: true }
      );
      expect(resA).toMatchObject({
        ok: true,
        mode: 'companion_deleted',
        snapshotKey: 'ro-cal::evt-defer-a',
        cachePatch: { hasYearlyLinks: false, companionEventId: null },
      });

      // Case B deferred
      const resB = await storage.undoEventEnrichment(
        { id: 'evt-defer-b', calendarId: 'primary' },
        { interactive: false, snapshot: preloadedEditableSnap, deferStorageWrite: true }
      );
      expect(resB).toMatchObject({
        ok: true,
        mode: 'snapshot_restored',
        snapshotKey: 'primary::evt-defer-b',
        cachePatch: {
          hasYearlyLinks: false,
          description: 'Clean original',
          reminders: { useDefault: true },
        },
      });

      // Case C deferred (explicit null snapshot -> skips getEnrichmentSnapshot)
      const resC = await storage.undoEventEnrichment(
        {
          id: 'evt-defer-c',
          calendarId: 'primary',
          description:
            'Keep notes\n\n<!-- autogifter:start -->\n🌸 FloristOne\n<!-- autogifter:end -->',
        },
        { interactive: false, snapshot: null, deferStorageWrite: true }
      );
      expect(resC).toMatchObject({
        ok: true,
        mode: 'marker_stripped',
        snapshotKey: 'primary::evt-defer-c',
        cachePatch: { hasYearlyLinks: false, description: 'Keep notes' },
      });

      // Zero snapshot or celebration cache reads/writes performed while deferred with preloaded snapshots
      const deferredSnapshotOrCacheGets = mockChrome.storage.local.get.mock.calls.filter(
        (call: any[]) =>
          Array.isArray(call[0]) &&
          (call[0].includes('autogifter_enrichment_snapshots') ||
            call[0].includes('autogifter_cached_celebrations'))
      );
      const deferredSnapshotOrCacheSets = mockChrome.storage.local.set.mock.calls.filter(
        (call: any[]) =>
          call[0] &&
          (Object.prototype.hasOwnProperty.call(call[0], 'autogifter_enrichment_snapshots') ||
            Object.prototype.hasOwnProperty.call(call[0], 'autogifter_cached_celebrations'))
      );
      expect(deferredSnapshotOrCacheGets).toHaveLength(0);
      expect(deferredSnapshotOrCacheSets).toHaveLength(0);

      // Default single-event undo (no deferStorageWrite) still writes immediately and preserves return shape
      await storage.saveEnrichmentSnapshot('primary', 'evt-single-1', {
        originalDescription: 'Single original',
        originalReminders: { useDefault: true },
        enrichedAt: 5003,
      });
      await storage.saveCachedCelebrations([
        { id: 'evt-single-1', hasYearlyLinks: true, description: 'Single enriched' },
      ]);
      mockChrome.storage.local.set.mockClear();

      const singleRes = await storage.undoEventEnrichment(
        { id: 'evt-single-1', calendarId: 'primary' },
        { interactive: false }
      );
      expect(singleRes.ok).toBe(true);
      expect(singleRes.mode).toBe('snapshot_restored');
      expect(singleRes.cachePatch).toBeUndefined();
      expect(singleRes.snapshotKey).toBeUndefined();
      expect(await storage.getEnrichmentSnapshot('primary', 'evt-single-1')).toBeNull();
      const singleCached = await storage.getCachedCelebrationsAsync();
      expect(singleCached[0].hasYearlyLinks).toBe(false);
      expect(singleCached[0].description).toBe('Single original');
    });

    it.each([25, 50])(
      'batches enrichment snapshots to <=1 get and <=1 set call during sync patch phase for P=%i events',
      async (eventCount) => {
        mockChrome.identity.getAuthToken.mockImplementation(
          (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
        );

        const futureDate = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
        const calendarItems = Array.from({ length: eventCount }, (_, idx) => ({
          id: `evt-bench-${eventCount}-${idx + 1}`,
          summary: `Friend${idx + 1}'s Birthday`,
          description: `Original note ${idx + 1}`,
          start: { date: futureDate },
        }));

        (global as any).fetch = jest.fn(async (url: string, opts?: any) => {
          const method = (opts && opts.method) || 'GET';
          if (url.includes('/users/me/calendarList')) {
            return makeResponse(200, {
              items: [
                {
                  id: 'primary',
                  summary: 'Primary',
                  primary: true,
                  accessRole: 'owner',
                  selected: true,
                },
              ],
            });
          }
          if (method === 'GET') {
            return makeResponse(200, { items: calendarItems });
          }
          if (method === 'PATCH') {
            return makeResponse(200, { ok: true });
          }
          return makeResponse(404, {});
        });

        let snapshotGetCalls = 0;
        let snapshotSetCalls = 0;
        const origGet = mockChrome.storage.local.get.getMockImplementation();
        const origSet = mockChrome.storage.local.set.getMockImplementation();

        mockChrome.storage.local.get.mockImplementation((keys: any, cb: any) => {
          const keyList = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : [];
          if (keyList.includes('autogifter_enrichment_snapshots')) {
            snapshotGetCalls += 1;
          }
          return origGet ? origGet(keys, cb) : cb({});
        });

        mockChrome.storage.local.set.mockImplementation((items: any, cb: any) => {
          if (
            items &&
            Object.prototype.hasOwnProperty.call(items, 'autogifter_enrichment_snapshots')
          ) {
            snapshotSetCalls += 1;
          }
          return origSet ? origSet(items, cb) : cb && cb();
        });

        const syncRes = await storage.fetchCalendarEventsViaOAuth(30, false, {
          enrichEvents: true,
        });

        expect(syncRes.ok).toBe(true);
        expect(syncRes.data.sync.patched).toBe(eventCount);
        expect(snapshotGetCalls).toBeLessThanOrEqual(1);
        expect(snapshotSetCalls).toBeLessThanOrEqual(1);
        expect(snapshotGetCalls).toBe(1);
        expect(snapshotSetCalls).toBe(1);

        const snaps = await storage.getEnrichmentSnapshots();
        expect(snaps).toHaveLength(eventCount);
        expect(
          (await storage.getEnrichmentSnapshot('primary', `evt-bench-${eventCount}-1`))
            .originalDescription
        ).toBe('Original note 1');
        expect(
          (await storage.getEnrichmentSnapshot('primary', `evt-bench-${eventCount}-${eventCount}`))
            .originalDescription
        ).toBe(`Original note ${eventCount}`);
      }
    );

    it('preserves all 12 succeeded snapshots and rolls back 3 failed PATCHes under staggered async storage delays', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
      );

      const futureDate = new Date(Date.now() + 12 * 86400000).toISOString().slice(0, 10);
      const totalEvents = 15;
      const failedHttpIds = new Set(['evt-conc-3', 'evt-conc-9']);
      const failedThrowId = 'evt-conc-13';
      const allFailedIds = new Set([...failedHttpIds, failedThrowId]);

      const calendarItems = Array.from({ length: totalEvents }, (_, idx) => ({
        id: `evt-conc-${idx + 1}`,
        summary: `Person${idx + 1}'s Birthday`,
        description: `Pre-enrich notes ${idx + 1}`,
        start: { date: futureDate },
      }));

      // Inject staggered async delays into chrome.storage.local.get/set
      let storageOpSeq = 0;
      const origGet = mockChrome.storage.local.get.getMockImplementation();
      const origSet = mockChrome.storage.local.set.getMockImplementation();

      mockChrome.storage.local.get.mockImplementation((keys: any, cb: any) => {
        const delayMs = 20 - ((storageOpSeq++ * 5) % 20);
        setTimeout(() => {
          if (origGet) {
            origGet(keys, cb);
          } else {
            cb({});
          }
        }, delayMs);
      });

      mockChrome.storage.local.set.mockImplementation((items: any, cb: any) => {
        const delayMs = 25 - ((storageOpSeq++ * 7) % 25);
        setTimeout(() => {
          if (origSet) {
            origSet(items, cb);
          } else if (cb) {
            cb();
          }
        }, delayMs);
      });

      (global as any).fetch = jest.fn(async (url: string, opts?: any) => {
        const method = (opts && opts.method) || 'GET';
        if (url.includes('/users/me/calendarList')) {
          return makeResponse(200, {
            items: [
              {
                id: 'primary',
                summary: 'Primary',
                primary: true,
                accessRole: 'owner',
                selected: true,
              },
            ],
          });
        }
        if (method === 'GET') {
          return makeResponse(200, { items: calendarItems });
        }
        if (method === 'PATCH') {
          const match = url.match(/\/events\/([^/?]+)/);
          const evId = match ? decodeURIComponent(match[1]) : '';
          const idxNum = Number(evId.replace('evt-conc-', '')) || 1;
          await new Promise((r) => setTimeout(r, (16 - idxNum) * 2));
          if (evId === failedThrowId) {
            throw new Error('Simulated network drop');
          }
          if (failedHttpIds.has(evId)) {
            return makeResponse(400, { error: { message: 'Bad Request' } });
          }
          return makeResponse(200, { ok: true });
        }
        return makeResponse(404, {});
      });

      const syncRes = await storage.fetchCalendarEventsViaOAuth(30, false, {
        enrichEvents: true,
      });

      expect(syncRes.ok).toBe(true);
      expect(syncRes.data.sync.patched).toBe(12);
      expect(syncRes.data.sync.patchFailures).toHaveLength(3);
      expect(warnSpy).toHaveBeenCalled();

      const snaps = await storage.getEnrichmentSnapshots();
      expect(snaps).toHaveLength(12);

      for (let i = 1; i <= totalEvents; i++) {
        const evId = `evt-conc-${i}`;
        const snap = await storage.getEnrichmentSnapshot('primary', evId);
        if (allFailedIds.has(evId)) {
          expect(snap).toBeNull();
        } else {
          expect(snap).not.toBeNull();
          expect(snap.originalDescription).toBe(`Pre-enrich notes ${i}`);
        }
      }
    });

    it('serializes 5 parallel standalone saveEnrichmentSnapshot calls under async storage delays without lost updates', async () => {
      let opIdx = 0;
      const origGet = mockChrome.storage.local.get.getMockImplementation();
      const origSet = mockChrome.storage.local.set.getMockImplementation();

      // Reverse-staggered delays: earlier calls take longer so unserialized calls would overwrite later ones
      mockChrome.storage.local.get.mockImplementation((keys: any, cb: any) => {
        const delayMs = Math.max(5, 35 - opIdx++ * 5);
        setTimeout(() => {
          if (origGet) {
            origGet(keys, cb);
          } else {
            cb({});
          }
        }, delayMs);
      });

      mockChrome.storage.local.set.mockImplementation((items: any, cb: any) => {
        const delayMs = Math.max(5, 30 - opIdx++ * 4);
        setTimeout(() => {
          if (origSet) {
            origSet(items, cb);
          } else if (cb) {
            cb();
          }
        }, delayMs);
      });

      const results = await Promise.all(
        Array.from({ length: 5 }, (_, idx) =>
          storage.saveEnrichmentSnapshot('primary', `evt-parallel-${idx + 1}`, {
            originalDescription: `Parallel note ${idx + 1}`,
            originalReminders: null,
            enrichedAt: 5000 + idx,
          })
        )
      );

      expect(results).toHaveLength(5);
      const allSnaps = await storage.getEnrichmentSnapshots();
      expect(allSnaps).toHaveLength(5);

      for (let i = 1; i <= 5; i++) {
        const snap = await storage.getEnrichmentSnapshot('primary', `evt-parallel-${i}`);
        expect(snap).not.toBeNull();
        expect(snap.originalDescription).toBe(`Parallel note ${i}`);
      }
    });

    it('flushes dirty enrichment snapshots in finally block even if an unexpected exception aborts the worker pool', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
      );

      const futureDate = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
      const calendarItems = [
        {
          id: 'evt-finally-1',
          summary: "Clara's Birthday",
          description: 'Clara original note',
          start: { date: futureDate },
        },
      ];

      let patchCompleted = false;
      (global as any).fetch = jest.fn(async (url: string, opts?: any) => {
        const method = (opts && opts.method) || 'GET';
        if (url.includes('/users/me/calendarList')) {
          return makeResponse(200, {
            items: [
              {
                id: 'primary',
                summary: 'Primary',
                primary: true,
                accessRole: 'owner',
                selected: true,
              },
            ],
          });
        }
        if (method === 'GET') {
          return makeResponse(200, { items: calendarItems });
        }
        if (method === 'PATCH') {
          patchCompleted = true;
          return makeResponse(200, { ok: true });
        }
        return makeResponse(404, {});
      });

      const origRound = Math.round;
      const roundSpy = jest.spyOn(Math, 'round').mockImplementation((val: number) => {
        if (patchCompleted) {
          patchCompleted = false;
          throw new Error('Unexpected worker pool abort');
        }
        return origRound(val);
      });

      const syncRes = await storage.fetchCalendarEventsViaOAuth(30, false, {
        enrichEvents: true,
      });

      roundSpy.mockRestore();

      expect(syncRes.ok).toBe(false);
      expect(syncRes.error).toContain('Unexpected worker pool abort');

      const snap = await storage.getEnrichmentSnapshot('primary', 'evt-finally-1');
      expect(snap).not.toBeNull();
      expect(snap.originalDescription).toBe('Clara original note');
    });
  });

  describe('Gift Sent History & Reminder Suppression', () => {
    it('logs gift sent, matches by (eventId, year) or (recipientName, eventDate), and resets automatically next year', async () => {
      const saved = await storage.logGiftSent({
        eventId: 'evt-sarah-2026',
        calendarId: 'primary',
        recipientName: 'Sarah Chen',
        eventTitle: "Sarah Chen's Birthday",
        eventDate: '2026-10-02',
        celebrationType: 'birthday',
        giftName: 'Pink Roses Bouquet',
        brand: 'FloristOne',
      });

      expect(saved).toMatchObject({
        eventId: 'evt-sarah-2026',
        recipientName: 'Sarah Chen',
        year: 2026,
        giftName: 'Pink Roses Bouquet',
      });

      const history = await storage.getCelebrationHistory();
      expect(history).toHaveLength(1);

      // Matches by (eventId, year)
      expect(
        storage.getGiftSentRecord(
          {
            id: 'evt-sarah-2026',
            eventDate: '2026-10-02',
          },
          history
        )
      ).toEqual(expect.objectContaining({ eventId: 'evt-sarah-2026', year: 2026 }));

      // Fallback match by (recipientName, eventDate) when eventId differs
      expect(
        storage.getGiftSentRecord(
          {
            id: 'different-id',
            recipientName: 'Sarah Chen',
            eventDate: '2026-10-02',
          },
          history
        )
      ).toEqual(expect.objectContaining({ recipientName: 'Sarah Chen', year: 2026 }));

      // Recurring annual reset: next year's occurrence does NOT match 2026 record
      expect(
        storage.getGiftSentRecord(
          {
            id: 'evt-sarah-2026',
            recipientName: 'Sarah Chen',
            eventDate: '2027-10-02',
          },
          history
        )
      ).toBeNull();
    });

    it('deduplicates re-logged gifts for the same year and removes them on undoGiftSent', async () => {
      await storage.logGiftSent({
        eventId: 'evt-dedup',
        recipientName: 'Maya',
        eventDate: '2026-11-10',
        giftName: 'First Gift',
      });
      await storage.logGiftSent({
        eventId: 'evt-dedup',
        recipientName: 'Maya',
        eventDate: '2026-11-10',
        giftName: 'Updated Gift',
      });

      let history = await storage.getCelebrationHistory();
      expect(history).toHaveLength(1);
      expect(history[0].giftName).toBe('Updated Gift');

      const undoRes = await storage.undoGiftSent({
        eventId: 'evt-dedup',
        recipientName: 'Maya',
        eventDate: '2026-11-10',
      });
      expect(undoRes.ok).toBe(true);
      expect(undoRes.removedCount).toBe(1);

      history = await storage.getCelebrationHistory();
      expect(history).toHaveLength(0);
    });

    it('maps legacy status "sent" to "ordered" on read, updates tracking/notes in place, rejects non-HTTPS URLs, and keeps chrome.storage.sync under quota', async () => {
      // Seed legacy record with status: 'sent' directly in chrome.storage.local
      localStore[storage.GIFT_HISTORY_KEY] = [
        {
          id: 'legacy-evt-1',
          eventId: 'legacy-evt-1',
          recipientName: 'Elena Gomez',
          celebrationType: 'birthday',
          eventDate: '2026-03-22',
          year: 2026,
          giftName: 'Spring Meadow Vase',
          brand: 'FloristOne',
          timestamp: '2026-03-22T12:00:00.000Z',
          status: 'sent',
        },
      ];

      const readHistory = await storage.getCelebrationHistory();
      expect(readHistory).toHaveLength(1);
      expect(readHistory[0].status).toBe('ordered');

      // Reject non-HTTPS tracking URLs
      const badRes = await storage.updateGiftHistoryRecord('legacy-evt-1', {
        trackingUrl: 'http://insecure.example.com/track/1',
      });
      expect(badRes.ok).toBe(false);
      expect(badRes.error).toContain('https://');

      const jsRes = await storage.updateGiftHistoryRecord('legacy-evt-1', {
        trackingUrl: 'javascript:alert(1)',
      });
      expect(jsRes.ok).toBe(false);

      // Update status, trackingUrl, and thankYouNote in place with length caps (140/200)
      const okRes = await storage.updateGiftHistoryRecord('legacy-evt-1', {
        status: 'delivered',
        trackingUrl: 'https://carrier.example.com/track/' + 'a'.repeat(220),
        thankYouNote: 'Loved it! ' + 'b'.repeat(200),
        giftCode: 'T152-1A',
      });
      expect(okRes.ok).toBe(true);
      expect(okRes.record.status).toBe('delivered');
      expect(okRes.record.trackingUrl).toHaveLength(200);
      expect(okRes.record.thankYouNote).toHaveLength(140);
      expect(okRes.record.giftCode).toBe('T152-1A');

      // Verify chrome.storage.sync quota safety with 30 rich records (local keeps all 30, sync <= 25 and < 8192 bytes)
      for (let i = 0; i < 30; i++) {
        await storage.logGiftSent({
          eventId: `evt-bulk-${i}`,
          recipientName: `Friend ${i}`,
          eventDate: `2026-05-${String((i % 28) + 1).padStart(2, '0')}`,
          giftName: `Bouquet ${i}`,
          status: 'shipped',
          trackingUrl: 'https://carrier.example.com/track/' + 'x'.repeat(160),
          thankYouNote: 'Thank you note ' + 'y'.repeat(120),
          giftCode: 'T152-1A',
        });
      }

      const localAll = await storage.getCelebrationHistory();
      expect(localAll.length).toBeGreaterThanOrEqual(30);
      const syncedItems = syncStore[storage.GIFT_HISTORY_KEY];
      expect(Array.isArray(syncedItems)).toBe(true);
      expect(syncedItems.length).toBeLessThanOrEqual(25);
      expect(Buffer.byteLength(JSON.stringify(syncedItems), 'utf8')).toBeLessThan(8192);
    });

    it('suppressEventReminders clears overrides and restoreEventReminders re-applies configured overrides', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('oauth-token')
      );
      await storage.saveSettings({ reminders: [7, 3] });

      const patchBodies: any[] = [];
      (global as any).fetch = jest.fn(async (_url: string, opts?: any) => {
        if (opts && opts.method === 'PATCH') {
          patchBodies.push(JSON.parse(opts.body));
        }
        return makeResponse(200, { ok: true });
      });

      const supRes = await storage.suppressEventReminders({
        id: 'evt-rem-1',
        calendarId: 'primary',
        isAllDay: false,
      });
      expect(supRes.ok).toBe(true);
      expect(patchBodies[0]).toEqual({
        reminders: { useDefault: false, overrides: [] },
      });

      const resRes = await storage.restoreEventReminders({
        id: 'evt-rem-1',
        calendarId: 'primary',
        isAllDay: false,
      });
      expect(resRes.ok).toBe(true);
      expect(patchBodies[1]).toEqual({
        reminders: {
          useDefault: false,
          overrides: [
            { method: 'popup', minutes: (7 * 24 - 11) * 60 },
            { method: 'popup', minutes: (3 * 24 - 11) * 60 },
          ],
        },
      });
    });

    it('fetchCalendarEventsViaOAuth skips re-applying reminders for events marked as sent in the current year', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
      );
      const futureDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

      await storage.logGiftSent({
        eventId: 'evt-sent-1',
        recipientName: 'Sarah',
        eventDate: futureDate,
        giftName: 'Roses',
      });

      const patchesByEvent: Record<string, any> = {};
      (global as any).fetch = jest.fn(async (url: string, opts?: any) => {
        const method = (opts && opts.method) || 'GET';
        if (url.includes('/users/me/calendarList')) {
          return makeResponse(200, {
            items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
          });
        }
        if (method === 'GET') {
          return makeResponse(200, {
            items: [
              {
                id: 'evt-sent-1',
                summary: "Sarah's Birthday 🎂",
                description: '',
                start: { date: futureDate },
              },
              {
                id: 'evt-pending-2',
                summary: "Alex's Birthday 🎂",
                description: '',
                start: { date: futureDate },
              },
            ],
          });
        }
        if (method === 'PATCH') {
          const eventId = url.includes('evt-sent-1') ? 'evt-sent-1' : 'evt-pending-2';
          patchesByEvent[eventId] = JSON.parse(opts.body);
          return makeResponse(200, { ok: true });
        }
        return makeResponse(404, {});
      });

      const res = await storage.fetchCalendarEventsViaOAuth(30, false, { enrichEvents: true });
      expect(res.ok).toBe(true);

      const sentEvent = res.data.sync.events.find((e: any) => e.id === 'evt-sent-1');
      const pendingEvent = res.data.sync.events.find((e: any) => e.id === 'evt-pending-2');
      expect(sentEvent.giftSent).toBe(true);
      expect(pendingEvent.giftSent).toBe(false);

      // Sent event patch must NOT include reminders, while pending event MUST include reminders
      expect(patchesByEvent['evt-sent-1']).toBeDefined();
      expect(patchesByEvent['evt-sent-1'].reminders).toBeUndefined();
      expect(patchesByEvent['evt-pending-2'].reminders).toBeDefined();
      expect(patchesByEvent['evt-pending-2'].reminders.overrides.length).toBeGreaterThan(0);
    });
  });

  describe('Unified reminder preferences (remindersMuted, alertHour, reminderChannel, showBadge)', () => {
    it('migrates legacy { reminders: [7, 3] } settings with defaults for new keys', async () => {
      await new Promise<void>((resolve) =>
        mockChrome.storage.sync.set({ reminders: [7, 3] }, () => resolve())
      );

      const settings = await storage.getSettings();
      expect(settings.reminders).toEqual([7, 3]);
      expect(settings.remindersMuted).toBe(false);
      expect(settings.alertHour).toBe(11);
      expect(settings.reminderChannel).toBe('popup');
      expect(settings.showBadge).toBe(true);
    });

    it('computes all-day and timed reminder overrides from alertHour, channel, and Same Day (0), capping at 5 overrides', () => {
      const emailAllDay = storage.buildReminderOverridesForDays([7, 0], true, {
        alertHour: 9,
        reminderChannel: 'email',
      });
      expect(emailAllDay).toEqual([
        { method: 'email', minutes: (7 * 24 - 9) * 60 },
        { method: 'email', minutes: 0 },
      ]);

      const timedOverrides = storage.buildReminderOverridesForDays([1], false, {
        alertHour: 9,
        reminderChannel: 'popup',
        startDateTime: '2026-06-15T14:30:00',
      });
      expect(timedOverrides).toEqual([
        { method: 'popup', minutes: 1 * 1440 + (14 * 60 + 30) - 9 * 60 },
      ]);

      const bothCapped = storage.buildReminderOverridesForDays([14, 7, 3], true, {
        alertHour: 11,
        reminderChannel: 'both',
      });
      expect(bothCapped.length).toBeLessThanOrEqual(5);
      expect(bothCapped).toHaveLength(5);
      expect(bothCapped.some((o: any) => o.method === 'popup')).toBe(true);
      expect(bothCapped.some((o: any) => o.method === 'email')).toBe(true);
    });

    it('patches { useDefault: false, overrides: [] } when remindersMuted is true and never restores [7, 3]', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
      );
      await storage.saveSettings({
        reminders: [],
        remindersMuted: true,
        alertHour: 9,
        reminderChannel: 'email',
        showBadge: false,
      });

      const reloaded = await storage.getSettings();
      expect(reloaded.reminders).toEqual([]);
      expect(reloaded.remindersMuted).toBe(true);
      expect(reloaded.showBadge).toBe(false);

      const patchBodies: any[] = [];
      (global as any).fetch = jest.fn(async (_url: string, opts?: any) => {
        if (opts && opts.method === 'PATCH') {
          patchBodies.push(JSON.parse(opts.body));
          return makeResponse(200, { ok: true });
        }
        return makeResponse(200, {
          id: 'evt-muted-1',
          summary: "Alex's Birthday",
          description: '',
          start: { date: '2026-09-10' },
          reminders: {
            useDefault: false,
            overrides: [{ method: 'popup', minutes: (7 * 24 - 11) * 60 }],
          },
        });
      });

      const res = await storage.enrichCalendarEvent({
        id: 'evt-muted-1',
        calendarId: 'primary',
        title: "Alex's Birthday",
        recipientName: 'Alex',
        celebrationType: 'birthday',
        date: '2026-09-10',
        isAllDay: true,
      });

      expect(res.ok).toBe(true);
      expect(patchBodies).toHaveLength(1);
      expect(patchBodies[0].reminders).toEqual({ useDefault: false, overrides: [] });
    });

    it('patches email overrides at custom alertHour (9 AM) including Same Day (0)', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
      );
      await storage.saveSettings({
        reminders: [7, 0],
        remindersMuted: false,
        alertHour: 9,
        reminderChannel: 'email',
      });

      const patchBodies: any[] = [];
      (global as any).fetch = jest.fn(async (_url: string, opts?: any) => {
        if (opts && opts.method === 'PATCH') {
          patchBodies.push(JSON.parse(opts.body));
          return makeResponse(200, { ok: true });
        }
        return makeResponse(200, {
          id: 'evt-email-9am',
          summary: "Maya's Birthday",
          description: '',
          start: { date: '2026-09-12' },
          reminders: { useDefault: true },
        });
      });

      const res = await storage.enrichCalendarEvent({
        id: 'evt-email-9am',
        calendarId: 'primary',
        title: "Maya's Birthday",
        recipientName: 'Maya',
        celebrationType: 'birthday',
        date: '2026-09-12',
        isAllDay: true,
      });

      expect(res.ok).toBe(true);
      expect(patchBodies).toHaveLength(1);
      expect(patchBodies[0].reminders).toEqual({
        useDefault: false,
        overrides: [
          { method: 'email', minutes: (7 * 24 - 9) * 60 },
          { method: 'email', minutes: 0 },
        ],
      });
    });
  });

  it('refuses to wipe cached celebrations when syncAllCelebrations or fetchCalendarEventsViaOAuth is called with empty selectedCalendarIds', async () => {
    const existingCelebrations = [
      {
        id: 'evt-keep-1',
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        date: '2026-10-15',
        daysUntil: 5,
      },
    ];
    await storage.saveCachedCelebrations(existingCelebrations);
    await storage.saveSettings({ selectedCalendarIds: [] });

    mockChrome.identity.getAuthToken.mockImplementation(
      (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
    );
    const fetchSpy = jest.fn();
    (global as any).fetch = fetchSpy;

    const oauthRes = await storage.fetchCalendarEventsViaOAuth(90, false);
    expect(oauthRes.ok).toBe(false);
    expect(oauthRes.code).toBe('NO_CALENDARS_SELECTED');
    expect(fetchSpy).not.toHaveBeenCalled();

    const syncRes = await storage.syncAllCelebrations(90, { interactive: false });
    expect(syncRes.ok).toBe(false);
    expect(syncRes.code).toBe('NO_CALENDARS_SELECTED');

    // Cached celebrations must remain completely intact
    const cachedAfter = await storage.getCachedCelebrationsAsync();
    expect(cachedAfter).toEqual(existingCelebrations);
  });

  it('uses launchWebAuthFlow with prompt=select_account when selectAccount is true (bypassing profile getAuthToken)', async () => {
    const authUrls: string[] = [];
    mockChrome.identity.getAuthToken.mockImplementation(
      (_opts: any, cb: (token: string | null) => void) => cb('profile-bound-token')
    );
    mockChrome.identity.launchWebAuthFlow.mockImplementation(
      (details: { url: string; interactive: boolean }, cb: (url?: string) => void) => {
        authUrls.push(details.url);
        cb('https://test-ext.chromiumapp.org/#access_token=selected-acct-token&expires_in=3600');
      }
    );

    const res = await storage.getGoogleAuthToken(true, { selectAccount: true });
    expect(res.ok).toBe(true);
    expect(res.token).toBe('selected-acct-token');
    expect(res.source).toBe('webAuthFlow');
    expect(mockChrome.identity.getAuthToken).not.toHaveBeenCalled();
    expect(authUrls).toHaveLength(1);
    expect(authUrls[0]).toContain('prompt=select_account');
  });

  it('switches Google accounts via prompt=select_account, fetches primary calendar email, and syncs celebrations', async () => {
    const futureDate = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    let launchedUrl = '';
    mockChrome.identity.launchWebAuthFlow.mockImplementation(
      (details: { url: string; interactive: boolean }, cb: (url?: string) => void) => {
        launchedUrl = details.url;
        cb('https://test-ext.chromiumapp.org/#access_token=personal-acct-token&expires_in=3600');
      }
    );

    (global as any).fetch = jest.fn(async (url: string) => {
      if (url.includes('/calendars/primary?fields=id,summary')) {
        return makeResponse(200, {
          id: 'alex.personal@gmail.com',
          summary: 'alex.personal@gmail.com',
        });
      }
      if (url.includes('/users/me/calendarList')) {
        return makeResponse(200, {
          items: [
            {
              id: 'alex.personal@gmail.com',
              summary: 'Personal Calendar',
              primary: true,
              selected: true,
              accessRole: 'owner',
            },
          ],
        });
      }
      if (url.includes('/events?')) {
        return makeResponse(200, {
          items: [
            {
              id: 'evt-personal-1',
              summary: "Sarah's Birthday 🎂",
              start: { date: futureDate },
            },
          ],
        });
      }
      return makeResponse(404, {});
    });

    const switchRes = await storage.switchGoogleAccount({ days: 30 });
    expect(switchRes.ok).toBe(true);
    expect(launchedUrl).toContain('prompt=select_account');
    expect(switchRes.email).toBe('alex.personal@gmail.com');
    expect(await storage.getConnectedAccountEmailAsync()).toBe('alex.personal@gmail.com');
    expect(switchRes.syncResult.data.sync.events).toHaveLength(1);
    expect(switchRes.syncResult.data.sync.events[0].recipientName).toBe('Sarah');
  });

  it('disconnectGoogleAccount revokes tokens, clears cached auth tokens, and honors keep vs clear cache choice', async () => {
    const revokedTokens: string[] = [];
    mockChrome.identity.getAuthToken.mockImplementation(
      (_opts: any, cb: (token: string | null) => void) => cb('native-tok-1')
    );
    mockChrome.identity.launchWebAuthFlow.mockImplementation(
      (_details: any, cb: (url?: string) => void) => {
        cb('https://test-ext.chromiumapp.org/#access_token=session-tok-2&expires_in=3600');
      }
    );

    // Seed session token and cached celebrations
    await storage.getGoogleAuthToken(true, { selectAccount: true });
    await storage.saveSettings({ hasConnectedCalendar: true, reminders: [14, 7] });
    await storage.saveCachedCelebrations([
      { id: 'c1', recipientName: 'Sarah', celebrationType: 'birthday', date: '2026-10-15' },
    ]);

    (global as any).fetch = jest.fn(async (url: string, opts?: any) => {
      if (url.includes('oauth2.googleapis.com/revoke')) {
        revokedTokens.push(String((opts && opts.body) || ''));
        return makeResponse(200, {});
      }
      return makeResponse(200, {});
    });

    // 1. Disconnect while keeping cached celebrations
    const keepRes = await storage.disconnectGoogleAccount({ clearCache: false });
    expect(keepRes.ok).toBe(true);
    expect(keepRes.clearedCache).toBe(false);
    expect(revokedTokens.some((b) => b.includes('session-tok-2'))).toBe(true);
    expect(revokedTokens.some((b) => b.includes('native-tok-1'))).toBe(true);
    expect(mockChrome.identity.removeCachedAuthToken).toHaveBeenCalledWith(
      { token: 'native-tok-1' },
      expect.any(Function)
    );
    const settingsAfterKeep = await storage.getSettings();
    expect(settingsAfterKeep.hasConnectedCalendar).toBe(false);
    expect(settingsAfterKeep.reminders).toEqual([14, 7]);
    expect(await storage.getCachedCelebrationsAsync()).toHaveLength(1);

    // 2. Disconnect with clearCache: true removes cached celebrations
    const clearRes = await storage.disconnectGoogleAccount({ clearCache: true });
    expect(clearRes.ok).toBe(true);
    expect(clearRes.clearedCache).toBe(true);
    expect(await storage.getCachedCelebrationsAsync()).toHaveLength(0);
    expect(await storage.getConnectedAccountEmailAsync()).toBeNull();
  });

  it('persists ignored events and sent gift history in chrome.storage.local with chrome.storage.sync fallback and resets annual sent records next year', async () => {
    const localBag: Record<string, any> = {};
    const syncBag: Record<string, any> = {
      autogifter_ignored_events: [
        { id: 'evt-sync-only', title: 'Company Birthday', normalizedTitle: 'company birthday' },
      ],
      autogifter_gift_history: [
        {
          id: 'evt-annual-1',
          eventId: 'evt-annual-1',
          recipientName: 'Maya',
          eventDate: '2026-06-15',
          year: 2026,
          status: 'sent',
          timestamp: '2026-06-10T10:00:00.000Z',
        },
      ],
    };

    mockChrome.storage.local.get = jest.fn((keys: string[], cb: (res: any) => void) => {
      const out: Record<string, any> = {};
      keys.forEach((k) => {
        if (Object.prototype.hasOwnProperty.call(localBag, k)) out[k] = localBag[k];
      });
      cb(out);
    });
    mockChrome.storage.local.set = jest.fn((obj: Record<string, any>, cb?: () => void) => {
      Object.assign(localBag, obj);
      if (cb) cb();
    });
    mockChrome.storage.sync.get = jest.fn((keys: string[], cb: (res: any) => void) => {
      const out: Record<string, any> = {};
      keys.forEach((k) => {
        if (Object.prototype.hasOwnProperty.call(syncBag, k)) out[k] = syncBag[k];
      });
      cb(out);
    });
    mockChrome.storage.sync.set = jest.fn((obj: Record<string, any>, cb?: () => void) => {
      Object.assign(syncBag, obj);
      if (cb) cb();
    });

    // Falls back to chrome.storage.sync when chrome.storage.local has no entry
    const ignoredFromSync = await storage.getIgnoredEvents();
    expect(ignoredFromSync).toHaveLength(1);
    expect(ignoredFromSync[0].id).toBe('evt-sync-only');

    const historyFromSync = await storage.getCelebrationHistory();
    expect(historyFromSync).toHaveLength(1);
    expect(
      storage.getGiftSentRecord(
        { id: 'evt-annual-1', recipientName: 'Maya', date: '2026-06-15' },
        historyFromSync
      )
    ).toBeTruthy();
    // Recurring annual celebration resets in the following year (2027)
    expect(
      storage.getGiftSentRecord(
        { id: 'evt-annual-1', recipientName: 'Maya', date: '2027-06-15' },
        historyFromSync
      )
    ).toBeNull();

    // Persisting writes to both chrome.storage.local and chrome.storage.sync
    await storage.ignoreEvent({ id: 'evt-local-2', title: 'Work Milestone' });
    expect(localBag.autogifter_ignored_events.some((e: any) => e.id === 'evt-local-2')).toBe(true);
    expect(syncBag.autogifter_ignored_events.some((e: any) => e.id === 'evt-local-2')).toBe(true);
  });

  describe('Parallel calendar fetch pool & deduplicated 401 refresh', () => {
    it('benchmarks 5 calendars x 2 pages in parallel (~1/5 serial latency) and caps concurrency at 5 for >5 calendars', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('parallel-bench-token')
      );

      const futureDate = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000)
        .toISOString()
        .split('T')[0];
      const delayMs = 35;

      // Part 1: 5 calendars x 2 pages each (serial = 10 * 35ms = 350ms, parallel ~= 2 * 35ms = 70ms)
      const fiveCalendars = [
        { id: 'primary', primary: true, selected: true, accessRole: 'owner', summary: 'Primary' },
        {
          id: 'cal-2@group.calendar.google.com',
          selected: true,
          accessRole: 'owner',
          summary: 'Cal 2',
        },
        {
          id: 'cal-3@group.calendar.google.com',
          selected: true,
          accessRole: 'owner',
          summary: 'Cal 3',
        },
        {
          id: 'cal-4@group.calendar.google.com',
          selected: true,
          accessRole: 'owner',
          summary: 'Cal 4',
        },
        {
          id: 'cal-5@group.calendar.google.com',
          selected: true,
          accessRole: 'owner',
          summary: 'Cal 5',
        },
      ];

      let inFlight = 0;
      let maxInFlight = 0;

      (global as any).fetch = jest.fn(async (url: string) => {
        if (url.includes('/users/me/calendarList')) {
          return makeResponse(200, { items: fiveCalendars });
        }
        const match = url.match(/\/calendars\/([^/]+)\/events/);
        if (match) {
          const calId = decodeURIComponent(match[1]);
          const isPage2 = url.includes('pageToken=p2');
          inFlight += 1;
          if (inFlight > maxInFlight) maxInFlight = inFlight;
          await new Promise((r) => setTimeout(r, delayMs));
          inFlight -= 1;

          if (!isPage2) {
            return makeResponse(200, {
              nextPageToken: 'p2',
              items: [
                {
                  id: `${calId}-p1`,
                  summary: `Alice${calId.replace(/[^a-z0-9]/gi, '')} P1's Birthday`,
                  start: { date: futureDate },
                },
              ],
            });
          }
          return makeResponse(200, {
            items: [
              {
                id: `${calId}-p2`,
                summary: `Bob${calId.replace(/[^a-z0-9]/gi, '')} P2's Birthday`,
                start: { date: futureDate },
              },
            ],
          });
        }
        return makeResponse(404, {});
      });

      const startedAt = Date.now();
      const res5 = await storage.fetchCalendarEventsViaOAuth(30, false);
      const elapsedMs = Date.now() - startedAt;

      expect(res5.ok).toBe(true);
      expect(res5.data.sync.events).toHaveLength(10);
      expect(maxInFlight).toBe(5);
      // Serial execution would take >= 350ms (5 calendars * 2 pages * 35ms)
      expect(elapsedMs).toBeLessThan(240);

      // Part 2: 7 calendars must cap concurrent fetches at MAX_FETCH_CONCURRENCY = 5
      const sevenCalendars = [
        ...fiveCalendars,
        {
          id: 'cal-6@group.calendar.google.com',
          selected: true,
          accessRole: 'owner',
          summary: 'Cal 6',
        },
        {
          id: 'cal-7@group.calendar.google.com',
          selected: true,
          accessRole: 'owner',
          summary: 'Cal 7',
        },
      ];
      inFlight = 0;
      maxInFlight = 0;

      (global as any).fetch = jest.fn(async (url: string) => {
        if (url.includes('/users/me/calendarList')) {
          return makeResponse(200, { items: sevenCalendars });
        }
        const match = url.match(/\/calendars\/([^/]+)\/events/);
        if (match) {
          const calId = decodeURIComponent(match[1]);
          inFlight += 1;
          if (inFlight > maxInFlight) maxInFlight = inFlight;
          await new Promise((r) => setTimeout(r, 20));
          inFlight -= 1;
          return makeResponse(200, {
            items: [
              {
                id: `${calId}-evt`,
                summary: `Person${calId.replace(/[^a-z0-9]/gi, '')}'s Birthday`,
                start: { date: futureDate },
              },
            ],
          });
        }
        return makeResponse(404, {});
      });

      const res7 = await storage.fetchCalendarEventsViaOAuth(30, false);
      expect(res7.ok).toBe(true);
      expect(res7.data.sync.events).toHaveLength(7);
      expect(maxInFlight).toBe(5);
    });

    it('regression guard: fetches 3 or more calendars concurrently (fails if reverted to sequential execution)', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('concurrent-guard-token')
      );

      const futureDate = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const calendars = [
        { id: 'primary', primary: true, selected: true, accessRole: 'owner' },
        { id: 'team@group.calendar.google.com', selected: true, accessRole: 'writer' },
        { id: 'family@group.calendar.google.com', selected: true, accessRole: 'reader' },
      ];

      let inFlight = 0;
      let maxInFlight = 0;

      (global as any).fetch = jest.fn(async (url: string) => {
        if (url.includes('/users/me/calendarList')) {
          return makeResponse(200, { items: calendars });
        }
        const match = url.match(/\/calendars\/([^/]+)\/events/);
        if (match) {
          const calId = decodeURIComponent(match[1]);
          inFlight += 1;
          if (inFlight > maxInFlight) maxInFlight = inFlight;
          await new Promise((r) => setTimeout(r, 25));
          inFlight -= 1;
          return makeResponse(200, {
            items: [
              {
                id: `evt-${calId}`,
                summary: `User${calId.replace(/[^a-z0-9]/gi, '')}'s Birthday`,
                start: { date: futureDate },
              },
            ],
          });
        }
        return makeResponse(404, {});
      });

      const res = await storage.fetchCalendarEventsViaOAuth(30, false);
      expect(res.ok).toBe(true);
      expect(res.data.sync.events).toHaveLength(3);
      expect(maxInFlight).toBeGreaterThan(1);
      expect(maxInFlight).toBe(3);
    });

    it('deduplicates simultaneous HTTP 401 token refreshes across parallel workers so refresh runs once and all workers retry and succeed', async () => {
      let tokenCallCount = 0;
      let removalCompleted = false;

      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => {
          tokenCallCount += 1;
          if (tokenCallCount === 1) {
            cb('expired-parallel-token');
          } else {
            expect(removalCompleted).toBe(true);
            setTimeout(() => cb('fresh-parallel-token'), 15);
          }
        }
      );

      mockChrome.identity.removeCachedAuthToken.mockImplementation((opts: any, cb: () => void) => {
        expect(opts.token).toBe('expired-parallel-token');
        setTimeout(() => {
          removalCompleted = true;
          cb();
        }, 15);
      });

      const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const calendars = [
        { id: 'primary', primary: true, selected: true, accessRole: 'owner' },
        { id: 'cal-a@group.calendar.google.com', selected: true, accessRole: 'owner' },
        { id: 'cal-b@group.calendar.google.com', selected: true, accessRole: 'owner' },
        { id: 'cal-c@group.calendar.google.com', selected: true, accessRole: 'owner' },
        { id: 'cal-late@group.calendar.google.com', selected: true, accessRole: 'owner' },
      ];

      (global as any).fetch = jest.fn(async (url: string, opts: any) => {
        const authHeader = opts?.headers?.Authorization;
        if (url.includes('/users/me/calendarList')) {
          return makeResponse(200, { items: calendars });
        }
        const match = url.match(/\/calendars\/([^/]+)\/events/);
        if (match) {
          const calId = decodeURIComponent(match[1]);
          if (authHeader === 'Bearer expired-parallel-token') {
            // Delay cal-late's 401 so it arrives after the shared refreshPromise finishes,
            // exercising both in-flight refresh joining AND post-refresh token comparison.
            const delay = calId === 'cal-late@group.calendar.google.com' ? 60 : 5;
            await new Promise((r) => setTimeout(r, delay));
            return makeResponse(401, { error: { code: 401 } });
          }
          expect(authHeader).toBe('Bearer fresh-parallel-token');
          return makeResponse(200, {
            items: [
              {
                id: `evt-${calId}`,
                summary: `Friend${calId.replace(/[^a-z0-9]/gi, '')}'s Birthday`,
                start: { date: futureDate },
              },
            ],
          });
        }
        return makeResponse(404, {});
      });

      const res = await storage.fetchCalendarEventsViaOAuth(30, false);
      expect(res.ok).toBe(true);
      expect(mockChrome.identity.removeCachedAuthToken).toHaveBeenCalledTimes(1);
      expect(tokenCallCount).toBe(2);
      expect(res.data.sync.events).toHaveLength(5);
    });

    it('preserves deterministic calendarIds ordering and seenEventIds/semanticIndexMap deduplication when responses arrive out of order', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('order-token')
      );

      const futureDate = new Date(Date.now() + 9 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const calendars = [
        { id: 'primary', primary: true, selected: true, accessRole: 'owner', summary: 'Primary' },
        {
          id: 'secondary-owner@group.calendar.google.com',
          selected: true,
          accessRole: 'owner',
          summary: 'Secondary Owner',
        },
        {
          id: 'secondary-reader@group.calendar.google.com',
          selected: true,
          accessRole: 'reader',
          summary: 'Secondary Reader',
        },
      ];

      // Reverse response latencies: reader resolves first (5ms), secondary owner second (15ms), primary last (45ms)
      const delays: Record<string, number> = {
        primary: 45,
        'secondary-owner@group.calendar.google.com': 15,
        'secondary-reader@group.calendar.google.com': 5,
      };

      (global as any).fetch = jest.fn(async (url: string) => {
        if (url.includes('/users/me/calendarList')) {
          return makeResponse(200, { items: calendars });
        }
        const match = url.match(/\/calendars\/([^/]+)\/events/);
        if (match) {
          const calId = decodeURIComponent(match[1]);
          await new Promise((r) => setTimeout(r, delays[calId] ?? 5));

          if (calId === 'primary') {
            return makeResponse(200, {
              items: [
                {
                  id: 'shared-event-id',
                  summary: "Jordan's Birthday",
                  description: 'from-primary',
                  start: { date: futureDate },
                },
                {
                  id: 'semantic-primary-id',
                  summary: "Taylor's Birthday",
                  description: 'semantic-from-primary',
                  start: { date: futureDate },
                },
                {
                  id: 'unique-primary',
                  summary: "Alpha's Birthday",
                  start: { date: futureDate },
                },
              ],
            });
          }
          if (calId === 'secondary-owner@group.calendar.google.com') {
            return makeResponse(200, {
              items: [
                {
                  id: 'shared-event-id',
                  summary: "Jordan's Birthday",
                  description: 'from-secondary-owner',
                  start: { date: futureDate },
                },
                {
                  id: 'semantic-secondary-id',
                  summary: "Taylor's Birthday",
                  description: 'semantic-from-secondary',
                  start: { date: futureDate },
                },
                {
                  id: 'unique-secondary',
                  summary: "Beta's Birthday",
                  start: { date: futureDate },
                },
              ],
            });
          }
          return makeResponse(200, {
            items: [
              {
                id: 'unique-reader',
                summary: "Gamma's Birthday",
                start: { date: futureDate },
              },
            ],
          });
        }
        return makeResponse(404, {});
      });

      const res = await storage.fetchCalendarEventsViaOAuth(30, false);
      expect(res.ok).toBe(true);
      const events = res.data.sync.events;

      // Exact calendarIds order preserved (all have identical daysUntil)
      expect(events.map((e: any) => e.id)).toEqual([
        'shared-event-id',
        'semantic-primary-id',
        'unique-primary',
        'unique-secondary',
        'unique-reader',
      ]);

      // seenEventIds winner must be primary even though secondary resolved 30ms earlier
      const jordan = events.find((e: any) => e.id === 'shared-event-id');
      expect(jordan.calendarId).toBe('primary');
      expect(jordan.description).toBe('from-primary');

      // semanticIndexMap winner must be primary even though secondary resolved 30ms earlier
      const taylor = events.find((e: any) => e.recipientName === 'Taylor');
      expect(taylor.id).toBe('semantic-primary-id');
      expect(taylor.calendarId).toBe('primary');
      expect(taylor.description).toBe('semantic-from-primary');
    });

    it('aborts on primary failure and completes partial sync while preserving failed secondary calendar cache', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('error-semantics-token')
      );

      const futureDate = new Date(Date.now() + 6 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const secondaryFutureDate = new Date(Date.now() + 9 * 24 * 60 * 60 * 1000)
        .toISOString()
        .split('T')[0];
      const calendars = [
        { id: 'primary', summary: 'Primary', primary: true, selected: true, accessRole: 'owner' },
        {
          id: 'secondary@group.calendar.google.com',
          summary: 'Family Calendar',
          selected: true,
          accessRole: 'reader',
        },
      ];
      const existingCached = [
        {
          id: 'cached-primary-1',
          calendarId: 'primary',
          recipientName: 'Existing Primary Friend',
          celebrationType: 'birthday',
          rawTitle: "Existing Primary Friend's Birthday",
          date: futureDate,
          daysUntil: 6,
        },
        {
          id: 'cached-secondary-1',
          calendarId: 'secondary@group.calendar.google.com',
          calendarName: 'Family Calendar',
          recipientName: 'Aunt Clara',
          celebrationType: 'birthday',
          rawTitle: "Aunt Clara's Birthday",
          date: secondaryFutureDate,
          daysUntil: 9,
        },
      ];
      await storage.saveCachedCelebrations(existingCached);

      // Case 1: primary fails (HTTP 403, non-retryable) and secondary returns zero items -> abort & preserve cache
      (global as any).fetch = jest.fn(async (url: string) => {
        if (url.includes('/users/me/calendarList')) {
          return makeResponse(200, { items: calendars });
        }
        if (url.includes('/calendars/primary/events')) {
          return makeResponse(403, { error: { code: 403 } });
        }
        if (url.includes('/calendars/secondary%40group.calendar.google.com/events')) {
          return makeResponse(200, { items: [] });
        }
        return makeResponse(404, {});
      });

      const primaryFailRes = await storage.fetchCalendarEventsViaOAuth(30, false);
      expect(primaryFailRes.ok).toBe(false);
      expect(primaryFailRes.error).toContain('Google Calendar API error (HTTP 403)');
      expect(await storage.getCachedCelebrationsAsync()).toEqual(existingCached);

      // Case 2: secondary fails (HTTP 403) while primary succeeds -> partial sync succeeds,
      // saves fresh healthy events + preserves cached celebrations from failed secondary calendar
      (global as any).fetch = jest.fn(async (url: string) => {
        if (url.includes('/users/me/calendarList')) {
          return makeResponse(200, { items: calendars });
        }
        if (url.includes('/calendars/primary/events')) {
          return makeResponse(200, {
            items: [
              {
                id: 'evt-primary-ok',
                summary: "Elena's Birthday",
                start: { date: futureDate },
              },
            ],
          });
        }
        if (url.includes('/calendars/secondary%40group.calendar.google.com/events')) {
          return makeResponse(403, { error: { code: 403 } });
        }
        return makeResponse(404, {});
      });

      const partialRes = await storage.fetchCalendarEventsViaOAuth(30, false);
      expect(partialRes.ok).toBe(true);
      expect(partialRes.partialFailure).toBe(true);
      expect(partialRes.calendarsSucceeded).toBe(1);
      expect(partialRes.failedCalendars).toEqual([
        {
          calendarId: 'secondary@group.calendar.google.com',
          calendarName: 'Family Calendar',
          status: 403,
          error: 'Google Calendar API error (HTTP 403)',
        },
      ]);
      expect(partialRes.data.sync.partialFailure).toBe(true);
      expect(partialRes.data.sync.calendarsSucceeded).toBe(1);
      expect(partialRes.data.sync.failedCalendars).toEqual(partialRes.failedCalendars);

      const savedAfterPartial = await storage.getCachedCelebrationsAsync();
      expect(savedAfterPartial.map((e: any) => e.id)).toEqual([
        'evt-primary-ok',
        'cached-secondary-1',
      ]);
      expect(savedAfterPartial.find((e: any) => e.id === 'cached-primary-1')).toBeUndefined();
    });

    it('completes partial sync on secondary network error and filters preserved cache by ignore, overdue lookback, and dedup', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('partial-network-token')
      );

      const futureDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const keepSecondaryDate = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000)
        .toISOString()
        .split('T')[0];
      const expiredDate = new Date(Date.now() - 12 * 24 * 60 * 60 * 1000)
        .toISOString()
        .split('T')[0];
      const calendars = [
        { id: 'primary', summary: 'Primary', primary: true, selected: true, accessRole: 'owner' },
        {
          id: 'shared-team@group.calendar.google.com',
          summary: 'Team Birthdays',
          selected: true,
          accessRole: 'reader',
        },
      ];

      await storage.ignoreEvent({ id: 'sec-ignored', title: "Ignored Person's Birthday" });
      await storage.saveCachedCelebrations([
        {
          id: 'sec-keep',
          calendarId: 'shared-team@group.calendar.google.com',
          recipientName: 'Marcus',
          celebrationType: 'birthday',
          rawTitle: "Marcus's Birthday",
          date: keepSecondaryDate,
          daysUntil: 8,
        },
        {
          id: 'sec-ignored',
          calendarId: 'shared-team@group.calendar.google.com',
          recipientName: 'Ignored Person',
          celebrationType: 'birthday',
          rawTitle: "Ignored Person's Birthday",
          date: keepSecondaryDate,
          daysUntil: 8,
        },
        {
          id: 'sec-expired',
          calendarId: 'shared-team@group.calendar.google.com',
          recipientName: 'Old Event',
          celebrationType: 'birthday',
          rawTitle: "Old Event's Birthday",
          date: expiredDate,
          daysUntil: -12,
        },
        {
          id: 'evt-shared-dup-id',
          calendarId: 'shared-team@group.calendar.google.com',
          recipientName: 'Duplicate By Id',
          celebrationType: 'birthday',
          rawTitle: "Duplicate By Id's Birthday",
          date: futureDate,
          daysUntil: 5,
        },
        {
          id: 'sec-semantic-dup',
          calendarId: 'shared-team@group.calendar.google.com',
          recipientName: 'Elena',
          celebrationType: 'birthday',
          rawTitle: "Elena's Birthday",
          date: futureDate,
          daysUntil: 5,
        },
      ]);

      (global as any).fetch = jest.fn(async (url: string) => {
        if (url.includes('/users/me/calendarList')) {
          return makeResponse(200, { items: calendars });
        }
        if (url.includes('/calendars/primary/events')) {
          return makeResponse(200, {
            items: [
              {
                id: 'evt-shared-dup-id',
                summary: "Elena's Birthday",
                start: { date: futureDate },
              },
            ],
          });
        }
        if (url.includes('/calendars/shared-team%40group.calendar.google.com/events')) {
          throw new Error('Failed to fetch secondary calendar');
        }
        return makeResponse(404, {});
      });

      const res = await storage.fetchCalendarEventsViaOAuth(30, false);
      expect(res.ok).toBe(true);
      expect(res.partialFailure).toBe(true);
      expect(res.calendarsSucceeded).toBe(1);
      expect(res.failedCalendars).toEqual([
        {
          calendarId: 'shared-team@group.calendar.google.com',
          calendarName: 'Team Birthdays',
          status: 0,
          error: 'Failed to fetch secondary calendar',
        },
      ]);

      const saved = await storage.getCachedCelebrationsAsync();
      expect(saved.map((e: any) => e.id)).toEqual(['evt-shared-dup-id', 'sec-keep']);
    });

    it('logs safe primary/secondary calendar scope instead of raw targetCalId to console.warn on fetch error', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('warn-scope-token')
      );

      const primaryEmail = 'owner.private@gmail.com';
      const secondaryEmail = 'family.private@group.calendar.google.com';
      const calendars = [
        {
          id: primaryEmail,
          summary: 'Personal',
          primary: true,
          selected: true,
          accessRole: 'owner',
        },
        {
          id: secondaryEmail,
          summary: 'Family',
          selected: true,
          accessRole: 'reader',
        },
      ];

      (global as any).fetch = jest.fn(async (url: string) => {
        if (url.includes('/users/me/calendarList')) {
          return makeResponse(200, { items: calendars });
        }
        if (url.includes(encodeURIComponent(primaryEmail))) {
          throw new Error('Primary network timeout');
        }
        if (url.includes(encodeURIComponent(secondaryEmail))) {
          throw new Error('Secondary network timeout');
        }
        return makeResponse(404, {});
      });

      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        await storage.fetchCalendarEventsViaOAuth(30, false, {
          selectedCalendarIds: [primaryEmail, secondaryEmail],
        });

        const fetchWarnMessages = warnSpy.mock.calls
          .map((args) => String(args[0] || ''))
          .filter((msg) => msg.includes('[Yearly] Fetch events error for'));

        expect(fetchWarnMessages).toContain('[Yearly] Fetch events error for primary calendar:');
        expect(fetchWarnMessages).toContain('[Yearly] Fetch events error for secondary calendar:');
        for (const args of warnSpy.mock.calls) {
          const joined = args.map((a) => String(a)).join(' ');
          expect(joined).not.toContain(primaryEmail);
          expect(joined).not.toContain(secondaryEmail);
        }
      } finally {
        warnSpy.mockRestore();
      }
    });

    it('aborts and preserves cache when any calendar returns HTTP 401 or all selected calendars fail', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('auth-abort-token')
      );

      const futureDate = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const existingCached = [
        {
          id: 'cached-protected',
          calendarId: 'primary',
          recipientName: 'Protected Friend',
          celebrationType: 'birthday',
          date: futureDate,
          daysUntil: 4,
        },
      ];
      await storage.saveCachedCelebrations(existingCached);

      // Case 1: secondary calendar returns HTTP 401 (after retry) while primary succeeds -> abort
      const calendars = [
        { id: 'primary', summary: 'Primary', primary: true, selected: true, accessRole: 'owner' },
        {
          id: 'secondary@group.calendar.google.com',
          summary: 'Shared',
          selected: true,
          accessRole: 'reader',
        },
      ];
      (global as any).fetch = jest.fn(async (url: string) => {
        if (url.includes('/users/me/calendarList')) {
          return makeResponse(200, { items: calendars });
        }
        if (url.includes('/calendars/primary/events')) {
          return makeResponse(200, {
            items: [{ id: 'fresh-1', summary: "Fresh's Birthday", start: { date: futureDate } }],
          });
        }
        if (url.includes('/calendars/secondary%40group.calendar.google.com/events')) {
          return makeResponse(401, { error: { code: 401 } });
        }
        return makeResponse(404, {});
      });

      const authAbortRes = await storage.fetchCalendarEventsViaOAuth(30, false);
      expect(authAbortRes.ok).toBe(false);
      expect(authAbortRes.error).toContain('Google Calendar API error (HTTP 401)');
      expect(await storage.getCachedCelebrationsAsync()).toEqual(existingCached);

      // Case 2: two selected secondary calendars both fail (zero succeeded) -> abort
      const twoSecondaries = [
        { id: 'primary', summary: 'Primary', primary: true, selected: true, accessRole: 'owner' },
        {
          id: 'sec-a@group.calendar.google.com',
          summary: 'Sec A',
          selected: true,
          accessRole: 'reader',
        },
        {
          id: 'sec-b@group.calendar.google.com',
          summary: 'Sec B',
          selected: true,
          accessRole: 'reader',
        },
      ];
      (global as any).fetch = jest.fn(async (url: string) => {
        if (url.includes('/users/me/calendarList')) {
          return makeResponse(200, { items: twoSecondaries });
        }
        return makeResponse(403, { error: { code: 403 } });
      });

      const allFailRes = await storage.fetchCalendarEventsViaOAuth(30, false, {
        selectedCalendarIds: ['sec-a@group.calendar.google.com', 'sec-b@group.calendar.google.com'],
      });
      expect(allFailRes.ok).toBe(false);
      expect(allFailRes.error).toContain('Google Calendar API error (HTTP 403)');
      expect(await storage.getCachedCelebrationsAsync()).toEqual(existingCached);
    });
  });

  describe('Calendar list field projection and slim celebration cache writes', () => {
    const EXPECTED_CALENDAR_LIST_FIELDS =
      'nextPageToken,items(id,summary,summaryOverride,primary,accessRole,selected,deleted,hidden)';

    it('includes encoded CALENDAR_LIST_FIELDS projection on calendarList requests and preserves HTTP 403 primary fallback', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
      );

      const requestedUrls: string[] = [];
      (global as any).fetch = jest.fn(async (url: string) => {
        requestedUrls.push(url);
        if (url.includes('/users/me/calendarList') && !url.includes('pageToken=page2')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              items: [
                {
                  id: 'alice@example.com',
                  summary: 'Alice',
                  primary: true,
                  accessRole: 'owner',
                  selected: true,
                },
              ],
              nextPageToken: 'page2',
            }),
          };
        }
        if (url.includes('/users/me/calendarList') && url.includes('pageToken=page2')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              items: [
                {
                  id: 'family@group.calendar.google.com',
                  summary: 'Family',
                  summaryOverride: 'Family Birthdays',
                  accessRole: 'reader',
                  selected: true,
                },
              ],
            }),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      });

      const listRes = await storage.fetchCalendarList(false);
      expect(listRes.ok).toBe(true);
      expect(listRes.calendars).toHaveLength(2);
      expect(listRes.calendars[1].summary).toBe('Family Birthdays');

      const encodedFields = encodeURIComponent(EXPECTED_CALENDAR_LIST_FIELDS);
      expect(requestedUrls).toHaveLength(2);
      for (const reqUrl of requestedUrls) {
        expect(reqUrl).toContain('/users/me/calendarList');
        expect(reqUrl).toContain(`fields=${encodedFields}`);
      }

      // Preserve HTTP 403 fallback to primary calendar
      (global as any).fetch = jest.fn(async (url: string) => {
        expect(url).toContain(`fields=${encodedFields}`);
        return { ok: false, status: 403, json: async () => ({}) };
      });

      const fallbackRes = await storage.fetchCalendarList(false);
      expect(fallbackRes.ok).toBe(false);
      expect(fallbackRes.calendars).toHaveLength(1);
      expect(fallbackRes.calendars[0].id).toBe('primary');
    });

    it('reads only CACHE_UPDATED_AT_KEY on normal saveCachedCelebrations writes and reads full cache only on stale-write conflict', async () => {
      const localBag: Record<string, any> = {};
      const getCalls: string[][] = [];

      mockChrome.storage.local.get = jest.fn((keys: string[], cb: (res: any) => void) => {
        getCalls.push(Array.isArray(keys) ? [...keys] : [String(keys)]);
        const out: Record<string, any> = {};
        (Array.isArray(keys) ? keys : [keys]).forEach((k) => {
          if (Object.prototype.hasOwnProperty.call(localBag, k)) out[k] = localBag[k];
        });
        cb(out);
      });
      mockChrome.storage.local.set = jest.fn((obj: Record<string, any>, cb?: () => void) => {
        Object.assign(localBag, obj);
        if (cb) cb();
      });

      const freshEvents = [
        { id: 'fresh-1', recipientName: 'Clara', celebrationType: 'birthday', daysUntil: 2 },
      ];
      const staleEvents = [
        { id: 'stale-1', recipientName: 'Old', celebrationType: 'birthday', daysUntil: 9 },
      ];
      const newerTs = Date.now() + 1000;
      const olderTs = newerTs - 500;

      // Normal write path: only reads autogifter_cache_updated_at
      const written = await storage.saveCachedCelebrations(freshEvents, newerTs);
      expect(written).toBe(true);
      expect(getCalls).toEqual([['autogifter_cache_updated_at']]);
      expect(storage.getCachedCelebrations()).toEqual(freshEvents);
      expect(localBag.autogifter_cached_celebrations).toEqual(freshEvents);
      expect(localBag.autogifter_cache_updated_at).toBe(newerTs);

      // Fresh module instance with empty memory but newer timestamp in chrome.storage.local
      jest.resetModules();
      const freshStorage = require('../../extension/storage.js');
      getCalls.length = 0;

      const staleWritten = await freshStorage.saveCachedCelebrations(staleEvents, olderTs);
      expect(staleWritten).toBe(false);
      // First read checks timestamp only; second read fetches array to refresh memory on conflict
      expect(getCalls).toEqual([
        ['autogifter_cache_updated_at'],
        ['autogifter_cached_celebrations'],
      ]);
      expect(freshStorage.getCachedCelebrations()).toEqual(freshEvents);
      expect(localBag.autogifter_cached_celebrations).toEqual(freshEvents);
    });

    it('defers localStorage writes when chrome.storage.local is available, cancels pending writes on clearSettings, and writes synchronously without chrome.storage.local', async () => {
      const store: Record<string, string> = {};
      const setItemSpy = jest.fn((key: string, val: string) => {
        store[key] = String(val);
      });
      const originalLocalStorage = (global as any).localStorage;
      (global as any).localStorage = {
        getItem: (key: string) =>
          Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null,
        setItem: setItemSpy,
        removeItem: (key: string) => {
          delete store[key];
        },
      };

      try {
        const eventsA = [{ id: 'def-1', recipientName: 'Nora', celebrationType: 'birthday' }];
        const tsA = Date.now() + 2000;

        // 1. Deferred write when chrome.storage.local is available, cancelled by clearSettings()
        const okA = await storage.saveCachedCelebrations(eventsA, tsA);
        expect(okA).toBe(true);
        expect(storage.getCachedCelebrations()).toEqual(eventsA);
        expect(setItemSpy).not.toHaveBeenCalled();

        await storage.clearSettings();
        await new Promise((r) => setTimeout(r, 25));
        expect(store['autogifter_cached_celebrations']).toBeUndefined();
        expect(setItemSpy).not.toHaveBeenCalled();

        // 2. Deferred write flushes to localStorage once timer fires when not cleared
        const eventsB = [{ id: 'def-2', recipientName: 'Eli', celebrationType: 'anniversary' }];
        const tsB = tsA + 500;
        const okB = await storage.saveCachedCelebrations(eventsB, tsB);
        expect(okB).toBe(true);
        expect(setItemSpy).not.toHaveBeenCalled();

        await new Promise((r) => setTimeout(r, 25));
        expect(JSON.parse(store['autogifter_cached_celebrations'])).toEqual(eventsB);
        expect(store['autogifter_cache_updated_at']).toBe(String(tsB));

        // 3. Synchronous write when chrome.storage.local is unavailable
        const origChrome = (global as any).chrome;
        (global as any).chrome = undefined;
        try {
          setItemSpy.mockClear();
          const eventsC = [{ id: 'sync-1', recipientName: 'Sam', celebrationType: 'birthday' }];
          const tsC = tsB + 500;
          const okC = await storage.saveCachedCelebrations(eventsC, tsC);
          expect(okC).toBe(true);
          expect(setItemSpy).toHaveBeenCalledWith(
            'autogifter_cached_celebrations',
            JSON.stringify(eventsC)
          );
          expect(store['autogifter_cache_updated_at']).toBe(String(tsC));
        } finally {
          (global as any).chrome = origChrome;
        }
      } finally {
        if (originalLocalStorage === undefined) {
          delete (global as any).localStorage;
        } else {
          (global as any).localStorage = originalLocalStorage;
        }
      }
    });

    it('strips Yearly HTML blocks from cached descriptions while preserving user notes, hasYearlyLinks, and enrichCalendarEvent return value', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
      );

      const futureDate = new Date(Date.now() + 5 * 86400000).toISOString().split('T')[0];
      const alreadyEnrichedDesc = core.buildEnrichedEventDescription({
        recipientName: 'Maya',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
        existingNotes: 'Loves tulips',
        surface: 'ext_cal_desc',
        deliveryDate: futureDate,
      });

      const patchBodies: any[] = [];
      (global as any).fetch = jest.fn(async (url: string, init?: any) => {
        if (url.includes('/users/me/calendarList')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
            }),
          };
        }
        if (url.includes('/calendars/primary/events') && (!init || !init.method)) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              items: [
                {
                  id: 'evt-enriched',
                  summary: "Maya's Birthday",
                  description: alreadyEnrichedDesc,
                  start: { date: futureDate },
                  reminders: { useDefault: false, overrides: [] },
                },
                {
                  id: 'evt-fresh',
                  summary: "Leo's Birthday",
                  description: 'Bring chocolate cake',
                  start: { date: futureDate },
                  reminders: { useDefault: true },
                },
              ],
            }),
          };
        }
        if (init && init.method === 'PATCH') {
          patchBodies.push(JSON.parse(init.body));
          return { ok: true, status: 200, json: async () => ({ ok: true }) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      });

      const syncRes = await storage.fetchCalendarEventsViaOAuth(30, false, { enrichEvents: true });
      expect(syncRes.ok).toBe(true);
      const syncedEvents = syncRes.data.sync.events;
      expect(syncedEvents).toHaveLength(2);

      const maya = syncedEvents.find((e: any) => e.id === 'evt-enriched');
      const leo = syncedEvents.find((e: any) => e.id === 'evt-fresh');
      expect(maya.hasYearlyLinks).toBe(true);
      expect(maya.description).toBe('Loves tulips');
      expect(maya.description).not.toContain('autogifter:start');

      expect(leo.hasYearlyLinks).toBe(true);
      expect(leo.description).toBe('Bring chocolate cake');
      expect(leo.description).not.toContain('autogifter:start');

      // PATCH payload to Google Calendar still contains the full Yearly HTML block
      expect(
        patchBodies.some((b) => String(b.description || '').includes('autogifter:start'))
      ).toBe(true);

      // Single-event enrichCalendarEvent returns raw enriched description but caches cleaned note
      const enrichRes = await storage.enrichCalendarEvent(
        {
          id: 'evt-fresh',
          calendarId: 'primary',
          recipientName: 'Leo',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          description: 'Loves lilies',
          isAllDay: true,
        },
        { interactive: false }
      );
      expect(enrichRes.ok).toBe(true);
      expect(enrichRes.description).toContain('autogifter:start');
      expect(enrichRes.description).toContain('Loves lilies');

      const cachedAfterEnrich = storage.getCachedCelebrations();
      const cachedLeo = cachedAfterEnrich.find((e: any) => e.id === 'evt-fresh');
      expect(cachedLeo.hasYearlyLinks).toBe(true);
      expect(cachedLeo.description).toBe('Loves lilies');
      expect(cachedLeo.description).not.toContain('autogifter:start');
    });

    it('reduces serialized celebration cache payload size for enriched celebrations', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
      );

      const futureDate = new Date(Date.now() + 6 * 86400000).toISOString().split('T')[0];
      const count = 10;
      const calendarItems = Array.from({ length: count }, (_, idx) => {
        const name = `Guest${idx}`;
        const rawEnriched = core.buildEnrichedEventDescription({
          recipientName: name,
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          existingNotes: `Favorite cake #${idx}`,
          surface: 'ext_cal_desc',
          deliveryDate: futureDate,
        });
        return {
          id: `evt-slim-${idx}`,
          summary: `${name}'s Birthday`,
          description: rawEnriched,
          start: { date: futureDate },
          reminders: { useDefault: true },
        };
      });

      (global as any).fetch = jest.fn(async (url: string) => {
        if (url.includes('/users/me/calendarList')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
            }),
          };
        }
        if (url.includes('/calendars/primary/events')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ items: calendarItems }),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      });

      const syncRes = await storage.fetchCalendarEventsViaOAuth(30, false, { enrichEvents: false });
      expect(syncRes.ok).toBe(true);
      const syncedEvents = syncRes.data.sync.events;
      expect(syncedEvents).toHaveLength(count);

      // Compare serialized byte size before (with raw Yearly HTML descriptions) vs after (slim cache)
      const beforeEntries = syncedEvents.map((ev: any, idx: number) => ({
        ...ev,
        description: calendarItems[idx].description,
      }));
      const beforeBytes = Buffer.byteLength(JSON.stringify(beforeEntries), 'utf8');
      const afterSerialized = JSON.stringify(syncedEvents);
      const afterBytes = Buffer.byteLength(afterSerialized, 'utf8');
      const savedPerEvent = (beforeBytes - afterBytes) / count;

      expect(afterSerialized).not.toContain('autogifter:start');
      expect(afterBytes).toBeLessThan(beforeBytes);
      expect(savedPerEvent).toBeGreaterThanOrEqual(1500);
    });
  });

  describe('saveSettings celebration cache retention & background sync metadata', () => {
    it('keeps cachedCelebrationsData warm on hasConnectedCalendar updates and invalidates only when fetch settings change', async () => {
      setupMockEnvironment();
      jest.resetModules();
      const testCore = require('../../extension/core/CoreEngine.js');
      (global as any).AutoGifterCore = testCore;
      const testStorage = require('../../extension/storage.js');
      (global as any).AutoGifterStorage = testStorage;

      const cached = [
        {
          id: 'warm-evt-1',
          recipientName: 'Warm Cache Friend',
          celebrationType: 'birthday',
          date: '2026-11-20',
          daysUntil: 10,
        },
      ];
      testStorage.saveCachedCelebrations(cached);
      // Remove localStorage fallback so getCachedCelebrations() proves in-memory cache stays warm
      (global as any).localStorage.removeItem('autogifter_cached_celebrations');
      expect(testStorage.getCachedCelebrations()).toEqual(cached);

      // Non-fetch settings must NOT wipe in-memory cachedCelebrationsData
      await testStorage.saveSettings({ hasConnectedCalendar: true });
      expect(testStorage.getCachedCelebrations()).toEqual(cached);

      await testStorage.saveSettings({ showBadge: false, defaultTone: 'funny' });
      expect(testStorage.getCachedCelebrations()).toEqual(cached);

      // Changing syncWindowDays affects fetched celebrations -> invalidates in-memory cache
      await testStorage.saveSettings({ syncWindowDays: 90 });
      expect(testStorage.getCachedCelebrations()).toBeNull();

      // Re-warm cache and verify selectedCalendarIds change invalidates it
      testStorage.saveCachedCelebrations(cached);
      (global as any).localStorage.removeItem('autogifter_cached_celebrations');
      expect(testStorage.getCachedCelebrations()).toEqual(cached);

      await testStorage.saveSettings({
        selectedCalendarIds: ['primary', 'family@calendar.google.com'],
      });
      expect(testStorage.getCachedCelebrations()).toBeNull();
    });

    it('tags syncAllCelebrations responses with handledByBackground when the background worker handles sync', async () => {
      const testEnv = setupMockEnvironment();
      jest.resetModules();
      const testCore = require('../../extension/core/CoreEngine.js');
      (global as any).AutoGifterCore = testCore;
      const testStorage = require('../../extension/storage.js');
      (global as any).AutoGifterStorage = testStorage;

      testEnv.chrome.runtime.sendMessage = jest.fn((_msg: any, cb?: (res: any) => void) => {
        if (cb) {
          cb({
            ok: true,
            data: {
              sync: {
                events: [{ id: 'bg-evt-1', recipientName: 'Background Friend' }],
                scanned: 1,
                enriched: 1,
              },
            },
          });
        }
      });

      const res = await testStorage.syncAllCelebrations(30, { interactive: false });
      expect(res.ok).toBe(true);
      expect(res.handledByBackground).toBe(true);
    });
  });

  it('batches 100 already-enriched celebrations into a single enriching progress callback', async () => {
    mockChrome.identity.getAuthToken.mockImplementation(
      (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
    );
    const now = new Date();
    const inFiveDays = storage.formatLocalDateString(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() + 5)
    );
    const alreadyEnrichedItems = Array.from({ length: 100 }, (_, idx) => ({
      id: `evt-enriched-${idx + 1}`,
      summary: `Person${idx + 1}'s Birthday`,
      description: '<!-- autogifter:start -->\nYearly gift links\n<!-- autogifter:end -->',
      start: { date: inFiveDays },
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'popup', minutes: 9420 },
          { method: 'popup', minutes: 3660 },
        ],
      },
    }));

    const patchMock = jest.fn();
    (global as any).fetch = jest.fn(async (url: string, opts?: any) => {
      if (url.includes('/users/me/calendarList')) {
        return makeResponse(200, {
          items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
        });
      }
      if (url.includes('/calendars/primary/events?') && (!opts?.method || opts.method === 'GET')) {
        return makeResponse(200, { items: alreadyEnrichedItems });
      }
      if (opts?.method === 'PATCH') {
        patchMock(url);
        return makeResponse(200, { ok: true });
      }
      return makeResponse(404, {});
    });

    const progressUpdates: any[] = [];
    const res = await storage.fetchCalendarEventsViaOAuth(30, true, {
      enrichEvents: true,
      onProgress: (p: any) => progressUpdates.push(p),
    });

    expect(res.ok).toBe(true);
    expect(patchMock).not.toHaveBeenCalled();
    expect(res.data.sync.alreadyEnrichedCount).toBe(100);
    expect(res.data.sync.patched).toBe(0);

    const stages = progressUpdates.map((p) => p.stage);
    expect(stages).toEqual(['auth', 'fetching', 'enriching', 'complete']);

    const enrichingSteps = progressUpdates.filter((p) => p.stage === 'enriching');
    expect(enrichingSteps).toHaveLength(1);
    expect(enrichingSteps[0]).toEqual({
      stage: 'enriching',
      label: 'Enriching 100 of 100 celebrations',
      indeterminate: false,
      current: 100,
      total: 100,
      percent: 100,
    });
  });

  it('throttles enriching progress updates during a 50-item PATCH pool while always emitting leading and trailing updates', async () => {
    mockChrome.identity.getAuthToken.mockImplementation(
      (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
    );
    const now = new Date();
    const inFiveDays = storage.formatLocalDateString(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() + 5)
    );
    const unenrichedItems = Array.from({ length: 50 }, (_, idx) => ({
      id: `evt-patch-${idx + 1}`,
      summary: `Friend${idx + 1}'s Birthday`,
      start: { date: inFiveDays },
    }));

    let fakeNow = 1_700_000_000_000;
    const dateNowSpy = jest.spyOn(Date, 'now').mockImplementation(() => fakeNow);

    try {
      (global as any).fetch = jest.fn(async (url: string, opts?: any) => {
        if (url.includes('/users/me/calendarList')) {
          return makeResponse(200, {
            items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
          });
        }
        if (
          url.includes('/calendars/primary/events?') &&
          (!opts?.method || opts.method === 'GET')
        ) {
          return makeResponse(200, { items: unenrichedItems });
        }
        if (opts?.method === 'PATCH') {
          // Advance simulated clock by 20ms per PATCH (1000ms total across 50 items)
          fakeNow += 20;
          return makeResponse(200, { ok: true });
        }
        return makeResponse(404, {});
      });

      const progressUpdates: any[] = [];
      const res = await storage.fetchCalendarEventsViaOAuth(30, true, {
        enrichEvents: true,
        onProgress: (p: any) => progressUpdates.push(p),
      });

      expect(res.ok).toBe(true);
      expect(res.data.sync.patched).toBe(50);

      const enrichingSteps = progressUpdates.filter((p) => p.stage === 'enriching');
      // Leading (1/50), bounded intermediate updates (~every 150ms), and trailing (50/50)
      expect(enrichingSteps.length).toBeGreaterThanOrEqual(2);
      expect(enrichingSteps.length).toBeLessThanOrEqual(10);
      expect(enrichingSteps[0]).toEqual({
        stage: 'enriching',
        label: 'Enriching 1 of 50 celebrations',
        indeterminate: false,
        current: 1,
        total: 50,
        percent: 2,
      });
      expect(enrichingSteps[enrichingSteps.length - 1]).toEqual({
        stage: 'enriching',
        label: 'Enriching 50 of 50 celebrations',
        indeterminate: false,
        current: 50,
        total: 50,
        percent: 100,
      });
      expect(progressUpdates[progressUpdates.length - 1].stage).toBe('complete');
    } finally {
      dateNowSpy.mockRestore();
    }
  });

  it('reports accurate enriching progress across mixed already-enriched skips, PATCH errors, and successful PATCHes', async () => {
    mockChrome.identity.getAuthToken.mockImplementation(
      (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
    );
    const now = new Date();
    const inFiveDays = storage.formatLocalDateString(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() + 5)
    );
    const mixedItems = [
      {
        id: 'evt-mixed-skip',
        summary: "Skip's Birthday",
        description: '<!-- autogifter:start -->\nYearly gift links\n<!-- autogifter:end -->',
        start: { date: inFiveDays },
        reminders: {
          useDefault: false,
          overrides: [
            { method: 'popup', minutes: 9420 },
            { method: 'popup', minutes: 3660 },
          ],
        },
      },
      {
        id: 'evt-mixed-fail',
        summary: "Fail's Birthday",
        start: { date: inFiveDays },
      },
      {
        id: 'evt-mixed-ok',
        summary: "Success's Anniversary",
        start: { date: inFiveDays },
      },
    ];

    (global as any).fetch = jest.fn(async (url: string, opts?: any) => {
      if (url.includes('/users/me/calendarList')) {
        return makeResponse(200, {
          items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
        });
      }
      if (url.includes('/calendars/primary/events?') && (!opts?.method || opts.method === 'GET')) {
        return makeResponse(200, { items: mixedItems });
      }
      if (opts?.method === 'PATCH') {
        if (url.includes('evt-mixed-fail')) {
          return makeResponse(403, { error: { message: 'Forbidden' } });
        }
        return makeResponse(200, { ok: true });
      }
      return makeResponse(404, {});
    });

    const progressUpdates: any[] = [];
    const res = await storage.fetchCalendarEventsViaOAuth(30, true, {
      enrichEvents: true,
      onProgress: (p: any) => progressUpdates.push(p),
    });

    expect(res.ok).toBe(true);
    expect(res.data.sync.alreadyEnrichedCount).toBe(1);
    expect(res.data.sync.patched).toBe(1);
    expect(res.data.sync.patchFailures).toHaveLength(1);
    expect(res.data.sync.patchFailures[0]).toMatchObject({
      eventId: 'evt-mixed-fail',
      status: 403,
    });

    const enrichingSteps = progressUpdates.filter((p) => p.stage === 'enriching');
    expect(enrichingSteps.length).toBeGreaterThanOrEqual(2);
    expect(enrichingSteps[0]).toEqual({
      stage: 'enriching',
      label: 'Enriching 1 of 3 celebrations',
      indeterminate: false,
      current: 1,
      total: 3,
      percent: 33,
    });
    expect(enrichingSteps[enrichingSteps.length - 1]).toEqual({
      stage: 'enriching',
      label: 'Enriching 3 of 3 celebrations',
      indeterminate: false,
      current: 3,
      total: 3,
      percent: 100,
    });
    expect(progressUpdates[progressUpdates.length - 1].stage).toBe('complete');
  });

  describe('Recipient Profiles Store (autogifter_recipient_profiles in chrome.storage.local)', () => {
    it('saves, reads, lists, merges, and deletes recipient profiles using canonical keys', async () => {
      const saved = await storage.saveRecipientProfile('  Sarah   Chen ', {
        tone: 'fun',
        relationship: 'family',
        notes: 'Loves oat lattes and yellow lilies.',
        tags: ['Peonies', 'Pour-over coffee', 'peonies'],
      });

      expect(saved).toMatchObject({
        tone: 'fun',
        relationship: 'family',
        notes: 'Loves oat lattes and yellow lilies.',
        tags: ['Peonies', 'Pour-over coffee'],
      });
      expect(typeof saved.updatedAt).toBe('number');

      // Lookup with variant casing/possessive resolves to same canonical profile
      const loaded = await storage.getRecipientProfile("SARAH CHEN's");
      expect(loaded).toMatchObject({
        tone: 'fun',
        relationship: 'family',
        notes: 'Loves oat lattes and yellow lilies.',
        tags: ['Peonies', 'Pour-over coffee'],
      });

      // Partial update preserves existing notes and tags
      const updated = await storage.saveRecipientProfile('Sarah Chen', { tone: 'formal' });
      expect(updated.tone).toBe('formal');
      expect(updated.relationship).toBe('family');
      expect(updated.notes).toBe('Loves oat lattes and yellow lilies.');
      expect(updated.tags).toEqual(['Peonies', 'Pour-over coffee']);

      // Verify stored in chrome.storage.local (and never chrome.storage.sync)
      expect((global as any).chrome.storage.local.set).toHaveBeenCalledWith(
        expect.objectContaining({
          autogifter_recipient_profiles: expect.objectContaining({
            'sarah chen': expect.objectContaining({ tone: 'formal' }),
          }),
        }),
        expect.any(Function)
      );

      const allProfiles = await storage.listRecipientProfiles();
      expect(Object.keys(allProfiles)).toEqual(['sarah chen']);

      const deleted = await storage.deleteRecipientProfile('Sarah Chen');
      expect(deleted).toBe(true);
      expect(await storage.getRecipientProfile('Sarah Chen')).toBeNull();
      expect(await storage.deleteRecipientProfile('Sarah Chen')).toBe(false);
    });

    it('enforces 300-character note length bound, 10-tag cap, and clears profiles in clearSettings', async () => {
      const longNote = 'A'.repeat(450);
      const manyTags = Array.from({ length: 15 }, (_, i) => `Tag ${i + 1}`);
      const saved = await storage.saveRecipientProfile('David Kim', {
        tone: 'invalid-tone' as any,
        relationship: 'invalid-rel' as any,
        notes: longNote,
        tags: manyTags,
      });

      expect(saved.tone).toBe('warm');
      expect(saved.relationship).toBe('friend');
      expect(saved.notes.length).toBe(300);
      expect(saved.tags).toHaveLength(10);
      expect(saved.tags[9]).toBe('Tag 10');

      expect(await storage.saveRecipientProfile('', { notes: 'ignored' })).toBeNull();

      await storage.clearSettings();
      expect(await storage.getRecipientProfile('David Kim')).toBeNull();
      expect(await storage.listRecipientProfiles()).toEqual({});
    });
  });

  describe('Quick Add Celebration Creation (validateCelebrationDate, buildCelebrationEventPayload, createCelebrationEvent)', () => {
    it('validates month/day combinations including Feb 29 and rejects invalid dates', () => {
      expect(storage.validateCelebrationDate(2, 29)).toEqual({ ok: true, month: 2, day: 29 });
      expect(storage.validateCelebrationDate(5, 14)).toEqual({ ok: true, month: 5, day: 14 });
      expect(storage.validateCelebrationDate(2, 30).ok).toBe(false);
      expect(storage.validateCelebrationDate(4, 31).ok).toBe(false);
      expect(storage.validateCelebrationDate(13, 1).ok).toBe(false);
    });

    it('resolves next upcoming date and rolls Feb 29 forward to the next leap year', () => {
      const ref = new Date(2026, 11, 30); // Dec 30, 2026
      const nextMay = storage.resolveNextCelebrationDate(5, 14, ref);
      expect(nextMay).toMatchObject({
        ok: true,
        year: 2027,
        startDate: '2027-05-14',
        endDate: '2027-05-15',
      });

      const nextLeap = storage.resolveNextCelebrationDate(2, 29, ref);
      expect(nextLeap).toMatchObject({
        ok: true,
        year: 2028,
        startDate: '2028-02-29',
        endDate: '2028-03-01',
      });
    });

    it('builds all-day event payload with RRULE:FREQ=YEARLY, reminders, and Yearly gift links', () => {
      const built = storage.buildCelebrationEventPayload(
        {
          recipientName: 'Sarah Chen',
          occasion: 'birthday',
          month: 5,
          day: 14,
          repeatYearly: true,
          includeGiftLinks: true,
        },
        {
          referenceDate: new Date(2026, 0, 10),
          reminders: [7, 3],
          alertHour: 11,
          reminderChannel: 'popup',
        }
      );
      expect(built.ok).toBe(true);
      expect(built.payload.summary).toBe("Sarah Chen's Birthday 🎂");
      expect(built.payload.start).toEqual({ date: '2026-05-14' });
      expect(built.payload.end).toEqual({ date: '2026-05-15' });
      expect(built.payload.recurrence).toEqual(['RRULE:FREQ=YEARLY']);
      expect(built.payload.reminders.useDefault).toBe(false);
      expect(built.payload.reminders.overrides.length).toBeGreaterThanOrEqual(2);
      expect(built.payload.description).toContain('floristone.com');

      // Blocks empty recipient name
      expect(
        storage.buildCelebrationEventPayload({ recipientName: '   ', month: 5, day: 14 }).ok
      ).toBe(false);

      // Supports Anniversary and non-recurring Other celebrations
      const anniv = storage.buildCelebrationEventPayload(
        {
          recipientName: 'Marcus',
          occasion: 'anniversary',
          month: 8,
          day: 20,
          repeatYearly: false,
        },
        { referenceDate: new Date(2026, 0, 10) }
      );
      expect(anniv.ok).toBe(true);
      expect(anniv.payload.summary).toBe("Marcus' Anniversary 💐");
      expect(anniv.payload.recurrence).toBeUndefined();
      expect(anniv.payload.description).not.toContain('Born:');
      expect(anniv.payload.description).not.toContain('Since:');
    });

    it('validates optional originYear and saves Born/Since notes above autogifter marker with ordinal greetings', () => {
      const CoreEngine = require('../../shared/CoreEngine.js');

      expect(storage.validateOriginYear('', 2026)).toEqual({ ok: true, originYear: null });
      expect(storage.validateOriginYear(null, 2026)).toEqual({ ok: true, originYear: null });
      expect(storage.validateOriginYear('1990', 2026)).toEqual({ ok: true, originYear: 1990 });
      expect(storage.validateOriginYear('1900', 2026)).toEqual({ ok: true, originYear: 1900 });
      expect(storage.validateOriginYear('2025', 2026)).toEqual({ ok: true, originYear: 2025 });
      expect(storage.validateOriginYear('2026', 2026).ok).toBe(false);
      expect(storage.validateOriginYear('1899', 2026).ok).toBe(false);
      expect(storage.validateOriginYear('90', 2026).ok).toBe(false);
      expect(storage.validateOriginYear('abcd', 2026).ok).toBe(false);

      // Birthday with birth year: keeps title clean, saves Born: 1990 above marker, unlocks 36th Birthday
      const bday = storage.buildCelebrationEventPayload(
        {
          recipientName: 'Sarah Chen',
          occasion: 'birthday',
          month: 5,
          day: 14,
          originYear: 1990,
          repeatYearly: true,
          includeGiftLinks: true,
        },
        { referenceDate: new Date(2026, 0, 10) }
      );
      expect(bday.ok).toBe(true);
      expect(bday.payload.summary).toBe("Sarah Chen's Birthday 🎂");
      expect(bday.payload.summary).not.toContain('1990');
      const markerIdx = bday.payload.description.indexOf('<!-- autogifter:start -->');
      const bornIdx = bday.payload.description.indexOf('Born: 1990');
      expect(bornIdx).toBeGreaterThanOrEqual(0);
      expect(bornIdx).toBeLessThan(markerIdx);
      expect(bday.payload.description).toContain('36th Birthday');
      expect(bday.meta).toMatchObject({
        originYear: 1990,
        milestoneNumber: 36,
        milestoneLabel: '36th Birthday',
      });

      const extracted = CoreEngine.extractMilestoneMetadata(
        bday.payload.summary,
        bday.payload.description,
        'birthday',
        bday.payload.start.date
      );
      expect(extracted).toMatchObject({
        originYear: 1990,
        milestoneNumber: 36,
        milestoneLabel: '36th Birthday',
      });

      // Anniversary with start year saves Since: 2020 above marker
      const anniv = storage.buildCelebrationEventPayload(
        {
          recipientName: 'Alex & Sam',
          occasion: 'anniversary',
          month: 8,
          day: 22,
          originYear: '2020',
          includeGiftLinks: true,
        },
        { referenceDate: new Date(2026, 0, 10) }
      );
      expect(anniv.ok).toBe(true);
      expect(anniv.payload.summary).toBe("Alex & Sam's Anniversary 💐");
      expect(anniv.payload.description.indexOf('Since: 2020')).toBeLessThan(
        anniv.payload.description.indexOf('<!-- autogifter:start -->')
      );
      expect(anniv.payload.description).toContain('6th Anniversary');
      expect(anniv.meta).toMatchObject({
        originYear: 2020,
        milestoneNumber: 6,
        milestoneLabel: '6th Anniversary',
      });

      // Feb 29 remains valid with originYear across non-leap reference years
      const leapBday = storage.buildCelebrationEventPayload(
        {
          recipientName: 'Leap Friend',
          occasion: 'birthday',
          month: 2,
          day: 29,
          originYear: 1996,
        },
        { referenceDate: new Date(2026, 0, 10) }
      );
      expect(leapBday.ok).toBe(true);
      expect(leapBday.payload.start).toEqual({ date: '2028-02-29' });
      expect(leapBday.meta).toMatchObject({
        originYear: 1996,
        milestoneNumber: 32,
        milestoneLabel: '32nd Birthday',
      });

      // Invalid originYear rejected
      const badYear = storage.buildCelebrationEventPayload(
        {
          recipientName: 'Future Person',
          occasion: 'birthday',
          month: 5,
          day: 14,
          originYear: 2030,
        },
        { referenceDate: new Date(2026, 0, 10) }
      );
      expect(badYear.ok).toBe(false);
    });

    it('inserts an event into calendars/primary/events via Calendar API v3 and updates local cache', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('quick-add-token')
      );

      let postedUrl = '';
      let postedBody: any = null;
      (global as any).fetch = jest.fn(async (url: string, opts: any) => {
        postedUrl = url;
        postedBody = JSON.parse(opts.body);
        return makeResponse(200, {
          id: 'evt-created-123',
          summary: postedBody.summary,
          start: postedBody.start,
          end: postedBody.end,
          recurrence: postedBody.recurrence,
          description: postedBody.description,
          reminders: postedBody.reminders,
          htmlLink: 'https://calendar.google.com/event?eid=123',
        });
      });

      const res = await storage.createCelebrationEvent(
        {
          recipientName: 'Sarah Chen',
          occasion: 'birthday',
          month: 5,
          day: 14,
          repeatYearly: true,
        },
        { referenceDate: new Date(2026, 4, 1) }
      );

      expect(res.ok).toBe(true);
      expect(res.eventId).toBe('evt-created-123');
      expect(postedUrl).toBe('https://www.googleapis.com/calendar/v3/calendars/primary/events');
      expect(postedBody.summary).toBe("Sarah Chen's Birthday 🎂");
      expect(postedBody.recurrence).toEqual(['RRULE:FREQ=YEARLY']);
      expect(res.celebration.recipientName).toBe('Sarah Chen');

      const cached = await storage.getCachedCelebrationsAsync();
      expect(cached.some((c: any) => c.id === 'evt-created-123')).toBe(true);
    });

    it('returns an error when Calendar API returns HTTP 403', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('quick-add-token')
      );
      (global as any).fetch = jest.fn(async () => makeResponse(403, { error: 'forbidden' }));

      const res = await storage.createCelebrationEvent({
        recipientName: 'Sarah Chen',
        occasion: 'birthday',
        month: 5,
        day: 14,
      });

      expect(res.ok).toBe(false);
      expect(res.error).toContain('HTTP 403');
    });

    it('runs createCelebrationEventsBatch with bounded concurrency <= 5, single getSettings(), and ~5x speedup for 20 rows', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('batch-token')
      );

      let inFlight = 0;
      let peakInFlight = 0;
      let seq = 0;
      (global as any).fetch = jest.fn(async (_url: string, opts: any) => {
        inFlight += 1;
        if (inFlight > peakInFlight) peakInFlight = inFlight;
        const body = JSON.parse(opts.body);
        await new Promise((resolve) => setTimeout(resolve, 50));
        inFlight -= 1;
        seq += 1;
        return makeResponse(200, {
          id: `evt-batch-${seq}`,
          summary: body.summary,
          start: body.start,
          end: body.end,
          recurrence: body.recurrence,
          description: body.description,
          reminders: body.reminders,
          htmlLink: `https://calendar.google.com/event?eid=${seq}`,
        });
      });

      const getSettingsSpy = jest.spyOn(storage, 'getSettings');
      const saveCacheSpy = jest.spyOn(storage, 'saveCachedCelebrations');
      mockChrome.storage.local.get.mockClear();
      mockChrome.storage.sync.get.mockClear();
      mockChrome.identity.getAuthToken.mockClear();

      const rows = Array.from({ length: 20 }, (_, i) => ({
        recipientName: `Person ${i + 1}`,
        occasion: 'birthday',
        month: ((i % 12) + 1) as number,
        day: ((i % 28) + 1) as number,
        repeatYearly: true,
        includeGiftLinks: true,
      }));

      const progressEvents: Array<{ completed: number; total: number }> = [];
      const startMs = Date.now();
      const res = await storage.createCelebrationEventsBatch(rows, {
        interactive: true,
        recipientProfiles: {},
        referenceDate: new Date(2026, 4, 1),
        onProgress: (p: { completed: number; total: number }) => progressEvents.push(p),
      });
      const elapsedMs = Date.now() - startMs;

      expect(res.ok).toBe(true);
      expect(res.importedCount).toBe(20);
      expect(res.failedCount).toBe(0);
      expect(res.createdCelebrations).toHaveLength(20);
      expect(res.createdCelebrations[0].recipientName).toBe('Person 1');
      expect(res.createdCelebrations[19].recipientName).toBe('Person 20');
      expect(peakInFlight).toBeGreaterThan(1);
      expect(peakInFlight).toBeLessThanOrEqual(storage.MAX_PATCH_CONCURRENCY);
      expect(peakInFlight).toBe(5);
      // 20 rows @ 50ms with concurrency 5 ~= 200ms (vs ~1000ms sequential)
      expect(elapsedMs).toBeLessThan(650);
      expect(getSettingsSpy).toHaveBeenCalledTimes(1);
      const settingsLocalGets = mockChrome.storage.local.get.mock.calls.filter(
        (call: any[]) => Array.isArray(call[0]) && call[0].includes('affiliateTag')
      );
      expect(settingsLocalGets).toHaveLength(1);
      expect(mockChrome.storage.sync.get).toHaveBeenCalledTimes(1);
      expect(mockChrome.identity.getAuthToken).toHaveBeenCalledTimes(1);
      expect(saveCacheSpy).toHaveBeenCalledTimes(1);
      expect(progressEvents).toHaveLength(20);
      expect(progressEvents[progressEvents.length - 1].completed).toBe(20);

      getSettingsSpy.mockRestore();
      saveCacheSpy.mockRestore();
    });

    it('aborts createCelebrationEventsBatch immediately when initial OAuth authorization fails', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => {
          mockChrome.runtime.lastError = { message: 'User cancelled OAuth' };
          cb(null);
          mockChrome.runtime.lastError = null;
        }
      );
      const fetchMock = jest.fn();
      (global as any).fetch = fetchMock;

      const rows = Array.from({ length: 5 }, (_, i) => ({
        recipientName: `Person ${i + 1}`,
        occasion: 'birthday',
        month: 6,
        day: i + 1,
      }));

      const res = await storage.createCelebrationEventsBatch(rows, {
        interactive: true,
        recipientProfiles: {},
      });

      expect(res.ok).toBe(false);
      expect(res.authFailed).toBe(true);
      expect(res.importedCount).toBe(0);
      expect(res.failedCount).toBe(5);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('preserves succeeded rows and saves cache once when partial failures occur in createCelebrationEventsBatch', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('batch-token')
      );

      (global as any).fetch = jest.fn(async (_url: string, opts: any) => {
        const body = JSON.parse(opts.body);
        if (body.summary.includes('Person 2') || body.summary.includes('Person 5')) {
          return makeResponse(403, { error: 'forbidden' });
        }
        return makeResponse(200, {
          id: `evt-ok-${body.summary}`,
          summary: body.summary,
          start: body.start,
          end: body.end,
        });
      });

      const saveCacheSpy = jest.spyOn(storage, 'saveCachedCelebrations');
      const rows = Array.from({ length: 6 }, (_, i) => ({
        recipientName: `Person ${i + 1}`,
        occasion: 'birthday',
        month: 7,
        day: i + 1,
      }));

      const res = await storage.createCelebrationEventsBatch(rows, {
        interactive: true,
        recipientProfiles: {},
        referenceDate: new Date(2026, 4, 1),
      });

      expect(res.ok).toBe(true);
      expect(res.importedCount).toBe(4);
      expect(res.failedCount).toBe(2);
      expect(res.createdCelebrations.map((c: any) => c.recipientName)).toEqual([
        'Person 1',
        'Person 3',
        'Person 4',
        'Person 6',
      ]);
      expect(saveCacheSpy).toHaveBeenCalledTimes(1);

      saveCacheSpy.mockRestore();
    });

    it('deduplicates HTTP 401 token refresh across concurrent batch workers without duplicate OAuth prompts', async () => {
      let authCallCount = 0;
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => {
          authCallCount += 1;
          setTimeout(() => {
            cb(authCallCount === 1 ? 'stale-token' : 'fresh-token');
          }, 15);
        }
      );

      (global as any).fetch = jest.fn(async (_url: string, opts: any) => {
        const authHeader = opts.headers && opts.headers.Authorization;
        await new Promise((resolve) => setTimeout(resolve, 15));
        if (authHeader === 'Bearer stale-token') {
          return makeResponse(401, { error: 'unauthorized' });
        }
        const body = JSON.parse(opts.body);
        return makeResponse(200, {
          id: `evt-refreshed-${body.summary}`,
          summary: body.summary,
          start: body.start,
          end: body.end,
        });
      });

      const rows = Array.from({ length: 10 }, (_, i) => ({
        recipientName: `Contact ${i + 1}`,
        occasion: 'birthday',
        month: 8,
        day: i + 1,
      }));

      const res = await storage.createCelebrationEventsBatch(rows, {
        interactive: true,
        recipientProfiles: {},
      });

      expect(res.ok).toBe(true);
      expect(res.importedCount).toBe(10);
      expect(res.failedCount).toBe(0);
      // 1 initial upfront token acquisition + 1 deduplicated 401 refresh across all 5 workers
      expect(authCallCount).toBe(2);
    });
  });

  describe('recipientRegion setting persistence', () => {
    it('defaults recipientRegion to null in DEFAULT_SETTINGS', async () => {
      expect(storage.DEFAULT_SETTINGS.recipientRegion).toBeNull();
      const settings = await storage.getSettings();
      expect(settings.recipientRegion).toBeNull();
    });

    it('persists normalized recipientRegion to chrome.storage.sync and reads it back', async () => {
      await storage.saveSettings({ recipientRegion: 'global' });
      const afterGlobal = await storage.getSettings();
      expect(afterGlobal.recipientRegion).toBe('GLOBAL');
      expect(mockChrome.storage.sync.set).toHaveBeenCalledWith(
        expect.objectContaining({ recipientRegion: 'GLOBAL' }),
        expect.any(Function)
      );

      await storage.saveSettings({ recipientRegion: 'us' });
      const afterUs = await storage.getSettings();
      expect(afterUs.recipientRegion).toBe('US');
      expect(mockChrome.storage.sync.set).toHaveBeenCalledWith(
        expect.objectContaining({ recipientRegion: 'US' }),
        expect.any(Function)
      );

      await storage.saveSettings({ recipientRegion: 'invalid-region' });
      const afterInvalid = await storage.getSettings();
      expect(afterInvalid.recipientRegion).toBeNull();
    });
  });

  describe('Cache preservation on sync failure, fetch timeouts, and network retries', () => {
    const emailPrimaryCal = {
      id: 'alice@example.com',
      summary: 'Alice',
      primary: true,
      selected: true,
      accessRole: 'owner',
    };
    const birthdaysCal = {
      id: 'addressbook#contacts@group.v.calendar.google.com',
      summary: 'Birthdays',
      primary: false,
      selected: true,
      accessRole: 'reader',
    };

    it('preserves cached celebrations and skips autogifter_last_sync_at when email-keyed primary returns HTTP 500', async () => {
      jest.useFakeTimers();
      try {
        mockChrome.identity.getAuthToken.mockImplementation(
          (_opts: any, cb: (token: string | null) => void) => cb('multi-cal-500-token')
        );
        const existingCached = [
          { id: 'keep-1', recipientName: 'Maya', celebrationType: 'birthday', daysUntil: 2 },
        ];
        await storage.saveCachedCelebrations(existingCached);

        (global as any).fetch = jest.fn(async (url: string) => {
          if (url.includes('/users/me/calendarList')) {
            return makeResponse(200, { items: [emailPrimaryCal, birthdaysCal] });
          }
          if (url.includes(encodeURIComponent(emailPrimaryCal.id))) {
            return makeResponse(500, { error: { code: 500 } });
          }
          return makeResponse(200, { items: [] });
        });

        const syncPromise = storage.fetchCalendarEventsViaOAuth(30, false);
        await jest.runAllTimersAsync();
        const res = await syncPromise;

        expect(res.ok).toBe(false);
        expect(res.error).toContain('HTTP 500');
        expect(await storage.getCachedCelebrationsAsync()).toEqual(existingCached);
        expect(localStore.autogifter_last_sync_at).toBeUndefined();
      } finally {
        jest.useRealTimers();
      }
    });

    it('records thrown network errors in runFetchWorker, retries up to MAX_BACKOFF_RETRIES, and preserves cache', async () => {
      jest.useFakeTimers();
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        mockChrome.identity.getAuthToken.mockImplementation(
          (_opts: any, cb: (token: string | null) => void) => cb('network-err-token')
        );
        const existingCached = [
          { id: 'keep-net-1', recipientName: 'Noah', celebrationType: 'birthday', daysUntil: 4 },
        ];
        await storage.saveCachedCelebrations(existingCached);

        let primaryAttempts = 0;
        (global as any).fetch = jest.fn(async (url: string) => {
          if (url.includes('/users/me/calendarList')) {
            return makeResponse(200, { items: [emailPrimaryCal, birthdaysCal] });
          }
          if (url.includes(encodeURIComponent(emailPrimaryCal.id))) {
            primaryAttempts += 1;
            throw new TypeError('Failed to fetch');
          }
          return makeResponse(200, { items: [] });
        });

        const syncPromise = storage.fetchCalendarEventsViaOAuth(30, false);
        await jest.runAllTimersAsync();
        const res = await syncPromise;

        expect(primaryAttempts).toBe(storage.MAX_BACKOFF_RETRIES + 1);
        expect(res.ok).toBe(false);
        expect(res.error).toContain('Failed to fetch');
        expect(await storage.getCachedCelebrationsAsync()).toEqual(existingCached);
        expect(localStore.autogifter_last_sync_at).toBeUndefined();
        expect(warnSpy).toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('completes partial multi-calendar sync and preserves failed Contacts calendar cache (HTTP 500)', async () => {
      jest.useFakeTimers();
      try {
        mockChrome.identity.getAuthToken.mockImplementation(
          (_opts: any, cb: (token: string | null) => void) => cb('partial-fail-token')
        );
        const futureDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000)
          .toISOString()
          .split('T')[0];
        const secondaryDate = new Date(Date.now() + 6 * 24 * 60 * 60 * 1000)
          .toISOString()
          .split('T')[0];
        const existingCached = [
          {
            id: 'keep-partial-1',
            calendarId: emailPrimaryCal.id,
            recipientName: 'Liam',
            celebrationType: 'birthday',
            date: futureDate,
            daysUntil: 5,
          },
          {
            id: 'keep-partial-2',
            calendarId: birthdaysCal.id,
            recipientName: 'Zoe',
            celebrationType: 'anniversary',
            rawTitle: "Zoe's Anniversary",
            date: secondaryDate,
            daysUntil: 6,
          },
        ];
        await storage.saveCachedCelebrations(existingCached);

        (global as any).fetch = jest.fn(async (url: string) => {
          if (url.includes('/users/me/calendarList')) {
            return makeResponse(200, { items: [emailPrimaryCal, birthdaysCal] });
          }
          if (url.includes(encodeURIComponent(emailPrimaryCal.id))) {
            return makeResponse(200, {
              items: [
                {
                  id: 'evt-primary-only',
                  summary: "Liam's Birthday",
                  start: { date: futureDate },
                },
              ],
            });
          }
          return makeResponse(500, { error: { code: 500 } });
        });

        const syncPromise = storage.fetchCalendarEventsViaOAuth(30, false);
        await jest.runAllTimersAsync();
        const res = await syncPromise;

        expect(res.ok).toBe(true);
        expect(res.partialFailure).toBe(true);
        expect(res.calendarsSucceeded).toBe(1);
        expect(res.failedCalendars).toEqual([
          expect.objectContaining({
            calendarId: birthdaysCal.id,
            status: 500,
            error: 'Google Calendar API error (HTTP 500)',
          }),
        ]);
        const saved = await storage.getCachedCelebrationsAsync();
        expect(saved.map((e: any) => e.id)).toEqual(['evt-primary-only', 'keep-partial-2']);
        expect(typeof localStore.autogifter_last_sync_at).toBe('number');
      } finally {
        jest.useRealTimers();
      }
    });

    it('recovers when a transient network error succeeds on a subsequent retry within MAX_BACKOFF_RETRIES', async () => {
      jest.useFakeTimers();
      try {
        mockChrome.identity.getAuthToken.mockImplementation(
          (_opts: any, cb: (token: string | null) => void) => cb('transient-recover-token')
        );
        const futureDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
          .toISOString()
          .split('T')[0];
        let eventsAttempts = 0;

        (global as any).fetch = jest.fn(async (url: string) => {
          if (url.includes('/users/me/calendarList')) {
            return makeResponse(200, { items: [emailPrimaryCal] });
          }
          eventsAttempts += 1;
          if (eventsAttempts <= 2) {
            throw new TypeError('Network connection reset');
          }
          return makeResponse(200, {
            items: [
              {
                id: 'evt-recovered',
                summary: "Clara's Birthday",
                start: { date: futureDate },
              },
            ],
          });
        });

        const syncPromise = storage.fetchCalendarEventsViaOAuth(30, false);
        await jest.runAllTimersAsync();
        const res = await syncPromise;

        expect(eventsAttempts).toBe(3);
        expect(res.ok).toBe(true);
        expect(res.data.sync.events).toHaveLength(1);
        expect(res.data.sync.events[0].id).toBe('evt-recovered');
      } finally {
        jest.useRealTimers();
      }
    });

    it('aborts stalled fetch calls via AbortController timeout, retries up to MAX_BACKOFF_RETRIES, clears timers, and preserves cache', async () => {
      jest.useFakeTimers();
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        mockChrome.identity.getAuthToken.mockImplementation(
          (_opts: any, cb: (token: string | null) => void) => cb('timeout-token')
        );
        const existingCached = [
          { id: 'keep-timeout-1', recipientName: 'Ava', celebrationType: 'birthday', daysUntil: 3 },
        ];
        await storage.saveCachedCelebrations(existingCached);

        let stalledAttempts = 0;
        let abortCount = 0;
        (global as any).fetch = jest.fn((url: string, opts?: any) => {
          if (url.includes('/users/me/calendarList')) {
            return Promise.resolve(makeResponse(200, { items: [emailPrimaryCal] }));
          }
          stalledAttempts += 1;
          return new Promise((_resolve, reject) => {
            if (opts && opts.signal) {
              opts.signal.addEventListener('abort', () => {
                abortCount += 1;
                const abortErr = new Error('The operation was aborted');
                abortErr.name = 'AbortError';
                reject(abortErr);
              });
            }
          });
        });

        const syncPromise = storage.fetchCalendarEventsViaOAuth(30, false);
        await jest.runAllTimersAsync();
        const res = await syncPromise;

        expect(stalledAttempts).toBe(storage.MAX_BACKOFF_RETRIES + 1);
        expect(abortCount).toBe(storage.MAX_BACKOFF_RETRIES + 1);
        expect(jest.getTimerCount()).toBe(0);
        expect(res.ok).toBe(false);
        expect(res.error).toContain('timed out');
        expect(await storage.getCachedCelebrationsAsync()).toEqual(existingCached);
        expect(localStore.autogifter_last_sync_at).toBeUndefined();
        expect(warnSpy).toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('preserves syncAllCelebrations stale cache fallback when multi-calendar OAuth sync fails', async () => {
      jest.useFakeTimers();
      try {
        mockChrome.identity.getAuthToken.mockImplementation(
          (_opts: any, cb: (token: string | null) => void) => cb('fallback-token')
        );
        const existingCached = [
          { id: 'fallback-1', recipientName: 'Sam', celebrationType: 'birthday', daysUntil: 2 },
        ];
        await storage.saveCachedCelebrations(existingCached);

        (global as any).fetch = jest.fn(async (url: string) => {
          if (url.includes('/users/me/calendarList')) {
            return makeResponse(200, { items: [emailPrimaryCal, birthdaysCal] });
          }
          return makeResponse(500, { error: { code: 500 } });
        });

        const syncPromise = storage.syncAllCelebrations(30, false);
        await jest.runAllTimersAsync();
        const res = await syncPromise;

        expect(res.ok).toBe(true);
        expect(res.source).toBe('cache');
        expect(res.fromCache).toBe(true);
        expect(res.stale).toBe(true);
        expect(res.error).toContain('HTTP 500');
        expect(res.data.sync.events).toEqual(existingCached);
      } finally {
        jest.useRealTimers();
      }
    });

    it('persists deliveryZip and floralPreferences on recipient profiles and loads legacy profiles with safe defaults', async () => {
      // Legacy profile without deliveryZip or floralPreferences loads with safe empty defaults
      const legacySaved = await storage.saveRecipientProfile('evt-legacy-profile', {
        tone: 'funny',
        relationship: 'coworker',
        notes: 'Likes coffee',
        tags: ['Coffee'],
      });
      expect(legacySaved.deliveryZip).toBe('');
      expect(legacySaved.floralPreferences).toEqual({
        floralCategory: '',
        colors: [],
        stemTypes: [],
        vaseIncluded: false,
        petSafe: false,
      });

      const legacyLoaded = await storage.getRecipientProfile('evt-legacy-profile');
      expect(legacyLoaded.deliveryZip).toBe('');
      expect(legacyLoaded.floralPreferences).toEqual({
        floralCategory: '',
        colors: [],
        stemTypes: [],
        vaseIncluded: false,
        petSafe: false,
      });

      // Save enriched recipient profile with US/CA ZIP and floral preferences
      const saved = await storage.saveRecipientProfile('evt-floral-profile', {
        tone: 'warm',
        relationship: 'partner',
        notes: 'Allergic to lilies',
        tags: ['Flowers'],
        deliveryZip: 'm5v3l9',
        floralPreferences: {
          floralCategory: 'bouquet',
          colors: ['pink', 'white'],
          stemTypes: ['roses'],
          vaseIncluded: true,
          petSafe: true,
        },
      });
      expect(saved.deliveryZip).toBe('M5V 3L9');
      expect(saved.floralPreferences).toEqual({
        floralCategory: 'bouquet',
        colors: ['pink', 'white'],
        stemTypes: ['roses'],
        vaseIncluded: true,
        petSafe: true,
      });

      const reloaded = await storage.getRecipientProfile('evt-floral-profile');
      expect(reloaded.deliveryZip).toBe('M5V 3L9');
      expect(reloaded.floralPreferences.petSafe).toBe(true);
      expect(reloaded.floralPreferences.stemTypes).toEqual(['roses']);
    });
  });

  describe('Overdue 7-day lookback, snooze presets, and per-recipient reminder lead-time overrides', () => {
    it('retains overdue events up to 7 days ago and excludes events 8+ days ago with 7-day timeMin lookback', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('overdue-token')
      );

      const now = new Date();
      const formatDateOffset = (offsetDays: number) => {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays);
        return storage.formatLocalDateString(d);
      };

      const capturedUrls: string[] = [];
      (global as any).fetch = jest.fn(async (url: string) => {
        capturedUrls.push(url);
        if (url.includes('/users/me/calendarList')) {
          return {
            ok: true,
            status: 200,
            headers: { get: () => null },
            json: async () => ({
              items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: async () => ({
            items: [
              {
                id: 'evt-8-days-ago',
                summary: "Old's Birthday",
                start: { date: formatDateOffset(-8) },
              },
              {
                id: 'evt-7-days-ago',
                summary: "Boundary's Birthday",
                start: { date: formatDateOffset(-7) },
              },
              {
                id: 'evt-2-days-ago',
                summary: "Maya's Birthday",
                start: { date: formatDateOffset(-2) },
              },
              {
                id: 'evt-tomorrow',
                summary: "Liam's Birthday",
                start: { date: formatDateOffset(1) },
              },
            ],
          }),
        };
      });

      const res = await storage.fetchCalendarEventsViaOAuth(30, false, {
        includeOverdueLookback: true,
      });
      expect(res.ok).toBe(true);
      expect(res.data.sync.events.map((e: any) => e.id)).toEqual([
        'evt-7-days-ago',
        'evt-2-days-ago',
        'evt-tomorrow',
      ]);
      expect(res.data.sync.events[0]).toMatchObject({
        daysUntil: -7,
        isOverdue: true,
        overdueDays: 7,
      });
      expect(res.data.sync.events[1]).toMatchObject({
        daysUntil: -2,
        isOverdue: true,
        overdueDays: 2,
      });
      expect(res.data.sync.events[2]).toMatchObject({
        daysUntil: 1,
        isOverdue: false,
        overdueDays: 0,
      });

      const eventsUrl = capturedUrls.find((u) => u.includes('/events?'));
      expect(eventsUrl).toBeDefined();
      const parsedUrl = new URL(eventsUrl!);
      const timeMin = new Date(parsedUrl.searchParams.get('timeMin') || '').getTime();
      const diffDays = (Date.now() - timeMin) / (24 * 60 * 60 * 1000);
      expect(diffDays).toBeGreaterThanOrEqual(6.5);
      expect(diffDays).toBeLessThanOrEqual(8.5);
    });

    it('defaults fetchCalendarEventsViaOAuth timeMin to start of today (00:00:00), retains today all-day event, and excludes past events', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('default-today-token')
      );

      const now = new Date();
      const expectedStartOfToday = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        0,
        0,
        0
      );
      const formatDateOffset = (offsetDays: number) => {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays);
        return storage.formatLocalDateString(d);
      };

      const capturedUrls: string[] = [];
      (global as any).fetch = jest.fn(async (url: string) => {
        capturedUrls.push(url);
        if (url.includes('/users/me/calendarList')) {
          return {
            ok: true,
            status: 200,
            headers: { get: () => null },
            json: async () => ({
              items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: async () => ({
            items: [
              {
                id: 'evt-yesterday',
                summary: "Daniel's Birthday",
                start: { date: formatDateOffset(-1) },
              },
              {
                id: 'evt-today-allday',
                summary: "Maya's Birthday",
                start: { date: formatDateOffset(0) },
                end: { date: formatDateOffset(1) },
              },
              {
                id: 'evt-future',
                summary: "Clara's Anniversary",
                start: { date: formatDateOffset(4) },
              },
            ],
          }),
        };
      });

      const res = await storage.fetchCalendarEventsViaOAuth(30, false);
      expect(res.ok).toBe(true);
      expect(res.data.sync.events.map((e: any) => e.id)).toEqual([
        'evt-today-allday',
        'evt-future',
      ]);
      expect(res.data.sync.events[0]).toMatchObject({
        daysUntil: 0,
        isAllDay: true,
        isOverdue: false,
        overdueDays: 0,
      });
      expect(res.data.sync.events[1]).toMatchObject({
        daysUntil: 4,
        isOverdue: false,
        overdueDays: 0,
      });

      const eventsUrl = capturedUrls.find((u) => u.includes('/events?'));
      expect(eventsUrl).toBeDefined();
      const parsedUrl = new URL(eventsUrl!);
      const timeMinMs = new Date(parsedUrl.searchParams.get('timeMin') || '').getTime();
      expect(Math.abs(timeMinMs - expectedStartOfToday.getTime())).toBeLessThan(60 * 1000);
    });

    it('computes snooze wake times for tonight, tomorrow at alertHour, and custom date', () => {
      const morning = new Date(2026, 4, 10, 10, 0, 0, 0);
      const tonightWake = storage.computeSnoozeWakeTime('tonight', { now: morning });
      const tonightDate = new Date(tonightWake);
      expect(tonightDate.getFullYear()).toBe(2026);
      expect(tonightDate.getMonth()).toBe(4);
      expect(tonightDate.getDate()).toBe(10);
      expect(tonightDate.getHours()).toBe(19);

      const lateNight = new Date(2026, 4, 10, 21, 0, 0, 0);
      const nextTonightWake = storage.computeSnoozeWakeTime('tonight', { now: lateNight });
      expect(new Date(nextTonightWake).getDate()).toBe(11);
      expect(new Date(nextTonightWake).getHours()).toBe(19);

      const tomorrowWake = storage.computeSnoozeWakeTime('tomorrow', {
        now: morning,
        alertHour: 9,
      });
      const tomorrowDate = new Date(tomorrowWake);
      expect(tomorrowDate.getDate()).toBe(11);
      expect(tomorrowDate.getHours()).toBe(9);

      const customWake = storage.computeSnoozeWakeTime('custom', {
        now: morning,
        alertHour: 11,
        customDate: '2026-05-15',
      });
      const customDate = new Date(customWake);
      expect(customDate.getFullYear()).toBe(2026);
      expect(customDate.getMonth()).toBe(4);
      expect(customDate.getDate()).toBe(15);
      expect(customDate.getHours()).toBe(11);
    });

    it('persists snoozed events, schedules/clears chrome.alarms, prunes expired snoozes, and clears on ignore/sent', async () => {
      const createdAlarms: Array<{ name: string; info: any }> = [];
      const clearedAlarms: string[] = [];
      mockChrome.alarms = {
        create: jest.fn((name: string, info: any) => {
          createdAlarms.push({ name, info });
        }),
        clear: jest.fn((name: string, cb?: (wasCleared: boolean) => void) => {
          clearedAlarms.push(name);
          if (cb) cb(true);
        }),
      };

      const futureWake = Date.now() + 3600_000;
      const snoozeRes = await storage.snoozeEvent(
        { id: 'evt-snooze-1', calendarId: 'primary', recipientName: 'Maya' },
        { preset: 'tonight', wakeAt: futureWake }
      );
      expect(snoozeRes).toMatchObject({
        eventId: 'evt-snooze-1',
        preset: 'tonight',
        wakeAt: futureWake,
      });
      expect(createdAlarms).toHaveLength(1);
      expect(createdAlarms[0].name).toContain(storage.SNOOZE_ALARM_PREFIX);
      expect(createdAlarms[0].info).toEqual({ when: futureWake });

      const active = await storage.getSnoozedEvents();
      expect(storage.isEventSnoozed({ id: 'evt-snooze-1', calendarId: 'primary' }, active)).toBe(
        true
      );

      // Marking celebration sent clears its snooze and alarm immediately
      await storage.markCelebrationSent({
        id: 'evt-snooze-1',
        calendarId: 'primary',
        recipientName: 'Maya',
        date: '2026-05-10',
      });
      expect(clearedAlarms).toContain(createdAlarms[0].name);
      const afterSent = await storage.getSnoozedEvents();
      expect(storage.isEventSnoozed({ id: 'evt-snooze-1', calendarId: 'primary' }, afterSent)).toBe(
        false
      );

      // Dismissing/ignoring a snoozed celebration clears its snooze immediately
      await storage.snoozeEvent(
        { id: 'evt-snooze-2', calendarId: 'primary' },
        { preset: 'tomorrow', wakeAt: futureWake }
      );
      await storage.ignoreEvent('evt-snooze-2', 'primary');
      const afterIgnore = await storage.getSnoozedEvents();
      expect(
        storage.isEventSnoozed({ id: 'evt-snooze-2', calendarId: 'primary' }, afterIgnore)
      ).toBe(false);

      // Expired snoozes are pruned by clearExpiredSnoozes
      localStore[storage.SNOOZED_EVENTS_KEY] = {
        'evt-expired': {
          eventKey: 'evt-expired',
          eventId: 'evt-expired',
          calendarId: 'primary',
          preset: 'tonight',
          snoozedAt: Date.now() - 7200_000,
          wakeAt: Date.now() - 1000,
          alarmName: `${storage.SNOOZE_ALARM_PREFIX}evt-expired`,
        },
      };
      const pruneRes = await storage.clearExpiredSnoozes();
      expect(pruneRes.clearedKeys).toEqual(['evt-expired']);
      expect(pruneRes.remaining).toEqual({});
    });

    it('persists per-recipient reminderDays overrides and prefers them over global defaults when enriching or building payloads', async () => {
      await storage.saveSettings({
        enableReminders: true,
        reminders: [7, 1],
        alertHour: 11,
        reminderChannel: 'popup',
      });

      const saved = await storage.saveRecipientProfile('Mom', {
        notes: 'Loves lilies',
        reminderDays: [14, 7, 3, 0],
      });
      expect(saved.reminderDays).toEqual([14, 7, 3, 0]);

      // Clearing reminderDays reverts to global defaults and omits the field
      const defaultResolved = storage.resolveEffectiveReminderDays(
        'NoOverridePerson',
        { reminders: [7, 1] },
        { nooverrideperson: { notes: 'No override' } }
      );
      expect(defaultResolved).toEqual([7, 1]);

      const overrideResolved = storage.resolveEffectiveReminderDays(
        'Mom',
        { reminders: [7, 1] },
        { mom: saved }
      );
      expect(overrideResolved).toEqual([14, 7, 3, 0]);

      const payloadRes = storage.buildCelebrationEventPayload(
        {
          recipientName: 'Mom',
          occasion: 'birthday',
          month: 9,
          day: 12,
          repeatYearly: true,
        },
        {
          reminders: [7, 1],
          alertHour: 10,
          reminderChannel: 'popup',
          recipientReminderDays: saved.reminderDays,
        }
      );
      expect(payloadRes.ok).toBe(true);
      expect(payloadRes.payload.reminders.useDefault).toBe(false);
      // 4 days: 14, 7, 3, 0
      expect(payloadRes.payload.reminders.overrides).toHaveLength(4);
      expect(payloadRes.payload.reminders.overrides.map((o: any) => o.minutes)).toContain(
        14 * 1440 - 10 * 60
      );

      // enrichCalendarEvent uses recipient profile override when writing reminders
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('token-123')
      );
      let patchedBody: any = null;
      (global as any).fetch = jest.fn(async (_url: string, init: any) => {
        patchedBody = JSON.parse(init.body);
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: 'evt-mom-1' }),
        };
      });

      const enrichRes = await storage.enrichCalendarEvent({
        id: 'evt-mom-1',
        calendarId: 'primary',
        summary: "Mom's Birthday",
        recipientName: 'Mom',
        occasion: 'birthday',
        description: '',
        start: { date: '2026-09-12' },
      });
      expect(enrichRes.ok).toBe(true);
      expect(patchedBody).toBeTruthy();
      expect(patchedBody.reminders.overrides).toHaveLength(4);

      // Clearing override restores global defaults
      const cleared = await storage.saveRecipientProfile('Mom', { reminderDays: null });
      expect(cleared.reminderDays).toBeUndefined();
    });
  });

  describe('Per-sync lookup indexes & hoisted partner query (fetchCalendarEventsViaOAuth)', () => {
    it('maintains exact parity between indexed ignore lookups and legacy linear helpers (exact IDs, recurring prefixes, normalized titles)', () => {
      const ignoredList: any[] = [
        {
          id: 'evt-exact-1',
          title: 'Exact Match Event',
          normalizedTitle: 'exact match event',
          dismissedAt: 1000,
        },
        {
          id: 'base',
          title: 'Recurring Base Event',
          normalizedTitle: 'recurring base event',
          dismissedAt: 2000,
        },
        {
          id: 'base_sub',
          title: 'Nested Recurring Base',
          normalizedTitle: 'nested recurring base',
          dismissedAt: 3000,
        },
        {
          id: 'base_20260501',
          title: 'Single Instance Only',
          normalizedTitle: 'single instance only',
          dismissedAt: 4000,
        },
        {
          id: '',
          title: '  Weekly   Team   Birthday  ',
          normalizedTitle: 'weekly team birthday',
          dismissedAt: 5000,
        },
        'raw-string-id',
      ];

      const index = storage.buildIgnoredEventsIndex(ignoredList);

      const testCases = [
        { id: 'evt-exact-1', title: 'Unrelated Title', expected: true },
        { id: 'base_20260501', title: 'Some Birthday 🎂', expected: true },
        { id: 'base_20260915T000000Z', title: 'Another Instance 🎂', expected: true },
        { id: 'base_sub_20260501', title: 'Nested Instance 🎂', expected: true },
        { id: 'base2_20260501', title: 'Non-Matching Prefix 🎂', expected: false },
        { id: 'other_20260502', title: 'Unrelated Event 🎂', expected: false },
        { id: 'fresh-id-1', title: '  WEEKLY   team   Birthday  ', expected: true },
        { id: 'fresh-id-2', title: 'Weekly\u200B Team Birthday', expected: true },
        { id: 'raw-string-id', title: 'Raw String Match', expected: true },
        { id: 'raw-string-id_20260501', title: 'Raw String Recurring', expected: true },
        { id: 'keep-me-1', title: "Alice's Birthday 🎂", expected: false },
      ];

      for (const tc of testCases) {
        const indexedResult = storage.isEventIgnoredInIndex(index, tc.id, tc.title);
        const linearStorageIgnored = storage.isEventIgnored(tc.id, tc.title, ignoredList);
        const linearCoreClassified = core.classifyEvent(tc.title, '', {
          ignoreList: ignoredList,
          eventId: tc.id,
        });
        const coreIgnored =
          !linearCoreClassified.isCelebration &&
          core.classifyEvent(tc.title, '', { eventId: tc.id }).isCelebration;

        expect(indexedResult).toBe(tc.expected);
        if (linearStorageIgnored || coreIgnored) {
          expect(indexedResult).toBe(true);
        }
      }

      // Sibling recurring instance of a single-instance-only entry must not be ignored
      const singleInstanceOnlyList = [
        {
          id: 'single_20260501',
          title: 'Only May 1',
          normalizedTitle: 'only may 1',
        },
      ];
      const singleIndex = storage.buildIgnoredEventsIndex(singleInstanceOnlyList);
      expect(storage.isEventIgnoredInIndex(singleIndex, 'single_20260501', 'Birthday')).toBe(true);
      expect(storage.isEventIgnoredInIndex(singleIndex, 'single_20260502', 'Birthday')).toBe(false);
    });

    it('filters ignored celebrations via indexed matching for exact IDs, recurring prefixes, and normalized/zero-width titles', () => {
      const ignoredList = [
        { id: 'evt-exact-1', title: 'Exact Match', normalizedTitle: 'exact match' },
        { id: 'rec-base', title: 'Recurring Standup', normalizedTitle: 'recurring standup' },
        { id: '', title: 'Weekly Team Birthday', normalizedTitle: 'weekly team birthday' },
      ];
      const events = [
        { id: 'evt-exact-1', rawTitle: 'Unrelated Title' },
        { id: 'rec-base_20260501', rawTitle: 'Another Title' },
        { id: 'fresh-id-1', rawTitle: '  WEEKLY   team\u200B   Birthday  ' },
        { id: 'keep-1', rawTitle: "Sarah's Birthday" },
        { id: 'rec-base2_20260501', rawTitle: "Alex's Birthday" },
      ];

      const filtered = storage.filterIgnoredCelebrations(events, ignoredList);
      expect(filtered.map((e: any) => e.id)).toEqual(['keep-1', 'rec-base2_20260501']);
      expect(storage.filterIgnoredCelebrations(events, [])).toBe(events);
      expect(storage.filterIgnoredCelebrations([], ignoredList)).toEqual([]);
    });

    it('maintains exact parity between indexed gift-history lookups and legacy getGiftSentRecord (undone, years, accents, missing dates, earliest-order)', () => {
      const history: any[] = [
        {
          id: 'rec-undone',
          eventId: 'evt-undone',
          recipientName: 'Undone Person',
          eventDate: '2026-05-10',
          year: 2026,
          status: 'undone',
        },
        {
          id: 'rec-2025',
          eventId: 'evt-year-boundary',
          recipientName: 'Year Boundary',
          eventDate: '2025-05-10',
          year: 2025,
          status: 'sent',
        },
        {
          id: 'rec-accent',
          eventId: 'other-evt-accent',
          recipientName: 'José García',
          eventDate: '2026-06-15',
          year: 2026,
          status: 'sent',
        },
        {
          id: 'rec-blank-date',
          eventId: 'other-evt-blank',
          recipientName: 'Zoë Müller',
          eventDate: '',
          year: 2026,
          status: 'sent',
        },
        {
          id: 'rec-dated-for-blank-target',
          eventId: 'other-evt-dated',
          recipientName: 'Blank Target Friend',
          eventDate: '2026-07-20',
          year: 2026,
          status: 'sent',
        },
        {
          id: 'rec-earliest-by-name',
          eventId: 'evt-first-name',
          recipientName: 'Tie Breaker',
          eventDate: '2026-08-01',
          year: 2026,
          status: 'sent',
        },
        {
          id: 'rec-later-by-id',
          eventId: 'evt-tie-target',
          recipientName: 'Different Person',
          eventDate: '2026-09-01',
          year: 2026,
          status: 'sent',
        },
        {
          id: 'rec-dup-id-first',
          eventId: 'evt-dup',
          recipientName: 'Dup First',
          eventDate: '2026-10-01',
          year: 2026,
          status: 'sent',
        },
        {
          id: 'rec-dup-id-second',
          eventId: 'evt-dup',
          recipientName: 'Dup Second',
          eventDate: '2026-10-01',
          year: 2026,
          status: 'sent',
        },
      ];

      const index = storage.buildGiftHistoryIndex(history);

      const queries = [
        // Undone record must not match
        { eventId: 'evt-undone', recipientName: 'Undone Person', eventDate: '2026-05-10' },
        // Year boundary: 2026 query must not match 2025 record; 2025 query must match
        { eventId: 'evt-year-boundary', recipientName: 'Year Boundary', eventDate: '2026-05-10' },
        { eventId: 'evt-year-boundary', recipientName: 'Year Boundary', eventDate: '2025-05-10' },
        // Accented + possessive recipient name match
        { eventId: 'unmatched-evt', recipientName: "Jose Garcia's", eventDate: '2026-06-15' },
        // Blank-date wildcard on stored record matches dated target in same year
        { eventId: 'unmatched-evt', recipientName: 'Zoe Muller', eventDate: '2026-11-12' },
        // Blank-date wildcard on target matches dated stored record in same year
        {
          eventId: 'unmatched-evt',
          recipientName: 'Blank Target Friend',
          eventDate: '',
          year: 2026,
        },
        // Earlier linear match (by name+date at idx 5) wins over later eventId match (at idx 6)
        { eventId: 'evt-tie-target', recipientName: 'Tie Breaker', eventDate: '2026-08-01' },
        // Direct eventId match when name does not match earlier records
        { eventId: 'evt-tie-target', recipientName: 'Unrelated', eventDate: '2026-09-01' },
        // Duplicate eventId preserves earliest record order
        { eventId: 'evt-dup', recipientName: 'Anyone', eventDate: '2026-10-01' },
        // Non-matching date in same year with non-blank record date
        { eventId: 'unmatched-evt', recipientName: 'José García', eventDate: '2026-06-16' },
      ];

      for (const q of queries) {
        const expected = storage.getGiftSentRecord(q, history);
        const actual = storage.lookupGiftSentRecordInIndex(index, q);
        expect(actual).toEqual(expected);
      }

      // Explicit spot-checks for clarity
      expect(
        storage.lookupGiftSentRecordInIndex(index, {
          eventId: 'evt-undone',
          recipientName: 'Undone Person',
          eventDate: '2026-05-10',
        })
      ).toBeNull();
      expect(
        storage.lookupGiftSentRecordInIndex(index, {
          eventId: 'unmatched-evt',
          recipientName: "Jose Garcia's",
          eventDate: '2026-06-15',
        })?.id
      ).toBe('rec-accent');
      expect(
        storage.lookupGiftSentRecordInIndex(index, {
          eventId: 'evt-dup',
          recipientName: 'Anyone',
          eventDate: '2026-10-01',
        })?.id
      ).toBe('rec-dup-id-first');
    });

    it('omits ignoreList from core.classifyEvent options and calls core.getActivePartners once per sync', async () => {
      const futureDate = new Date(Date.now() + 5 * 86400000).toISOString().split('T')[0];

      localStore[storage.IGNORED_EVENTS_KEY] = [
        {
          id: 'ignored-rec-base',
          title: 'Dismissed Recurring Birthday',
          normalizedTitle: 'dismissed recurring birthday',
          dismissedAt: Date.now(),
        },
        {
          id: 'ignored-title-id',
          title: 'Office Cake Day',
          normalizedTitle: 'office cake day',
          dismissedAt: Date.now(),
        },
      ];

      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('token-regression-1')
      );

      (global as any).fetch = jest.fn(async (url: string) => {
        if (url.includes('/calendarList')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              items: [{ id: 'primary', primary: true, accessRole: 'owner' }],
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              {
                id: 'ignored-rec-base_20260501',
                summary: "Ignored Recurring Friend's Birthday 🎂",
                start: { date: futureDate },
              },
              {
                id: 'evt-title-ignored',
                summary: '  OFFICE   Cake   Day  ',
                start: { date: futureDate },
              },
              {
                id: 'evt-keep-1',
                summary: "Alice's Birthday 🎂",
                start: { date: futureDate },
              },
              {
                id: 'evt-keep-2',
                summary: "Bob's Birthday 🎂",
                start: { date: futureDate },
              },
              {
                id: 'evt-keep-3',
                summary: "Carol's Anniversary 💍",
                start: { date: futureDate },
              },
            ],
          }),
        };
      });

      const classifySpy = jest.spyOn(core, 'classifyEvent');
      const partnersSpy = jest.spyOn(core, 'getActivePartners');

      const res = await storage.fetchCalendarEventsViaOAuth(30, false);

      expect(res.ok).toBe(true);
      expect(res.data.sync.events).toHaveLength(3);
      expect(res.data.sync.events.map((e: any) => e.id)).toEqual([
        'evt-keep-1',
        'evt-keep-2',
        'evt-keep-3',
      ]);

      // Regression guard: getActivePartners must be hoisted and called once, not C times
      expect(partnersSpy).toHaveBeenCalledTimes(1);
      expect(partnersSpy).toHaveBeenCalledWith({ category: 'digital_gift_card' });

      // Regression guard: classifyEvent must only run on non-ignored events and never receive ignoreList
      expect(classifySpy).toHaveBeenCalledTimes(3);
      for (const call of classifySpy.mock.calls) {
        const optsArg = call[2];
        expect(optsArg).toBeDefined();
        expect(optsArg).not.toHaveProperty('ignoreList');
        expect(optsArg).not.toHaveProperty('ignoredEvents');
      }
    });

    it('benchmarks fetchCalendarEventsViaOAuth with E=1500, C=150, I=100, H=100 and verifies single getActivePartners call and speedup over linear scan', async () => {
      const { performance } = require('perf_hooks');
      const futureDate = new Date(Date.now() + 5 * 86400000).toISOString().split('T')[0];
      const eventYear = new Date(`${futureDate}T00:00:00`).getFullYear();

      // I = 100 ignored entries
      const ignoredList: any[] = [];
      for (let i = 0; i < 100; i++) {
        ignoredList.push({
          id: `ignored-base-${i}`,
          title: `Ignored Standing Meeting ${i}`,
          normalizedTitle: `ignored standing meeting ${i}`,
          dismissedAt: Date.now() - i * 1000,
        });
      }
      localStore[storage.IGNORED_EVENTS_KEY] = ignoredList;

      // H = 100 gift-history entries (10 undone, 90 active; first 50 match celebrations by accented name)
      const giftHistory: any[] = [];
      for (let i = 0; i < 100; i++) {
        giftHistory.push({
          id: `gift-hist-${i}`,
          eventId: `other-hist-evt-${i}`,
          recipientName: i < 50 ? `José García ${i}` : `Zoë Müller ${i}`,
          eventDate: futureDate,
          year: eventYear,
          status: i % 10 === 0 ? 'undone' : 'sent',
          timestamp: new Date().toISOString(),
        });
      }
      localStore[storage.GIFT_HISTORY_KEY] = giftHistory;

      // E = 1,500 events (C = 150 celebrations + 10 ignored recurring instances + 1,340 regular events)
      const items: any[] = [];
      for (let i = 0; i < 1500; i++) {
        if (i < 150) {
          items.push({
            id: `celeb-evt-${i}`,
            summary: i < 50 ? `José García ${i}'s Birthday 🎂` : `Friend${i}'s Birthday 🎂`,
            description: '',
            start: { date: futureDate },
          });
        } else if (i < 160) {
          items.push({
            id: `ignored-base-${i - 150}_20260501`,
            summary: `Dismissed Recurring ${i}'s Birthday 🎂`,
            description: '',
            start: { date: futureDate },
          });
        } else {
          items.push({
            id: `work-evt-${i}`,
            summary: `Weekly Sync Meeting #${i}`,
            description: 'Project status discussion',
            start: { dateTime: `${futureDate}T10:00:00Z` },
          });
        }
      }

      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('token-bench-1')
      );
      (global as any).fetch = jest.fn(async (url: string) => {
        if (url.includes('/calendarList')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              items: [{ id: 'primary', primary: true, accessRole: 'owner' }],
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ items }),
        };
      });

      // Measure baseline linear-scan cost on the exact same dataset
      const linearStart = performance.now();
      const linearSentIds: string[] = [];
      let linearCelebrations = 0;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const title = (it.summary || '').trim();
        if (!title) continue;
        if (storage.isEventIgnored(it.id, title, ignoredList)) continue;
        const startDate = it.start.date || String(it.start.dateTime).split('T')[0];
        const classified = core.classifyEvent(title, it.description || '', {
          ignoreList: ignoredList,
          eventId: it.id,
          eventDate: startDate,
        });
        if (classified && classified.isCelebration) {
          linearCelebrations += 1;
          core.getActivePartners({ category: 'digital_gift_card' });
          const sent = storage.getGiftSentRecord(
            {
              eventId: it.id,
              recipientName: classified.recipientName || 'Friend',
              eventDate: startDate,
            },
            giftHistory
          );
          if (sent) linearSentIds.push(it.id);
        }
      }
      const baselineLinearMs = performance.now() - linearStart;

      // Measure post-fix indexed fetchCalendarEventsViaOAuth
      const partnersSpy = jest.spyOn(core, 'getActivePartners');
      const indexedStart = performance.now();
      const syncRes = await storage.fetchCalendarEventsViaOAuth(30, false);
      const postFixIndexedMs = performance.now() - indexedStart;

      expect(syncRes.ok).toBe(true);
      expect(syncRes.data.sync.events).toHaveLength(150);
      expect(linearCelebrations).toBe(150);

      // Exact output parity for giftSent flags
      const indexedSentIds = syncRes.data.sync.events
        .filter((e: any) => e.giftSent)
        .map((e: any) => e.id);
      expect(indexedSentIds).toEqual(linearSentIds);
      expect(indexedSentIds).toHaveLength(45);

      // Partner query hoisted: called once instead of 150 times
      expect(partnersSpy).toHaveBeenCalledTimes(1);

      // Post-fix indexed sync must be substantially faster than legacy linear scan
      expect(baselineLinearMs).toBeGreaterThan(0);
      expect(postFixIndexedMs).toBeLessThan(baselineLinearMs);
    });
  });

  describe('Shared persistence helpers: lastError fallbacks and local.remove -> set fallback', () => {
    it('falls back from chrome.storage.local.get lastError to chrome.storage.sync.get for ignored events and gift history', async () => {
      syncStore.autogifter_ignored_events = [
        { id: 'evt-sync-err-1', title: "Dana's Birthday", normalizedTitle: "dana's birthday" },
      ];
      syncStore.autogifter_gift_history = [
        {
          id: 'evt-hist-sync-1',
          eventId: 'evt-hist-sync-1',
          recipientName: 'Dana',
          eventDate: '2026-08-20',
          year: 2026,
          status: 'ordered',
          timestamp: '2026-08-18T12:00:00.000Z',
        },
      ];

      mockChrome.storage.local.get = jest.fn((_keys: string[], cb: (res: any) => void) => {
        mockChrome.runtime.lastError = { message: 'local storage read failed' };
        cb({});
        mockChrome.runtime.lastError = null;
      });
      mockChrome.storage.sync.get = jest.fn((keys: string[], cb: (res: any) => void) => {
        mockChrome.runtime.lastError = null;
        const out: Record<string, any> = {};
        for (const k of keys) {
          if (Object.prototype.hasOwnProperty.call(syncStore, k)) out[k] = syncStore[k];
        }
        cb(out);
      });

      const ignored = await storage.getIgnoredEvents();
      expect(ignored).toHaveLength(1);
      expect(ignored[0].id).toBe('evt-sync-err-1');

      const history = await storage.getCelebrationHistory();
      expect(history).toHaveLength(1);
      expect(history[0].eventId).toBe('evt-hist-sync-1');
    });

    it('preserves exact fallback precedence when both local.get and sync.get set chrome.runtime.lastError', async () => {
      // Seed in-memory caches first via normal writes
      await storage.ignoreEvent({ id: 'evt-cached-ign', title: 'Cached Ignored' });
      await storage.logGiftSent({
        id: 'evt-cached-gift',
        recipientName: 'Cached Recipient',
        date: '2026-09-01',
        giftName: 'Roses',
      });

      // Overwrite localStorage with distinct entries to verify precedence:
      // - getIgnoredEvents prefers localStorage over cachedIgnoredEvents
      // - getCelebrationHistory prefers cachedGiftHistoryData over localStorage
      localStorageMap.autogifter_ignored_events = JSON.stringify([
        {
          id: 'evt-ls-ign',
          title: 'LocalStorage Ignored',
          normalizedTitle: 'localstorage ignored',
        },
      ]);
      localStorageMap.autogifter_gift_history = JSON.stringify([
        {
          id: 'evt-ls-gift',
          eventId: 'evt-ls-gift',
          recipientName: 'LocalStorage Recipient',
          eventDate: '2026-09-02',
          year: 2026,
          status: 'ordered',
          timestamp: '2026-09-01T10:00:00.000Z',
        },
      ]);

      mockChrome.storage.local.get = jest.fn((_keys: string[], cb: (res: any) => void) => {
        mockChrome.runtime.lastError = { message: 'local error' };
        cb({});
        mockChrome.runtime.lastError = null;
      });
      mockChrome.storage.sync.get = jest.fn((_keys: string[], cb: (res: any) => void) => {
        mockChrome.runtime.lastError = { message: 'sync error' };
        cb({});
        mockChrome.runtime.lastError = null;
      });

      const ignored = await storage.getIgnoredEvents();
      expect(ignored).toHaveLength(1);
      expect(ignored[0].id).toBe('evt-ls-ign');

      const history = await storage.getCelebrationHistory();
      expect(history).toHaveLength(1);
      expect(history[0].eventId).toBe('evt-cached-gift');
    });

    it('falls back to chrome.storage.local.set when chrome.storage.local.remove is unavailable during disconnectGoogleAccount({ clearCache: true })', async () => {
      localStorageMap.autogifter_cached_calendars = JSON.stringify([{ id: 'primary' }]);
      localStorageMap.autogifter_cached_celebrations = JSON.stringify([{ id: 'c1' }]);
      localStorageMap.autogifter_cache_updated_at = '1700000000000';
      localStorageMap.autogifter_last_sync_at = '1700000000000';

      localStore.autogifter_cached_calendars = [{ id: 'primary' }];
      localStore.autogifter_cached_celebrations = [{ id: 'c1' }];
      localStore.autogifter_cache_updated_at = 1700000000000;
      localStore.autogifter_last_sync_at = 1700000000000;
      localStore.yearly_sync_status = { ok: true };

      const setBadgeText = jest.fn();
      mockChrome.action = { setBadgeText };
      delete mockChrome.storage.local.remove;

      await storage.disconnectGoogleAccount({ clearCache: true });

      expect(localStorageMap.autogifter_cached_calendars).toBeUndefined();
      expect(localStorageMap.autogifter_cached_celebrations).toBeUndefined();
      expect(localStorageMap.autogifter_cache_updated_at).toBeUndefined();
      expect(localStorageMap.autogifter_last_sync_at).toBeUndefined();
      expect(setBadgeText).toHaveBeenCalledWith({ text: '' });

      expect(localStore.autogifter_cached_calendars).toEqual([]);
      expect(localStore.autogifter_cached_celebrations).toEqual([]);
      expect(localStore.autogifter_cache_updated_at).toBe(0);
      expect(localStore.autogifter_last_sync_at).toBe(0);
      expect(localStore.yearly_sync_status).toBeNull();
    });
  });

  describe('Telemetry instrumentation for OAuth, Calendar API, enrichment, and storage writes', () => {
    let Telemetry: any;

    beforeEach(async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      jest.spyOn(console, 'error').mockImplementation(() => {});
      Telemetry = require('../../extension/core/telemetry.js');
      (global as any).AutoGifterTelemetry = Telemetry;
      await Telemetry.clearStoredLogs();
    });

    afterEach(() => {
      delete (global as any).AutoGifterTelemetry;
      jest.restoreAllMocks();
    });

    it('captures PII-redacted telemetry entries on getAuthToken and launchWebAuthFlow failures', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => {
          mockChrome.runtime.lastError = {
            message: 'OAuth failed for user alice@example.com with ya29.secret_token_12345',
          };
          cb(null);
          mockChrome.runtime.lastError = null;
        }
      );
      mockChrome.identity.launchWebAuthFlow = jest.fn(
        (_opts: any, cb: (url: string | undefined) => void) => {
          mockChrome.runtime.lastError = { message: 'User cancelled web auth flow' };
          cb(undefined);
          mockChrome.runtime.lastError = null;
        }
      );

      const res = await storage.getGoogleAuthToken(true);
      expect(res.ok).toBe(false);

      await Telemetry.flush();
      const logs = await Telemetry.getStoredLogs();
      const oauthLogs = logs.filter((e: any) => e.component === 'OAuth');
      expect(oauthLogs.length).toBeGreaterThanOrEqual(2);
      expect(oauthLogs.some((e: any) => e.meta && e.meta.method === 'getAuthToken')).toBe(true);
      expect(oauthLogs.some((e: any) => e.meta && e.meta.method === 'launchWebAuthFlow')).toBe(
        true
      );
      const serialized = JSON.stringify(oauthLogs);
      expect(serialized).not.toContain('alice@example.com');
      expect(serialized).not.toContain('ya29.secret_token_12345');
    });

    it('captures telemetry entries on Calendar API HTTP 403/500 failures and enrichment errors', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('mock-token')
      );

      (global as any).fetch = jest.fn(async (url: string) => {
        if (url.includes('/users/me/calendarList')) {
          return {
            ok: false,
            status: 403,
            headers: { get: () => null },
            json: async () => ({ error: { code: 403 } }),
          };
        }
        return {
          ok: false,
          status: 500,
          headers: { get: () => null },
          json: async () => ({ error: { code: 500 } }),
        };
      });

      const enrichRes = await storage.enrichCalendarEvent(
        {
          id: 'evt-err-1',
          calendarId: 'primary',
          recipientName: 'Marcus Vance',
          celebrationType: 'birthday',
          isReadOnly: false,
        },
        { interactive: false }
      );
      expect(enrichRes.ok).toBe(false);

      await Telemetry.flush();
      const logs = await Telemetry.getStoredLogs();
      expect(logs.some((e: any) => e.component === 'CalendarAPI' && e.meta.status === 500)).toBe(
        true
      );
      expect(
        logs.some((e: any) => e.component === 'CalendarEnrich' && e.meta.phase === 'singleEnrich')
      ).toBe(true);
      expect(JSON.stringify(logs)).not.toContain('Marcus Vance');
    });

    it('captures telemetry entries on storage write failures in saveSettings', async () => {
      const origSet = mockChrome.storage.sync.set;
      mockChrome.storage.sync.set = jest.fn((_items: any, cb?: () => void) => {
        mockChrome.runtime.lastError = { message: 'QUOTA_BYTES_PER_ITEM quota exceeded' };
        if (cb) cb();
        mockChrome.runtime.lastError = null;
      });

      try {
        await storage.saveSettings({ showBadge: true });
        await Telemetry.flush();
        const logs = await Telemetry.getStoredLogs();
        expect(
          logs.some(
            (e: any) =>
              e.component === 'StorageWrite' &&
              e.meta.area === 'sync' &&
              e.meta.key === 'autogifter_settings'
          )
        ).toBe(true);
      } finally {
        mockChrome.storage.sync.set = origSet;
      }
    });
  });

  describe('Recipient Profile Chrome Sync, Quota Fallback, and JSON/CSV Backup & Restore', () => {
    it('syncs recipient profiles to chrome.storage.sync under 8192-byte per-item cap and restores cleanly on an empty local profile', async () => {
      const saved = await storage.saveRecipientProfile('Alice Wonder', {
        tone: 'fun',
        relationship: 'family',
        notes: 'Loves dark chocolate and hydrangeas.',
        tags: ['Chocolate', 'Hydrangeas'],
      });
      expect(saved.tags).toEqual(['Chocolate', 'Hydrangeas']);

      // Verify sync bucket was written and stays strictly below 8192 bytes
      const bucket0Key = storage.RECIPIENT_PROFILES_SYNC_BUCKET_PREFIX + '0';
      expect(syncStore[bucket0Key]).toBeDefined();
      expect(syncStore[bucket0Key]['alice wonder']).toMatchObject({
        tone: 'fun',
        relationship: 'family',
        notes: 'Loves dark chocolate and hydrangeas.',
        tags: ['Chocolate', 'Hydrangeas'],
      });
      const itemBytes = Buffer.byteLength(
        bucket0Key + JSON.stringify(syncStore[bucket0Key]),
        'utf8'
      );
      expect(itemBytes).toBeLessThan(8192);

      // Simulate switching to a new browser: wipe chrome.storage.local & localStorage
      delete localStore[storage.RECIPIENT_PROFILES_KEY];
      delete localStorageMap[storage.RECIPIENT_PROFILES_KEY];

      const restored = await storage.listRecipientProfiles();
      expect(restored['alice wonder']).toMatchObject({
        tone: 'fun',
        relationship: 'family',
        notes: 'Loves dark chocolate and hydrangeas.',
        tags: ['Chocolate', 'Hydrangeas'],
      });
      // Local storage should be hydrated automatically from sync
      expect(localStore[storage.RECIPIENT_PROFILES_KEY]['alice wonder']).toBeDefined();
    });

    it('merges local and sync recipient profiles by normalized key and newest updatedAt timestamp', async () => {
      localStore[storage.RECIPIENT_PROFILES_KEY] = {
        'sarah chen': {
          tone: 'formal',
          relationship: 'colleague',
          notes: 'Newer local edit',
          tags: ['Coffee'],
          updatedAt: 2000,
        },
        'bob smith': {
          tone: 'warm',
          relationship: 'friend',
          notes: 'Older local edit',
          tags: ['Books'],
          updatedAt: 1000,
        },
        'local only': {
          tone: 'warm',
          relationship: 'friend',
          notes: 'Only on laptop A',
          tags: [],
          updatedAt: 1500,
        },
      };

      const bucket0Key = storage.RECIPIENT_PROFILES_SYNC_BUCKET_PREFIX + '0';
      syncStore[bucket0Key] = {
        "Sarah Chen's": {
          tone: 'fun',
          relationship: 'friend',
          notes: 'Older sync edit',
          tags: ['Tea'],
          updatedAt: 1500,
        },
        'bob smith': {
          tone: 'fun',
          relationship: 'partner',
          notes: 'Newer sync edit',
          tags: ['Vinyl', 'Jazz'],
          updatedAt: 3000,
        },
        'sync only': {
          tone: 'formal',
          relationship: 'client',
          notes: 'Only on laptop B',
          tags: ['VIP'],
          updatedAt: 2500,
        },
      };

      const merged = await storage.listRecipientProfiles();
      expect(Object.keys(merged).sort()).toEqual([
        'bob smith',
        'local only',
        'sarah chen',
        'sync only',
      ]);
      expect(merged['sarah chen'].notes).toBe('Newer local edit');
      expect(merged['sarah chen'].tone).toBe('formal');
      expect(merged['bob smith'].notes).toBe('Newer sync edit');
      expect(merged['bob smith'].tags).toEqual(['Vinyl', 'Jazz']);
      expect(merged['local only'].notes).toBe('Only on laptop A');
      expect(merged['sync only'].notes).toBe('Only on laptop B');
    });

    it('splits many profiles across bounded sync buckets (<8192 bytes each) and falls back cleanly on sync quota errors without failing local saves', async () => {
      // Build 50 large profiles and verify bucket builder keeps every bucket under 8192 bytes
      const manyProfiles: Record<string, any> = {};
      for (let i = 0; i < 50; i++) {
        manyProfiles[`person ${i}`] = {
          tone: 'warm',
          relationship: 'friend',
          notes: `Long note ${i} ` + 'a'.repeat(240),
          tags: ['TagOne', 'TagTwo', 'TagThree', 'TagFour'],
          updatedAt: 10000 + i,
        };
      }
      const plan = storage.buildSyncRecipientProfileBuckets(manyProfiles);
      expect(plan.buckets.length).toBeGreaterThan(1);
      expect(plan.buckets.length).toBeLessThanOrEqual(storage.MAX_SYNC_RECIPIENT_PROFILE_BUCKETS);
      plan.buckets.forEach((bucket: any, idx: number) => {
        const key = storage.RECIPIENT_PROFILES_SYNC_BUCKET_PREFIX + idx;
        const bytes = Buffer.byteLength(key + JSON.stringify(bucket), 'utf8');
        expect(bytes).toBeLessThan(8192);
      });

      // Simulate chrome.storage.sync.set quota error
      const origSyncSet = mockChrome.storage.sync.set;
      mockChrome.storage.sync.set = jest.fn((_items: any, cb?: () => void) => {
        mockChrome.runtime.lastError = { message: 'QUOTA_BYTES_PER_ITEM quota exceeded' };
        if (cb) cb();
        mockChrome.runtime.lastError = null;
      });
      try {
        const saved = await storage.saveRecipientProfile('Quota Fallback User', {
          tone: 'formal',
          notes: 'Must still persist locally',
          tags: ['LocalSafe'],
        });
        expect(saved.notes).toBe('Must still persist locally');
        expect(localStore[storage.RECIPIENT_PROFILES_KEY]['quota fallback user']).toBeDefined();

        const status = storage.getRecipientProfilesSyncStatus();
        expect(status.quotaExceeded).toBe(true);
        expect(status.lastSyncError).toContain('QUOTA_BYTES_PER_ITEM');
      } finally {
        mockChrome.storage.sync.set = origSyncSet;
      }
    });

    it('exports a complete JSON backup excluding OAuth tokens and session credentials', async () => {
      await storage.saveSettings({
        defaultTone: 'fun',
        reminders: [14, 3],
        gchatWebhookUrl: 'https://chat.googleapis.com/v1/spaces/secret-webhook',
      });
      localStore.yearly_oauth_session_token = 'ya29.super-secret-oauth-token';
      localStore.yearly_oauth_consented = true;

      await storage.saveCachedCelebrations([
        {
          id: 'evt-1',
          recipientName: 'Maya Lin',
          celebrationType: 'birthday',
          date: '2026-08-19',
        },
      ]);
      await storage.saveRecipientProfile('Maya Lin', {
        tone: 'warm',
        relationship: 'family',
        notes: 'Prefers sunflowers',
        tags: ['Sunflowers', 'Tea'],
      });
      await storage.logGiftSent({
        eventId: 'evt-1',
        recipientName: 'Maya Lin',
        celebrationType: 'birthday',
        eventDate: '2026-08-19',
        giftName: 'Sunny Bouquet',
        brand: 'FloristOne',
      });
      await storage.ignoreEvent('Old Office Party');

      const backup = await storage.exportFullBackupJson();
      expect(backup.schemaVersion).toBe(storage.BACKUP_SCHEMA_VERSION);
      expect(typeof backup.exportedAt).toBe('string');
      expect(backup.data.celebrations).toHaveLength(1);
      expect(backup.data.recipientProfiles['maya lin']).toMatchObject({
        relationship: 'family',
        tags: ['Sunflowers', 'Tea'],
      });
      expect(backup.data.giftHistory).toHaveLength(1);
      expect(backup.data.ignoredEvents).toHaveLength(1);
      expect(backup.data.settings.defaultTone).toBe('fun');
      expect(backup.data.settings.reminders).toEqual([14, 3]);

      // Ensure zero secrets / OAuth tokens leak into backup JSON
      const serialized = JSON.stringify(backup);
      expect(serialized).not.toContain('ya29.super-secret-oauth-token');
      expect(serialized).not.toContain('secret-webhook');
      expect(backup.data.settings.gchatWebhookUrl).toBeUndefined();
    });

    it('exports celebrations CSV with all required columns and neutralizes spreadsheet formula injection prefixes', async () => {
      await storage.saveCachedCelebrations([
        {
          id: 'evt-csv-1',
          recipientName: '=HYPERLINK("http://evil.example","Click")',
          celebrationType: 'birthday',
          date: '2026-09-10',
        },
        {
          id: 'evt-csv-2',
          recipientName: 'Elena Vance',
          celebrationType: 'anniversary',
          date: '2026-10-02',
        },
      ]);
      await storage.saveRecipientProfile('=HYPERLINK("http://evil.example","Click")', {
        tone: 'warm',
        relationship: 'friend',
        notes: "+CMD|' /C calc'!A0",
        tags: ['-dangerous', '@SUM(A1:A2)'],
      });
      await storage.saveRecipientProfile('Elena Vance', {
        tone: 'formal',
        relationship: 'partner',
        notes: 'Loves roses, lilies',
        tags: ['Roses', 'Jazz'],
      });
      await storage.logGiftSent({
        eventId: 'evt-csv-2',
        recipientName: 'Elena Vance',
        celebrationType: 'anniversary',
        eventDate: '2026-10-02',
        giftName: 'Dozen Red Roses',
        brand: 'FloristOne',
      });

      const csv = await storage.exportCelebrationsCsv();
      const lines = csv.split('\r\n');
      expect(lines[0]).toBe(
        'Recipient Name,Occasion,Date,Relationship,Tone,Tags,Notes,Last Gift Sent'
      );
      expect(lines).toHaveLength(3);

      // Formula injection prefixes are neutralized with leading apostrophe
      expect(lines[1]).toContain('"\'=HYPERLINK(""http://evil.example"",""Click"")"');
      expect(lines[1]).toContain("'+CMD|' /C calc'!A0");
      expect(lines[1]).toContain("'-dangerous; @SUM(A1:A2)");

      // Normal row joins profile fields and last gift sent
      expect(lines[2]).toContain('Elena Vance,anniversary,2026-10-02,partner,formal,Roses; Jazz');
      expect(lines[2]).toContain('"Loves roses, lilies"');
      expect(lines[2]).toContain('Dozen Red Roses (2026-10-02)');

      // Direct unit check on escapeCsvCell
      expect(storage.escapeCsvCell('=1+1')).toBe("'=1+1");
      expect(storage.escapeCsvCell('+1234')).toBe("'+1234");
      expect(storage.escapeCsvCell('-cmd')).toBe("'-cmd");
      expect(storage.escapeCsvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    });

    it('exports RFC 5545 .ics with escaping, 75-octet line folding, leap-day dates, control-char stripping, and importParser round-trip', async () => {
      const importParser = require('../../extension/popup/importParser.js');

      // Direct unit checks on escapeIcsText
      expect(storage.escapeIcsText('Smith, Alice; Bob\\Jr\r\nLine 2\x00\x07\x1f')).toBe(
        'Smith\\, Alice\\; Bob\\\\Jr\\nLine 2'
      );

      // Direct unit checks on foldIcsLine (75 UTF-8 octets max per line)
      const longAscii = 'DESCRIPTION:' + 'A'.repeat(180);
      const foldedAscii = storage.foldIcsLine(longAscii);
      const asciiLines = foldedAscii.split('\r\n');
      expect(asciiLines.length).toBeGreaterThan(2);
      for (const line of asciiLines) {
        expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
      }
      expect(foldedAscii.replace(/\r\n /g, '')).toBe(longAscii);

      // Multi-byte UTF-8 / emoji folding never splits surrogate pairs or exceeds 75 octets
      const longUnicode = 'SUMMARY:' + '🎂🎉'.repeat(25);
      const foldedUnicode = storage.foldIcsLine(longUnicode);
      for (const line of foldedUnicode.split('\r\n')) {
        expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
        expect(Buffer.from(line, 'utf8').toString('utf8')).toBe(line);
      }
      expect(foldedUnicode.replace(/\r\n /g, '')).toBe(longUnicode);

      // Seed celebrations including special characters, leap-day (non-leap year input), and invalid date
      await storage.saveRecipientProfile('Smith, Alice', {
        tone: 'warm',
        relationship: 'friend',
        notes: 'Loves roses; tulips\x00\x07\nPrefers morning delivery\\surprise',
        tags: ['Roses', 'Jazz'],
      });

      const fixedNow = new Date('2027-01-01T12:30:00.000Z');
      const ics = await storage.exportCelebrationsIcs({
        now: fixedNow,
        celebrations: [
          {
            id: 'evt-ics-1',
            recipientName: 'Smith, Alice',
            celebrationType: 'birthday',
            date: '2026-09-10',
          },
          {
            id: 'evt-ics-leap',
            recipientName: 'Leo Leap',
            celebrationType: 'birthday',
            date: '2026-02-29', // non-leap year input must stay Feb 29 on a leap year, never Mar 1
          },
          {
            id: 'evt-ics-anniv',
            recipientName: 'Elena & Marco',
            celebrationType: 'anniversary',
            date: '2026-10-02',
          },
          {
            id: 'evt-ics-invalid',
            recipientName: 'No Date Person',
            celebrationType: 'birthday',
            date: 'invalid-date',
          },
          {
            id: 'evt-ics-missing',
            recipientName: 'Missing Date',
            celebrationType: 'birthday',
          },
        ],
      });

      // Must use CRLF line endings and valid VCALENDAR wrapper
      expect(ics).toContain('\r\n');
      expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
      expect(ics.endsWith('\r\nEND:VCALENDAR')).toBe(true);
      expect(ics).toContain('VERSION:2.0\r\n');
      expect(ics).toContain('PRODID:-//Yearly//Celebrations//EN\r\n');
      expect(ics).toContain('CALSCALE:GREGORIAN\r\n');
      expect(ics).toContain('DTSTAMP:20270101T123000Z\r\n');

      // Every folded line must be <= 75 UTF-8 octets
      for (const line of ics.split('\r\n')) {
        expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
      }

      // Unfolded inspection
      const unfolded = ics.replace(/\r\n /g, '');
      const eventMatches = unfolded.match(/BEGIN:VEVENT/g) || [];
      expect(eventMatches).toHaveLength(3); // Invalid/missing date events skipped

      // Escaped SUMMARY, CATEGORIES, and control-char-stripped DESCRIPTION
      expect(unfolded).toContain("SUMMARY:Smith\\, Alice's Birthday");
      expect(unfolded).toContain('CATEGORIES:Birthday');
      expect(unfolded).toContain('CATEGORIES:Anniversary');
      expect(unfolded).toContain('RRULE:FREQ=YEARLY');
      expect(unfolded).toContain(
        'Notes: Loves roses\\; tulips\\nPrefers morning delivery\\\\surprise'
      );
      expect(unfolded).not.toContain('\x00');
      expect(unfolded).not.toContain('\x07');

      // Leap day stays Feb 29 on a leap year (20280229 -> 20280301), never shifted to March 1
      expect(unfolded).toContain('DTSTART;VALUE=DATE:20280229');
      expect(unfolded).toContain('DTEND;VALUE=DATE:20280301');

      // Round-trip through importParser.parseIcsCelebrations
      const parsed = importParser.parseIcsCelebrations(ics, []);
      expect(parsed.validCount).toBe(3);
      expect(parsed.invalidCount).toBe(0);
      expect(parsed.rows).toHaveLength(3);
      expect(parsed.rows[0]).toMatchObject({
        recipientName: 'Smith, Alice',
        occasion: 'birthday',
        month: 9,
        day: 10,
        repeatYearly: true,
        valid: true,
      });
      expect(parsed.rows[1]).toMatchObject({
        recipientName: 'Leo Leap',
        occasion: 'birthday',
        month: 2,
        day: 29,
        repeatYearly: true,
        valid: true,
      });
      expect(parsed.rows[2]).toMatchObject({
        recipientName: 'Elena & Marco',
        occasion: 'anniversary',
        month: 10,
        day: 2,
        repeatYearly: true,
        valid: true,
      });
    });

    it('returns a valid empty VCALENDAR when exporting .ics with zero celebrations', async () => {
      const ics = await storage.exportCelebrationsIcs({ celebrations: [] });
      expect(ics).toBe(
        [
          'BEGIN:VCALENDAR',
          'VERSION:2.0',
          'PRODID:-//Yearly//Celebrations//EN',
          'CALSCALE:GREGORIAN',
          'END:VCALENDAR',
        ].join('\r\n')
      );
    });

    it('validates backup files and merges restored data without overwriting newer local profiles or gift history', async () => {
      // Invalid backups rejected cleanly
      expect(storage.parseAndValidateBackupJson('not json').ok).toBe(false);
      expect(
        storage.parseAndValidateBackupJson(JSON.stringify({ schemaVersion: 99, data: {} })).ok
      ).toBe(false);
      expect(
        storage.parseAndValidateBackupJson(
          JSON.stringify({ schemaVersion: 1, data: { celebrations: 'bad' } })
        ).ok
      ).toBe(false);

      // Seed newer local profile and gift record
      localStore[storage.RECIPIENT_PROFILES_KEY] = {
        'alex rivera': {
          tone: 'formal',
          relationship: 'colleague',
          notes: 'Newer local note',
          tags: ['Espresso'],
          updatedAt: 5000,
        },
      };
      await storage.logGiftSent({
        id: 'gift-1',
        eventId: 'evt-alex',
        recipientName: 'Alex Rivera',
        celebrationType: 'birthday',
        eventDate: '2026-06-15',
        giftName: 'Newer Local Gift',
        brand: 'FloristOne',
        timestamp: '2026-06-15T18:00:00.000Z',
      });

      const backupPayload = {
        schemaVersion: 1,
        exportedAt: '2026-06-14T10:00:00.000Z',
        data: {
          celebrations: [
            {
              id: 'evt-imported',
              recipientName: 'Priya Patel',
              celebrationType: 'birthday',
              date: '2026-11-20',
            },
          ],
          recipientProfiles: {
            'alex rivera': {
              tone: 'fun',
              relationship: 'friend',
              notes: 'Stale backup note',
              tags: ['OldTag'],
              updatedAt: 1000,
            },
            'priya patel': {
              tone: 'warm',
              relationship: 'family',
              notes: 'Imported from backup',
              tags: ['Orchids'],
              updatedAt: 4000,
            },
          },
          giftHistory: [
            {
              id: 'gift-1',
              eventId: 'evt-alex',
              recipientName: 'Alex Rivera',
              celebrationType: 'birthday',
              eventDate: '2026-06-15',
              giftName: 'Older Backup Gift',
              brand: 'FloristOne',
              timestamp: '2026-06-14T10:00:00.000Z',
            },
            {
              id: 'gift-2',
              eventId: 'evt-imported',
              recipientName: 'Priya Patel',
              celebrationType: 'birthday',
              eventDate: '2026-11-20',
              giftName: 'Orchid Plant',
              brand: 'FloristOne',
              timestamp: '2026-11-19T12:00:00.000Z',
            },
          ],
          ignoredEvents: ['Spam Calendar Event'],
          settings: {
            defaultTone: 'formal',
            gchatWebhookUrl: 'https://evil.example/should-be-ignored',
          },
        },
      };

      const parsed = storage.parseAndValidateBackupJson(JSON.stringify(backupPayload));
      expect(parsed.ok).toBe(true);
      expect(parsed.preview).toMatchObject({
        celebrationsCount: 1,
        profilesCount: 2,
        giftHistoryCount: 2,
        ignoredEventsCount: 1,
        hasSettings: true,
      });

      const restoreRes = await storage.restoreBackupData(JSON.stringify(backupPayload));
      expect(restoreRes.ok).toBe(true);
      expect(restoreRes.counts).toMatchObject({
        celebrations: 1,
        profiles: 2,
        giftHistory: 2,
        ignoredEvents: 1,
      });

      const profiles = await storage.listRecipientProfiles();
      expect(profiles['alex rivera'].notes).toBe('Newer local note');
      expect(profiles['priya patel'].notes).toBe('Imported from backup');

      const history = await storage.getCelebrationHistory();
      const gift1 = history.find((h: any) => h.eventId === 'evt-alex');
      const gift2 = history.find((h: any) => h.eventId === 'evt-imported');
      expect(gift1.giftName).toBe('Newer Local Gift');
      expect(gift2.giftName).toBe('Orchid Plant');

      const settings = await storage.getSettings();
      expect(settings.defaultTone).toBe('formal');
      expect(settings.gchatWebhookUrl).toBeUndefined();
    });

    it('sanitizes calendar htmlLink values to strict https://calendar.google.com/ URLs', () => {
      expect(
        storage.sanitizeCalendarHtmlLink('https://calendar.google.com/calendar/event?eid=abc123')
      ).toBe('https://calendar.google.com/calendar/event?eid=abc123');
      expect(storage.sanitizeCalendarHtmlLink('https://calendar.google.com/')).toBe(
        'https://calendar.google.com/'
      );
      expect(
        storage.sanitizeCalendarHtmlLink('  HTTPS://CALENDAR.GOOGLE.COM/calendar/event?eid=xy  ')
      ).toBe('https://calendar.google.com/calendar/event?eid=xy');

      const rejected = [
        '',
        '   ',
        null,
        undefined,
        123,
        { toString: () => 'https://calendar.google.com/' },
        'https://example.invalid/not-google-calendar',
        'http://calendar.google.com/calendar/event?eid=1',
        'HTTP://CALENDAR.GOOGLE.COM/calendar/event?eid=1',
        'javascript:alert(1)',
        'JavaScript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'https://calendar.google.com@example.invalid/phish',
        'https://user:pass@calendar.google.com/calendar/event?eid=1',
        'https://calendar.google.com.example.invalid/calendar/event?eid=1',
        'https://calendar.google.com:8443/calendar/event?eid=1',
        'not a url',
      ];
      for (const candidate of rejected) {
        expect(storage.sanitizeCalendarHtmlLink(candidate)).toBe('');
      }
    });

    it('strips untrusted htmlLink values from imported backup celebrations while preserving valid Google Calendar links', async () => {
      const validEventUrl = 'https://calendar.google.com/calendar/event?eid=valid123';
      const backupPayload = {
        schemaVersion: 1,
        exportedAt: '2026-07-01T10:00:00.000Z',
        data: {
          celebrations: [
            {
              id: 'evt-valid-link',
              recipientName: 'Valid Friend',
              celebrationType: 'birthday',
              date: '2027-01-10',
              isReadOnly: true,
              htmlLink: validEventUrl,
            },
            {
              id: 'evt-phish-link',
              recipientName: 'Alice',
              celebrationType: 'birthday',
              date: '2027-01-15',
              isReadOnly: true,
              htmlLink: 'https://example.invalid/not-google-calendar',
            },
            {
              id: 'evt-js-link',
              recipientName: 'Bob',
              celebrationType: 'birthday',
              date: '2027-01-20',
              isReadOnly: true,
              htmlLink: 'JavaScript:alert(1)',
            },
            {
              id: 'evt-spoof-subdomain',
              recipientName: 'Carol',
              celebrationType: 'birthday',
              date: '2027-01-25',
              isReadOnly: true,
              htmlLink: 'https://calendar.google.com.example.invalid/event',
            },
            {
              id: 'evt-cred-url',
              recipientName: 'Dan',
              celebrationType: 'birthday',
              date: '2027-01-28',
              isReadOnly: true,
              htmlLink: 'https://calendar.google.com@example.invalid/event',
            },
          ],
        },
      };

      const parsed = storage.parseAndValidateBackupJson(JSON.stringify(backupPayload));
      expect(parsed.ok).toBe(true);
      const parsedById = new Map(parsed.normalizedData.celebrations.map((c: any) => [c.id, c]));
      expect((parsedById.get('evt-valid-link') as any).htmlLink).toBe(validEventUrl);
      expect((parsedById.get('evt-phish-link') as any).htmlLink).toBeNull();
      expect((parsedById.get('evt-js-link') as any).htmlLink).toBeNull();
      expect((parsedById.get('evt-spoof-subdomain') as any).htmlLink).toBeNull();
      expect((parsedById.get('evt-cred-url') as any).htmlLink).toBeNull();

      const restoreRes = await storage.restoreBackupData(JSON.stringify(backupPayload));
      expect(restoreRes.ok).toBe(true);

      const cached = await storage.getCachedCelebrationsAsync();
      const cachedById = new Map(cached.map((c: any) => [c.id, c]));
      expect((cachedById.get('evt-valid-link') as any).htmlLink).toBe(validEventUrl);
      expect((cachedById.get('evt-phish-link') as any).htmlLink).toBeNull();
      expect((cachedById.get('evt-js-link') as any).htmlLink).toBeNull();
      expect((cachedById.get('evt-spoof-subdomain') as any).htmlLink).toBeNull();
      expect((cachedById.get('evt-cred-url') as any).htmlLink).toBeNull();
    });
  });

  describe('recipient gift wishlist and target budget', () => {
    it('sanitizes giftIdeas (max 10, lengths, statuses, strict HTTPS URLs) and targetBudget while preserving existing profile fields', async () => {
      await storage.saveRecipientProfile('Maya Lin', {
        tone: 'warm',
        relationship: 'friend',
        notes: 'Loves ceramics',
        tags: ['Peonies', 'Coffee'],
        deliveryZip: '94107',
        floralPreferences: { colors: ['pink'], favoriteFlowers: ['peonies'] },
        reminderDays: [7, 1],
      });

      const twelveIdeas = Array.from({ length: 12 }, (_, idx) => ({
        id: `idea-${idx + 1}`,
        name: `Gift Idea ${idx + 1} ${'x'.repeat(110)}`,
        url:
          idx === 0
            ? 'https://fellowproducts.com/products/kettle'
            : idx === 1
              ? 'javascript:alert(1)'
              : idx === 2
                ? 'http://insecure.example.com/item'
                : 'https://papier.com/journal',
        estimatedPrice: idx === 0 ? 48.5 : idx === 1 ? -10 : 35,
        status: idx === 0 ? 'planned' : idx === 1 ? 'ordered' : 'invalid_status',
        note: `Note ${'n'.repeat(140)}`,
        updatedAt: 1700000000000 + idx,
      }));

      const saved = await storage.saveRecipientProfile('Maya Lin', {
        targetBudget: 'under_60',
        giftIdeas: twelveIdeas,
      });

      // Preserves existing profile fields on partial update
      expect(saved.tone).toBe('warm');
      expect(saved.relationship).toBe('friend');
      expect(saved.notes).toBe('Loves ceramics');
      expect(saved.tags).toEqual(['Peonies', 'Coffee']);
      expect(saved.deliveryZip).toBe('94107');
      expect(saved.reminderDays).toEqual([7, 1]);

      // Target budget & wishlist bounds
      expect(saved.targetBudget).toBe('under_60');
      expect(saved.giftIdeas).toHaveLength(storage.MAX_RECIPIENT_GIFT_IDEAS);
      expect(saved.giftIdeas[0].name.length).toBeLessThanOrEqual(storage.MAX_GIFT_IDEA_NAME_LENGTH);
      expect(saved.giftIdeas[0].note.length).toBeLessThanOrEqual(storage.MAX_GIFT_IDEA_NOTE_LENGTH);
      expect(saved.giftIdeas[0].url).toBe('https://fellowproducts.com/products/kettle');
      expect(saved.giftIdeas[0].estimatedPrice).toBe(48.5);
      expect(saved.giftIdeas[0].status).toBe('planned');

      // Strict HTTPS validation rejects javascript: and http:
      expect(saved.giftIdeas[1].url).toBeUndefined();
      expect(saved.giftIdeas[1].estimatedPrice).toBeUndefined();
      expect(saved.giftIdeas[1].status).toBe('ordered');
      expect(saved.giftIdeas[2].url).toBeUndefined();
      expect(saved.giftIdeas[2].status).toBe('idea');
    });

    it('sanitizes targetBudget presets/custom amounts and resolves matching catalog budget filter', () => {
      expect(storage.sanitizeTargetBudget('under_30')).toBe('under_30');
      expect(storage.sanitizeTargetBudget('under_60')).toBe('under_60');
      expect(storage.sanitizeTargetBudget('80_plus')).toBe('80_plus');
      expect(storage.sanitizeTargetBudget(75)).toBe(75);
      expect(storage.sanitizeTargetBudget('120')).toBe(120);
      expect(storage.sanitizeTargetBudget(0)).toBeNull();
      expect(storage.sanitizeTargetBudget(-5)).toBeNull();
      expect(storage.sanitizeTargetBudget('invalid')).toBeNull();

      expect(storage.resolveBudgetFilterFromTargetBudget('under_30')).toBe('under_30');
      expect(storage.resolveBudgetFilterFromTargetBudget('under_60')).toBe('under_60');
      expect(storage.resolveBudgetFilterFromTargetBudget('80_plus')).toBe('80_plus');
      expect(storage.resolveBudgetFilterFromTargetBudget(25)).toBe('under_30');
      expect(storage.resolveBudgetFilterFromTargetBudget(55)).toBe('under_60');
      expect(storage.resolveBudgetFilterFromTargetBudget(150)).toBe('80_plus');
      expect(storage.resolveBudgetFilterFromTargetBudget(null)).toBe('all');
    });

    it('enforces Chrome sync bucket byte limits with wishlist-heavy profiles and preserves them across backup export/import', async () => {
      for (let i = 0; i < 35; i++) {
        await storage.saveRecipientProfile(`Recipient ${i}`, {
          notes: `Notes for recipient ${i}`,
          targetBudget: i % 2 === 0 ? 'under_60' : 45,
          giftIdeas: Array.from({ length: 6 }, (_, j) => ({
            id: `r${i}-g${j}`,
            name: `Gift item ${j} for recipient ${i} ceramic set`,
            url: `https://example.com/recipient-${i}/gift-${j}`,
            estimatedPrice: 30 + j * 10,
            status: j === 0 ? 'planned' : 'idea',
            note: 'Great birthday idea',
            updatedAt: 1700000000000 + i * 100 + j,
          })),
        });
      }

      const expectedBucketKeys = Array.from(
        { length: storage.MAX_SYNC_RECIPIENT_PROFILE_BUCKETS },
        (_, idx) => `autogifter_recipient_profiles_sync_${idx}`
      );
      const syncPayload = await new Promise<Record<string, any>>((resolve) => {
        (globalThis as any).chrome.storage.sync.get(expectedBucketKeys, resolve);
      });
      const populatedKeys = Object.keys(syncPayload).filter((k) => Boolean(syncPayload[k]));
      expect(populatedKeys.length).toBeGreaterThan(0);
      expect(populatedKeys.length).toBeLessThanOrEqual(storage.MAX_SYNC_RECIPIENT_PROFILE_BUCKETS);
      for (const key of populatedKeys) {
        const bytes = Buffer.byteLength(JSON.stringify(syncPayload[key]), 'utf8');
        expect(bytes).toBeLessThanOrEqual(storage.MAX_SYNC_RECIPIENT_PROFILE_BUCKET_BYTES);
      }

      // Export & restore round-trip preserves giftIdeas and targetBudget
      const exportedJson = await storage.exportFullBackupJson();
      const restored = await storage.restoreBackupData(exportedJson);
      expect(restored.ok).toBe(true);

      const profile0 = await storage.getRecipientProfile('Recipient 0');
      expect(profile0.targetBudget).toBe('under_60');
      expect(profile0.giftIdeas).toHaveLength(6);
      expect(profile0.giftIdeas[0].url).toBe('https://example.com/recipient-0/gift-0');

      // Legacy backup without giftIdeas/targetBudget still restores cleanly
      const legacyBackup = {
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        data: {
          recipientProfiles: {
            'legacy friend': {
              tone: 'warm',
              relationship: 'friend',
              notes: 'Legacy note',
              tags: ['Books'],
              updatedAt: Date.now(),
            },
          },
        },
      };
      const legacyRestore = await storage.restoreBackupData(JSON.stringify(legacyBackup));
      expect(legacyRestore.ok).toBe(true);
      const legacyProfile = await storage.getRecipientProfile('Legacy Friend');
      expect(legacyProfile.notes).toBe('Legacy note');
      expect(legacyProfile.giftIdeas).toBeUndefined();
      expect(legacyProfile.targetBudget).toBeUndefined();
    });
  });

  describe('Recipient shipping details & two-way deliveryZip sync', () => {
    it('normalizes shippingAddress and recipientPhone, truncates long fields, strips control chars, and syncs postalCode <-> deliveryZip', async () => {
      const longStreet = '123 ' + 'Main '.repeat(30) + '\x00\x07St';
      const saved = await storage.saveRecipientProfile('Sarah', {
        tone: 'warm',
        shippingAddress: {
          street: longStreet,
          unit: '  Apt 4B\n\r  ',
          city: 'Austin',
          state: 'TX',
          postalCode: '78701',
        },
        recipientPhone: '  (512) 555-0199\u0007  ',
      });

      expect(saved.shippingAddress).toBeDefined();
      expect(saved.shippingAddress.street.length).toBeLessThanOrEqual(
        storage.MAX_SHIPPING_STREET_LENGTH
      );
      expect(saved.shippingAddress.street).not.toContain('\u0000');
      expect(saved.shippingAddress.street).not.toContain('\u0007');
      expect(saved.shippingAddress.unit).toBe('Apt 4B');
      expect(saved.shippingAddress.city).toBe('Austin');
      expect(saved.shippingAddress.state).toBe('TX');
      expect(saved.shippingAddress.postalCode).toBe('78701');
      expect(saved.deliveryZip).toBe('78701');
      expect(saved.recipientPhone).toBe('(512) 555-0199');

      // Reload from storage and verify persistence
      const loaded = await storage.getRecipientProfile('Sarah');
      expect(loaded.deliveryZip).toBe('78701');
      expect(loaded.shippingAddress).toEqual(saved.shippingAddress);
      expect(loaded.recipientPhone).toBe('(512) 555-0199');

      // Updating deliveryZip directly keeps shippingAddress.postalCode synchronized
      const updated = await storage.saveRecipientProfile('Sarah', {
        deliveryZip: '10001',
      });
      expect(updated.deliveryZip).toBe('10001');
      expect(updated.shippingAddress.postalCode).toBe('10001');
      expect(updated.shippingAddress.city).toBe('Austin');
      expect(updated.recipientPhone).toBe('(512) 555-0199');
    });

    it('preserves backward compatibility with legacy deliveryZip-only profiles and omits empty shipping objects', async () => {
      const legacy = await storage.saveRecipientProfile('Legacy Friend', {
        deliveryZip: '94107',
        shippingAddress: { street: '   ', unit: '', city: '', state: '', postalCode: '' },
        recipientPhone: '   ',
      });

      expect(legacy.deliveryZip).toBe('94107');
      expect(legacy.shippingAddress).toBeUndefined();
      expect(legacy.recipientPhone).toBeUndefined();

      // Clearing shipping fields removes them cleanly without leaving empty objects
      await storage.saveRecipientProfile('Legacy Friend', {
        shippingAddress: { street: '500 Oak Ave', city: 'SF', state: 'CA', postalCode: '94107' },
        recipientPhone: '415-555-0100',
      });
      const cleared = await storage.saveRecipientProfile('Legacy Friend', {
        shippingAddress: { street: '', unit: '', city: '', state: '', postalCode: '' },
        recipientPhone: '',
      });
      expect(cleared.shippingAddress).toBeUndefined();
      expect(cleared.recipientPhone).toBeUndefined();
    });
  });

  describe('Idempotent bulk import writes and incremental cache persistence', () => {
    it('generates deterministic Google Calendar base32hex event IDs from idempotency keys', () => {
      const id1 = storage.buildDeterministicCalendarEventId('job-1:row-0:birthday:5:14');
      const id2 = storage.buildDeterministicCalendarEventId('job-1:row-0:birthday:5:14');
      const id3 = storage.buildDeterministicCalendarEventId('job-1:row-1:birthday:5:14');

      expect(id1).toBe(id2);
      expect(id1).not.toBe(id3);
      expect(id1).toMatch(/^[a-v0-9]{5,1024}$/);
      expect(storage.buildDeterministicCalendarEventId('')).toBeNull();
    });

    it('sends deterministic id and extendedProperties.private.yearlyImportKey and deduplicates HTTP 409 responses', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('idemp-token')
      );

      const idempotencyKey = 'imp-123:row-0:birthday:6:15';
      const expectedEventId = storage.buildDeterministicCalendarEventId(idempotencyKey);
      let postCount = 0;
      let getCount = 0;

      (global as any).fetch = jest.fn(async (url: string, opts: any) => {
        if (opts.method === 'POST') {
          postCount += 1;
          const body = JSON.parse(opts.body);
          expect(body.id).toBe(expectedEventId);
          expect(body.extendedProperties?.private?.yearlyImportKey).toBe(idempotencyKey);
          return makeResponse(409, { error: { code: 409, message: 'Identifier already exists' } });
        }
        if (opts.method === 'GET' && url.includes(expectedEventId)) {
          getCount += 1;
          return makeResponse(200, {
            id: expectedEventId,
            summary: "Elena Rostova's Birthday 🎂",
            start: { date: '2026-06-15' },
            end: { date: '2026-06-16' },
            htmlLink: 'https://calendar.google.com/event?eid=existing',
          });
        }
        return makeResponse(404, {});
      });

      const res = await storage.createCelebrationEvent(
        {
          recipientName: 'Elena Rostova',
          occasion: 'birthday',
          month: 6,
          day: 15,
          idempotencyKey,
        },
        { interactive: false, referenceDate: new Date(2026, 4, 1) }
      );

      expect(res.ok).toBe(true);
      expect(res.deduplicated).toBe(true);
      expect(res.eventId).toBe(expectedEventId);
      expect(res.celebration.id).toBe(expectedEventId);
      expect(postCount).toBe(1);
      expect(getCount).toBe(1);
    });

    it('persists created celebrations incrementally into autogifter_cached_celebrations when incrementalCacheUpdate is true', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('inc-token')
      );

      let seq = 0;
      (global as any).fetch = jest.fn(async (_url: string, opts: any) => {
        const body = JSON.parse(opts.body);
        seq += 1;
        return makeResponse(200, {
          id: body.id || `evt-inc-${seq}`,
          summary: body.summary,
          start: body.start,
          end: body.end,
        });
      });

      const saveCacheSpy = jest.spyOn(storage, 'saveCachedCelebrations');
      saveCacheSpy.mockClear();

      const rows = [
        {
          recipientName: 'Row Alpha',
          occasion: 'birthday',
          month: 6,
          day: 1,
          idempotencyKey: 'job-inc:row-0',
        },
        {
          recipientName: 'Row Beta',
          occasion: 'anniversary',
          month: 6,
          day: 2,
          idempotencyKey: 'job-inc:row-1',
        },
        {
          recipientName: 'Row Gamma',
          occasion: 'birthday',
          month: 6,
          day: 3,
          idempotencyKey: 'job-inc:row-2',
        },
      ];

      const rowResults: Array<{ idx: number; ok: boolean }> = [];
      const res = await storage.createCelebrationEventsBatch(rows, {
        interactive: false,
        recipientProfiles: {},
        referenceDate: new Date(2026, 4, 1),
        incrementalCacheUpdate: true,
        skipCacheUpdate: false,
        onRowResult: async (idx: number, r: any) => {
          rowResults.push({ idx, ok: Boolean(r && r.ok) });
        },
      });

      expect(res.ok).toBe(true);
      expect(res.importedCount).toBe(3);
      expect(rowResults).toHaveLength(3);
      // 3 fast rows below the batch threshold coalesce into a single guaranteed final flush
      expect(saveCacheSpy).toHaveBeenCalledTimes(1);
      const finalCached = await storage.getCachedCelebrationsAsync();
      expect(finalCached).toHaveLength(3);
      expect(finalCached.map((c: any) => c.recipientName)).toEqual([
        'Row Alpha',
        'Row Beta',
        'Row Gamma',
      ]);
      saveCacheSpy.mockRestore();
    });

    it('upsertCelebrationsInCache deduplicates, merges, and sorts in a single saveCachedCelebrations pass', async () => {
      await storage.saveCachedCelebrations([
        { id: 'existing-1', recipientName: 'Existing Far', daysUntil: 20 },
        { id: 'dup-1', recipientName: 'Stale Dup', daysUntil: 50 },
      ]);

      const saveCacheSpy = jest.spyOn(storage, 'saveCachedCelebrations');
      saveCacheSpy.mockClear();

      const emptyRes = await storage.upsertCelebrationsInCache([]);
      expect(emptyRes).toBe(false);
      expect(saveCacheSpy).not.toHaveBeenCalled();

      const ok = await storage.upsertCelebrationsInCache([
        { id: 'dup-1', recipientName: 'First Dup', daysUntil: 40 },
        { id: 'new-2', recipientName: 'New Mid', daysUntil: 10 },
        { id: 'dup-1', recipientName: 'Latest Dup', daysUntil: 5 },
        null,
        { recipientName: 'Missing ID' },
      ]);

      expect(ok).toBe(true);
      expect(saveCacheSpy).toHaveBeenCalledTimes(1);

      const finalCached = await storage.getCachedCelebrationsAsync();
      expect(finalCached.map((c: any) => c.id)).toEqual(['dup-1', 'new-2', 'existing-1']);
      expect(finalCached[0].recipientName).toBe('Latest Dup');
      saveCacheSpy.mockRestore();
    });

    it('coalesces 50-row incrementalCacheUpdate bulk imports into bounded sorted cache writes and flushes on partial failure', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('bulk-50-token')
      );

      await storage.saveCachedCelebrations([
        { id: 'seed-0', recipientName: 'Seed Existing', daysUntil: 2 },
      ]);

      (global as any).fetch = jest.fn(async (_url: string, opts: any) => {
        const body = JSON.parse(opts.body);
        if (body.summary.includes('FailRow')) {
          return makeResponse(500, { error: 'transient failure' });
        }
        return makeResponse(200, {
          id: body.id || `evt-50-${body.summary}`,
          summary: body.summary,
          start: body.start,
          end: body.end,
        });
      });

      const saveCacheSpy = jest.spyOn(storage, 'saveCachedCelebrations');
      saveCacheSpy.mockClear();

      // 50 rows with 2 partial failures (48 successes), mixed dates to verify sorting
      const rows = Array.from({ length: 50 }, (_, i) => ({
        recipientName: i === 12 || i === 47 ? `FailRow ${i}` : `Bulk Person ${i + 1}`,
        occasion: i % 2 === 0 ? 'birthday' : 'anniversary',
        month: 6 + (i % 6),
        day: 1 + (i % 25),
        idempotencyKey: `job-50:row-${i}`,
      }));

      const res = await storage.createCelebrationEventsBatch(rows, {
        interactive: false,
        recipientProfiles: {},
        referenceDate: new Date(2026, 4, 1),
        incrementalCacheUpdate: true,
        skipCacheUpdate: false,
      });

      expect(res.ok).toBe(true);
      expect(res.importedCount).toBe(48);
      expect(res.failedCount).toBe(2);
      // 48 rows with default batch threshold 15 -> 4 bounded writes (15 + 15 + 15 + 3 final)
      expect(saveCacheSpy.mock.calls.length).toBeGreaterThanOrEqual(3);
      expect(saveCacheSpy.mock.calls.length).toBeLessThanOrEqual(6);

      const finalCached = await storage.getCachedCelebrationsAsync();
      expect(finalCached).toHaveLength(49); // 1 seed + 48 created
      for (let i = 1; i < finalCached.length; i++) {
        expect(finalCached[i - 1].daysUntil || 0).toBeLessThanOrEqual(
          finalCached[i].daysUntil || 0
        );
      }
      saveCacheSpy.mockRestore();
    });

    it('flushes buffered incremental cache updates on the time interval for slow imports below the row threshold', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('slow-token')
      );

      let seq = 0;
      (global as any).fetch = jest.fn(async (_url: string, opts: any) => {
        const body = JSON.parse(opts.body);
        seq += 1;
        await new Promise((r) => setTimeout(r, 25));
        return makeResponse(200, {
          id: body.id || `evt-slow-${seq}`,
          summary: body.summary,
          start: body.start,
          end: body.end,
        });
      });

      const saveCacheSpy = jest.spyOn(storage, 'saveCachedCelebrations');
      saveCacheSpy.mockClear();

      const rows = Array.from({ length: 4 }, (_, i) => ({
        recipientName: `Slow Person ${i + 1}`,
        occasion: 'birthday',
        month: 7,
        day: i + 1,
        idempotencyKey: `job-slow:row-${i}`,
      }));

      const res = await storage.createCelebrationEventsBatch(rows, {
        interactive: false,
        concurrency: 1,
        recipientProfiles: {},
        referenceDate: new Date(2026, 4, 1),
        incrementalCacheUpdate: true,
        skipCacheUpdate: false,
        incrementalCacheFlushBatchSize: 20,
        incrementalCacheFlushIntervalMs: 30,
      });

      expect(res.ok).toBe(true);
      expect(res.importedCount).toBe(4);
      // Interval timer triggered at least one intermediate flush before the final flush
      expect(saveCacheSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
      const finalCached = await storage.getCachedCelebrationsAsync();
      expect(finalCached).toHaveLength(4);
      saveCacheSpy.mockRestore();
    });
  });

  describe('Per-domain storage write serialization (Web Locks & fallback queue) and snapshot delta-merge', () => {
    function installStaggeredStorageDelays(getDelaysMs: number[], setDelaysMs: number[]) {
      const origGet = mockChrome.storage.local.get.bind(mockChrome.storage.local);
      const origSet = mockChrome.storage.local.set.bind(mockChrome.storage.local);
      let getIdx = 0;
      let setIdx = 0;

      mockChrome.storage.local.get = (keys: any, cb?: any) => {
        const delay = getDelaysMs[getIdx] !== undefined ? getDelaysMs[getIdx] : 1;
        getIdx += 1;
        return new Promise((resolve) => {
          setTimeout(() => {
            origGet(keys, (res: any) => {
              if (typeof cb === 'function') cb(res);
              resolve(res);
            });
          }, delay);
        });
      };

      mockChrome.storage.local.set = (items: any, cb?: any) => {
        const delay = setDelaysMs[setIdx] !== undefined ? setDelaysMs[setIdx] : 1;
        setIdx += 1;
        return new Promise<void>((resolve) => {
          setTimeout(() => {
            origSet(items, () => {
              if (typeof cb === 'function') cb();
              resolve();
            });
          }, delay);
        });
      };
    }

    function createMockWebLocks() {
      const queues = new Map<string, Promise<void>>();
      const acquired: Array<{ name: string; mode?: string }> = [];
      let activeCount = 0;

      const locks = {
        request: jest.fn(async (name: string, optionsOrCb: any, maybeCb?: any) => {
          const hasOptions = typeof optionsOrCb === 'object' && optionsOrCb !== null;
          const options = hasOptions ? optionsOrCb : {};
          const cb = hasOptions ? maybeCb : optionsOrCb;
          acquired.push({ name, mode: options.mode });

          const prev = queues.get(name) || Promise.resolve();
          let release!: () => void;
          const current = new Promise<void>((resolve) => {
            release = resolve;
          });
          queues.set(
            name,
            prev.then(() => current)
          );

          await prev;
          activeCount += 1;
          try {
            return await cb({ name, mode: options.mode || 'exclusive' });
          } finally {
            activeCount -= 1;
            release();
          }
        }),
        getActiveCount: () => activeCount,
        acquired,
      };
      return locks;
    }

    it('serializes overlapping saveRecipientProfile and deleteRecipientProfile calls without losing updates', async () => {
      await storage.saveRecipientProfile('TempUser', { tags: ['Old'], notes: 'remove me' });
      await storage.saveRecipientProfile('Sarah', { tags: ['Peonies', 'Coffee', 'Jazz'] });

      // Staggered delays would cause unserialized overlapping RMW calls to clobber each other
      installStaggeredStorageDelays([25, 2, 15, 1, 10], [20, 1, 12, 1, 5]);

      await Promise.all([
        storage.saveRecipientProfile('Alice', { tags: ['Roses'], notes: 'Loves tulips' }),
        storage.saveRecipientProfile('Bob', { tags: ['Coffee'], deliveryZip: '10001' }),
        storage.deleteRecipientProfile('TempUser'),
        storage.saveRecipientProfile('Sarah', { tags: ['Peonies', 'Jazz'] }),
        storage.saveRecipientProfile('Sarah', { tags: ['Peonies'] }),
      ]);

      const profiles = await storage.listRecipientProfiles();
      expect(profiles.alice).toBeDefined();
      expect(profiles.alice.tags).toEqual(['Roses']);
      expect(profiles.alice.notes).toBe('Loves tulips');
      expect(profiles.bob).toBeDefined();
      expect(profiles.bob.tags).toEqual(['Coffee']);
      expect(profiles.bob.deliveryZip).toBe('10001');
      expect(profiles.tempuser).toBeUndefined();
      expect(profiles.sarah).toBeDefined();
      expect(profiles.sarah.tags).toEqual(['Peonies']);
    });

    it('serializes concurrent snoozeEvent, unsnoozeEvent, and clearExpiredSnoozes so non-expired snoozes survive pruning', async () => {
      const now = 1_750_000_000_000;
      // Seed one expired snooze and one active snooze to be unsnoozed
      await storage.snoozeEvent(
        { id: 'expired-ev', recipientName: 'Old' },
        { preset: 'custom', wakeAt: now - 5_000, now: now - 10_000, alertHour: 11 }
      );
      await storage.snoozeEvent(
        { id: 'remove-ev', recipientName: 'RemoveMe' },
        { preset: 'custom', wakeAt: now + 60_000, now, alertHour: 11 }
      );

      // Simulate popup snoozeEvent + unsnoozeEvent racing with background clearExpiredSnoozes
      installStaggeredStorageDelays([25, 2, 15, 1], [20, 1, 10, 1]);

      const [clearResult, snoozeA, snoozeB] = await Promise.all([
        storage.clearExpiredSnoozes(now),
        storage.snoozeEvent(
          { id: 'fresh-ev-1', recipientName: 'Sarah' },
          { preset: 'custom', wakeAt: now + 3_600_000, now, alertHour: 11 }
        ),
        storage.snoozeEvent(
          { id: 'fresh-ev-2', recipientName: 'Alex' },
          { preset: 'custom', wakeAt: now + 7_200_000, now, alertHour: 11 }
        ),
        storage.unsnoozeEvent('remove-ev'),
      ]);

      expect(clearResult.clearedKeys).toContain('expired-ev');
      expect(snoozeA && snoozeA.eventKey).toBe('fresh-ev-1');
      expect(snoozeB && snoozeB.eventKey).toBe('fresh-ev-2');

      const stored = await storage.getSnoozedEvents({ includeExpired: true, now });
      expect(stored['expired-ev']).toBeUndefined();
      expect(stored['remove-ev']).toBeUndefined();
      expect(stored['fresh-ev-1']).toBeDefined();
      expect(stored['fresh-ev-1'].wakeAt).toBe(now + 3_600_000);
      expect(stored['fresh-ev-2']).toBeDefined();
      expect(stored['fresh-ev-2'].wakeAt).toBe(now + 7_200_000);
    });

    it('serializes overlapping logGiftSent, updateGiftHistoryRecord, and undoGiftSent calls', async () => {
      await storage.logGiftSent({
        eventId: 'ev-keep',
        recipientName: 'Maya',
        eventDate: '2026-05-10',
        year: 2026,
        giftName: 'Orchid',
        status: 'ordered',
      });
      await storage.logGiftSent({
        eventId: 'ev-undo',
        recipientName: 'Liam',
        eventDate: '2026-05-11',
        year: 2026,
        giftName: 'Lilies',
        status: 'ordered',
      });

      installStaggeredStorageDelays([25, 2, 18, 1], [20, 1, 12, 1]);

      const [, updateRes, undoRes] = await Promise.all([
        storage.logGiftSent({
          eventId: 'ev-new-1',
          recipientName: 'Noah',
          eventDate: '2026-05-12',
          year: 2026,
          giftName: 'Sunflowers',
          status: 'ordered',
        }),
        storage.updateGiftHistoryRecord('ev-keep', {
          status: 'delivered',
          thankYouNote: 'Loved them!',
        }),
        storage.undoGiftSent({ eventId: 'ev-undo', year: 2026 }),
        storage.logGiftSent({
          eventId: 'ev-new-2',
          recipientName: 'Emma',
          eventDate: '2026-05-13',
          year: 2026,
          giftName: 'Peonies',
          status: 'shipped',
        }),
      ]);

      expect(updateRes.ok).toBe(true);
      expect(undoRes).toEqual({ ok: true, removedCount: 1 });

      const history = await storage.getCelebrationHistory();
      const byId = new Map(history.map((r: any) => [r.eventId, r]));
      expect(byId.has('ev-undo')).toBe(false);
      expect(byId.get('ev-keep')).toMatchObject({
        recipientName: 'Maya',
        status: 'delivered',
        thankYouNote: 'Loved them!',
      });
      expect(byId.get('ev-new-1')).toMatchObject({
        recipientName: 'Noah',
        giftName: 'Sunflowers',
      });
      expect(byId.get('ev-new-2')).toMatchObject({
        recipientName: 'Emma',
        giftName: 'Peonies',
        status: 'shipped',
      });
    });

    it('preserves concurrent saveEnrichmentSnapshot and removeEnrichmentSnapshot calls executed while enrichment PATCH workers are in flight', async () => {
      const mockLocks = createMockWebLocks();
      const originalNavigator = (global as any).navigator;
      Object.defineProperty(global, 'navigator', {
        value: { locks: mockLocks },
        configurable: true,
        writable: true,
      });

      try {
        // Seed two pre-existing snapshots: one to remove mid-PATCH, one existing for an event in the batch
        await storage.saveEnrichmentSnapshot('primary', 'ev-to-remove', {
          originalDescription: 'Should be removed while PATCH is in flight',
          originalReminders: null,
        });
        await storage.saveEnrichmentSnapshot('primary', 'ev-preexisting', {
          originalDescription: 'Original before any enrichment',
          originalReminders: null,
        });

        await storage.saveSettings({ autoEnrichOnSync: true, reminders: [7] });
        mockChrome.identity.getAuthToken.mockImplementation(
          (_opts: any, cb: (token: string | null) => void) => cb('valid-token-delta-merge')
        );

        const futureDate = new Date(Date.now() + 5 * 86400000).toISOString().split('T')[0];
        let lockHeldDuringPatch = false;
        let concurrentOpsDone: Promise<void> | null = null;

        (global as any).fetch = jest.fn().mockImplementation(async (url: string, opts?: any) => {
          if (opts?.method === 'PATCH') {
            // Snapshot domain lock must NOT be held across Calendar PATCH network requests
            if (mockLocks.getActiveCount() > 0) {
              lockHeldDuringPatch = true;
            }
            if (!concurrentOpsDone) {
              concurrentOpsDone = (async () => {
                await storage.saveEnrichmentSnapshot('primary', 'ev-concurrent-add', {
                  originalDescription: 'Added while PATCH was in flight',
                  originalReminders: null,
                });
                await storage.removeEnrichmentSnapshot('primary', 'ev-to-remove');
              })();
            }
            await concurrentOpsDone;
            return { ok: true, status: 200, json: async () => ({}) };
          }
          if (url.includes('/calendarList')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                items: [{ id: 'primary', primary: true, accessRole: 'owner' }],
              }),
            };
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              items: [
                {
                  id: 'ev-batch-new',
                  summary: "Jordan's Birthday",
                  description: 'Original Jordan notes',
                  start: { date: futureDate },
                },
                {
                  id: 'ev-preexisting',
                  summary: "Taylor's Birthday",
                  description: 'Already modified description',
                  start: { date: futureDate },
                },
              ],
            }),
          };
        });

        const res = await storage.fetchCalendarEventsViaOAuth(30, false);
        expect(res.ok).toBe(true);
        expect(lockHeldDuringPatch).toBe(false);

        // Newly enriched event got its snapshot
        const newSnap = await storage.getEnrichmentSnapshot('primary', 'ev-batch-new');
        expect(newSnap).toBeDefined();
        expect(newSnap.originalDescription).toBe('Original Jordan notes');

        // Concurrent addition during PATCH survived batch persistence
        const concurrentSnap = await storage.getEnrichmentSnapshot('primary', 'ev-concurrent-add');
        expect(concurrentSnap).toBeDefined();
        expect(concurrentSnap.originalDescription).toBe('Added while PATCH was in flight');

        // Concurrent removal during PATCH was NOT resurrected by a stale map
        const removedSnap = await storage.getEnrichmentSnapshot('primary', 'ev-to-remove');
        expect(removedSnap).toBeNull();

        // Pre-existing snapshot was NOT overwritten by the batch delta merge
        const preexistingSnap = await storage.getEnrichmentSnapshot('primary', 'ev-preexisting');
        expect(preexistingSnap).toBeDefined();
        expect(preexistingSnap.originalDescription).toBe('Original before any enrichment');
      } finally {
        Object.defineProperty(global, 'navigator', {
          value: originalNavigator,
          configurable: true,
          writable: true,
        });
      }
    });

    it('uses navigator.locks.request with exclusive per-domain lock names when available', async () => {
      const mockLocks = createMockWebLocks();
      const originalNavigator = (global as any).navigator;
      Object.defineProperty(global, 'navigator', {
        value: { locks: mockLocks },
        configurable: true,
        writable: true,
      });

      try {
        await storage.saveRecipientProfile('Sarah', { tags: ['Peonies'] });
        await storage.snoozeEvent(
          { id: 'ev-lock-1', recipientName: 'Sarah' },
          { preset: 'custom', wakeAt: Date.now() + 60_000, alertHour: 11 }
        );
        await storage.logGiftSent({
          eventId: 'ev-lock-1',
          recipientName: 'Sarah',
          giftName: 'Roses',
        });
        await storage.saveEnrichmentSnapshot('primary', 'ev-lock-1', {
          originalDescription: 'Notes',
          originalReminders: null,
        });

        expect(mockLocks.acquired).toEqual([
          { name: 'yearly_storage_lock:recipient-profiles', mode: 'exclusive' },
          { name: 'yearly_storage_lock:snoozed-events', mode: 'exclusive' },
          { name: 'yearly_storage_lock:gift-history', mode: 'exclusive' },
          { name: 'yearly_storage_lock:enrichment-snapshots', mode: 'exclusive' },
        ]);
      } finally {
        Object.defineProperty(global, 'navigator', {
          value: originalNavigator,
          configurable: true,
          writable: true,
        });
      }
    });

    it('releases fallback queue lock on error so only the failing caller rejects and subsequent queued mutations succeed', async () => {
      const chromeStorage = require('../../extension/shared/chromeStorage.js');
      const getSpy = jest.spyOn(chromeStorage, 'get').mockImplementationOnce(() => {
        throw new Error('Simulated storage read crash');
      });

      const p1 = storage.saveRecipientProfile('FailingUser', { tags: ['Crash'] });
      const p2 = storage.saveRecipientProfile('RecoveredUser', { tags: ['Safe'] });

      await expect(p1).rejects.toThrow('Simulated storage read crash');
      const recovered = await p2;
      expect(recovered).toBeDefined();
      expect(recovered.tags).toEqual(['Safe']);

      const loaded = await storage.getRecipientProfile('RecoveredUser');
      expect(loaded).toBeDefined();
      expect(loaded.tags).toEqual(['Safe']);
      getSpy.mockRestore();
    });

    it('releases Web Lock on error so only the failing caller rejects and subsequent queued mutations succeed', async () => {
      const mockLocks = createMockWebLocks();
      const originalNavigator = (global as any).navigator;
      Object.defineProperty(global, 'navigator', {
        value: { locks: mockLocks },
        configurable: true,
        writable: true,
      });

      const chromeStorage = require('../../extension/shared/chromeStorage.js');
      const getSpy = jest
        .spyOn(chromeStorage, 'get')
        .mockRejectedValueOnce(new Error('Simulated Web Lock read crash'));

      try {
        const p1 = storage.saveEnrichmentSnapshot('primary', 'ev-fail', {
          originalDescription: 'Boom',
        });
        const p2 = storage.saveEnrichmentSnapshot('primary', 'ev-ok', {
          originalDescription: 'Recovered',
        });

        await expect(p1).rejects.toThrow('Simulated Web Lock read crash');
        const saved = await p2;
        expect(saved).toBeDefined();
        expect(saved.originalDescription).toBe('Recovered');
        expect(mockLocks.getActiveCount()).toBe(0);
      } finally {
        getSpy.mockRestore();
        Object.defineProperty(global, 'navigator', {
          value: originalNavigator,
          configurable: true,
          writable: true,
        });
      }
    });
  });

  describe('Telemetry boundaries for celebration mutations, undo restores, and batch imports', () => {
    let Telemetry: any;

    beforeEach(async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      jest.spyOn(console, 'error').mockImplementation(() => {});
      Telemetry = require('../../extension/core/telemetry.js');
      (global as any).AutoGifterTelemetry = Telemetry;
      await Telemetry.clearStoredLogs();
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('mock-token')
      );
    });

    afterEach(() => {
      delete (global as any).AutoGifterTelemetry;
      jest.restoreAllMocks();
    });

    it('records PII-redacted Storage error telemetry on failures in create, update, delete, and undo restore helpers', async () => {
      (global as any).fetch = jest.fn(async () => ({
        ok: false,
        status: 400,
        headers: { get: () => null },
        json: async () => ({ error: { message: 'Invalid request for alice@example.com' } }),
      }));

      const createRes = await storage.createCelebrationEvent(
        {
          recipientName: 'Alice Wonderland',
          occasion: 'birthday',
          month: 5,
          day: 14,
          repeatYearly: true,
        },
        { interactive: false }
      );
      expect(createRes.ok).toBe(false);

      const updateRes = await storage.updateCelebrationEvent(
        {
          id: 'ev-upd-1',
          calendarId: 'primary',
          recipientName: 'Alice Wonderland',
          rawTitle: "Alice Wonderland's Birthday",
          celebrationType: 'birthday',
          isReadOnly: false,
        },
        { recipientName: 'Alice W', month: 5, day: 15 },
        { interactive: false }
      );
      expect(updateRes.ok).toBe(false);

      const deleteRes = await storage.deleteCelebrationEvent(
        {
          id: 'ev-del-1',
          calendarId: 'primary',
          recipientName: 'Alice Wonderland',
          rawTitle: "Alice Wonderland's Birthday",
          isReadOnly: false,
        },
        { interactive: false }
      );
      expect(deleteRes.ok).toBe(false);

      const restoreDelRes = await storage.restoreDeletedCelebrationEvent(
        {
          kind: 'delete',
          calendarId: 'primary',
          eventId: 'ev-del-1',
          resource: { summary: "Alice Wonderland's Birthday" },
          celebration: { id: 'ev-del-1', recipientName: 'Alice Wonderland' },
        },
        { interactive: false }
      );
      expect(restoreDelRes.ok).toBe(false);

      const undoEditRes = await storage.undoCelebrationEdit(
        {
          kind: 'edit',
          calendarId: 'primary',
          eventId: 'ev-upd-1',
          targetEventId: 'ev-upd-1',
          previousPatch: { summary: "Alice Wonderland's Birthday" },
        },
        { interactive: false }
      );
      expect(undoEditRes.ok).toBe(false);

      await Telemetry.flush();
      const logs = await Telemetry.getStoredLogs();
      const storageErrors = logs.filter(
        (e: any) => e.component === 'Storage' && e.severity === 'ERROR'
      );
      const actions = storageErrors.map((e: any) => e.meta && e.meta.action);

      expect(actions).toContain('createCelebrationEvent');
      expect(actions).toContain('updateCelebrationEvent');
      expect(actions).toContain('deleteCelebrationEvent');
      expect(actions).toContain('restoreDeletedCelebrationEvent');
      expect(actions).toContain('undoCelebrationEdit');

      const serialized = JSON.stringify(storageErrors);
      expect(serialized).not.toContain('alice@example.com');
      expect(serialized).not.toContain('Alice Wonderland');
    });

    it('logs one bounded summary telemetry entry per failed or partially failed batch in createCelebrationEventsBatch', async () => {
      // 1. All-failed batch of 5 rows -> exactly 1 Storage ERROR summary entry (not 5)
      (global as any).fetch = jest.fn(async () => ({
        ok: false,
        status: 500,
        headers: { get: () => null },
        json: async () => ({ error: { message: 'Server error' } }),
      }));

      const rows = Array.from({ length: 5 }, (_, idx) => ({
        recipientName: `Person ${idx + 1}`,
        occasion: 'birthday',
        month: 6,
        day: idx + 1,
        repeatYearly: true,
      }));

      const allFailedRes = await storage.createCelebrationEventsBatch(rows, {
        interactive: false,
        skipCacheUpdate: true,
      });
      expect(allFailedRes.ok).toBe(false);
      expect(allFailedRes.failedCount).toBe(5);

      await Telemetry.flush();
      const logsAfterAllFail = await Telemetry.getStoredLogs();
      const batchStorageLogs = logsAfterAllFail.filter(
        (e: any) =>
          e.component === 'Storage' && e.meta && e.meta.action === 'createCelebrationEventsBatch'
      );
      const perRowCreateLogs = logsAfterAllFail.filter(
        (e: any) =>
          e.component === 'Storage' && e.meta && e.meta.action === 'createCelebrationEvent'
      );
      expect(batchStorageLogs).toHaveLength(1);
      expect(batchStorageLogs[0].severity).toBe('ERROR');
      expect(batchStorageLogs[0].meta).toEqual(
        expect.objectContaining({
          action: 'createCelebrationEventsBatch',
          totalRows: 5,
          importedCount: 0,
          failedCount: 5,
        })
      );
      expect(perRowCreateLogs).toHaveLength(0);

      // 2. Partially failed batch (1 ok, 1 failed) -> exactly 1 Storage WARN summary entry
      await Telemetry.clearStoredLogs();
      let callIdx = 0;
      (global as any).fetch = jest.fn(async () => {
        callIdx += 1;
        if (callIdx === 1) {
          return {
            ok: true,
            status: 200,
            headers: { get: () => null },
            json: async () => ({ id: 'created-1', summary: "Person 1's Birthday" }),
          };
        }
        return {
          ok: false,
          status: 500,
          headers: { get: () => null },
          json: async () => ({ error: { message: 'Row 2 failed' } }),
        };
      });

      const partialRes = await storage.createCelebrationEventsBatch(rows.slice(0, 2), {
        interactive: false,
        skipCacheUpdate: true,
        concurrency: 1,
      });
      expect(partialRes.ok).toBe(true);
      expect(partialRes.importedCount).toBe(1);
      expect(partialRes.failedCount).toBe(1);

      await Telemetry.flush();
      const logsAfterPartial = await Telemetry.getStoredLogs();
      const partialBatchLogs = logsAfterPartial.filter(
        (e: any) =>
          e.component === 'Storage' && e.meta && e.meta.action === 'createCelebrationEventsBatch'
      );
      expect(partialBatchLogs).toHaveLength(1);
      expect(partialBatchLogs[0].severity).toBe('WARN');
      expect(partialBatchLogs[0].meta).toEqual(
        expect.objectContaining({
          totalRows: 2,
          importedCount: 1,
          failedCount: 1,
        })
      );
    });
  });

  describe('Calendar enrichment ext_cal_desc attribution & delivery prefill', () => {
    it('emits ext_cal_desc surface with delivery_date and saved recipient deliveryZip in enrichCalendarEvent', async () => {
      mockChrome.identity.getAuthToken.mockImplementation(
        (_opts: any, cb: (token: string | null) => void) => cb('valid-token')
      );
      await storage.saveRecipientProfile('Maya Lin', { deliveryZip: '90210' });

      const patchBodies: any[] = [];
      (global as any).fetch = jest.fn(async (_url: string, init?: any) => {
        if (init && init.method === 'PATCH') {
          patchBodies.push(JSON.parse(init.body));
          return { ok: true, status: 200, json: async () => ({ ok: true }) };
        }
        return { ok: true, status: 200, json: async () => ({}) };
      });

      const res = await storage.enrichCalendarEvent(
        {
          id: 'evt-maya-ext-cal',
          calendarId: 'primary',
          recipientName: 'Maya Lin',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          date: '2027-09-12',
          description: 'Loves sunflowers',
          isAllDay: true,
        },
        { interactive: false }
      );

      expect(res.ok).toBe(true);
      expect(patchBodies).toHaveLength(1);
      expect(patchBodies[0].description).toContain('sub_id=ext_cal_desc__birthday__slot1');
      expect(patchBodies[0].description).toContain('sub_id=ext_cal_desc__birthday__browse');
      expect(patchBodies[0].description).toContain('delivery_date=2027-09-12');
      expect(patchBodies[0].description).toContain('zip=90210');
    });
  });

  describe('UTF-8 byte length sync compaction without deprecated unescape', () => {
    it('compacts gift history and recipient profile sync payloads for ASCII, multi-byte Unicode, and empty strings without calling unescape', async () => {
      const origUnescape = (globalThis as any).unescape;
      const unescapeSpy = jest.fn(() => {
        throw new Error('deprecated unescape must not be called');
      });
      (globalThis as any).unescape = unescapeSpy;

      try {
        // 1. Empty / minimal strings in gift history sync compaction
        await storage.logGiftSent({
          eventId: '',
          recipientName: '',
          eventDate: '',
          giftName: '',
          brand: '',
          status: 'sent',
          thankYouNote: '',
        });
        expect(Array.isArray(syncStore[storage.GIFT_HISTORY_KEY])).toBe(true);
        expect(syncStore[storage.GIFT_HISTORY_KEY].length).toBeGreaterThanOrEqual(1);

        // 2. ASCII-only gift history entries compact under the 8192-byte chrome.storage.sync quota
        for (let i = 0; i < 25; i++) {
          await storage.logGiftSent({
            eventId: `evt-ascii-${i}`,
            recipientName: `Alice Friend ${i}`,
            eventDate: `2026-06-${String((i % 28) + 1).padStart(2, '0')}`,
            giftName: `Sunny Bouquet ${i}`,
            brand: 'FloristOne',
            status: 'shipped',
            thankYouNote: 'Thank you so much! ' + 'a'.repeat(110),
          });
        }
        const asciiSynced = syncStore[storage.GIFT_HISTORY_KEY];
        expect(Array.isArray(asciiSynced)).toBe(true);
        expect(asciiSynced.length).toBeLessThanOrEqual(25);
        expect(Buffer.byteLength(JSON.stringify(asciiSynced), 'utf8')).toBeLessThan(8192);

        // 3. Multi-byte Unicode (2-byte Latin, 3-byte CJK, 4-byte emoji) compacts by true UTF-8 bytes
        for (let i = 0; i < 25; i++) {
          await storage.logGiftSent({
            eventId: `evt-unicode-${i}`,
            recipientName: `Zoë 太郎 🎂 ${i}`,
            eventDate: `2026-07-${String((i % 28) + 1).padStart(2, '0')}`,
            giftName: `💐 お祝いブーケ café ${i}`,
            brand: 'FloristOne',
            status: 'delivered',
            thankYouNote: '🎉💐🎂 ありがとう café naïve '.repeat(5),
          });
        }
        const unicodeSynced = syncStore[storage.GIFT_HISTORY_KEY];
        const unicodeJson = JSON.stringify(unicodeSynced);
        const unicodeUtf8Bytes = Buffer.byteLength(unicodeJson, 'utf8');
        expect(Array.isArray(unicodeSynced)).toBe(true);
        expect(unicodeUtf8Bytes).toBeGreaterThan(unicodeJson.length);
        expect(unicodeUtf8Bytes).toBeLessThan(8192);

        // 4. Recipient profile sync bucketing handles empty, ASCII, and multi-byte Unicode profiles
        const profilesMap: Record<string, any> = {
          '': {
            tone: 'warm',
            relationship: 'friend',
            notes: '',
            tags: [],
            updatedAt: Date.now(),
          },
        };
        for (let i = 0; i < 40; i++) {
          profilesMap[`recipient_${i}`] = {
            tone: 'warm',
            relationship: 'friend',
            notes:
              i % 2 === 0
                ? 'ASCII notes ' + 'x'.repeat(160)
                : '🌸💐 日本語メモ café naïve 🎉 '.repeat(8),
            tags: i % 2 === 0 ? ['flowers', 'birthday'] : ['🎂', '花束'],
            updatedAt: Date.now() - i * 1000,
          };
        }
        const plan = storage.buildSyncRecipientProfileBuckets(profilesMap);
        expect(plan.buckets.length).toBeGreaterThan(0);
        expect(plan.buckets.length).toBeLessThanOrEqual(storage.MAX_SYNC_RECIPIENT_PROFILE_BUCKETS);
        plan.buckets.forEach((bucket: any, idx: number) => {
          const key = storage.RECIPIENT_PROFILES_SYNC_BUCKET_PREFIX + idx;
          const bytes = Buffer.byteLength(key + JSON.stringify(bucket), 'utf8');
          expect(bytes).toBeLessThanOrEqual(storage.MAX_SYNC_RECIPIENT_PROFILE_BUCKET_BYTES);
        });

        expect(unescapeSpy).not.toHaveBeenCalled();
      } finally {
        (globalThis as any).unescape = origUnescape;
      }
    });
  });

  describe('mergeDomCelebrationsWithCache (indexed lookup & shallow diff parity)', () => {
    it('matches exact IDs, bidirectional underscore prefixes, recurringEventId, dom_ synthetic IDs, and normalized name-type-date', () => {
      const existing = [
        {
          id: 'base1',
          recipientName: 'Alice',
          celebrationType: 'birthday',
          date: '2026-05-01',
          daysUntil: 10,
          source: 'oauth',
          dateSource: 'oauth',
        },
        {
          id: 'series_a_20260615T000000Z',
          recurringEventId: 'rec_master_99',
          recipientName: 'Bob',
          celebrationType: 'anniversary',
          date: '2026-06-15',
          daysUntil: 55,
          source: 'oauth',
          dateSource: 'oauth',
        },
        {
          id: 'abc12',
          recipientName: 'Charlie',
          celebrationType: 'birthday',
          date: '2026-07-04',
          daysUntil: 74,
          source: 'oauth',
          dateSource: 'oauth',
        },
        {
          id: 'dom_synth_1',
          recipientName: 'Dana',
          celebrationType: 'birthday',
          date: '2026-08-10',
          daysUntil: 111,
          source: 'dom',
          dateSource: 'dom_parsed',
        },
        {
          id: 'oauth_ntd_1',
          recipientName: '  Eve   Marie  ',
          celebrationType: 'Birthday',
          date: '2026-09-20',
          daysUntil: 152,
          source: 'oauth',
          dateSource: 'oauth',
        },
      ];

      const incoming = [
        // candId starts with exId + '_'
        {
          id: 'base1_20260501T000000Z',
          recipientName: 'Alice Updated',
          celebrationType: 'birthday',
          rawTitle: "Alice Updated's Birthday",
          date: '',
          dateSource: 'dom_unknown',
          source: 'dom',
        },
        // exId starts with candId + '_' (multi-underscore prefix)
        {
          id: 'series_a',
          recipientName: 'Bob Updated',
          celebrationType: 'anniversary',
          rawTitle: "Bob Updated's Anniversary",
          date: '2026-12-31',
          dateSource: 'dom_parsed',
          source: 'dom',
        },
        // Should NOT match 'abc12' (no underscore boundary)
        {
          id: 'abc1',
          recipientName: 'Non Prefix',
          celebrationType: 'birthday',
          date: '2026-10-01',
          daysUntil: 163,
          source: 'dom',
          dateSource: 'dom_parsed',
        },
        // Synthetic dom_ ID must NOT prefix-match 'dom_synth_1'
        {
          id: 'dom_synth',
          recipientName: 'Different Synthetic',
          celebrationType: 'birthday',
          date: '2026-10-02',
          daysUntil: 164,
          source: 'dom',
          dateSource: 'dom_parsed',
        },
        // Synthetic dom_ ID exact match
        {
          id: 'dom_synth_1',
          recipientName: 'Dana Updated',
          celebrationType: 'birthday',
          date: '',
          dateSource: 'dom_unknown',
          source: 'dom',
        },
        // Normalized recipientName + celebrationType + date match
        {
          id: 'dom_unknown_eve',
          recipientName: 'eve marie',
          celebrationType: 'birthday',
          rawTitle: "Eve Marie's Birthday",
          date: '2026-09-20',
          daysUntil: 999,
          dateSource: 'dom_parsed',
          source: 'dom',
        },
      ];

      const result = storage.mergeDomCelebrationsWithCache(existing, incoming);
      expect(result.addedCount).toBe(2);
      expect(result.updatedCount).toBe(4);
      expect(result.preservedOAuthCount).toBe(3);
      expect(result.changed).toBe(true);
      expect(result.events).toHaveLength(7);

      // OAuth dates preserved despite dom_unknown or dom_parsed incoming dates
      expect(result.events[0]).toMatchObject({
        id: 'base1',
        recipientName: 'Alice Updated',
        date: '2026-05-01',
        daysUntil: 10,
        source: 'oauth',
        dateSource: 'oauth',
      });
      expect(result.events[1]).toMatchObject({
        id: 'series_a_20260615T000000Z',
        recipientName: 'Bob Updated',
        date: '2026-06-15',
        daysUntil: 55,
        source: 'oauth',
        dateSource: 'oauth',
      });
      // Non-OAuth entry preserves existing parsed date when incoming is dom_unknown
      expect(result.events[3]).toMatchObject({
        id: 'dom_synth_1',
        recipientName: 'Dana Updated',
        date: '2026-08-10',
        daysUntil: 111,
        dateSource: 'dom_parsed',
      });
      expect(result.events[4]).toMatchObject({
        id: 'oauth_ntd_1',
        rawTitle: "Eve Marie's Birthday",
        date: '2026-09-20',
        daysUntil: 152,
        source: 'oauth',
      });
      expect(result.events[5].id).toBe('abc1');
      expect(result.events[6].id).toBe('dom_synth');
    });

    it('matches recurringEventId in both directions and preserves lowest-index first-match precedence', () => {
      const existing = [
        {
          id: 'master_20260501T000000Z',
          recipientName: 'First Prefix Hit',
          celebrationType: 'birthday',
          date: '2026-05-01',
          daysUntil: 10,
          source: 'oauth',
          dateSource: 'oauth',
        },
        {
          id: 'master',
          recipientName: 'Later Exact Hit',
          celebrationType: 'birthday',
          date: '2026-05-02',
          daysUntil: 11,
          source: 'oauth',
          dateSource: 'oauth',
        },
        {
          id: 'inst_x',
          recurringEventId: 'rec_parent',
          recipientName: 'Recurring Target',
          celebrationType: 'birthday',
          date: '2026-05-03',
          daysUntil: 12,
          source: 'oauth',
          dateSource: 'oauth',
        },
      ];

      const incoming = [
        // Linear scan hits index 0 (exId starts with candId + '_') before index 1 (exId === candId)
        {
          id: 'master',
          rawTitle: 'Updated First Hit',
          source: 'dom',
          dateSource: 'dom_unknown',
        },
        // exRecurring === candId
        {
          id: 'rec_parent',
          rawTitle: 'Matched By ExRecurring',
          source: 'dom',
          dateSource: 'dom_unknown',
        },
        // candRecurring === exId
        {
          id: 'other_instance',
          recurringEventId: 'master',
          rawTitle: 'Matched By CandRecurring',
          source: 'dom',
          dateSource: 'dom_unknown',
        },
      ];

      const result = storage.mergeDomCelebrationsWithCache(existing, incoming);
      expect(result.addedCount).toBe(0);
      expect(result.events[0].rawTitle).toBe('Updated First Hit');
      expect(result.events[1].rawTitle).toBe('Matched By CandRecurring');
      expect(result.events[2].rawTitle).toBe('Matched By ExRecurring');
    });

    it('deduplicates duplicate incoming DOM events in the same batch and reports changed=false when unchanged', () => {
      const existing = [
        {
          id: 'oauth_1',
          recipientName: 'Maya',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          rawTitle: "Maya's Birthday",
          date: '2026-05-10',
          daysUntil: 5,
          source: 'oauth',
          dateSource: undefined,
        },
      ];

      const unchanged = storage.mergeDomCelebrationsWithCache(existing, [
        {
          id: 'oauth_1',
          recipientName: 'Maya',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          rawTitle: "Maya's Birthday",
          date: '',
          dateSource: 'dom_unknown',
          source: 'dom',
        },
      ]);
      expect(unchanged.addedCount).toBe(0);
      expect(unchanged.updatedCount).toBe(0);
      expect(unchanged.changed).toBe(false);

      const batchDedup = storage.mergeDomCelebrationsWithCache(
        [],
        [
          {
            id: 'new_evt_1',
            recipientName: 'Liam',
            celebrationType: 'birthday',
            date: '2026-06-01',
            source: 'dom',
            dateSource: 'dom_parsed',
          },
          {
            id: 'new_evt_1_20260601T000000Z',
            recipientName: 'Liam Updated',
            celebrationType: 'birthday',
            date: '',
            source: 'dom',
            dateSource: 'dom_unknown',
          },
        ]
      );
      expect(batchDedup.events).toHaveLength(1);
      expect(batchDedup.addedCount).toBe(1);
      expect(batchDedup.updatedCount).toBe(1);
      expect(batchDedup.events[0]).toMatchObject({
        recipientName: 'Liam Updated',
        date: '2026-06-01',
        dateSource: 'dom_parsed',
      });
    });
  });
});
