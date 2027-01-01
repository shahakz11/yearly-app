import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT_DIR = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');
const ANALYTICS_PATH = path.join(DOCS_DIR, 'assets', 'analytics.js');
const INDEX_HTML_PATH = path.join(DOCS_DIR, 'index.html');
const QUIZ_HTML_PATH = path.join(DOCS_DIR, 'quiz', 'index.html');
const QUIZ_JS_PATH = path.join(DOCS_DIR, 'assets', 'quiz.js');

const ALL_PUBLIC_HTML_PAGES = [
  'index.html',
  'quiz/index.html',
  'about.html',
  'privacy.html',
  'support.html',
  'terms.html',
  'google-calendar-birthday-reminders/index.html',
  'send-flowers-from-google-calendar/index.html',
  'how-to-never-forget-birthdays/index.html',
  'yearly-vs-calendar-reminders-and-florists/index.html',
];

const EXPECTED_CONSENT_REQUIRED_REGIONS = [
  'AT',
  'BE',
  'BG',
  'CH',
  'CY',
  'CZ',
  'DE',
  'DK',
  'EE',
  'ES',
  'FI',
  'FR',
  'GB',
  'GR',
  'HR',
  'HU',
  'IE',
  'IS',
  'IT',
  'LI',
  'LT',
  'LU',
  'LV',
  'MT',
  'NL',
  'NO',
  'PL',
  'PT',
  'RO',
  'SE',
  'SI',
  'SK',
];

interface MockAnchor {
  attrs: Record<string, string>;
  getAttribute: (name: string) => string | null;
  setAttribute: (name: string, val: string) => void;
  closest: (selector: string) => MockAnchor | null;
}

function createMockAnchor(href: string, extraAttrs: Record<string, string> = {}): MockAnchor {
  const attrs: Record<string, string> = { href, ...extraAttrs };
  const anchor: MockAnchor = {
    attrs,
    getAttribute(name: string) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
    setAttribute(name: string, val: string) {
      attrs[name] = String(val);
    },
    closest(selector: string) {
      if (selector === 'a[href]') return anchor;
      return null;
    },
  };
  return anchor;
}

interface MockUiElement {
  tagName: string;
  id: string;
  className?: string;
  type?: string;
  href?: string;
  textContent: string;
  style: {
    cssText: string;
    display: string;
    background?: string;
    borderColor?: string;
    color?: string;
  };
  attrs: Record<string, string>;
  children: Array<{ textContent?: string }>;
  firstElementChild?: MockUiElement | null;
  listeners: Record<string, Array<() => void>>;
  setAttribute: (name: string, val: string) => void;
  getAttribute: (name: string) => string | null;
  appendChild: (child: { textContent?: string }) => unknown;
  addEventListener: (type: string, cb: () => void) => void;
  click: () => void;
  focus: () => void;
  contains: (target: unknown) => boolean;
}

function createMockUiElement(
  tagName: string,
  onFocus?: (el: MockUiElement) => void
): MockUiElement {
  let ownText = '';
  const el: MockUiElement = {
    tagName: tagName.toUpperCase(),
    id: '',
    get textContent() {
      if (el.children.length === 0) {
        return ownText;
      }
      return el.children.map((child) => child.textContent || '').join('');
    },
    set textContent(val: string) {
      ownText = String(val);
      el.children = [];
    },
    style: { cssText: '', display: '' },
    attrs: {},
    children: [],
    listeners: {},
    setAttribute(name: string, val: string) {
      el.attrs[name] = String(val);
    },
    getAttribute(name: string) {
      return Object.prototype.hasOwnProperty.call(el.attrs, name) ? el.attrs[name] : null;
    },
    appendChild(child: { textContent?: string }) {
      el.children.push(child);
      return child;
    },
    addEventListener(type: string, cb: () => void) {
      if (!el.listeners[type]) el.listeners[type] = [];
      el.listeners[type].push(cb);
    },
    click() {
      (el.listeners.click || []).forEach((cb) => cb());
    },
    focus() {
      if (onFocus) {
        onFocus(el);
      }
    },
    contains(target: unknown): boolean {
      if (target === el) return true;
      for (const child of el.children) {
        if (child === target) return true;
        const mockChild = child as Partial<MockUiElement>;
        if (typeof mockChild.contains === 'function' && mockChild.contains(target)) {
          return true;
        }
      }
      return false;
    },
  };
  return el;
}

function runAnalyticsSandbox(options: {
  url: string;
  initialSessionStorage?: Record<string, string>;
  initialLocalStorage?: Record<string, string>;
  anchors?: MockAnchor[];
  existingGtagScript?: boolean;
  timeZone?: string;
  mountUi?: boolean;
  includeFooter?: boolean;
}) {
  const sessionMap = new Map<string, string>(Object.entries(options.initialSessionStorage || {}));
  const localMap = new Map<string, string>(Object.entries(options.initialLocalStorage || {}));
  const listeners: Record<string, Array<(ev: unknown) => void>> = {};
  const anchors = options.anchors || [];
  const urlObj = new URL(options.url);
  const appendedScripts: Array<{ async: boolean; src: string }> = [];
  const createdElements: MockUiElement[] = [];
  const bodyChildren: MockUiElement[] = [];
  const footerContainerEl = options.includeFooter ? createMockUiElement('div') : null;
  const footerEl = options.includeFooter ? createMockUiElement('footer') : null;
  if (footerEl && footerContainerEl) {
    footerEl.appendChild(footerContainerEl);
    footerEl.firstElementChild = footerContainerEl;
  }

  const findById = (id: string): MockUiElement | null => {
    for (const el of createdElements) {
      if (el.id === id) return el;
    }
    return null;
  };

  const sessionStorage = {
    getItem: (k: string) => (sessionMap.has(k) ? sessionMap.get(k)! : null),
    setItem: (k: string, v: string) => {
      sessionMap.set(k, String(v));
    },
    removeItem: (k: string) => {
      sessionMap.delete(k);
    },
    clear: () => sessionMap.clear(),
  };

  const localStorage = {
    getItem: (k: string) => (localMap.has(k) ? localMap.get(k)! : null),
    setItem: (k: string, v: string) => {
      localMap.set(k, String(v));
    },
    removeItem: (k: string) => {
      localMap.delete(k);
    },
    clear: () => localMap.clear(),
  };

  const documentMock: Record<string, unknown> = {
    readyState: 'complete',
    cookie: '',
    activeElement: null as MockUiElement | null,
    head: {
      appendChild: (node: { async: boolean; src: string }) => {
        appendedScripts.push(node);
      },
    },
    getElementsByTagName: () => [
      {
        appendChild: (node: { async: boolean; src: string }) => {
          appendedScripts.push(node);
        },
      },
    ],
    createElement: (tag: string) => {
      if (tag === 'script') {
        return { async: false, src: '' };
      }
      const el = createMockUiElement(tag, (focused) => {
        documentMock.activeElement = focused;
      });
      createdElements.push(el);
      return el;
    },
    createTextNode: (text: string) => ({ textContent: text }),
    getElementById: (id: string) => findById(id),
    querySelector: (selector: string) => {
      if (selector === 'footer') {
        return footerEl;
      }
      if (options.existingGtagScript && selector.includes('googletagmanager.com/gtag/js')) {
        return { src: 'https://www.googletagmanager.com/gtag/js?id=G-2KK154DBE3' };
      }
      return null;
    },
    querySelectorAll: (selector: string) => (selector === 'a[href]' ? anchors : []),
    addEventListener: (type: string, cb: (ev: unknown) => void) => {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(cb);
    },
  };

  if (options.mountUi) {
    documentMock.body = {
      appendChild: (node: MockUiElement) => {
        bodyChildren.push(node);
        return node;
      },
    };
  }

  let nextTimerId = 1;
  const scheduledTimers = new Map<number, { fn: () => void; ms: number }>();

  const windowMock: Record<string, unknown> = {
    location: {
      href: urlObj.toString(),
      origin: urlObj.origin,
      protocol: urlObj.protocol,
      pathname: urlObj.pathname,
      search: urlObj.search,
      hash: urlObj.hash,
    },
    sessionStorage,
    localStorage,
    setTimeout: (fn: () => void, ms: number) => {
      const id = nextTimerId++;
      scheduledTimers.set(id, { fn, ms });
      return id;
    },
    clearTimeout: (id: number) => {
      scheduledTimers.delete(id);
    },
    addEventListener: (type: string, cb: (ev: unknown) => void) => {
      if (!listeners[`window:${type}`]) listeners[`window:${type}`] = [];
      listeners[`window:${type}`].push(cb);
    },
  };
  if (options.timeZone) {
    windowMock.Intl = {
      DateTimeFormat: () => ({
        resolvedOptions: () => ({ timeZone: options.timeZone }),
      }),
    };
  }
  windowMock.window = windowMock;
  windowMock.document = documentMock;
  windowMock.URL = URL;
  windowMock.URLSearchParams = URLSearchParams;

  const scriptCode = fs.readFileSync(ANALYTICS_PATH, 'utf8');
  vm.runInNewContext(scriptCode, windowMock, { filename: 'analytics.js' });

  const dataLayer = windowMock.dataLayer as unknown[][];
  const YearlyAnalytics = windowMock.YearlyAnalytics as {
    config: {
      googleAdsId: string;
      googleAdsConversionSendTo: string;
      ga4MeasurementId: string;
    };
    trackEvent: (name: string, params?: Record<string, unknown>) => void;
    getAttributionParams: () => Record<string, string>;
    decorateLinks: () => void;
    setContext: (ctx: Record<string, unknown>) => void;
    getConsent: () => string | null;
    setConsent: (choice: 'granted' | 'denied') => string | null;
    openConsentBanner: () => void;
    isEeaUkChTimezone: () => boolean;
  };

  return {
    windowMock,
    documentMock,
    sessionMap,
    localMap,
    appendedScripts,
    bodyChildren,
    footerEl,
    footerContainerEl,
    dataLayer,
    YearlyAnalytics,
    createdElements,
    scheduledTimers,
    flushTimers: () => {
      const entries = Array.from(scheduledTimers.entries());
      scheduledTimers.clear();
      for (const [, timer] of entries) {
        timer.fn();
      }
    },
    getElementById: findById,
    dispatchClick: (anchor: MockAnchor) => {
      (listeners.click || []).forEach((cb) => cb({ target: anchor }));
    },
    dispatchKeydown: (key: string) => {
      let defaultPrevented = false;
      const ev = {
        key,
        preventDefault: () => {
          defaultPrevented = true;
        },
      };
      (listeners.keydown || []).forEach((cb) => cb(ev));
      return { defaultPrevented };
    },
  };
}

describe('Website Consent Mode v2, UTM attribution & mobile handoff', () => {
  it('initializes region-scoped EEA/GB/CH denied defaults followed by global analytics and ad measurement granted defaults (with ad_personalization denied) before js/config', () => {
    const { dataLayer, appendedScripts, YearlyAnalytics } = runAnalyticsSandbox({
      url: 'https://yearly.click/',
    });

    const entries = dataLayer.map((args) => Array.from(args));
    expect(entries[0]).toEqual([
      'consent',
      'default',
      {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'denied',
        region: EXPECTED_CONSENT_REQUIRED_REGIONS,
        wait_for_update: 500,
      },
    ]);
    expect((entries[0][2] as { region: string[] }).region).toHaveLength(32);
    expect(entries[1]).toEqual([
      'consent',
      'default',
      {
        ad_storage: 'granted',
        ad_user_data: 'granted',
        ad_personalization: 'denied',
        analytics_storage: 'granted',
      },
    ]);
    expect(entries[2]).toEqual(['set', 'url_passthrough', true]);

    const jsIdx = entries.findIndex((e) => e[0] === 'js');
    const adsConfigIdx = entries.findIndex((e) => e[0] === 'config' && e[1] === 'AW-18531225974');
    const ga4ConfigIdx = entries.findIndex((e) => e[0] === 'config' && e[1] === 'G-2KK154DBE3');
    expect(jsIdx).toBeGreaterThan(2);
    expect(adsConfigIdx).toBeGreaterThan(jsIdx);
    expect(ga4ConfigIdx).toBeGreaterThan(jsIdx);
    expect(appendedScripts).toHaveLength(1);
    expect(appendedScripts[0].src).toBe('https://www.googletagmanager.com/gtag/js?id=G-2KK154DBE3');
    expect(YearlyAnalytics.getConsent()).toBeNull();
  });

  it('does not append a duplicate gtag.js script tag when static gtag.js markup is already present', () => {
    const { appendedScripts } = runAnalyticsSandbox({
      url: 'https://yearly.click/',
      existingGtagScript: true,
    });
    expect(appendedScripts).toHaveLength(0);
  });

  it('updates gtag consent and honors persisted granted or denied opt-out choices in localStorage across reloads', () => {
    const first = runAnalyticsSandbox({ url: 'https://yearly.click/' });
    first.YearlyAnalytics.setConsent('granted');

    expect(first.localMap.get('yearly_consent_choice')).toBe('granted');
    expect(first.YearlyAnalytics.getConsent()).toBe('granted');

    const firstEntries = first.dataLayer.map((args) => Array.from(args));
    expect(firstEntries).toContainEqual([
      'consent',
      'update',
      {
        ad_storage: 'granted',
        ad_user_data: 'granted',
        ad_personalization: 'denied',
        analytics_storage: 'granted',
      },
    ]);

    // Simulate reload with persisted granted choice
    const reloaded = runAnalyticsSandbox({
      url: 'https://yearly.click/quiz/',
      initialLocalStorage: { yearly_consent_choice: 'granted' },
    });
    const reloadedEntries = reloaded.dataLayer.map((args) => Array.from(args));
    expect(reloadedEntries[0][0]).toBe('consent');
    expect(reloadedEntries[0][1]).toBe('default');
    expect(reloadedEntries[1][0]).toBe('consent');
    expect(reloadedEntries[1][1]).toBe('default');
    expect(reloadedEntries[2]).toEqual(['set', 'url_passthrough', true]);
    expect(reloadedEntries[3]).toEqual([
      'consent',
      'update',
      {
        ad_storage: 'granted',
        ad_user_data: 'granted',
        ad_personalization: 'denied',
        analytics_storage: 'granted',
      },
    ]);

    // Opt out and verify persisted denied preference overrides global default on reload
    reloaded.YearlyAnalytics.setConsent('denied');
    expect(reloaded.localMap.get('yearly_consent_choice')).toBe('denied');
    const afterDecline = reloaded.dataLayer.map((args) => Array.from(args));
    expect(afterDecline[afterDecline.length - 1]).toEqual([
      'consent',
      'update',
      {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'denied',
      },
    ]);

    // Simulate reload with persisted denied opt-out choice overriding global ad_storage/ad_user_data/analytics_storage defaults
    const optedOutReload = runAnalyticsSandbox({
      url: 'https://yearly.click/',
      initialLocalStorage: { yearly_consent_choice: 'denied' },
    });
    const optedOutEntries = optedOutReload.dataLayer.map((args) => Array.from(args));
    expect(optedOutEntries[3]).toEqual([
      'consent',
      'update',
      {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'denied',
      },
    ]);
    const jsIdx = optedOutEntries.findIndex((e) => e[0] === 'js');
    const adsConfigIdx = optedOutEntries.findIndex(
      (e) => e[0] === 'config' && e[1] === 'AW-18531225974'
    );
    const ga4ConfigIdx = optedOutEntries.findIndex(
      (e) => e[0] === 'config' && e[1] === 'G-2KK154DBE3'
    );
    expect(jsIdx).toBeGreaterThan(3);
    expect(adsConfigIdx).toBeGreaterThan(jsIdx);
    expect(ga4ConfigIdx).toBeGreaterThan(jsIdx);
  });

  it('includes identical inline Consent Mode v2 bootstrap immediately before async gtag.js in <head> across all 9 docs/ HTML pages', () => {
    const staticGtagTag =
      '<script async src="https://www.googletagmanager.com/gtag/js?id=G-2KK154DBE3"></script>';
    const bootstrapSnippets = new Set<string>();

    for (const relPath of ALL_PUBLIC_HTML_PAGES) {
      const html = fs.readFileSync(path.join(DOCS_DIR, relPath), 'utf8');
      const headMatch = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
      expect(headMatch).not.toBeNull();
      const headHtml = headMatch![1];

      const stylesheetMatches = [
        ...headHtml.matchAll(/<link\b[^>]*\brel\s*=\s*["']stylesheet["'][^>]*>/gi),
      ];
      expect(stylesheetMatches.length).toBeGreaterThan(0);
      const lastStylesheet = stylesheetMatches[stylesheetMatches.length - 1];
      const lastStylesheetEnd = (lastStylesheet.index ?? 0) + lastStylesheet[0].length;

      const analyticsIdx = headHtml.search(
        /<script\b[^>]*\bsrc\s*=\s*["'](?:\.\.\/)?assets\/analytics\.js["'][^>]*>\s*<\/script>/i
      );
      const inlineScripts = [
        ...headHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi),
      ].filter((m) => !/\bsrc\s*=/i.test(m[1]) && !/application\/ld\+json/i.test(m[1]));
      const consentBootstrap = inlineScripts.find((m) =>
        m[2].includes('__yearlyConsentBootstrapped')
      );
      const gtagIdx = headHtml.indexOf(staticGtagTag);

      expect(analyticsIdx).toBeGreaterThan(lastStylesheetEnd);
      expect(consentBootstrap).toBeDefined();
      const bootstrapStart = consentBootstrap!.index ?? -1;
      const bootstrapEnd = bootstrapStart + consentBootstrap![0].length;
      expect(bootstrapStart).toBeGreaterThan(lastStylesheetEnd);
      expect(gtagIdx).toBeGreaterThan(bootstrapEnd);
      expect(
        headHtml
          .slice(bootstrapEnd, gtagIdx)
          .replace(/<!--[\s\S]*?-->/g, '')
          .trim()
      ).toBe('');

      bootstrapSnippets.add(consentBootstrap![2].trim());
    }

    expect(bootstrapSnippets.size).toBe(1);
  });

  it('queues Consent Mode v2 defaults in inline bootstrap and prevents duplicate consent defaults when deferred analytics.js executes', () => {
    const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
    const headHtml = indexHtml.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)![1];
    const bootstrapCode = [...headHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].find(
      (m) =>
        !/\bsrc\s*=/i.test(m[1]) &&
        !/application\/ld\+json/i.test(m[1]) &&
        m[2].includes('__yearlyConsentBootstrapped')
    )![2];

    const localMap = new Map<string, string>([['yearly_consent_choice', 'denied']]);
    const sessionMap = new Map<string, string>();
    const urlObj = new URL('https://yearly.click/?utm_source=google&utm_medium=cpc');
    const windowObj: Record<string, unknown> = {
      location: {
        href: urlObj.href,
        origin: urlObj.origin,
        pathname: urlObj.pathname,
        search: urlObj.search,
        hash: urlObj.hash,
        hostname: urlObj.hostname,
      },
      localStorage: {
        getItem: (k: string) => (localMap.has(k) ? localMap.get(k)! : null),
        setItem: (k: string, v: string) => {
          localMap.set(k, String(v));
        },
        removeItem: (k: string) => {
          localMap.delete(k);
        },
      },
      sessionStorage: {
        getItem: (k: string) => (sessionMap.has(k) ? sessionMap.get(k)! : null),
        setItem: (k: string, v: string) => {
          sessionMap.set(k, String(v));
        },
      },
      addEventListener: () => undefined,
      URL,
      URLSearchParams,
    };
    windowObj.window = windowObj;
    windowObj.self = windowObj;

    const documentMock = {
      readyState: 'complete',
      cookie: '',
      head: { appendChild: () => undefined },
      getElementsByTagName: () => [{ appendChild: () => undefined }],
      createElement: () => ({ async: false, src: '' }),
      querySelector: (selector: string) =>
        selector.includes('googletagmanager.com/gtag/js') ? { src: 'existing' } : null,
      querySelectorAll: () => [],
      addEventListener: () => undefined,
    };

    const ctx = vm.createContext({
      window: windowObj,
      self: windowObj,
      document: documentMock,
      URL,
      URLSearchParams,
      console,
    });

    // 1. Run inline <head> consent bootstrap synchronously (before gtag.js)
    vm.runInContext(bootstrapCode, ctx, { filename: 'inline-consent-bootstrap.js' });
    expect(windowObj.__yearlyConsentBootstrapped).toBe(true);
    expect(typeof windowObj.gtag).toBe('function');

    const afterBootstrap = ((windowObj.dataLayer as unknown[]) || []).map((args) =>
      Array.from(args as ArrayLike<unknown>)
    );
    expect(afterBootstrap).toEqual([
      [
        'consent',
        'default',
        {
          ad_storage: 'denied',
          ad_user_data: 'denied',
          ad_personalization: 'denied',
          analytics_storage: 'denied',
          region: EXPECTED_CONSENT_REQUIRED_REGIONS,
          wait_for_update: 500,
        },
      ],
      [
        'consent',
        'default',
        {
          ad_storage: 'granted',
          ad_user_data: 'granted',
          ad_personalization: 'denied',
          analytics_storage: 'granted',
        },
      ],
      ['set', 'url_passthrough', true],
      [
        'consent',
        'update',
        {
          ad_storage: 'denied',
          ad_user_data: 'denied',
          ad_personalization: 'denied',
          analytics_storage: 'denied',
        },
      ],
    ]);

    // 2. Run deferred docs/assets/analytics.js afterwards — must NOT emit duplicate consent defaults or updates
    const analyticsCode = fs.readFileSync(ANALYTICS_PATH, 'utf8');
    vm.runInContext(analyticsCode, ctx, { filename: 'analytics.js' });

    const afterAnalytics = ((windowObj.dataLayer as unknown[]) || []).map((args) =>
      Array.from(args as ArrayLike<unknown>)
    );
    const consentDefaults = afterAnalytics.filter((e) => e[0] === 'consent' && e[1] === 'default');
    const consentUpdates = afterAnalytics.filter((e) => e[0] === 'consent' && e[1] === 'update');
    const urlPassthroughs = afterAnalytics.filter(
      (e) => e[0] === 'set' && e[1] === 'url_passthrough'
    );
    expect(consentDefaults).toHaveLength(2);
    expect(consentUpdates).toHaveLength(1);
    expect(urlPassthroughs).toHaveLength(1);
    expect(afterAnalytics.some((e) => e[0] === 'js')).toBe(true);
    expect(afterAnalytics.some((e) => e[0] === 'config' && e[1] === 'AW-18531225974')).toBe(true);
    expect(afterAnalytics.some((e) => e[0] === 'config' && e[1] === 'G-2KK154DBE3')).toBe(true);
  });

  it('auto-opens consent banner in EEA/UK/CH timezones and shows opt-out preference toggle in non-EEA timezones', () => {
    const usVisit = runAnalyticsSandbox({
      url: 'https://yearly.click/',
      timeZone: 'America/New_York',
      mountUi: true,
    });
    const usBanner = usVisit.getElementById('yearly-consent-banner');
    const usToggle = usVisit.getElementById('yearly-consent-toggle');
    const usToast = usVisit.getElementById('yearly-consent-toast');

    expect(usBanner?.style.display).toBe('none');
    expect(usToggle?.style.display).toBe('inline-flex');
    expect(usToggle?.textContent).toBe('Analytics & Ads: On');
    expect(usToggle?.getAttribute('aria-pressed')).toBe('true');
    expect(usToggle?.getAttribute('data-consent-state')).toBe('default');
    expect(usToggle?.getAttribute('aria-label')).toContain('analytics and ad measurement');

    // Non-EEA visitor opts out in a single click on the toggle and sees a transient confirmation toast
    usToggle?.click();
    expect(usVisit.localMap.get('yearly_consent_choice')).toBe('denied');
    expect(usBanner?.style.display).toBe('none');
    expect(usToggle?.style.display).toBe('inline-flex');
    expect(usToggle?.textContent).toBe('Analytics & Ads: Off');
    expect(usToggle?.getAttribute('aria-pressed')).toBe('false');
    expect(usToggle?.getAttribute('data-consent-state')).toBe('denied');
    expect(usToast?.getAttribute('role')).toBe('status');
    expect(usToast?.getAttribute('aria-live')).toBe('polite');
    expect(usToast?.style.cssText).toContain('z-index:400');
    expect(usToast?.style.cssText).toContain('pointer-events:none');
    expect(usToast?.style.display).toBe('block');
    expect(usToast?.textContent).toContain('off');
    expect(usVisit.dataLayer.map((args) => Array.from(args)).pop()).toEqual([
      'consent',
      'update',
      {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'denied',
      },
    ]);

    // Auto-dismiss hides the toast after the timer elapses
    usVisit.flushTimers();
    expect(usToast?.style.display).toBe('none');

    // Second click re-enables analytics & ad measurement while keeping ad_personalization denied
    usToggle?.click();
    expect(usVisit.localMap.get('yearly_consent_choice')).toBe('granted');
    expect(usToggle?.textContent).toBe('Analytics & Ads: On');
    expect(usToggle?.getAttribute('aria-pressed')).toBe('true');
    expect(usToggle?.getAttribute('data-consent-state')).toBe('granted');
    expect(usToast?.style.display).toBe('block');
    expect(usVisit.dataLayer.map((args) => Array.from(args)).pop()).toEqual([
      'consent',
      'update',
      {
        ad_storage: 'granted',
        ad_user_data: 'granted',
        ad_personalization: 'denied',
        analytics_storage: 'granted',
      },
    ]);

    // EEA/UK/CH visitor with no stored choice sees the opt-in banner automatically
    const eeaVisit = runAnalyticsSandbox({
      url: 'https://yearly.click/',
      timeZone: 'Europe/Berlin',
      mountUi: true,
    });
    const eeaBanner = eeaVisit.getElementById('yearly-consent-banner');
    const eeaToggle = eeaVisit.getElementById('yearly-consent-toggle');

    expect(eeaBanner?.style.display).toBe('block');
    expect(eeaToggle?.style.display).toBe('none');
  });

  it('mounts #yearly-consent-toggle inside <footer> with non-fixed dark-footer styling and uses a unified overlay z-index for #yearly-consent-banner', () => {
    const visit = runAnalyticsSandbox({
      url: 'https://yearly.click/quiz/',
      timeZone: 'Europe/Berlin',
      mountUi: true,
      includeFooter: true,
    });

    const banner = visit.getElementById('yearly-consent-banner');
    const toggleSlot = visit.getElementById('yearly-consent-footer-slot');
    const toggle = visit.getElementById('yearly-consent-toggle');
    const toast = visit.getElementById('yearly-consent-toast');
    const acceptBtn = visit.getElementById('yearly-consent-accept');

    expect(banner?.style.cssText).toContain('z-index:200');
    expect(banner?.style.cssText).not.toContain('z-index:9999');
    expect(toast?.style.cssText).toContain('z-index:400');
    expect(banner?.style.display).toBe('block');
    expect(toggleSlot?.style.display).toBe('none');
    expect(toggle?.style.display).toBe('none');

    // Toggle slot is mounted inside the footer container rather than floating fixed in body
    expect(visit.footerContainerEl?.children).toContain(toggleSlot);
    expect(visit.bodyChildren).toContain(banner);
    expect(visit.bodyChildren).toContain(toast);
    expect(visit.bodyChildren).not.toContain(toggleSlot);
    expect(visit.bodyChildren).not.toContain(toggle);
    expect(toggle?.style.cssText).toContain('position:static');
    expect(toggle?.style.cssText).not.toContain('position:fixed');
    expect(toggle?.style.cssText).toContain('color:#e2e8f0');

    // Accepting consent hides banner, keeps ad_personalization denied, and shows footer toggle
    acceptBtn?.click();
    expect(visit.localMap.get('yearly_consent_choice')).toBe('granted');
    expect(banner?.style.display).toBe('none');
    expect(toggleSlot?.style.display).toBe('flex');
    expect(toggle?.style.display).toBe('inline-flex');
    expect(toggle?.textContent).toBe('Analytics & Ads: On');
    expect(visit.dataLayer.map((args) => Array.from(args)).pop()).toEqual([
      'consent',
      'update',
      {
        ad_storage: 'granted',
        ad_user_data: 'granted',
        ad_personalization: 'denied',
        analytics_storage: 'granted',
      },
    ]);

    // Clicking the footer toggle immediately opts out in one click and displays the status toast
    toggle?.click();
    expect(visit.localMap.get('yearly_consent_choice')).toBe('denied');
    expect(banner?.style.display).toBe('none');
    expect(toggleSlot?.style.display).toBe('flex');
    expect(toggle?.style.display).toBe('inline-flex');
    expect(toggle?.textContent).toBe('Analytics & Ads: Off');
    expect(toast?.style.display).toBe('block');
  });

  it('uses a non-occluding inline fallback in document.body when no <footer> is present', () => {
    const visit = runAnalyticsSandbox({
      url: 'https://yearly.click/',
      timeZone: 'America/New_York',
      mountUi: true,
      includeFooter: false,
    });

    const toggleSlot = visit.getElementById('yearly-consent-footer-slot');
    const toggle = visit.getElementById('yearly-consent-toggle');

    expect(visit.bodyChildren).toContain(toggleSlot);
    expect(toggle?.style.cssText).toContain('position:static');
    expect(toggle?.style.cssText).not.toContain('position:fixed');
    expect(toggle?.style.cssText).toContain('min-height:44px');
    expect(toggle?.style.display).toBe('inline-flex');
  });

  it('uses plain-language copy, 44px touch targets, and keyboard focus management with Escape dismissal', () => {
    const visit = runAnalyticsSandbox({
      url: 'https://yearly.click/',
      timeZone: 'Europe/Berlin',
      mountUi: true,
      includeFooter: true,
    });

    const banner = visit.getElementById('yearly-consent-banner')!;
    const declineBtn = visit.getElementById('yearly-consent-decline')!;
    const acceptBtn = visit.getElementById('yearly-consent-accept')!;
    const toggle = visit.getElementById('yearly-consent-toggle')!;
    const policyLink = visit.createdElements.find(
      (el) => el.tagName === 'A' && el.textContent === 'Privacy Policy'
    );

    // Plain-language copy without SDK jargon or non-EEA rules
    expect(banner.textContent).toContain('optional site analytics');
    expect(banner.textContent).toContain('Google Calendar data is never tracked');
    expect(banner.textContent).not.toContain('Google Consent Mode v2');
    expect(banner.textContent).not.toContain('EEA, UK, and CH');
    expect(banner.textContent).not.toContain('outside Europe');

    // Compact bottom-bar styling and 44px minimum touch targets
    expect(banner.style.cssText).toContain('bottom:0');
    expect(banner.style.cssText).toContain('left:0');
    expect(banner.style.cssText).toContain('right:0');
    expect(declineBtn.style.cssText).toContain('min-height:44px');
    expect(acceptBtn.style.cssText).toContain('min-height:44px');
    expect(toggle.style.cssText).toContain('min-height:44px');
    expect(policyLink).toBeDefined();
    expect(policyLink!.style.cssText).toContain('min-height:44px');

    // Initial auto-opened EEA banner does not dismiss on Escape and does not jump focus to footer on first choice
    visit.dispatchKeydown('Escape');
    expect(banner.style.display).toBe('block');
    declineBtn.click();
    expect(banner.style.display).toBe('none');
    expect(visit.documentMock.activeElement).toBeNull();

    // Programmatically reopening the consent banner moves keyboard focus into #yearly-consent-banner
    toggle.focus();
    visit.YearlyAnalytics.openConsentBanner();
    expect(banner.style.display).toBe('block');
    expect(banner.contains(visit.documentMock.activeElement)).toBe(true);
    expect(visit.documentMock.activeElement).toBe(declineBtn);

    // Pressing Escape closes the reopened banner without changing stored consent and restores focus to #yearly-consent-toggle
    const escResult = visit.dispatchKeydown('Escape');
    expect(escResult.defaultPrevented).toBe(true);
    expect(banner.style.display).toBe('none');
    expect(visit.localMap.get('yearly_consent_choice')).toBe('denied');
    expect(visit.documentMock.activeElement).toBe(toggle);

    // Reopening banner and completing a choice restores focus to #yearly-consent-toggle
    visit.YearlyAnalytics.openConsentBanner();
    expect(banner.contains(visit.documentMock.activeElement)).toBe(true);
    acceptBtn.click();
    expect(banner.style.display).toBe('none');
    expect(visit.localMap.get('yearly_consent_choice')).toBe('granted');
    expect(visit.documentMock.activeElement).toBe(toggle);
  });

  it('replays ad_personalization as denied in inline <head> bootstrap when yearly_consent_choice is granted', () => {
    const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
    const headHtml = indexHtml.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)![1];
    const bootstrapCode = [...headHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].find(
      (m) =>
        !/\bsrc\s*=/i.test(m[1]) &&
        !/application\/ld\+json/i.test(m[1]) &&
        m[2].includes('__yearlyConsentBootstrapped')
    )![2];

    const localMap = new Map<string, string>([['yearly_consent_choice', 'granted']]);
    const windowObj: Record<string, unknown> = {
      localStorage: {
        getItem: (k: string) => (localMap.has(k) ? localMap.get(k)! : null),
      },
    };
    windowObj.window = windowObj;

    const ctx = vm.createContext({ window: windowObj });
    vm.runInContext(bootstrapCode, ctx, { filename: 'inline-consent-bootstrap-granted.js' });

    const entries = ((windowObj.dataLayer as unknown[]) || []).map((args) =>
      Array.from(args as ArrayLike<unknown>)
    );
    expect(entries[3]).toEqual([
      'consent',
      'update',
      {
        ad_storage: 'granted',
        ad_user_data: 'granted',
        ad_personalization: 'denied',
        analytics_storage: 'granted',
      },
    ]);
  });

  it('uses an explicit EEA/UK/CH IANA timezone allowlist covering Cyprus and EU overseas territories while excluding non-EEA European zones', () => {
    const eeaTimezones = [
      'Asia/Nicosia',
      'Europe/Berlin',
      'Europe/London',
      'Europe/Zurich',
      'Atlantic/Canary',
      'America/Guadeloupe',
      'America/Martinique',
      'America/Cayenne',
      'Indian/Reunion',
      'Indian/Mayotte',
    ];
    for (const tz of eeaTimezones) {
      const visit = runAnalyticsSandbox({
        url: 'https://yearly.click/',
        timeZone: tz,
        mountUi: true,
      });
      expect(visit.YearlyAnalytics.isEeaUkChTimezone()).toBe(true);
      expect(visit.getElementById('yearly-consent-banner')?.style.display).toBe('block');
      expect(visit.getElementById('yearly-consent-toggle')?.style.display).toBe('none');
    }

    const nonEeaTimezones = ['Europe/Moscow', 'Europe/Istanbul', 'Europe/Kyiv', 'America/New_York'];
    for (const tz of nonEeaTimezones) {
      const visit = runAnalyticsSandbox({
        url: 'https://yearly.click/',
        timeZone: tz,
        mountUi: true,
      });
      expect(visit.YearlyAnalytics.isEeaUkChTimezone()).toBe(false);
      expect(visit.getElementById('yearly-consent-banner')?.style.display).toBe('none');
      expect(visit.getElementById('yearly-consent-toggle')?.style.display).toBe('inline-flex');
    }
  });

  it('persists wbraid and gbraid click IDs in sessionStorage, forwards them on internal links, and omits them from outbound store links', () => {
    const internalQuizLink = createMockAnchor('quiz/');
    const internalGuideLink = createMockAnchor(
      'https://yearly.click/how-to-never-forget-birthdays/'
    );
    const cwsLink = createMockAnchor(
      'https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn'
    );
    const workspaceLink = createMockAnchor(
      'https://workspace.google.com/marketplace/app/yearly/729862306327'
    );

    const { sessionMap, YearlyAnalytics } = runAnalyticsSandbox({
      url: 'https://yearly.click/?wbraid=wb_ios_123&gbraid=gb_app_456&utm_source=google&utm_medium=cpc&utm_campaign=ios_search',
      anchors: [internalQuizLink, internalGuideLink, cwsLink, workspaceLink],
    });

    const stored = JSON.parse(sessionMap.get('yearly_attribution_params') || '{}');
    expect(stored).toEqual({
      wbraid: 'wb_ios_123',
      gbraid: 'gb_app_456',
      utm_source: 'google',
      utm_medium: 'cpc',
      utm_campaign: 'ios_search',
    });
    expect(YearlyAnalytics.getAttributionParams()).toEqual(stored);

    const decoratedQuiz = new URL(internalQuizLink.getAttribute('href')!, 'https://yearly.click/');
    expect(decoratedQuiz.searchParams.get('wbraid')).toBe('wb_ios_123');
    expect(decoratedQuiz.searchParams.get('gbraid')).toBe('gb_app_456');
    expect(decoratedQuiz.searchParams.get('utm_source')).toBe('google');

    const decoratedGuide = new URL(internalGuideLink.getAttribute('href')!);
    expect(decoratedGuide.searchParams.get('wbraid')).toBe('wb_ios_123');
    expect(decoratedGuide.searchParams.get('gbraid')).toBe('gb_app_456');
    expect(decoratedGuide.searchParams.get('utm_campaign')).toBe('ios_search');

    // Outbound store links must receive UTMs only and omit wbraid/gbraid/gclid
    const decoratedCws = new URL(cwsLink.getAttribute('href')!);
    expect(decoratedCws.searchParams.get('utm_source')).toBe('google');
    expect(decoratedCws.searchParams.get('utm_medium')).toBe('cpc');
    expect(decoratedCws.searchParams.has('wbraid')).toBe(false);
    expect(decoratedCws.searchParams.has('gbraid')).toBe(false);

    const decoratedWorkspace = new URL(workspaceLink.getAttribute('href')!);
    expect(decoratedWorkspace.searchParams.get('utm_source')).toBe('google');
    expect(decoratedWorkspace.searchParams.get('utm_campaign')).toBe('ios_search');
    expect(decoratedWorkspace.searchParams.has('wbraid')).toBe(false);
    expect(decoratedWorkspace.searchParams.has('gbraid')).toBe(false);
  });

  it('fires Google Ads conversion beacons with distinct surface values, USD currency, and cta_channel for Chrome Web Store vs Workspace Marketplace clicks', () => {
    const cwsAnchor = createMockAnchor(
      'https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn',
      { 'data-cta-location': 'hero' }
    );
    const workspaceAnchor = createMockAnchor(
      'https://workspace.google.com/marketplace/app/yearly/729862306327',
      { 'data-cta-location': 'hero' }
    );

    const { dataLayer, dispatchClick } = runAnalyticsSandbox({
      url: 'https://yearly.click/?utm_source=google&utm_medium=cpc',
      anchors: [cwsAnchor, workspaceAnchor],
    });

    dispatchClick(cwsAnchor);
    dispatchClick(workspaceAnchor);

    const events = dataLayer
      .map((args) => Array.from(args))
      .filter((entry) => entry[0] === 'event');

    const conversions = events.filter((e) => e[1] === 'conversion');
    expect(conversions).toHaveLength(2);

    const cwsConversion = conversions[0][2] as Record<string, unknown>;
    const workspaceConversion = conversions[1][2] as Record<string, unknown>;

    expect(cwsConversion).toMatchObject({
      send_to: 'AW-18531225974/JaYtCLP6lKYdEPaisIRF',
      cta_channel: 'chrome_web_store',
      currency: 'USD',
      value: 2,
    });
    expect(workspaceConversion).toMatchObject({
      send_to: 'AW-18531225974/JaYtCLP6lKYdEPaisIRF',
      cta_channel: 'workspace_marketplace',
      currency: 'USD',
      value: 1,
    });
    expect(cwsConversion.value).not.toBe(workspaceConversion.value);

    expect(events.filter((e) => e[1] === 'chrome_web_store_click')).toHaveLength(1);
    expect(events.filter((e) => e[1] === 'workspace_addon_click')).toHaveLength(1);
  });

  it('captures UTM parameters into sessionStorage without setting cookies', () => {
    const { sessionMap, documentMock, YearlyAnalytics } = runAnalyticsSandbox({
      url: 'https://yearly.click/quiz/?utm_source=instagram&utm_medium=social&utm_campaign=bio_link&utm_content=hero_v1',
    });

    const stored = JSON.parse(sessionMap.get('yearly_attribution_params') || '{}');
    expect(stored).toEqual({
      utm_source: 'instagram',
      utm_medium: 'social',
      utm_campaign: 'bio_link',
      utm_content: 'hero_v1',
    });
    expect(YearlyAnalytics.getAttributionParams()).toEqual(stored);
    expect(documentMock.cookie).toBe('');
  });

  it('forwards stored UTM parameters on internal links between index and quiz', () => {
    const toQuizLink = createMockAnchor('quiz/');
    const toHomeLink = createMockAnchor('/');
    runAnalyticsSandbox({
      url: 'https://yearly.click/?utm_source=instagram&utm_medium=reel&utm_campaign=tuesday_trap',
      anchors: [toQuizLink, toHomeLink],
    });

    expect(toQuizLink.getAttribute('href')).toBe(
      '/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=tuesday_trap'
    );
    expect(toHomeLink.getAttribute('href')).toBe(
      '/?utm_source=instagram&utm_medium=reel&utm_campaign=tuesday_trap'
    );
  });

  it('propagates stored UTM parameters onto Google Workspace Marketplace links without overwriting existing query parameters', () => {
    const bareWorkspaceLink = createMockAnchor(
      'https://workspace.google.com/marketplace/app/yearly/729862306327'
    );
    const presetWorkspaceLink = createMockAnchor(
      'https://workspace.google.com/marketplace/app/yearly/729862306327?hl=en&utm_campaign=existing_campaign'
    );

    runAnalyticsSandbox({
      url: 'https://yearly.click/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=tuesday_trap&utm_content=bio_cta',
      anchors: [bareWorkspaceLink, presetWorkspaceLink],
    });

    const bareUrl = new URL(bareWorkspaceLink.getAttribute('href')!);
    expect(bareUrl.searchParams.get('utm_source')).toBe('instagram');
    expect(bareUrl.searchParams.get('utm_medium')).toBe('reel');
    expect(bareUrl.searchParams.get('utm_campaign')).toBe('tuesday_trap');
    expect(bareUrl.searchParams.get('utm_content')).toBe('bio_cta');

    const presetUrl = new URL(presetWorkspaceLink.getAttribute('href')!);
    expect(presetUrl.searchParams.get('hl')).toBe('en');
    expect(presetUrl.searchParams.get('utm_campaign')).toBe('existing_campaign');
    expect(presetUrl.searchParams.get('utm_source')).toBe('instagram');
    expect(presetUrl.searchParams.get('utm_medium')).toBe('reel');
    expect(presetUrl.searchParams.get('utm_content')).toBe('bio_cta');
  });

  it('attaches parsed UTM parameters to trackEvent and store CTA gtag calls', () => {
    const cwsAnchor = createMockAnchor(
      'https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn',
      { 'data-cta-location': 'hero' }
    );

    const { dataLayer, YearlyAnalytics, dispatchClick } = runAnalyticsSandbox({
      url: 'https://yearly.click/quiz/?utm_source=instagram&utm_medium=social&utm_campaign=bio_link',
      anchors: [cwsAnchor],
    });

    YearlyAnalytics.trackEvent('quiz_start', {
      event_category: 'quiz',
      device_type: 'mobile',
    });

    dispatchClick(cwsAnchor);

    const events = dataLayer
      .map((args) => Array.from(args))
      .filter((entry) => entry[0] === 'event');

    const quizStart = events.find((e) => e[1] === 'quiz_start');
    expect(quizStart).toBeDefined();
    expect(quizStart![2]).toMatchObject({
      event_category: 'quiz',
      device_type: 'mobile',
      utm_source: 'instagram',
      utm_medium: 'social',
      utm_campaign: 'bio_link',
    });

    const conversion = events.find((e) => e[1] === 'conversion');
    expect(conversion).toBeDefined();
    expect(conversion![2]).toMatchObject({
      send_to: 'AW-18531225974/JaYtCLP6lKYdEPaisIRF',
      utm_source: 'instagram',
      utm_medium: 'social',
      utm_campaign: 'bio_link',
    });

    const cwsClick = events.find((e) => e[1] === 'chrome_web_store_click');
    expect(cwsClick).toBeDefined();
    expect(cwsClick![2]).toMatchObject({
      cta_channel: 'chrome_web_store',
      utm_source: 'instagram',
      utm_medium: 'social',
      utm_campaign: 'bio_link',
    });
  });

  it('decorates Workspace Marketplace and Chrome Web Store links with UTM params while preserving existing params and excluding gclid', () => {
    const workspaceLink = createMockAnchor(
      'https://workspace.google.com/marketplace/app/yearly/729862306327',
      { 'data-cta-location': 'hero' }
    );
    const workspaceWithParams = createMockAnchor(
      'https://workspace.google.com/marketplace/app/yearly/729862306327?hl=en&utm_campaign=custom_listing'
    );
    const cwsLink = createMockAnchor(
      'https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn'
    );
    const dynamicWorkspaceLink = createMockAnchor(
      'https://workspace.google.com/marketplace/app/yearly/729862306327',
      { 'data-cta-location': 'footer' }
    );

    const { dataLayer, dispatchClick } = runAnalyticsSandbox({
      url: 'https://yearly.click/?gclid=test_gclid_123&utm_source=google&utm_medium=cpc&utm_campaign=us_ca_search&utm_term=birthday_reminder&utm_content=ad_v1',
      anchors: [workspaceLink, workspaceWithParams, cwsLink],
    });

    const decoratedWorkspace = new URL(workspaceLink.getAttribute('href') || '');
    expect(decoratedWorkspace.searchParams.get('utm_source')).toBe('google');
    expect(decoratedWorkspace.searchParams.get('utm_medium')).toBe('cpc');
    expect(decoratedWorkspace.searchParams.get('utm_campaign')).toBe('us_ca_search');
    expect(decoratedWorkspace.searchParams.get('utm_term')).toBe('birthday_reminder');
    expect(decoratedWorkspace.searchParams.get('utm_content')).toBe('ad_v1');
    expect(decoratedWorkspace.searchParams.has('gclid')).toBe(false);

    const decoratedExisting = new URL(workspaceWithParams.getAttribute('href') || '');
    expect(decoratedExisting.searchParams.get('hl')).toBe('en');
    expect(decoratedExisting.searchParams.get('utm_campaign')).toBe('custom_listing');
    expect(decoratedExisting.searchParams.get('utm_source')).toBe('google');
    expect(decoratedExisting.searchParams.has('gclid')).toBe(false);

    const decoratedCws = new URL(cwsLink.getAttribute('href') || '');
    expect(decoratedCws.searchParams.get('utm_source')).toBe('google');
    expect(decoratedCws.searchParams.has('gclid')).toBe(false);

    // Click handler also decorates dynamically inserted Workspace Marketplace links before firing beacons
    dispatchClick(dynamicWorkspaceLink);
    const clickedWorkspace = new URL(dynamicWorkspaceLink.getAttribute('href') || '');
    expect(clickedWorkspace.searchParams.get('utm_source')).toBe('google');
    expect(clickedWorkspace.searchParams.get('utm_campaign')).toBe('us_ca_search');
    expect(clickedWorkspace.searchParams.has('gclid')).toBe(false);

    const events = dataLayer
      .map((args) => Array.from(args))
      .filter((entry) => entry[0] === 'event');
    const workspaceClick = events.find((e) => e[1] === 'workspace_addon_click');
    expect(workspaceClick).toBeDefined();
    expect(workspaceClick![2]).toMatchObject({
      cta_channel: 'workspace_marketplace',
      link_url: clickedWorkspace.toString(),
      utm_source: 'google',
      utm_campaign: 'us_ca_search',
    });
  });

  it('fires exactly one floristone_outbound_click GA4 beacon with campaign-decorated sub_id, dcode, and UTMs without firing a Google Ads conversion even when YearlyInstallCta is loaded', () => {
    const cartHref =
      'https://www.floristone.com/cart.cfm?dcode=B07&source_id=aff&affiliateid=2026097209&sub_id=web_calendar_flowers__featured__slot1';
    const expectedSubId = 'web_calendar_flowers__featured__slot1__src_google__cmp_calendar_flowers';
    const expectedDecoratedHref = `https://www.floristone.com/cart.cfm?dcode=B07&source_id=aff&affiliateid=2026097209&sub_id=${expectedSubId}`;
    const cartAnchor = createMockAnchor(cartHref, {
      'data-cta-location': 'hub_calendar_flowers_bouquet_slot1',
    });

    const { windowMock, dataLayer, dispatchClick } = runAnalyticsSandbox({
      url: 'https://yearly.click/send-flowers-from-google-calendar/?utm_source=google&utm_medium=organic&utm_campaign=calendar_flowers',
      anchors: [cartAnchor],
    });

    // Simulate install-cta.js being active on the page
    windowMock.YearlyInstallCta = {
      _initialized: true,
      getPlatform: () => ({ platform: 'desktop_chrome' }),
    };

    dispatchClick(cartAnchor);

    const events = dataLayer
      .map((args) => Array.from(args))
      .filter((entry) => entry[0] === 'event');

    const floristClicks = events.filter((e) => e[1] === 'floristone_outbound_click');
    expect(floristClicks).toHaveLength(1);
    expect(floristClicks[0][2]).toEqual({
      event_category: 'affiliate',
      cta_location: 'hub_calendar_flowers_bouquet_slot1',
      link_url: expectedDecoratedHref,
      page_path: '/send-flowers-from-google-calendar/',
      transport_type: 'beacon',
      sub_id: expectedSubId,
      dcode: 'B07',
      utm_source: 'google',
      utm_medium: 'organic',
      utm_campaign: 'calendar_flowers',
    });

    // Must never fire Google Ads install conversion or store click events for FloristOne clicks
    expect(events.filter((e) => e[1] === 'conversion')).toHaveLength(0);
    expect(events.filter((e) => e[1] === 'chrome_web_store_click')).toHaveLength(0);
    expect(events.filter((e) => e[1] === 'workspace_addon_click')).toHaveLength(0);
  });

  it('idempotently decorates FloristOne sub_id with sanitized, length-bounded UTM campaign tokens and enriches quiz affiliate clicks with quiz_tier and score via setContext', () => {
    const browseHref =
      'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=2026097209&sub_id=web_quiz__general__browse';
    const slotHref =
      'https://www.floristone.com/cart.cfm?dcode=F1-120&source_id=aff&affiliateid=2026097209&sub_id=web_quiz__result__slot1';
    const browseAnchor = createMockAnchor(browseHref, {
      'data-cta-location': 'quiz_result_browse',
    });
    const slotAnchor = createMockAnchor(slotHref, {
      'data-cta-location': 'quiz_result_slot1',
    });

    const { windowMock, dataLayer, dispatchClick } = runAnalyticsSandbox({
      url: 'https://yearly.click/quiz/?utm_source=Instagram%20Reels!&utm_campaign=Spring%202026%20Super%20Long%20Birthday%20Campaign%20Name%20Extra',
      anchors: [browseAnchor, slotAnchor],
    });

    const firstBrowseHref = browseAnchor.getAttribute('href') || '';
    const firstSlotHref = slotAnchor.getAttribute('href') || '';

    const yearlyAnalytics = windowMock.YearlyAnalytics as {
      decorateLinks: () => void;
      setContext: (ctx: Record<string, unknown>) => void;
    };

    // Calling decorateLinks() repeatedly must be strictly idempotent (never double-append)
    yearlyAnalytics.decorateLinks();
    yearlyAnalytics.decorateLinks();
    expect(browseAnchor.getAttribute('href')).toBe(firstBrowseHref);
    expect(slotAnchor.getAttribute('href')).toBe(firstSlotHref);

    const parsedBrowse = new URL(firstBrowseHref);
    const decoratedBrowseSubId = parsedBrowse.searchParams.get('sub_id') || '';
    expect(
      decoratedBrowseSubId.startsWith('web_quiz__general__browse__src_instagram_reels__cmp_')
    ).toBe(true);
    expect(decoratedBrowseSubId).toMatch(/^[a-zA-Z0-9_-]+$/);
    expect(decoratedBrowseSubId.length).toBeLessThanOrEqual(100);
    expect(parsedBrowse.searchParams.get('source_id')).toBe('aff');
    expect(parsedBrowse.searchParams.get('affiliateid')).toBe('2026097209');

    // Set quiz context (tier + score) as quiz.js does on results render
    yearlyAnalytics.setContext({ quiz_tier: 'scrambler', score: 62 });
    dispatchClick(browseAnchor);
    dispatchClick(slotAnchor);

    const floristClicks = dataLayer
      .map((args) => Array.from(args))
      .filter((entry) => entry[0] === 'event' && entry[1] === 'floristone_outbound_click');

    expect(floristClicks).toHaveLength(2);
    expect(floristClicks[0][2]).toMatchObject({
      event_category: 'affiliate',
      cta_location: 'quiz_result_browse',
      sub_id: decoratedBrowseSubId,
      quiz_tier: 'scrambler',
      score: 62,
      transport_type: 'beacon',
    });
    expect(floristClicks[0][2]).not.toHaveProperty('dcode');

    const slotPayload = floristClicks[1][2] as Record<string, unknown>;
    expect(slotPayload).toMatchObject({
      event_category: 'affiliate',
      cta_location: 'quiz_result_slot1',
      dcode: 'F1-120',
      quiz_tier: 'scrambler',
      score: 62,
      transport_type: 'beacon',
    });
    expect(String(slotPayload.sub_id).startsWith('web_quiz__result__slot1__src_')).toBe(true);
    expect(String(slotPayload.sub_id).length).toBeLessThanOrEqual(100);
  });

  it('omits dcode on FloristOne browse link clicks while preserving sub_id and beacon metadata', () => {
    const browseHref =
      'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=2026097209&sub_id=web_quiz__general__browse';
    const browseAnchor = createMockAnchor(browseHref);

    const { windowMock, dataLayer, dispatchClick } = runAnalyticsSandbox({
      url: 'https://yearly.click/quiz/',
      anchors: [browseAnchor],
    });

    windowMock.YearlyInstallCta = {
      _initialized: true,
      getPlatform: () => ({ platform: 'desktop_chrome' }),
    };

    dispatchClick(browseAnchor);

    const events = dataLayer
      .map((args) => Array.from(args))
      .filter((entry) => entry[0] === 'event');

    const floristClicks = events.filter((e) => e[1] === 'floristone_outbound_click');
    expect(floristClicks).toHaveLength(1);
    expect(floristClicks[0][2]).toEqual({
      event_category: 'affiliate',
      cta_location: 'page_body',
      link_url: browseHref,
      page_path: '/quiz/',
      transport_type: 'beacon',
      sub_id: 'web_quiz__general__browse',
    });
    expect(floristClicks[0][2]).not.toHaveProperty('dcode');
    expect(events.filter((e) => e[1] === 'conversion')).toHaveLength(0);
  });

  it('includes sm:hidden mobile quiz handoff card, hidden sm:block desktop quiz band, shared GWM flag script, analytics.js, and funnel hooks in docs/index.html and docs/quiz/index.html', () => {
    const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
    const quizHtml = fs.readFileSync(QUIZ_HTML_PATH, 'utf8');
    const quizJs = fs.readFileSync(QUIZ_JS_PATH, 'utf8');

    expect(indexHtml).toContain('id="mobile-quiz-handoff"');
    expect(indexHtml).toContain('class="sm:hidden');
    expect(indexHtml).toContain('id="desktop-quiz-band"');
    expect(indexHtml).toContain('class="hidden sm:block');
    expect(indexHtml).toContain('id="hero-mobile-quiz-cta" href="quiz/"');
    expect(indexHtml).toContain('<script src="assets/gwm-release-flag.js" defer></script>');
    expect(indexHtml).toContain('<script src="assets/install-cta.js" defer></script>');
    expect(indexHtml).not.toContain('YEARLY_GWM_MARKETPLACE_APPROVED = false');
    expect(indexHtml).toContain('<script src="assets/analytics.js" defer></script>');
    expect(indexHtml).toContain("window.YearlyAnalytics.trackEvent('mobile_quiz_handoff_click'");
    expect(quizHtml).toContain('<script src="../assets/analytics.js" defer></script>');
    expect(quizHtml).toContain('<script src="../assets/quiz.js" defer></script>');
    expect(quizJs).toContain("trackQuizEvent('quiz_start'");
    expect(quizJs).toContain("trackQuizEvent('quiz_complete'");
    expect(quizJs).toContain("trackQuizEvent('quiz_share'");
    expect(quizJs).toContain("trackQuizEvent('quiz_desktop_handoff_click'");
    expect(quizJs).toContain('trackQuizEvent(`quiz_handoff_${action}`');
  });

  it('loads analytics.js with defer after stylesheets and preconnects to googletagmanager.com on all 9 public HTML pages', () => {
    const publicPages = [
      'index.html',
      'privacy.html',
      'support.html',
      'terms.html',
      'quiz/index.html',
      'google-calendar-birthday-reminders/index.html',
      'how-to-never-forget-birthdays/index.html',
      'send-flowers-from-google-calendar/index.html',
      'yearly-vs-calendar-reminders-and-florists/index.html',
    ];

    for (const relPage of publicPages) {
      const html = fs.readFileSync(path.join(ROOT_DIR, 'docs', relPage), 'utf8');
      const headMatch = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
      expect(headMatch).not.toBeNull();
      const headHtml = headMatch![1];

      // Preconnect hint for Google Tag Manager
      expect(headHtml).toMatch(
        /<link\b[^>]*\brel\s*=\s*["']preconnect["'][^>]*\bhref\s*=\s*["']https:\/\/www\.googletagmanager\.com["'][^>]*>/i
      );

      // analytics.js script tag must exist in <head> and include defer (non-blocking)
      const analyticsScriptMatch = headHtml.match(
        /<script\b[^>]*\bsrc\s*=\s*["'](?:\.\.\/)?assets\/analytics\.js["'][^>]*>\s*<\/script>/i
      );
      expect(analyticsScriptMatch).not.toBeNull();
      expect(analyticsScriptMatch![0]).toMatch(/\bdefer\b/i);

      // Deferred analytics.js must appear after all <link rel="stylesheet"> tags in <head>
      const stylesheetMatches = [
        ...headHtml.matchAll(/<link\b[^>]*\brel\s*=\s*["']stylesheet["'][^>]*>/gi),
      ];
      expect(stylesheetMatches.length).toBeGreaterThan(0);
      const lastStylesheet = stylesheetMatches[stylesheetMatches.length - 1];
      const lastStylesheetEnd = (lastStylesheet.index ?? 0) + lastStylesheet[0].length;
      const analyticsStart = analyticsScriptMatch!.index ?? -1;
      expect(analyticsStart).toBeGreaterThan(lastStylesheetEnd);
    }
  });
});

describe('Shared Google Workspace Marketplace release flag (docs/assets/gwm-release-flag.js)', () => {
  const GWM_FLAG_PATH = path.join(ROOT_DIR, 'docs', 'assets', 'gwm-release-flag.js');
  const GWM_URL = 'https://workspace.google.com/marketplace/app/yearly/729862306327';

  function createMockElement(
    initialAttrs: Record<string, string> = {},
    initialClasses: string[] = []
  ) {
    const attrs: Record<string, string> = { ...initialAttrs };
    const classSet = new Set<string>(initialClasses);
    return {
      attrs,
      classList: {
        add: (...cls: string[]) => cls.forEach((c) => classSet.add(c)),
        remove: (...cls: string[]) => cls.forEach((c) => classSet.delete(c)),
        toggle: (c: string, force?: boolean) => {
          const shouldAdd = typeof force === 'boolean' ? force : !classSet.has(c);
          if (shouldAdd) classSet.add(c);
          else classSet.delete(c);
        },
        contains: (c: string) => classSet.has(c),
      },
      getAttribute: (name: string) =>
        Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null,
      setAttribute: (name: string, val: string) => {
        attrs[name] = String(val);
      },
      removeAttribute: (name: string) => {
        delete attrs[name];
      },
    };
  }

  it('defaults YEARLY_GWM_MARKETPLACE_APPROVED to true, unhides CTAs, toggles prerelease/approved copy, updates JSON-LD, and has zero tracking hooks', () => {
    const scriptCode = fs.readFileSync(GWM_FLAG_PATH, 'utf8');
    expect(scriptCode).not.toMatch(/analytics\.js|gtag|googletagmanager|YearlyAnalytics/i);

    const headerCta = createMockElement(
      { 'data-gwm-cta': 'header', 'data-gwm-responsive-show': 'md:inline-flex' },
      ['hidden']
    );
    const heroCta = createMockElement(
      { 'data-gwm-cta': 'hero', 'data-gwm-show-class': 'inline-flex' },
      ['hidden']
    );
    const footerContainer = createMockElement({ 'data-gwm-cta-container': 'footer' }, ['hidden']);
    const prereleaseEl = createMockElement({ 'data-gwm-prerelease': '' }, []);
    const approvedEl = createMockElement({ 'data-gwm-approved': '' }, ['hidden']);
    const jsonLdEl = {
      textContent: JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'SoftwareApplication',
            installUrl: [
              'https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn',
            ],
          },
        ],
      }),
    };

    const documentMock = {
      readyState: 'complete',
      addEventListener: () => {},
      getElementById: (id: string) => (id === 'yearly-jsonld' ? jsonLdEl : null),
      querySelectorAll: (selector: string) => {
        if (selector === '[data-gwm-cta]') return [headerCta, heroCta];
        if (selector === '[data-gwm-cta-container]') return [footerContainer];
        if (selector === '[data-gwm-prerelease]') return [prereleaseEl];
        if (selector === '[data-gwm-approved]') return [approvedEl];
        return [];
      },
    };

    const windowMock: Record<string, unknown> = { document: documentMock };
    windowMock.window = windowMock;

    vm.runInNewContext(scriptCode, windowMock, { filename: 'gwm-release-flag.js' });

    expect(windowMock.YEARLY_GWM_MARKETPLACE_APPROVED).toBe(true);
    expect(headerCta.getAttribute('href')).toBe(GWM_URL);
    expect(headerCta.classList.contains('md:inline-flex')).toBe(true);
    expect(heroCta.getAttribute('href')).toBe(GWM_URL);
    expect(heroCta.classList.contains('hidden')).toBe(false);
    expect(heroCta.classList.contains('inline-flex')).toBe(true);
    expect(footerContainer.classList.contains('hidden')).toBe(false);
    expect(prereleaseEl.classList.contains('hidden')).toBe(true);
    expect(approvedEl.classList.contains('hidden')).toBe(false);

    const parsedApproved = JSON.parse(jsonLdEl.textContent);
    expect(parsedApproved['@graph'][0].installUrl).toContain(GWM_URL);

    // Toggle back to false and verify prerelease fallback still works cleanly
    const applyFlag = windowMock.applyGwmReleaseFlag as (approved: boolean) => void;
    applyFlag(false);
    expect(heroCta.getAttribute('href')).toBeNull();
    expect(heroCta.classList.contains('hidden')).toBe(true);
    expect(footerContainer.classList.contains('hidden')).toBe(true);
    expect(prereleaseEl.classList.contains('hidden')).toBe(false);
    expect(approvedEl.classList.contains('hidden')).toBe(true);

    const parsedPrerelease = JSON.parse(jsonLdEl.textContent);
    expect(parsedPrerelease['@graph'][0].installUrl).not.toContain(GWM_URL);
  });

  it('strips pre-populated static href, target, and rel attributes when applyGwmReleaseFlag(false) is called', () => {
    const scriptCode = fs.readFileSync(GWM_FLAG_PATH, 'utf8');

    const staticHeroCta = createMockElement(
      {
        href: GWM_URL,
        target: '_blank',
        rel: 'noopener noreferrer',
        'data-gwm-cta': 'hero',
        'data-gwm-show-class': 'inline-flex',
      },
      ['hidden']
    );

    const documentMock = {
      readyState: 'complete',
      addEventListener: () => {},
      getElementById: () => null,
      querySelectorAll: (selector: string) => {
        if (selector === '[data-gwm-cta]') return [staticHeroCta];
        return [];
      },
    };

    const windowMock: Record<string, unknown> = {
      document: documentMock,
      YEARLY_GWM_MARKETPLACE_APPROVED: false,
    };
    windowMock.window = windowMock;

    vm.runInNewContext(scriptCode, windowMock, { filename: 'gwm-release-flag.js' });

    expect(staticHeroCta.getAttribute('href')).toBeNull();
    expect(staticHeroCta.getAttribute('target')).toBeNull();
    expect(staticHeroCta.getAttribute('rel')).toBeNull();
    expect(staticHeroCta.classList.contains('hidden')).toBe(true);
    expect(staticHeroCta.classList.contains('inline-flex')).toBe(false);
  });

  it('fires exactly one Google Ads conversion and one GA4 store click with unified detected_platform across Edge, narrow Chrome, and mobile when analytics.js and install-cta.js run together', () => {
    const installCtaCode = fs.readFileSync(
      path.join(ROOT_DIR, 'docs', 'assets', 'install-cta.js'),
      'utf8'
    );
    const analyticsCode = fs.readFileSync(ANALYTICS_PATH, 'utf8');

    const cases = [
      {
        label: 'desktop Edge on trust page',
        url: 'https://yearly.click/support.html?utm_source=google&utm_medium=cpc',
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
        innerWidth: 1280,
        expectedPlatform: 'desktop_edge',
        expectedEvent: 'chrome_web_store_click',
        expectedChannel: 'chrome_web_store',
        expectedLabel: 'add_to_chrome_header_desktop_edge',
      },
      {
        label: 'narrow desktop Chrome (500x800)',
        url: 'https://yearly.click/?utm_source=google&utm_medium=cpc',
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        innerWidth: 500,
        expectedPlatform: 'desktop_chrome',
        expectedEvent: 'chrome_web_store_click',
        expectedChannel: 'chrome_web_store',
        expectedLabel: 'add_to_chrome_header_desktop_chrome',
      },
      {
        label: 'mobile iOS Safari on trust page',
        url: 'https://yearly.click/privacy.html?utm_source=instagram&utm_medium=social',
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        innerWidth: 390,
        expectedPlatform: 'mobile',
        expectedEvent: 'workspace_addon_click',
        expectedChannel: 'workspace_marketplace',
        expectedLabel: 'workspace_addon_header_mobile',
      },
    ];

    for (const tc of cases) {
      const urlObj = new URL(tc.url);
      const listeners: Record<string, Array<(ev: unknown) => void>> = {};
      const headerSlot = {
        ...createMockElement({ 'data-install-slot': 'header' }),
        querySelector: (selector: string): unknown =>
          selector === '[data-install-role="primary"]' ? primaryLink : null,
      };
      const primaryLink: Record<string, unknown> = {
        ...createMockElement({
          href: '/#install',
          'data-install-role': 'primary',
          'data-cta-location': 'header',
        }),
        closest: (selector: string) => {
          if (selector === 'a[href]') return primaryLink;
          if (selector === '[data-install-slot]') return headerSlot;
          return null;
        },
      };

      const sessionMap = new Map<string, string>();
      const localMap = new Map<string, string>();
      const docEl = createMockElement();

      const documentMock = {
        readyState: 'complete',
        documentElement: docEl,
        head: { appendChild: () => {} },
        getElementsByTagName: () => [{ appendChild: () => {} }],
        createElement: () => ({ async: false, src: '' }),
        querySelector: () => null,
        querySelectorAll: (selector: string) => {
          if (selector === '[data-install-slot]') return [headerSlot];
          if (selector === 'a[href]') return [primaryLink];
          return [];
        },
        addEventListener: (type: string, cb: (ev: unknown) => void) => {
          if (!listeners[type]) listeners[type] = [];
          listeners[type].push(cb);
        },
      };

      const windowMock: Record<string, unknown> = {
        innerWidth: tc.innerWidth,
        YEARLY_GWM_MARKETPLACE_APPROVED: true,
        location: {
          href: urlObj.toString(),
          origin: urlObj.origin,
          protocol: urlObj.protocol,
          pathname: urlObj.pathname,
          search: urlObj.search,
          hash: urlObj.hash,
        },
        navigator: { userAgent: tc.userAgent, maxTouchPoints: 0 },
        sessionStorage: {
          getItem: (k: string) => (sessionMap.has(k) ? sessionMap.get(k)! : null),
          setItem: (k: string, v: string) => sessionMap.set(k, String(v)),
          removeItem: (k: string) => sessionMap.delete(k),
          clear: () => sessionMap.clear(),
        },
        localStorage: {
          getItem: (k: string) => (localMap.has(k) ? localMap.get(k)! : null),
          setItem: (k: string, v: string) => localMap.set(k, String(v)),
          removeItem: (k: string) => localMap.delete(k),
          clear: () => localMap.clear(),
        },
        addEventListener: () => {},
        dataLayer: [] as unknown[][],
      };
      windowMock.window = windowMock;
      windowMock.document = documentMock;
      windowMock.URL = URL;
      windowMock.URLSearchParams = URLSearchParams;

      const ctx = vm.createContext(windowMock);
      vm.runInContext(analyticsCode, ctx, { filename: 'analytics.js' });
      vm.runInContext(installCtaCode, ctx, { filename: 'install-cta.js' });

      const yearlyAnalytics = windowMock.YearlyAnalytics as {
        getContext: () => Record<string, unknown>;
      };
      expect(yearlyAnalytics.getContext()).toMatchObject({
        detected_platform: tc.expectedPlatform,
        device_type: tc.expectedPlatform,
      });

      (listeners.click || []).forEach((cb) => cb({ target: primaryLink }));

      const events = (windowMock.dataLayer as unknown[][])
        .map((args) => Array.from(args))
        .filter((entry) => entry[0] === 'event');

      const conversions = events.filter((e) => e[1] === 'conversion');
      expect(conversions).toHaveLength(1);
      expect(conversions[0][2]).toMatchObject({
        send_to: 'AW-18531225974/JaYtCLP6lKYdEPaisIRF',
        event_label: tc.expectedLabel,
        cta_channel: tc.expectedChannel,
        detected_platform: tc.expectedPlatform,
        device_type: tc.expectedPlatform,
      });

      const storeClicks = events.filter((e) => e[1] === tc.expectedEvent);
      expect(storeClicks).toHaveLength(1);
      expect(storeClicks[0][2]).toMatchObject({
        event_label: tc.expectedLabel,
        install_slot: 'header',
        detected_platform: tc.expectedPlatform,
        device_type: tc.expectedPlatform,
      });
    }
  });

  it('infers [data-install-slot] before #mobile-menu and preserves standalone event_label without platform suffix when install-cta.js is not loaded', () => {
    const slotContainer = createMockAnchor('', { 'data-install-slot': 'bottom_install' });
    const mobileMenu = createMockAnchor('', { id: 'mobile-menu' });
    const cwsAnchor: MockAnchor = {
      ...createMockAnchor(
        'https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn'
      ),
      closest(selector: string) {
        if (selector === 'a[href]') return cwsAnchor;
        if (selector === '[data-install-slot]') return slotContainer;
        if (selector === '#mobile-menu') return mobileMenu;
        return null;
      },
    };

    const { windowMock, dataLayer, dispatchClick } = runAnalyticsSandbox({
      url: 'https://yearly.click/?utm_source=google&utm_medium=organic',
      anchors: [cwsAnchor],
    });

    dispatchClick(cwsAnchor);

    const events = dataLayer
      .map((args) => Array.from(args))
      .filter((entry) => entry[0] === 'event');

    const conversions = events.filter((e) => e[1] === 'conversion');
    expect(conversions).toHaveLength(1);
    expect(conversions[0][2]).toMatchObject({
      send_to: 'AW-18531225974/JaYtCLP6lKYdEPaisIRF',
      cta_channel: 'chrome_web_store',
      cta_location: 'bottom_install',
      event_label: 'add_to_chrome_bottom_install',
      transport_type: 'beacon',
    });
    expect(conversions[0][2]).not.toHaveProperty('detected_platform');
    expect(conversions[0][2]).not.toHaveProperty('device_type');

    const cwsClicks = events.filter((e) => e[1] === 'chrome_web_store_click');
    expect(cwsClicks).toHaveLength(1);
    expect(cwsClicks[0][2]).toMatchObject({
      cta_location: 'bottom_install',
      event_label: 'add_to_chrome_bottom_install',
    });

    // Guard against non-function window.gtag without throwing
    windowMock.gtag = undefined;
    expect(() => dispatchClick(cwsAnchor)).not.toThrow();
  });

  it('tracks platform-tagged store clicks cleanly when install-cta.js executes before analytics.js', () => {
    const installCtaCode = fs.readFileSync(
      path.join(ROOT_DIR, 'docs', 'assets', 'install-cta.js'),
      'utf8'
    );
    const analyticsCode = fs.readFileSync(ANALYTICS_PATH, 'utf8');

    const urlObj = new URL('https://yearly.click/?utm_source=google&utm_medium=cpc');
    const listeners: Record<string, Array<(ev: unknown) => void>> = {};
    const heroSlot = {
      ...createMockElement({ 'data-install-slot': 'hero' }),
      querySelector: (selector: string): unknown =>
        selector === '[data-install-role="primary"]' ? primaryLink : null,
    };
    const primaryLink: Record<string, unknown> = {
      ...createMockElement({
        href: 'https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn',
        'data-install-role': 'primary',
      }),
      closest: (selector: string) => {
        if (selector === 'a[href]') return primaryLink;
        if (selector === '[data-install-slot]') return heroSlot;
        return null;
      },
    };

    const sessionMap = new Map<string, string>();
    const localMap = new Map<string, string>();
    const docEl = createMockElement();

    const documentMock = {
      readyState: 'complete',
      documentElement: docEl,
      head: { appendChild: () => {} },
      getElementsByTagName: () => [{ appendChild: () => {} }],
      createElement: () => ({ async: false, src: '' }),
      querySelector: () => null,
      querySelectorAll: (selector: string) => {
        if (selector === '[data-install-slot]') return [heroSlot];
        if (selector === 'a[href]') return [primaryLink];
        return [];
      },
      addEventListener: (type: string, cb: (ev: unknown) => void) => {
        if (!listeners[type]) listeners[type] = [];
        listeners[type].push(cb);
      },
    };

    const windowMock: Record<string, unknown> = {
      innerWidth: 390,
      YEARLY_GWM_MARKETPLACE_APPROVED: true,
      location: {
        href: urlObj.toString(),
        origin: urlObj.origin,
        protocol: urlObj.protocol,
        pathname: urlObj.pathname,
        search: urlObj.search,
        hash: urlObj.hash,
      },
      navigator: {
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        maxTouchPoints: 5,
      },
      sessionStorage: {
        getItem: (k: string) => (sessionMap.has(k) ? sessionMap.get(k)! : null),
        setItem: (k: string, v: string) => sessionMap.set(k, String(v)),
        removeItem: (k: string) => sessionMap.delete(k),
        clear: () => sessionMap.clear(),
      },
      localStorage: {
        getItem: (k: string) => (localMap.has(k) ? localMap.get(k)! : null),
        setItem: (k: string, v: string) => localMap.set(k, String(v)),
        removeItem: (k: string) => localMap.delete(k),
        clear: () => localMap.clear(),
      },
      addEventListener: () => {},
      dataLayer: [] as unknown[][],
    };
    windowMock.window = windowMock;
    windowMock.document = documentMock;
    windowMock.URL = URL;
    windowMock.URLSearchParams = URLSearchParams;

    const ctx = vm.createContext(windowMock);
    // Reverse order: install-cta.js runs before analytics.js
    vm.runInContext(installCtaCode, ctx, { filename: 'install-cta.js' });
    vm.runInContext(analyticsCode, ctx, { filename: 'analytics.js' });

    expect(listeners.click || []).toHaveLength(1);
    (listeners.click || []).forEach((cb) => cb({ target: primaryLink }));

    const events = (windowMock.dataLayer as unknown[][])
      .map((args) => Array.from(args))
      .filter((entry) => entry[0] === 'event');

    const conversions = events.filter((e) => e[1] === 'conversion');
    expect(conversions).toHaveLength(1);
    expect(conversions[0][2]).toMatchObject({
      send_to: 'AW-18531225974/JaYtCLP6lKYdEPaisIRF',
      event_label: 'workspace_addon_hero_mobile',
      cta_channel: 'workspace_marketplace',
      cta_location: 'hero',
      install_slot: 'hero',
      detected_platform: 'mobile',
      device_type: 'mobile',
    });

    const workspaceClicks = events.filter((e) => e[1] === 'workspace_addon_click');
    expect(workspaceClicks).toHaveLength(1);
    expect(workspaceClicks[0][2]).toMatchObject({
      event_label: 'workspace_addon_hero_mobile',
      install_slot: 'hero',
      detected_platform: 'mobile',
      device_type: 'mobile',
    });
  });

  it('instruments all 4 SEO intent hub quiz CTAs with hub-specific data-cta-location attributes', () => {
    const hubExpectations: Array<{ file: string; expectedLocation: string }> = [
      {
        file: 'google-calendar-birthday-reminders/index.html',
        expectedLocation: 'hub_birthday_reminders_quiz_callout',
      },
      {
        file: 'send-flowers-from-google-calendar/index.html',
        expectedLocation: 'hub_send_flowers_quiz_callout',
      },
      {
        file: 'yearly-vs-calendar-reminders-and-florists/index.html',
        expectedLocation: 'hub_comparison_quiz_callout',
      },
      {
        file: 'how-to-never-forget-birthdays/index.html',
        expectedLocation: 'hub_never_forget_hero_quiz',
      },
    ];

    for (const hub of hubExpectations) {
      const html = fs.readFileSync(path.join(DOCS_DIR, hub.file), 'utf8');
      const pattern = new RegExp(
        `<a\\b[^>]*href="\\.\\.\\/quiz\\/"[^>]*data-cta-location="${hub.expectedLocation}"[^>]*>`,
        'i'
      );
      expect(html).toMatch(pattern);
    }
  });

  it('emits hub_quiz_cta_click with beacon transport for internal /quiz/ anchors carrying data-cta-location and skips homepage hero/desktop CTAs and unlabeled links', () => {
    const hubAnchor = createMockAnchor('../quiz/', {
      'data-cta-location': 'hub_birthday_reminders_quiz_callout',
    });
    const navAnchor = createMockAnchor('../quiz/');
    const homeMobileAnchor = createMockAnchor('quiz/', {
      id: 'hero-mobile-quiz-cta',
      'data-cta-location': 'hero_mobile_handoff',
    });
    const homeDesktopAnchor = createMockAnchor('quiz/', {
      id: 'desktop-quiz-band-cta',
      'data-cta-location': 'desktop_quiz_band',
    });

    const { dataLayer, dispatchClick } = runAnalyticsSandbox({
      url: 'https://yearly.click/google-calendar-birthday-reminders/?utm_source=google&utm_medium=organic',
      anchors: [hubAnchor, navAnchor, homeMobileAnchor, homeDesktopAnchor],
    });

    dispatchClick(hubAnchor);
    dispatchClick(navAnchor);
    dispatchClick(homeMobileAnchor);
    dispatchClick(homeDesktopAnchor);

    const events = dataLayer
      .map((args) => Array.from(args))
      .filter((entry) => entry[0] === 'event');
    const hubClicks = events.filter((e) => e[1] === 'hub_quiz_cta_click');

    expect(hubClicks).toHaveLength(1);
    expect(hubClicks[0][2]).toMatchObject({
      event_category: 'quiz_entry',
      cta_location: 'hub_birthday_reminders_quiz_callout',
      link_url: 'https://yearly.click/quiz/?utm_source=google&utm_medium=organic',
      page_path: '/google-calendar-birthday-reminders/',
      transport_type: 'beacon',
      utm_source: 'google',
      utm_medium: 'organic',
    });
  });

  it('memoizes unchanged anchors via WeakMap, invalidates on href or attribution changes, supports scoped targets, and avoids registering a window load pass', () => {
    const internalAnchor = createMockAnchor('/quiz/');
    const storeAnchor = createMockAnchor(
      'https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn'
    );
    const floristAnchor = createMockAnchor(
      'https://www.floristone.com/cart.cfm?dcode=T1-1A&source_id=aff&affiliateid=123&sub_id=web_home__slot1'
    );
    const hashAnchor = createMockAnchor('#install');

    const anchors = [internalAnchor, storeAnchor, floristAnchor, hashAnchor];
    const sessionMap = new Map<string, string>();
    const windowListeners: Record<string, Array<() => void>> = {};
    let fullDocScans = 0;
    let urlParses = 0;

    const CountingURL = function (input: string, base?: string) {
      urlParses += 1;
      return new URL(input, base);
    };

    const documentMock: Record<string, unknown> = {
      readyState: 'interactive',
      cookie: '',
      head: { appendChild: () => {} },
      body: { appendChild: () => {} },
      getElementsByTagName: () => [{ appendChild: () => {} }],
      createElement: () => createMockUiElement('div'),
      createTextNode: (text: string) => ({ textContent: text }),
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: (selector: string) => {
        if (selector === 'a[href]') {
          fullDocScans += 1;
          return anchors;
        }
        return [];
      },
      addEventListener: () => {},
    };

    const windowMock: Record<string, unknown> = {
      location: new URL(
        'https://yearly.click/?utm_source=google&utm_medium=cpc&utm_campaign=spring&gclid=gclid_1'
      ),
      sessionStorage: {
        getItem: (k: string) => (sessionMap.has(k) ? sessionMap.get(k)! : null),
        setItem: (k: string, v: string) => sessionMap.set(k, String(v)),
        removeItem: (k: string) => sessionMap.delete(k),
      },
      localStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
      },
      addEventListener: (type: string, cb: () => void) => {
        if (!windowListeners[type]) windowListeners[type] = [];
        windowListeners[type].push(cb);
      },
      Intl,
      URL: CountingURL,
      URLSearchParams,
      WeakMap,
    };
    windowMock.window = windowMock;
    windowMock.document = documentMock;

    const code = fs.readFileSync(ANALYTICS_PATH, 'utf8');
    const context = vm.createContext({
      window: windowMock,
      document: documentMock,
      URL: CountingURL,
      URLSearchParams,
      Intl,
      WeakMap,
      console,
    });
    vm.runInContext(code, context);

    const api = windowMock.YearlyAnalytics as {
      decorateLinks: (target?: unknown) => void;
    };

    // Initial pass: 1 full-document scan, 3 URL parses (#install skipped before new URL), no load listener
    expect(fullDocScans).toBe(1);
    expect(urlParses).toBe(3);
    expect(windowListeners.load || []).toHaveLength(0);

    // Repeat full-document decorateLinks() skips all URL parses due to WeakMap memoization
    api.decorateLinks();
    api.decorateLinks();
    expect(fullDocScans).toBe(3);
    expect(urlParses).toBe(3);

    // Overwriting storeAnchor href invalidates only that anchor; scoped array avoids full-document scan
    storeAnchor.setAttribute(
      'href',
      'https://workspace.google.com/marketplace/app/yearly/729862306327'
    );
    api.decorateLinks([storeAnchor]);
    expect(fullDocScans).toBe(3);
    expect(urlParses).toBe(4);
    expect(new URL(storeAnchor.getAttribute('href') || '').searchParams.get('utm_source')).toBe(
      'google'
    );

    // Scoped container element queries only inside that container (0 document.querySelectorAll calls)
    const dynamicAnchor = createMockAnchor('/support.html');
    const container = {
      tagName: 'DIV',
      getAttribute: () => null,
      querySelectorAll: (sel: string) => (sel === 'a[href]' ? [dynamicAnchor] : []),
    };
    api.decorateLinks(container);
    expect(fullDocScans).toBe(3);
    expect(urlParses).toBe(5);
    expect(dynamicAnchor.getAttribute('href')).toContain('utm_source=google');

    // Empty anchor list short-circuits with 0 scans and 0 parses
    api.decorateLinks([]);
    expect(fullDocScans).toBe(3);
    expect(urlParses).toBe(5);

    // Changing sessionStorage attribution invalidates cached signature and updates FloristOne sub_id
    sessionMap.set(
      'yearly_attribution_params',
      JSON.stringify({ utm_source: 'instagram', utm_campaign: 'reel_q2' })
    );
    api.decorateLinks([floristAnchor]);
    expect(fullDocScans).toBe(3);
    expect(urlParses).toBe(6);
    expect(new URL(floristAnchor.getAttribute('href') || '').searchParams.get('sub_id')).toBe(
      'web_home__slot1__src_instagram__cmp_reel_q2'
    );
  });
});
