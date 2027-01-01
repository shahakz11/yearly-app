import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { chromium, BrowserContext, Page, Worker } from '@playwright/test';

export interface ChromeStorageArea {
  clear(callback: () => void): void;
  get(keys: string[] | null, callback: (items: Record<string, unknown>) => void): void;
  set(items: Record<string, unknown>, callback: () => void): void;
  remove?(keys: string | string[], callback?: () => void): void;
}

export interface ChromeIdentityApi {
  getAuthToken: (
    opts: Record<string, unknown>,
    cb?: (token: string) => void
  ) => Promise<{ token: string }>;
}

export interface ChromeExtensionGlobal {
  chrome: {
    identity?: ChromeIdentityApi;
    storage: {
      local: ChromeStorageArea;
      sync: ChromeStorageArea;
    };
  };
}

export interface MockCalendarResponse {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

export type CalendarApiMockHandler = (
  url: string,
  headers: Record<string, string>,
  method?: string,
  postData?: string | null
) => MockCalendarResponse | null | Promise<MockCalendarResponse | null>;

export interface LaunchExtensionHarnessOptions {
  profilePrefix?: string;
  allowedUrlPrefixes?: string[];
  stubAllFloristOneUrls?: boolean;
  getCalendarApiMock?: () => CalendarApiMockHandler | null;
  viewport?: { width: number; height: number };
}

export interface OpenPopupOptions {
  query?: string;
  viewport?: { width: number; height: number };
  colorScheme?: 'light' | 'dark';
  authToken?: string;
  seedLocal?: Record<string, unknown>;
  seedSync?: Record<string, unknown>;
}

export interface ExtensionTestHarness {
  context: BrowserContext;
  userDataDir: string;
  extensionId: string;
  serviceWorker: Worker;
  setCalendarApiMock: (handler: CalendarApiMockHandler | null) => void;
  clearCalendarApiMock: () => void;
  stubServiceWorkerAuthToken: (token?: string) => Promise<void>;
  stubPageAuthToken: (page: Page, token?: string) => Promise<void>;
  clearStorage: (page?: Page) => Promise<void>;
  setLocalStorage: (items: Record<string, unknown>) => Promise<void>;
  getLocalStorage: (keys?: string[] | null) => Promise<Record<string, unknown>>;
  setSyncStorage: (items: Record<string, unknown>) => Promise<void>;
  getSyncStorage: (keys?: string[] | null) => Promise<Record<string, unknown>>;
  openPopup: (options?: OpenPopupOptions) => Promise<Page>;
  openCalendarFixture: (options?: {
    viewport?: { width: number; height: number };
    colorScheme?: 'light' | 'dark';
  }) => Promise<Page>;
  close: () => Promise<void>;
}

export const EXTENSION_DIR = path.resolve(__dirname, '../../../extension');
export const FIXTURE_YEAR = new Date().getFullYear() + 1;
export const FIXTURE_HTML = fs
  .readFileSync(path.resolve(__dirname, '../fixtures/google-calendar.html'), 'utf8')
  .replace(/\b2026\b/g, String(FIXTURE_YEAR));

export const PLACEHOLDER_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">' +
  '<rect width="96" height="96" rx="10" fill="#ffe4e6"/>' +
  '<text x="48" y="58" font-size="38" text-anchor="middle">💐</text></svg>';

export function resolveChromiumExecutable(): string | undefined {
  if (
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH &&
    fs.existsSync(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)
  ) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  const defaultPath = chromium.executablePath();
  if (defaultPath && fs.existsSync(defaultPath)) {
    return defaultPath;
  }
  const cacheBase = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(cacheBase)) {
    for (const entry of fs.readdirSync(cacheBase)) {
      if (entry.startsWith('chromium-')) {
        for (const subdir of ['chrome-linux64', 'chrome-linux']) {
          const candidate = path.join(cacheBase, entry, subdir, 'chrome');
          if (fs.existsSync(candidate)) {
            return candidate;
          }
        }
      }
    }
  }
  if (fs.existsSync('/usr/bin/google-chrome')) {
    return '/usr/bin/google-chrome';
  }
  return undefined;
}

export async function launchExtensionHarness(
  options: LaunchExtensionHarnessOptions = {}
): Promise<ExtensionTestHarness> {
  const profilePrefix = options.profilePrefix || 'yearly-pw-ext-';
  const allowedUrlPrefixes = options.allowedUrlPrefixes || [];
  const stubAllFloristOneUrls = Boolean(options.stubAllFloristOneUrls);
  const viewport = options.viewport || { width: 1280, height: 800 };

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), profilePrefix));
  const executablePath = resolveChromiumExecutable();
  let internalCalendarApiMock: CalendarApiMockHandler | null = null;

  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    executablePath,
    viewport,
    args: [
      `--disable-extensions-except=${EXTENSION_DIR}`,
      `--load-extension=${EXTENSION_DIR}`,
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
    ],
  });

  // Offline routing: serve local Calendar fixture, mock Calendar API, and stub all external domains
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    if (
      url.startsWith('chrome-extension://') ||
      url.startsWith('data:') ||
      url.startsWith('about:') ||
      url.startsWith('blob:') ||
      allowedUrlPrefixes.some((prefix) => url.startsWith(prefix))
    ) {
      return route.continue();
    }
    if (url.startsWith('https://calendar.google.com/')) {
      return route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: FIXTURE_HTML,
      });
    }
    const isFloristOneAsset = stubAllFloristOneUrls
      ? url.includes('floristone.com')
      : url.includes('floristone.com/images');
    if (/\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(url) || isFloristOneAsset) {
      return route.fulfill({
        status: 200,
        contentType: 'image/svg+xml',
        body: PLACEHOLDER_SVG,
      });
    }
    const activeMock =
      (options.getCalendarApiMock && options.getCalendarApiMock()) || internalCalendarApiMock;
    if (url.startsWith('https://www.googleapis.com/calendar/v3/') && activeMock) {
      const mocked = await activeMock(
        url,
        route.request().headers(),
        route.request().method(),
        route.request().postData()
      );
      if (mocked) {
        return route.fulfill({
          status: mocked.status,
          contentType: 'application/json',
          headers: mocked.headers,
          body: JSON.stringify(mocked.body),
        });
      }
    }
    // Block any live network calls (FloristOne, WhatsApp, Google APIs)
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: false, offlineStub: true }),
    });
  });

  // Discover real MV3 extension ID from background service worker
  let [serviceWorker] = context.serviceWorkers();
  if (!serviceWorker) {
    serviceWorker = await context.waitForEvent('serviceworker', { timeout: 15000 });
  }
  const swUrl = serviceWorker.url();
  const match = swUrl.match(/^chrome-extension:\/\/([^/]+)\//);
  if (!match) {
    throw new Error(`Could not determine extension ID from service worker URL: ${swUrl}`);
  }
  const extensionId = match[1];

  const getActiveServiceWorker = async (): Promise<Worker> => {
    const workers = context.serviceWorkers();
    if (workers.length > 0) {
      serviceWorker = workers[0];
      return serviceWorker;
    }
    serviceWorker = await context.waitForEvent('serviceworker', { timeout: 15000 });
    return serviceWorker;
  };

  const stubServiceWorkerAuthToken = async (token = 'mock-oauth-token'): Promise<void> => {
    const sw = await getActiveServiceWorker();
    await sw.evaluate((tok: string) => {
      const g = globalThis as unknown as ChromeExtensionGlobal;
      if (g.chrome && g.chrome.identity) {
        Object.defineProperty(g.chrome.identity, 'getAuthToken', {
          configurable: true,
          writable: true,
          value: (_opts: Record<string, unknown>, cb?: (t: string) => void) => {
            if (typeof cb === 'function') cb(tok);
            return Promise.resolve({ token: tok });
          },
        });
      }
    }, token);
  };

  const stubPageAuthToken = async (page: Page, token = 'mock-oauth-token'): Promise<void> => {
    await page.addInitScript((tok: string) => {
      const g = globalThis as unknown as ChromeExtensionGlobal;
      if (g.chrome && g.chrome.identity) {
        Object.defineProperty(g.chrome.identity, 'getAuthToken', {
          configurable: true,
          writable: true,
          value: (_opts: Record<string, unknown>, cb?: (t: string) => void) => {
            if (typeof cb === 'function') cb(tok);
            return Promise.resolve({ token: tok });
          },
        });
      }
    }, token);
  };

  const clearStorage = async (page?: Page): Promise<void> => {
    const sw = await getActiveServiceWorker();
    await sw.evaluate(async () => {
      const g = globalThis as unknown as ChromeExtensionGlobal;
      await new Promise<void>((resolve) => g.chrome.storage.local.clear(() => resolve()));
      await new Promise<void>((resolve) => g.chrome.storage.sync.clear(() => resolve()));
    });
    if (page && !page.isClosed()) {
      await page.evaluate(() => {
        try {
          localStorage.clear();
        } catch {
          // ignore opaque origin localStorage errors
        }
      });
    }
  };

  const setLocalStorage = async (items: Record<string, unknown>): Promise<void> => {
    const sw = await getActiveServiceWorker();
    await sw.evaluate(async (payload: Record<string, unknown>) => {
      const g = globalThis as unknown as ChromeExtensionGlobal;
      await new Promise<void>((resolve) => g.chrome.storage.local.set(payload, () => resolve()));
    }, items);
  };

  const getLocalStorage = async (
    keys: string[] | null = null
  ): Promise<Record<string, unknown>> => {
    const sw = await getActiveServiceWorker();
    return sw.evaluate(async (k: string[] | null) => {
      const g = globalThis as unknown as ChromeExtensionGlobal;
      return new Promise<Record<string, unknown>>((resolve) =>
        g.chrome.storage.local.get(k, (res) => resolve(res || {}))
      );
    }, keys);
  };

  const setSyncStorage = async (items: Record<string, unknown>): Promise<void> => {
    const sw = await getActiveServiceWorker();
    await sw.evaluate(async (payload: Record<string, unknown>) => {
      const g = globalThis as unknown as ChromeExtensionGlobal;
      await new Promise<void>((resolve) => g.chrome.storage.sync.set(payload, () => resolve()));
    }, items);
  };

  const getSyncStorage = async (keys: string[] | null = null): Promise<Record<string, unknown>> => {
    const sw = await getActiveServiceWorker();
    return sw.evaluate(async (k: string[] | null) => {
      const g = globalThis as unknown as ChromeExtensionGlobal;
      return new Promise<Record<string, unknown>>((resolve) =>
        g.chrome.storage.sync.get(k, (res) => resolve(res || {}))
      );
    }, keys);
  };

  const openPopup = async (popupOpts: OpenPopupOptions = {}): Promise<Page> => {
    const page = await context.newPage();
    if (popupOpts.colorScheme) {
      await page.emulateMedia({ colorScheme: popupOpts.colorScheme });
    }
    await page.setViewportSize(popupOpts.viewport || { width: 420, height: 760 });
    await page.addInitScript(() => {
      try {
        if (!sessionStorage.getItem('__pw_ls_cleared')) {
          localStorage.clear();
          sessionStorage.setItem('__pw_ls_cleared', '1');
        }
      } catch {
        // ignore opaque origin storage errors
      }
    });
    await stubPageAuthToken(page, popupOpts.authToken || 'mock-oauth-token');

    if (popupOpts.seedSync) {
      await setSyncStorage(popupOpts.seedSync);
    }
    if (popupOpts.seedLocal) {
      await setLocalStorage(popupOpts.seedLocal);
    }

    const querySuffix = popupOpts.query
      ? popupOpts.query.startsWith('?')
        ? popupOpts.query
        : `?${popupOpts.query}`
      : '';
    await page.goto(`chrome-extension://${extensionId}/popup/popup.html${querySuffix}`, {
      waitUntil: 'domcontentloaded',
    });
    return page;
  };

  const openCalendarFixture = async (
    calOpts: {
      viewport?: { width: number; height: number };
      colorScheme?: 'light' | 'dark';
    } = {}
  ): Promise<Page> => {
    const page = await context.newPage();
    if (calOpts.colorScheme) {
      await page.emulateMedia({ colorScheme: calOpts.colorScheme });
    }
    if (calOpts.viewport) {
      await page.setViewportSize(calOpts.viewport);
    }
    await page.goto('https://calendar.google.com/calendar/u/0/r', {
      waitUntil: 'domcontentloaded',
    });
    return page;
  };

  const close = async (): Promise<void> => {
    internalCalendarApiMock = null;
    if (context) {
      await context.close();
    }
    if (userDataDir && fs.existsSync(userDataDir)) {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  };

  return {
    context,
    userDataDir,
    extensionId,
    serviceWorker,
    setCalendarApiMock: (handler) => {
      internalCalendarApiMock = handler;
    },
    clearCalendarApiMock: () => {
      internalCalendarApiMock = null;
    },
    stubServiceWorkerAuthToken,
    stubPageAuthToken,
    clearStorage,
    setLocalStorage,
    getLocalStorage,
    setSyncStorage,
    getSyncStorage,
    openPopup,
    openCalendarFixture,
    close,
  };
}
