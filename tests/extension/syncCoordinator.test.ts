import * as fs from 'fs';
import * as path from 'path';

describe('Centralized Background OAuth Sync Coordinator (extension/background.js + extension/storage.js)', () => {
  let sessionStore: Record<string, any>;
  let localStore: Record<string, any>;
  let syncStore: Record<string, any>;
  let localStorageMap: Record<string, string>;
  let listeners: {
    onInstalled: ((details: any) => void)[];
    onStartup: (() => void)[];
    onAlarm: ((alarm: any) => void)[];
    onMessage: ((message: any, sender: any, sendResponse: (res: any) => void) => boolean | void)[];
  };
  let mockChrome: any;
  let core: any;
  let warnSpy: jest.SpyInstance;

  function makeResponse(status: number, body: any) {
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: () => null },
      json: async () => body,
      text: async () => JSON.stringify(body),
    };
  }

  function buildTenCelebrations() {
    const futureDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    return Array.from({ length: 10 }, (_, idx) => ({
      id: `evt-bday-${idx + 1}`,
      summary: `Friend${idx + 1}'s Birthday`,
      description: '',
      start: { date: futureDate },
    }));
  }

  function installMockChrome() {
    const manifestJson = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../extension/manifest.json'), 'utf8')
    );

    mockChrome = {
      runtime: {
        id: 'test-ext-id',
        lastError: null as any,
        getManifest: jest.fn(() => manifestJson),
        onInstalled: {
          addListener: jest.fn((fn: (details: any) => void) => listeners.onInstalled.push(fn)),
        },
        onStartup: {
          addListener: jest.fn((fn: () => void) => listeners.onStartup.push(fn)),
        },
        onMessage: {
          addListener: jest.fn((fn: any) => listeners.onMessage.push(fn)),
        },
        sendMessage: jest.fn((message: any, cb?: (response: any) => void) => {
          if (listeners.onMessage.length === 0) {
            mockChrome.runtime.lastError = {
              message: 'Could not establish connection. Receiving end does not exist.',
            };
            if (cb) cb(undefined);
            mockChrome.runtime.lastError = null;
            return;
          }
          let handledAsync = false;
          for (const listener of listeners.onMessage) {
            const ret = listener(message, {}, (resp: any) => {
              if (cb) cb(resp);
            });
            if (ret === true) {
              handledAsync = true;
            }
          }
          if (!handledAsync && cb) {
            cb(undefined);
          }
        }),
      },
      alarms: {
        create: jest.fn((_name: string, _info: any, cb?: () => void) => {
          if (cb) cb();
        }),
        get: jest.fn((_name: string, cb: (alarm: any) => void) => cb(null)),
        onAlarm: {
          addListener: jest.fn((fn: (alarm: any) => void) => listeners.onAlarm.push(fn)),
        },
      },
      action: {
        setBadgeText: jest.fn(),
        setBadgeBackgroundColor: jest.fn(),
      },
      identity: {
        getAuthToken: jest.fn((_opts: any, cb: (token: string | null) => void) =>
          cb('mock-oauth-token')
        ),
        removeCachedAuthToken: jest.fn((_opts: any, cb: () => void) => cb()),
        launchWebAuthFlow: jest.fn((_opts: any, cb: (url: string | null) => void) => cb(null)),
        getRedirectURL: jest.fn(() => 'https://test-ext-id.chromiumapp.org/'),
      },
      tabs: {
        query: jest.fn((_q: any, cb: (tabs: any[]) => void) => cb([])),
        create: jest.fn((_opts: any, cb?: (tab: any) => void) => {
          if (cb) cb({ id: 99 });
        }),
        update: jest.fn((_id: number, _opts: any, cb?: (tab: any) => void) => {
          if (cb) cb({ id: _id });
        }),
        sendMessage: jest.fn((_tabId: number, _msg: any, cb?: (res: any) => void) => {
          if (cb) cb(null);
        }),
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
  }

  function loadBackgroundAndPopupStorage() {
    jest.resetModules();
    listeners = { onInstalled: [], onStartup: [], onAlarm: [], onMessage: [] };
    installMockChrome();
    const bgStorage = require('../../extension/storage.js');
    (global as any).AutoGifterStorage = bgStorage;
    const background = require('../../extension/background.js');

    // Simulate a separate MV3 popup context loading its own storage.js instance
    jest.resetModules();
    const popupStorage = require('../../extension/storage.js');

    return { background, bgStorage, popupStorage };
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

    core = require('../../extension/core/CoreEngine.js');
    (global as any).AutoGifterCore = core;
  });

  afterEach(() => {
    warnSpy.mockRestore();
    delete (global as any).fetch;
    delete (global as any).chrome;
    delete (global as any).localStorage;
    delete (global as any).AutoGifterCore;
    delete (global as any).AutoGifterStorage;
  });

  it('deduplicates cross-context background and popup overlap with 10 celebrations into 1 events GET and 10 PATCHes when autoEnrichBackground is enabled (0 duplicate writes)', async () => {
    localStore.autoEnrichBackground = true;
    const { background, popupStorage } = loadBackgroundAndPopupStorage();
    const items = buildTenCelebrations();

    let eventsGetCount = 0;
    let patchCount = 0;
    const patchedEventIds: string[] = [];

    (global as any).fetch = jest.fn(async (url: string, opts: any) => {
      if (url.includes('/users/me/calendarList')) {
        return makeResponse(200, {
          items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
        });
      }
      if (url.includes('/calendars/primary/events') && (!opts?.method || opts.method === 'GET')) {
        eventsGetCount += 1;
        await new Promise((r) => setTimeout(r, 25));
        return makeResponse(200, { items });
      }
      if (opts?.method === 'PATCH') {
        patchCount += 1;
        patchedEventIds.push(url.split('/').pop() || '');
        await new Promise((r) => setTimeout(r, 2));
        return makeResponse(200, { ok: true });
      }
      return makeResponse(404, {});
    });

    // Start background sync and popup sync concurrently across separate storage instances
    const [bgRes, popupRes] = await Promise.all([
      background.performBackgroundSync({ interactive: false, force: false }),
      popupStorage.syncAllCelebrations(30, { interactive: true, force: true }),
    ]);

    expect(bgRes.ok).toBe(true);
    expect(popupRes.ok).toBe(true);
    expect(bgRes.data.sync.events).toHaveLength(10);
    expect(popupRes.data.sync.events).toHaveLength(10);

    // Exactly 1 GET wave and 10 PATCHes (11 event requests, 0 duplicate event writes)
    expect(eventsGetCount).toBe(1);
    expect(patchCount).toBe(10);
    expect(new Set(patchedEventIds).size).toBe(10);
    expect(mockChrome.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'sync_calendar_events',
        days: 30,
        force: true,
        interactive: true,
      }),
      expect.any(Function)
    );
    expect(mockChrome.action.setBadgeText).toHaveBeenCalledWith({ text: '10' });
    expect(typeof localStore[background.LAST_SYNC_AT_KEY]).toBe('number');
  });

  it('deduplicates same-context onStartup + onAlarm overlap and skips a 3rd automatic sync 50ms later due to 15-minute cooldown', async () => {
    localStore.autoEnrichBackground = true;
    syncStore.hasConnectedCalendar = true;
    const { background } = loadBackgroundAndPopupStorage();
    const items = buildTenCelebrations();

    let eventsGetCount = 0;
    let patchCount = 0;

    (global as any).fetch = jest.fn(async (url: string, opts: any) => {
      if (url.includes('/users/me/calendarList')) {
        return makeResponse(200, {
          items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
        });
      }
      if (url.includes('/calendars/primary/events') && (!opts?.method || opts.method === 'GET')) {
        eventsGetCount += 1;
        await new Promise((r) => setTimeout(r, 20));
        return makeResponse(200, { items });
      }
      if (opts?.method === 'PATCH') {
        patchCount += 1;
        return makeResponse(200, { ok: true });
      }
      return makeResponse(404, {});
    });

    // Fire onStartup and onAlarm concurrently
    listeners.onStartup[0]();
    listeners.onAlarm[0]({ name: background.ALARM_NAME });

    // Wait for the single deduplicated sync to finish
    await new Promise((r) => setTimeout(r, 80));

    expect(eventsGetCount).toBe(1);
    expect(patchCount).toBe(10);
    expect(typeof localStore[background.LAST_SYNC_AT_KEY]).toBe('number');

    // Third automatic call 50ms later must hit 15-minute cooldown with 0 additional HTTP requests
    await new Promise((r) => setTimeout(r, 50));
    mockChrome.action.setBadgeText.mockClear();

    const cooldownRes = await background.performBackgroundSync({
      interactive: false,
      force: false,
    });
    expect(cooldownRes.ok).toBe(true);
    expect(cooldownRes.fromCache).toBe(true);
    expect(cooldownRes.data.sync.fromCache).toBe(true);
    expect(cooldownRes.data.sync.events).toHaveLength(10);
    expect(eventsGetCount).toBe(1);
    expect(patchCount).toBe(10);
    // Badge stays updated from cache during cooldown skip
    expect(mockChrome.action.setBadgeText).toHaveBeenCalledWith({ text: '10' });
  });

  it('performs read-only background sync by default (0 PATCH requests) while updating popup cache and toolbar badge', async () => {
    const { background } = loadBackgroundAndPopupStorage();
    const items = buildTenCelebrations();

    let eventsGetCount = 0;
    let patchCount = 0;

    (global as any).fetch = jest.fn(async (url: string, opts: any) => {
      if (url.includes('/users/me/calendarList')) {
        return makeResponse(200, {
          items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
        });
      }
      if (url.includes('/calendars/primary/events') && (!opts?.method || opts.method === 'GET')) {
        eventsGetCount += 1;
        return makeResponse(200, { items });
      }
      if (opts?.method === 'PATCH') {
        patchCount += 1;
        return makeResponse(200, { ok: true });
      }
      return makeResponse(404, {});
    });

    const res = await background.performBackgroundSync({ interactive: false, force: false });
    expect(res.ok).toBe(true);
    expect(res.data.sync.events).toHaveLength(10);
    expect(eventsGetCount).toBe(1);
    expect(patchCount).toBe(0);
    expect(mockChrome.action.setBadgeText).toHaveBeenCalledWith({ text: '10' });
  });

  it('persists autogifter_last_sync_at cooldown across service worker restarts while allowing manual forced syncs', async () => {
    const { background } = loadBackgroundAndPopupStorage();
    const items = buildTenCelebrations().slice(0, 2);

    let eventsGetCount = 0;

    (global as any).fetch = jest.fn(async (url: string, opts: any) => {
      if (url.includes('/users/me/calendarList')) {
        return makeResponse(200, {
          items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
        });
      }
      if (url.includes('/calendars/primary/events') && (!opts?.method || opts.method === 'GET')) {
        eventsGetCount += 1;
        return makeResponse(200, { items });
      }
      if (opts?.method === 'PATCH') {
        return makeResponse(200, { ok: true });
      }
      return makeResponse(404, {});
    });

    const firstRes = await background.performBackgroundSync({ interactive: false, force: false });
    expect(firstRes.ok).toBe(true);
    expect(eventsGetCount).toBe(1);

    // Simulate Manifest V3 service worker restart (new module instance, same chrome.storage.local)
    const { background: restartedBg, popupStorage } = loadBackgroundAndPopupStorage();

    const autoAfterRestart = await restartedBg.performBackgroundSync({
      interactive: false,
      force: false,
    });
    expect(autoAfterRestart.ok).toBe(true);
    expect(autoAfterRestart.fromCache).toBe(true);
    expect(eventsGetCount).toBe(1);

    // Manual forced sync from popup bypasses cooldown and executes live fetch
    const manualRes = await popupStorage.syncAllCelebrations(30, {
      interactive: true,
      force: true,
    });
    expect(manualRes.ok).toBe(true);
    expect(manualRes.fromCache).toBeUndefined();
    expect(eventsGetCount).toBe(2);
  });

  it('upgrades to one interactive OAuth sync when an overlapping silent sync fails with an auth error', async () => {
    const { background, popupStorage } = loadBackgroundAndPopupStorage();
    const futureDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    let interactiveCalls = 0;
    mockChrome.identity.getAuthToken.mockImplementation(
      (opts: any, cb: (token: string | null) => void) => {
        if (opts && opts.interactive) {
          interactiveCalls += 1;
          cb('interactive-oauth-token');
        } else {
          setTimeout(() => {
            mockChrome.runtime.lastError = { message: 'OAuth2 not granted or revoked' };
            cb(null);
            mockChrome.runtime.lastError = null;
          }, 20);
        }
      }
    );

    (global as any).fetch = jest.fn(async (url: string, opts: any) => {
      if (url.includes('/users/me/calendarList')) {
        return makeResponse(200, {
          items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
        });
      }
      if (url.includes('/calendars/primary/events') && (!opts?.method || opts.method === 'GET')) {
        return makeResponse(200, {
          items: [
            { id: 'evt-interactive-1', summary: "Ava's Birthday", start: { date: futureDate } },
          ],
        });
      }
      if (opts?.method === 'PATCH') {
        return makeResponse(200, { ok: true });
      }
      return makeResponse(404, {});
    });

    const [silentRes, manualRes] = await Promise.all([
      background.performBackgroundSync({ interactive: false, force: false }),
      popupStorage.syncAllCelebrations(30, { interactive: true, force: true }),
    ]);

    expect(silentRes.ok).toBe(false);
    expect(manualRes.ok).toBe(true);
    expect(manualRes.data.sync.events).toHaveLength(1);
    expect(manualRes.data.sync.events[0].recipientName).toBe('Ava');
    expect(interactiveCalls).toBe(1);
  });

  it('prevents a slower stale sync from overwriting newer autogifter_cached_celebrations via monotonic autogifter_cache_updated_at', async () => {
    const { bgStorage, popupStorage } = loadBackgroundAndPopupStorage();

    const staleEvents = [
      { id: 'stale-1', recipientName: 'OldData', celebrationType: 'birthday', daysUntil: 5 },
    ];
    const freshEvents = [
      { id: 'fresh-1', recipientName: 'NewData', celebrationType: 'birthday', daysUntil: 1 },
    ];

    const olderStartTs = Date.now() - 200;
    const newerStartTs = Date.now();

    // Newer sync finishes first and writes to chrome.storage.local
    const freshWritten = await popupStorage.saveCachedCelebrations(freshEvents, newerStartTs);
    expect(freshWritten).toBe(true);
    expect(localStore.autogifter_cached_celebrations).toEqual(freshEvents);
    expect(localStore.autogifter_cache_updated_at).toBe(newerStartTs);

    // Slower sync that started earlier finishes later and must NOT overwrite newer cache
    const staleWritten = await bgStorage.saveCachedCelebrations(staleEvents, olderStartTs);
    expect(staleWritten).toBe(false);
    expect(localStore.autogifter_cached_celebrations).toEqual(freshEvents);
    expect(localStore.autogifter_cache_updated_at).toBe(newerStartTs);
  });

  it('falls back gracefully when chrome.storage.session reports runtime.lastError during sync lock acquire/release', async () => {
    const { background } = loadBackgroundAndPopupStorage();

    (global as any).fetch = jest.fn(async (url: string) => {
      if (url.includes('/users/me/calendarList')) {
        return makeResponse(200, {
          items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
        });
      }
      if (url.includes('/calendars/primary/events')) {
        return makeResponse(200, { items: [] });
      }
      return makeResponse(404, {});
    });

    const origSessionGet = mockChrome.storage.session.get;
    const origSessionRemove = mockChrome.storage.session.remove;
    mockChrome.storage.session.get = jest.fn((_keys: any, cb: any) => {
      mockChrome.runtime.lastError = { message: 'session get unavailable' };
      cb({});
      delete mockChrome.runtime.lastError;
    });
    mockChrome.storage.session.remove = jest.fn((_keys: any, cb: any) => {
      mockChrome.runtime.lastError = { message: 'session remove unavailable' };
      if (cb) cb();
      delete mockChrome.runtime.lastError;
    });

    try {
      const res = await background.performBackgroundSync({ interactive: false, force: true });
      expect(res.ok).toBe(true);
    } finally {
      mockChrome.storage.session.get = origSessionGet;
      mockChrome.storage.session.remove = origSessionRemove;
      delete mockChrome.runtime.lastError;
    }
  });

  it('opens Google Calendar when joining an in-flight sync with openCalendar: true and handles open_calendar messages', async () => {
    const { background } = loadBackgroundAndPopupStorage();
    const futureDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    (global as any).fetch = jest.fn(async (url: string, opts: any) => {
      if (url.includes('/users/me/calendarList')) {
        return makeResponse(200, {
          items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
        });
      }
      if (url.includes('/calendars/primary/events') && (!opts?.method || opts.method === 'GET')) {
        await new Promise((r) => setTimeout(r, 15));
        return makeResponse(200, {
          items: [{ id: 'evt-cal-1', summary: "Sam's Birthday", start: { date: futureDate } }],
        });
      }
      if (opts?.method === 'PATCH') {
        return makeResponse(200, { ok: true });
      }
      return makeResponse(404, {});
    });

    const [firstRes, joinedRes] = await Promise.all([
      background.performBackgroundSync({ interactive: false, force: false }),
      background.performBackgroundSync({ interactive: false, force: false, openCalendar: true }),
    ]);

    expect(firstRes.ok).toBe(true);
    expect(joinedRes.ok).toBe(true);
    expect(mockChrome.tabs.create).toHaveBeenCalled();

    const openRes = await new Promise<any>((resolve) => {
      mockChrome.runtime.sendMessage({ action: 'open_calendar' }, resolve);
    });
    expect(openRes.ok).toBe(true);

    // Also cover focusing an existing Calendar tab and non-auth failure return on joined sync
    mockChrome.tabs.query.mockImplementation((_q: any, cb: (tabs: any[]) => void) =>
      cb([{ id: 42, windowId: 7 }])
    );
    const focusRes = await new Promise<any>((resolve) => {
      mockChrome.runtime.sendMessage({ action: 'open_calendar' }, resolve);
    });
    expect(focusRes.ok).toBe(true);
    expect(mockChrome.tabs.update).toHaveBeenCalledWith(42, { active: true }, expect.any(Function));

    // Also cover unknown message returning false cleanly
    const unknownRes = await new Promise<any>((resolve) => {
      mockChrome.runtime.sendMessage({ action: 'unknown_noop_action' }, resolve);
    });
    expect(unknownRes).toBeUndefined();
  });
});
