import * as fs from 'fs';
import * as path from 'path';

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
        get: (name: string) => headers[name] || headers[name.toLowerCase()] || null
      },
      json: async () => body,
      text: async () => JSON.stringify(body)
    };
  }

  beforeEach(() => {
    sessionStore = {};
    localStore = {};
    syncStore = {};
    localStorageMap = {};

    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    (global as any).localStorage = {
      getItem: (k: string) => (Object.prototype.hasOwnProperty.call(localStorageMap, k) ? localStorageMap[k] : null),
      setItem: (k: string, v: string) => { localStorageMap[k] = String(v); },
      removeItem: (k: string) => { delete localStorageMap[k]; },
      clear: () => { localStorageMap = {}; }
    };

    const manifestJson = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../extension/manifest.json'), 'utf8')
    );

    mockChrome = {
      runtime: {
        id: 'unknown-dev-extension-id',
        lastError: null as any,
        getManifest: jest.fn(() => manifestJson)
      },
      identity: {
        getAuthToken: jest.fn((_opts: any, cb: (token: string | null) => void) => cb(null)),
        removeCachedAuthToken: jest.fn((_opts: any, cb: () => void) => cb()),
        launchWebAuthFlow: jest.fn((_opts: any, cb: (url: string | null) => void) => cb(null)),
        getRedirectURL: jest.fn(() => 'https://unknown-dev-extension-id.chromiumapp.org/')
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
          })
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
          })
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
          })
        }
      }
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
      oauth2: { client_id: 'custom-manifest-client-id.apps.googleusercontent.com' }
    });
    expect(storage.getOAuthClientId()).toBe('custom-manifest-client-id.apps.googleusercontent.com');
  });

  it('caches launchWebAuthFlow token with expires_in in chrome.storage.session and reuses it during non-interactive syncs without prompt=consent', async () => {
    const authUrls: string[] = [];
    mockChrome.identity.launchWebAuthFlow.mockImplementation((opts: any, cb: (url: string | null) => void) => {
      authUrls.push(opts.url);
      cb('https://unknown-dev-extension-id.chromiumapp.org/#access_token=web-token-1&expires_in=3600');
    });

    // 1. Initial interactive login prompts consent and caches token in session storage
    const first = await storage.getGoogleAuthToken(true);
    expect(first.ok).toBe(true);
    expect(first.token).toBe('web-token-1');
    expect(authUrls[0]).toContain('prompt=consent');
    expect(sessionStore.yearly_oauth_session_token).toBeDefined();
    expect(sessionStore.yearly_oauth_session_token.token).toBe('web-token-1');
    expect(sessionStore.yearly_oauth_session_token.expiresAt).toBeGreaterThan(Date.now() + 3500 * 1000);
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
    mockChrome.identity.launchWebAuthFlow.mockImplementation((opts: any, cb: (url: string | null) => void) => {
      authUrls.push(opts.url);
      expect(opts.interactive).toBe(false);
      cb('https://unknown-dev-extension-id.chromiumapp.org/#access_token=web-token-2&expires_in=3600');
    });

    const third = await storage.getGoogleAuthToken(false);
    expect(third.ok).toBe(true);
    expect(third.token).toBe('web-token-2');
    expect(authUrls[1]).not.toContain('prompt=consent');

    // 4. Interactive call after prior consent also omits prompt=consent
    sessionStore.yearly_oauth_session_token.expiresAt = Date.now() - 1000;
    mockChrome.identity.launchWebAuthFlow.mockImplementation((opts: any, cb: (url: string | null) => void) => {
      authUrls.push(opts.url);
      cb('https://unknown-dev-extension-id.chromiumapp.org/#access_token=web-token-3&expires_in=3600');
    });
    const fourth = await storage.getGoogleAuthToken(true);
    expect(fourth.ok).toBe(true);
    expect(fourth.token).toBe('web-token-3');
    expect(authUrls[2]).not.toContain('prompt=consent');
  });

  it('awaits removeCachedAuthToken on HTTP 401, acquires a fresh token, and succeeds on the single retry', async () => {
    let tokenCallCount = 0;
    let removalCompleted = false;

    mockChrome.identity.getAuthToken.mockImplementation((_opts: any, cb: (token: string | null) => void) => {
      tokenCallCount += 1;
      if (tokenCallCount === 1) {
        cb('expired-token');
      } else {
        // Fresh token must only be requested AFTER removeCachedAuthToken finished
        expect(removalCompleted).toBe(true);
        cb('fresh-token');
      }
    });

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
          items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }]
        });
      }
      if (url.includes('/calendars/primary/events') && (!opts?.method || opts.method === 'GET')) {
        expect(authHeader).toBe('Bearer fresh-token');
        return makeResponse(200, {
          items: [
            {
              id: 'evt-401-recovery',
              summary: "Maya's Birthday",
              start: { date: futureDate }
            }
          ]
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
    mockChrome.identity.getAuthToken.mockImplementation((_opts: any, cb: (token: string | null) => void) => cb('valid-token'));
    const futureDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const page1Events = Array.from({ length: 250 }, (_, idx) => ({
      id: `filler-${idx}`,
      summary: `Standup ${idx}`,
      start: { date: futureDate }
    }));
    page1Events.push({
      id: 'bday-page1',
      summary: "Alice's Birthday",
      start: { date: futureDate }
    });

    const page2Events = [
      {
        id: 'bday-page1', // duplicate across pages should be deduplicated
        summary: "Alice's Birthday",
        start: { date: futureDate }
      },
      {
        id: 'bday-page2',
        summary: "Bob's Birthday",
        start: { date: futureDate }
      }
    ];

    const fetchedCalendars: string[] = [];

    (global as any).fetch = jest.fn(async (url: string, opts: any) => {
      if (url.includes('/users/me/calendarList')) {
        return makeResponse(200, {
          items: [
            { id: 'primary', primary: true, selected: true, accessRole: 'owner' },
            { id: 'family@group.calendar.google.com', selected: true, accessRole: 'writer' },
            { id: 'hidden@group.calendar.google.com', selected: false, accessRole: 'reader' }
          ]
        });
      }
      if (url.includes('/calendars/primary/events') && (!opts?.method || opts.method === 'GET')) {
        fetchedCalendars.push('primary');
        if (url.includes('pageToken=token-page-2')) {
          return makeResponse(200, { items: page2Events });
        }
        return makeResponse(200, { items: page1Events, nextPageToken: 'token-page-2' });
      }
      if (url.includes(encodeURIComponent('family@group.calendar.google.com')) && (!opts?.method || opts.method === 'GET')) {
        fetchedCalendars.push('family');
        return makeResponse(200, {
          items: [
            {
              id: 'anniv-family',
              summary: 'Mom & Dad Anniversary',
              start: { date: futureDate }
            }
          ]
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
          items: [{ id: 'primary-only', summary: "Dan's Birthday", start: { date: futureDate } }]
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
    mockChrome.identity.getAuthToken.mockImplementation((_opts: any, cb: (token: string | null) => void) => cb('valid-token'));
    const futureDate = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    // Default reminders [7, 3] for all-day events => ((7*24-11)*60)=9420 and ((3*24-11)*60)=3660
    const alreadyEnrichedEvent = {
      id: 'evt-already-enriched',
      summary: "Sarah's Birthday",
      description: 'Personal note\n\n<!-- autogifter:start -->\nFloristOne...\n<!-- autogifter:end -->',
      start: { date: futureDate },
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'popup', minutes: 3660 },
          { method: 'popup', minutes: 9420 }
        ]
      }
    };

    const retryThenSucceedEvent = {
      id: 'evt-retry-ok',
      summary: "Liam's Birthday",
      description: '',
      start: { date: futureDate }
    };

    const always503Event = {
      id: 'evt-always-503',
      summary: "Noah's Birthday",
      description: '',
      start: { date: futureDate }
    };

    const patchAttempts: Record<string, number> = {};

    (global as any).fetch = jest.fn(async (url: string, opts: any) => {
      if (url.includes('/users/me/calendarList')) {
        return makeResponse(200, {
          items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }]
        });
      }
      if (url.includes('/calendars/primary/events') && (!opts?.method || opts.method === 'GET')) {
        return makeResponse(200, {
          items: [alreadyEnrichedEvent, retryThenSucceedEvent, always503Event]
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

    const res = await storage.fetchCalendarEventsViaOAuth(30, false);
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
      expect.objectContaining({ eventId: 'evt-always-503', status: 503 })
    ]);
  }, 15000);

  it('stores gasApiToken only in chrome.storage.local (not chrome.storage.sync or localStorage) and round-trips via getSettings', async () => {
    const ephemeralToken = `ext-secret-${Date.now()}`;
    await storage.saveSettings({
      gasWebAppUrl: 'https://script.google.com/macros/s/demo/exec',
      gasApiToken: ephemeralToken
    });

    expect(localStore.gasApiToken).toBe(ephemeralToken);
    expect(syncStore.gasApiToken).toBeUndefined();
    expect(JSON.stringify(localStorageMap)).not.toContain(ephemeralToken);

    const loaded = await storage.getSettings();
    expect(loaded.gasWebAppUrl).toBe('https://script.google.com/macros/s/demo/exec');
    expect(loaded.gasApiToken).toBe(ephemeralToken);
  });
});
