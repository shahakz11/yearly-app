import { setupMockEnvironment } from './helpers/domMock';

describe('Shared Chrome Storage Wrapper (extension/shared/chromeStorage.js)', () => {
  let env: ReturnType<typeof setupMockEnvironment>;
  let chromeStorage: any;

  function createMemoryStorageArea() {
    const store: Record<string, any> = {};
    return {
      _store: store,
      get: jest.fn((keys: string | string[] | null, cb: (res: Record<string, any>) => void) => {
        const out: Record<string, any> = {};
        const keyList = Array.isArray(keys)
          ? keys
          : typeof keys === 'string'
            ? [keys]
            : Object.keys(store);
        for (const key of keyList) {
          if (Object.prototype.hasOwnProperty.call(store, key)) {
            out[key] = store[key];
          }
        }
        cb(out);
      }),
      set: jest.fn((payload: Record<string, any>, cb?: () => void) => {
        Object.assign(store, payload);
        if (cb) cb();
      }),
      remove: jest.fn((keys: string | string[], cb?: () => void) => {
        const keyList = Array.isArray(keys) ? keys : [keys];
        for (const key of keyList) {
          delete store[key];
        }
        if (cb) cb();
      }),
      clear: jest.fn((cb?: () => void) => {
        for (const key of Object.keys(store)) {
          delete store[key];
        }
        if (cb) cb();
      }),
    };
  }

  beforeEach(() => {
    jest.resetModules();
    env = setupMockEnvironment();
    (env.chrome as any).storage = {
      local: createMemoryStorageArea(),
      sync: createMemoryStorageArea(),
      session: createMemoryStorageArea(),
    };
    chromeStorage = require('../../extension/shared/chromeStorage.js');
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('isAvailable', () => {
    it('returns true for supported local, sync, and session areas and methods', () => {
      expect(chromeStorage.isAvailable('local')).toBe(true);
      expect(chromeStorage.isAvailable('local', 'get')).toBe(true);
      expect(chromeStorage.isAvailable('local', 'set')).toBe(true);
      expect(chromeStorage.isAvailable('local', 'remove')).toBe(true);
      expect(chromeStorage.isAvailable('local', 'clear')).toBe(true);
      expect(chromeStorage.isAvailable('sync', 'get')).toBe(true);
      expect(chromeStorage.isAvailable('sync', 'set')).toBe(true);
      expect(chromeStorage.isAvailable('session', 'get')).toBe(true);
      expect(chromeStorage.isAvailable('session', 'set')).toBe(true);
      expect(chromeStorage.isAvailable('session', 'remove')).toBe(true);
    });

    it('returns false for unsupported areas, missing chrome/storage, or missing methods', () => {
      expect(chromeStorage.isAvailable('managed', 'get')).toBe(false);
      expect(chromeStorage.isAvailable('', 'get')).toBe(false);
      expect(chromeStorage.isAvailable(null, 'get')).toBe(false);
      expect(chromeStorage.isAvailable('local', '')).toBe(false);
      expect(chromeStorage.isAvailable('local', 'nonExistentMethod')).toBe(false);

      delete (env.chrome.storage as any).session;
      expect(chromeStorage.isAvailable('session', 'get')).toBe(false);

      delete (env.chrome as any).storage;
      expect(chromeStorage.isAvailable('local', 'get')).toBe(false);

      delete (global as any).chrome;
      expect(chromeStorage.isAvailable('local', 'get')).toBe(false);
    });

    it('returns false safely if accessing chrome.storage throws', () => {
      Object.defineProperty(env.chrome, 'storage', {
        configurable: true,
        get() {
          throw new Error('storage getter failed');
        },
      });
      expect(chromeStorage.isAvailable('local', 'get')).toBe(false);
    });
  });

  describe('consumeLastError', () => {
    it('returns null when chrome.runtime.lastError is absent', () => {
      expect(chromeStorage.consumeLastError()).toBeNull();
    });

    it('reads and returns chrome.runtime.lastError when present', () => {
      const errObj = { message: 'QUOTA_BYTES quota exceeded' };
      env.chrome.runtime.lastError = errObj;
      expect(chromeStorage.consumeLastError()).toBe(errObj);
    });

    it('returns caught error when accessing chrome.runtime.lastError throws', () => {
      const boom = new Error('runtime invalidated');
      Object.defineProperty(env.chrome.runtime, 'lastError', {
        configurable: true,
        get() {
          throw boom;
        },
      });
      expect(chromeStorage.consumeLastError()).toBe(boom);
    });
  });

  describe('Promise mode (get, set, remove, clear)', () => {
    it('reads, writes, removes, and clears across local, sync, and session areas', async () => {
      for (const area of ['local', 'sync', 'session'] as const) {
        const setRes = await chromeStorage.set(area, { testKey: `val-${area}` });
        expect(setRes).toEqual({ ok: true, data: null, error: null, unavailable: false });

        const getRes = await chromeStorage.get(area, ['testKey']);
        expect(getRes.ok).toBe(true);
        expect(getRes.error).toBeNull();
        expect(getRes.unavailable).toBe(false);
        expect(getRes.data).toEqual({ testKey: `val-${area}` });

        const removeRes = await chromeStorage.remove(area, ['testKey']);
        expect(removeRes).toEqual({ ok: true, data: null, error: null, unavailable: false });

        const afterRemove = await chromeStorage.get(area, ['testKey']);
        expect(afterRemove.ok).toBe(true);
        expect(afterRemove.data.testKey).toBeUndefined();

        await chromeStorage.set(area, { anotherKey: 123 });
        const clearRes = await chromeStorage.clear(area);
        expect(clearRes).toEqual({ ok: true, data: null, error: null, unavailable: false });
      }
    });

    it('resolves unavailable result when chrome or storage area/method is missing', async () => {
      delete (env.chrome.storage as any).session;
      await expect(chromeStorage.get('session', ['k'])).resolves.toEqual({
        ok: false,
        data: null,
        error: null,
        unavailable: true,
      });

      delete (global as any).chrome;
      await expect(chromeStorage.set('local', { k: 1 })).resolves.toEqual({
        ok: false,
        data: null,
        error: null,
        unavailable: true,
      });
      await expect(chromeStorage.remove('sync', ['k'])).resolves.toEqual({
        ok: false,
        data: null,
        error: null,
        unavailable: true,
      });
      await expect(chromeStorage.clear('local')).resolves.toEqual({
        ok: false,
        data: null,
        error: null,
        unavailable: true,
      });
    });

    it('consumes chrome.runtime.lastError inside callbacks and resolves ok: false with error', async () => {
      const runtimeErr = { message: 'Disk full' };
      env.chrome.storage.local.get = jest.fn((_keys: any, cb: (res: any) => void) => {
        env.chrome.runtime.lastError = runtimeErr;
        cb({});
        env.chrome.runtime.lastError = null;
      });
      const getRes = await chromeStorage.get('local', ['k']);
      expect(getRes).toEqual({
        ok: false,
        data: null,
        error: runtimeErr,
        unavailable: false,
      });

      env.chrome.storage.sync.set = jest.fn((_payload: any, cb: () => void) => {
        env.chrome.runtime.lastError = { message: 'QUOTA_BYTES_PER_ITEM exceeded' };
        cb();
        env.chrome.runtime.lastError = null;
      });
      const setRes = await chromeStorage.set('sync', { k: 'huge' });
      expect(setRes.ok).toBe(false);
      expect(setRes.unavailable).toBe(false);
      expect(setRes.error).toEqual({ message: 'QUOTA_BYTES_PER_ITEM exceeded' });
    });

    it('catches synchronous exceptions and resolves ok: false without rejecting', async () => {
      const thrown = new Error('Extension context invalidated.');
      env.chrome.storage.local.set = jest.fn(() => {
        throw thrown;
      });
      const res = await chromeStorage.set('local', { a: 1 });
      expect(res).toEqual({
        ok: false,
        data: null,
        error: thrown,
        unavailable: false,
      });
    });
  });

  describe('Callback mode (synchronous timing preservation)', () => {
    it('invokes callback synchronously when underlying Chrome storage mock is synchronous', () => {
      const events: string[] = [];
      const setDispatched = chromeStorage.set('local', { syncCheck: 'ok' }, (res: any) => {
        events.push(`set:${res.ok}`);
      });
      events.push(`afterSet:${setDispatched}`);

      const getDispatched = chromeStorage.get('local', ['syncCheck'], (res: any) => {
        events.push(`get:${res.ok}:${res.data?.syncCheck}`);
      });
      events.push(`afterGet:${getDispatched}`);

      expect(events).toEqual(['set:true', 'afterSet:true', 'get:true:ok', 'afterGet:true']);
    });

    it('returns false and invokes callback with unavailable: true when unavailable', () => {
      delete (env.chrome.storage as any).sync;
      let captured: any = null;
      const dispatched = chromeStorage.get('sync', ['foo'], (res: any) => {
        captured = res;
      });
      expect(dispatched).toBe(false);
      expect(captured).toEqual({
        ok: false,
        data: null,
        error: null,
        unavailable: true,
      });
    });

    it('returns false and invokes callback with thrown error when storage API throws synchronously', () => {
      const boom = new Error('Sync throw');
      env.chrome.storage.local.remove = jest.fn(() => {
        throw boom;
      });
      let captured: any = null;
      const dispatched = chromeStorage.remove('local', ['foo'], (res: any) => {
        captured = res;
      });
      expect(dispatched).toBe(false);
      expect(captured).toEqual({
        ok: false,
        data: null,
        error: boom,
        unavailable: false,
      });
    });
  });
});
