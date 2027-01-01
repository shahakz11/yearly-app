import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT_DIR = path.resolve(__dirname, '..');
const INSTALL_CTA_PATH = path.join(ROOT_DIR, 'docs', 'assets', 'install-cta.js');
const ANALYTICS_PATH = path.join(ROOT_DIR, 'docs', 'assets', 'analytics.js');
const INDEX_HTML_PATH = path.join(ROOT_DIR, 'docs', 'index.html');
const QUIZ_HTML_PATH = path.join(ROOT_DIR, 'docs', 'quiz', 'index.html');

const CHROME_STORE_URL =
  'https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn';
const WORKSPACE_URL = 'https://workspace.google.com/marketplace/app/yearly/729862306327';

class MockElement {
  tagName: string;
  attrs: Record<string, string>;
  children: MockElement[] = [];
  parent: MockElement | null = null;
  textContent = '';
  private classSet: Set<string>;

  constructor(
    tagName: string,
    attrs: Record<string, string> = {},
    classes: string[] = [],
    textContent = ''
  ) {
    this.tagName = tagName.toUpperCase();
    this.attrs = { ...attrs };
    this.classSet = new Set(classes);
    this.textContent = textContent;
  }

  get className(): string {
    return Array.from(this.classSet).join(' ');
  }

  set className(val: string) {
    this.classSet = new Set(
      String(val || '')
        .split(/\s+/)
        .filter(Boolean)
    );
  }

  classList = {
    add: (...cls: string[]) => {
      cls.forEach((c) => {
        if (c) this.classSet.add(c);
      });
    },
    remove: (...cls: string[]) => {
      cls.forEach((c) => this.classSet.delete(c));
    },
    toggle: (c: string, force?: boolean) => {
      const shouldAdd = typeof force === 'boolean' ? force : !this.classSet.has(c);
      if (shouldAdd) this.classSet.add(c);
      else this.classSet.delete(c);
    },
    contains: (c: string) => this.classSet.has(c),
  };

  append(child: MockElement): MockElement {
    child.parent = this;
    this.children.push(child);
    return child;
  }

  getAttribute(name: string): string | null {
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
  }

  setAttribute(name: string, value: string): void {
    this.attrs[name] = String(value);
  }

  removeAttribute(name: string): void {
    delete this.attrs[name];
  }

  matches(selector: string): boolean {
    if (selector === 'a[href]') {
      return this.tagName === 'A' && this.getAttribute('href') !== null;
    }
    const attrEq = selector.match(/^\[([^=\]]+)="([^"]*)"\]$/);
    if (attrEq) {
      return this.getAttribute(attrEq[1]) === attrEq[2];
    }
    const attrExists = selector.match(/^\[([^=\]]+)\]$/);
    if (attrExists) {
      return this.getAttribute(attrExists[1]) !== null;
    }
    return false;
  }

  closest(selector: string): MockElement | null {
    if (this.matches(selector)) return this;
    let cur: MockElement | null = this.parent;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parent;
    }
    return null;
  }

  querySelectorAll(selector: string): MockElement[] {
    const out: MockElement[] = [];
    const visit = (node: MockElement) => {
      for (const child of node.children) {
        if (child.matches(selector)) out.push(child);
        visit(child);
      }
    };
    visit(this);
    return out;
  }

  querySelector(selector: string): MockElement | null {
    return this.querySelectorAll(selector)[0] || null;
  }
}

function createInstallSlot(
  slotName: string,
  options: {
    withSecondary?: boolean;
    withNote?: boolean;
    primaryHref?: string;
    primaryLabel?: string;
    withIcons?: boolean;
  } = {}
) {
  const slot = new MockElement('div', { 'data-install-slot': slotName });

  const primaryAttrs: Record<string, string> = {
    href: options.primaryHref ?? CHROME_STORE_URL,
    'data-install-role': 'primary',
    'data-cta-location': slotName === 'quiz_results' ? 'result_primary' : slotName,
  };
  if ((options.primaryHref ?? CHROME_STORE_URL) === CHROME_STORE_URL) {
    primaryAttrs['data-cta-target'] = 'chrome_web_store';
  }

  const primary = slot.append(new MockElement('a', primaryAttrs, ['inline-flex', 'bg-rose-600']));
  const primaryChromeIcon =
    options.withIcons !== false
      ? primary.append(new MockElement('svg', { 'data-install-icon': 'chrome' }, ['w-5', 'h-5']))
      : null;
  const primaryWorkspaceIcon =
    options.withIcons !== false
      ? primary.append(
          new MockElement('svg', { 'data-install-icon': 'workspace' }, ['hidden', 'w-5', 'h-5'])
        )
      : null;
  const primaryLabel = primary.append(
    new MockElement(
      'span',
      { 'data-install-label': '' },
      [],
      options.primaryLabel ?? 'Add to Chrome'
    )
  );

  let secondary: MockElement | null = null;
  let secondaryLabel: MockElement | null = null;
  if (options.withSecondary !== false) {
    secondary = slot.append(
      new MockElement(
        'a',
        {
          href: WORKSPACE_URL,
          'data-install-role': 'secondary',
          'data-cta-location': slotName === 'quiz_results' ? 'result_secondary' : slotName,
          'data-install-quiet-class': 'inline-flex text-sm text-slate-600',
        },
        ['inline-flex', 'bg-white']
      )
    );
    secondaryLabel = secondary.append(
      new MockElement('span', { 'data-install-label': '' }, [], 'Google Workspace™ Add-on')
    );
  }

  let note: MockElement | null = null;
  if (options.withNote !== false) {
    note = slot.append(new MockElement('p', { 'data-install-note': '' }, ['hidden']));
  }

  return {
    slot,
    primary,
    primaryChromeIcon,
    primaryWorkspaceIcon,
    primaryLabel,
    secondary,
    secondaryLabel,
    note,
  };
}

function runInstallCtaSandbox(options: {
  url?: string;
  userAgent?: string;
  userAgentData?: { mobile?: boolean; brands?: Array<{ brand: string; version: string }> };
  maxTouchPoints?: number;
  innerWidth?: number;
  gwmApproved?: boolean;
  slots?: MockElement[];
  singles?: MockElement[];
  chromeOnly?: MockElement[];
  loadAnalytics?: boolean;
}) {
  const urlObj = new URL(options.url || 'https://yearly.click/');
  const listeners: Record<string, Array<(ev: unknown) => void>> = {};
  const docEl = new MockElement('html');
  const slots = options.slots || [];
  const singles = options.singles || [];
  const chromeOnly = options.chromeOnly || [];
  const allAnchors: MockElement[] = [];
  for (const s of slots) {
    allAnchors.push(...s.querySelectorAll('a[href]'));
  }
  for (const single of singles) {
    allAnchors.push(single);
  }

  const sessionMap = new Map<string, string>();
  const localMap = new Map<string, string>();

  const documentMock = {
    readyState: 'complete',
    documentElement: docEl,
    head: { appendChild: () => {} },
    getElementsByTagName: () => [{ appendChild: () => {} }],
    createElement: () => ({ async: false, src: '' }),
    querySelector: () => null,
    querySelectorAll: (selector: string) => {
      if (selector === '[data-install-slot]') return slots;
      if (selector === '[data-install-role="single"]') return singles;
      if (selector === '[data-install-visibility="chrome-only"]') return chromeOnly;
      if (selector === 'a[href]') return allAnchors;
      return [];
    },
    addEventListener: (type: string, cb: (ev: unknown) => void) => {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(cb);
    },
  };

  const navigatorMock: Record<string, unknown> = {
    userAgent: options.userAgent ?? '',
    maxTouchPoints: options.maxTouchPoints ?? 0,
  };
  if (options.userAgentData) {
    navigatorMock.userAgentData = options.userAgentData;
  }

  const windowMock: Record<string, unknown> = {
    innerWidth: options.innerWidth ?? 1280,
    location: {
      href: urlObj.toString(),
      origin: urlObj.origin,
      protocol: urlObj.protocol,
      pathname: urlObj.pathname,
      search: urlObj.search,
      hash: urlObj.hash,
    },
    navigator: navigatorMock,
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
    addEventListener: (type: string, cb: (ev: unknown) => void) => {
      if (!listeners[`window:${type}`]) listeners[`window:${type}`] = [];
      listeners[`window:${type}`].push(cb);
    },
    dataLayer: [] as unknown[][],
  };

  if (typeof options.gwmApproved === 'boolean') {
    windowMock.YEARLY_GWM_MARKETPLACE_APPROVED = options.gwmApproved;
  }

  if (!options.loadAnalytics) {
    windowMock.gtag = (...args: unknown[]) => {
      (windowMock.dataLayer as unknown[][]).push(args);
    };
  }

  windowMock.window = windowMock;
  windowMock.document = documentMock;
  windowMock.URL = URL;
  windowMock.URLSearchParams = URLSearchParams;

  const ctx = vm.createContext(windowMock);

  if (options.loadAnalytics) {
    const analyticsCode = fs.readFileSync(ANALYTICS_PATH, 'utf8');
    vm.runInContext(analyticsCode, ctx, { filename: 'analytics.js' });
  }

  const installCtaCode = fs.readFileSync(INSTALL_CTA_PATH, 'utf8');
  vm.runInContext(installCtaCode, ctx, { filename: 'install-cta.js' });

  const YearlyInstallCta = windowMock.YearlyInstallCta as {
    detectPlatform: (nav?: unknown) => {
      platform: string;
      browserName: string;
      isMobile: boolean;
      isDesktopChrome: boolean;
      isDesktopEdge: boolean;
      isDesktopChromium: boolean;
      isNonChromium: boolean;
    };
    getPlatform: () => { platform: string };
    applyAdaptiveCtas: (override?: string) => { platform: string };
  };

  const YearlyAnalytics = windowMock.YearlyAnalytics as
    | {
        setContext: (ctxUpdate: Record<string, unknown>) => void;
        getContext: () => Record<string, unknown>;
      }
    | undefined;

  return {
    windowMock,
    docEl,
    dataLayer: windowMock.dataLayer as unknown[][],
    YearlyInstallCta,
    YearlyAnalytics,
    dispatchClick: (target: MockElement) => {
      (listeners.click || []).forEach((cb) => cb({ target }));
    },
  };
}

describe('Shared browser detection & adaptive install CTA script (docs/assets/install-cta.js)', () => {
  describe('Environment classification (userAgentData + userAgent fallback)', () => {
    it('classifies desktop Chrome via userAgentData and userAgent fallback', () => {
      const { YearlyInstallCta } = runInstallCtaSandbox({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        userAgentData: {
          mobile: false,
          brands: [
            { brand: 'Google Chrome', version: '131' },
            { brand: 'Chromium', version: '131' },
          ],
        },
      });
      expect(YearlyInstallCta.getPlatform().platform).toBe('desktop_chrome');

      const fallback = YearlyInstallCta.detectPlatform({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      });
      expect(fallback.platform).toBe('desktop_chrome');
      expect(fallback.isDesktopChrome).toBe(true);
    });

    it('classifies desktop Edge via userAgentData and Edg/ userAgent fallback', () => {
      const { YearlyInstallCta } = runInstallCtaSandbox({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
        userAgentData: {
          mobile: false,
          brands: [
            { brand: 'Microsoft Edge', version: '131' },
            { brand: 'Chromium', version: '131' },
          ],
        },
      });
      expect(YearlyInstallCta.getPlatform().platform).toBe('desktop_edge');

      const fallback = YearlyInstallCta.detectPlatform({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      });
      expect(fallback.platform).toBe('desktop_edge');
      expect(fallback.isDesktopEdge).toBe(true);
    });

    it('classifies desktop other Chromium browsers (Opera, Brave, Chromium)', () => {
      const { YearlyInstallCta } = runInstallCtaSandbox({});
      expect(
        YearlyInstallCta.detectPlatform({
          userAgentData: {
            mobile: false,
            brands: [
              { brand: 'Opera', version: '115' },
              { brand: 'Chromium', version: '130' },
            ],
          },
        }).platform
      ).toBe('desktop_other_chromium');

      expect(
        YearlyInstallCta.detectPlatform({
          userAgent:
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0',
        }).platform
      ).toBe('desktop_other_chromium');

      expect(
        YearlyInstallCta.detectPlatform({
          userAgent:
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chromium/131.0.0.0 Safari/537.36',
        }).platform
      ).toBe('desktop_other_chromium');
    });

    it('classifies desktop Safari and Firefox as desktop_non_chromium', () => {
      const { YearlyInstallCta } = runInstallCtaSandbox({});
      const safari = YearlyInstallCta.detectPlatform({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
      });
      expect(safari.platform).toBe('desktop_non_chromium');
      expect(safari.browserName).toBe('Safari');

      const firefox = YearlyInstallCta.detectPlatform({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.7; rv:132.0) Gecko/20100101 Firefox/132.0',
      });
      expect(firefox.platform).toBe('desktop_non_chromium');
      expect(firefox.browserName).toBe('Firefox');
    });

    it('classifies iOS Safari, Android Chrome, userAgentData.mobile, and iPadOS as mobile', () => {
      const { YearlyInstallCta } = runInstallCtaSandbox({});

      expect(
        YearlyInstallCta.detectPlatform({
          userAgent:
            'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        }).platform
      ).toBe('mobile');

      expect(
        YearlyInstallCta.detectPlatform({
          userAgent:
            'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
          userAgentData: {
            mobile: true,
            brands: [{ brand: 'Google Chrome', version: '131' }],
          },
        }).platform
      ).toBe('mobile');

      expect(
        YearlyInstallCta.detectPlatform({
          userAgent:
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
          maxTouchPoints: 5,
        }).platform
      ).toBe('mobile');
    });
  });

  describe('Adaptive CTA DOM behavior', () => {
    it('promotes Install Workspace Add-on and demotes Chrome Extension on desktop Safari', () => {
      const hero = createInstallSlot('hero');
      const header = createInstallSlot('header');
      runInstallCtaSandbox({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        slots: [header.slot, hero.slot],
      });

      expect(hero.primary.getAttribute('href')).toBe(WORKSPACE_URL);
      expect(hero.primaryLabel.textContent).toBe('Install Workspace Add-on');
      expect(hero.primaryChromeIcon?.classList.contains('hidden')).toBe(true);
      expect(hero.primaryWorkspaceIcon?.classList.contains('hidden')).toBe(false);
      expect(hero.secondary?.getAttribute('href')).toBe(CHROME_STORE_URL);
      expect(hero.secondaryLabel?.textContent).toBe('Using Chrome? Add Chrome Extension');
      expect(hero.note?.classList.contains('hidden')).toBe(false);
      expect(hero.note?.textContent).toContain('Detected Safari');

      expect(header.primary.getAttribute('href')).toBe(WORKSPACE_URL);
      expect(header.primaryLabel.textContent).toBe('Install Workspace Add-on');
      expect(header.secondary?.getAttribute('href')).toBe(CHROME_STORE_URL);
      expect(header.secondaryLabel?.textContent).toBe('Chrome Extension');
    });

    it('promotes Install Workspace Add-on and hides Chrome Extension secondary CTA on mobile', () => {
      const hero = createInstallSlot('hero');
      const quizResults = createInstallSlot('quiz_results');
      runInstallCtaSandbox({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        slots: [hero.slot, quizResults.slot],
      });

      expect(hero.primary.getAttribute('href')).toBe(WORKSPACE_URL);
      expect(hero.primaryLabel.textContent).toBe('Install Workspace Add-on');
      expect(hero.secondary?.classList.contains('hidden')).toBe(true);
      expect(hero.note?.classList.contains('hidden')).toBe(false);

      expect(quizResults.primary.getAttribute('href')).toBe(WORKSPACE_URL);
      expect(quizResults.primaryLabel.textContent).toBe('Install Workspace Add-on');
      expect(quizResults.secondary?.classList.contains('hidden')).toBe(true);
      expect(quizResults.note?.classList.contains('hidden')).toBe(false);
    });

    it('keeps Add to Chrome primary and Google Workspace Add-on secondary on desktop Chrome even at narrow 500x800 viewports', () => {
      const hero = createInstallSlot('hero');
      const { docEl } = runInstallCtaSandbox({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        innerWidth: 500,
        slots: [hero.slot],
      });

      expect(docEl.getAttribute('data-yearly-platform')).toBe('desktop_chrome');
      expect(docEl.getAttribute('data-yearly-device')).toBeNull();
      expect(hero.primary.getAttribute('href')).toBe(CHROME_STORE_URL);
      expect(hero.primaryLabel.textContent).toBe('Add to Chrome');
      expect(hero.primaryChromeIcon?.classList.contains('hidden')).toBe(false);
      expect(hero.primaryWorkspaceIcon?.classList.contains('hidden')).toBe(true);
      expect(hero.secondary?.getAttribute('href')).toBe(WORKSPACE_URL);
      expect(hero.secondary?.classList.contains('hidden')).toBe(false);
      expect(hero.note?.classList.contains('hidden')).toBe(true);
    });

    it('updates primary label to Add to Edge (Chrome Store) with Edge note on desktop Edge', () => {
      const hero = createInstallSlot('hero');
      const { docEl } = runInstallCtaSandbox({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
        slots: [hero.slot],
      });

      expect(docEl.getAttribute('data-yearly-platform')).toBe('desktop_edge');
      expect(hero.primary.getAttribute('href')).toBe(CHROME_STORE_URL);
      expect(hero.primaryLabel.textContent).toBe('Add to Edge (Chrome Store)');
      expect(hero.note?.classList.contains('hidden')).toBe(false);
      expect(hero.note?.textContent).toContain('Microsoft Edge');
      expect(hero.note?.textContent).not.toMatch(/Safari|Firefox/i);
    });

    it('keeps Chrome Web Store primary on desktop_other_chromium (Brave, Opera, Vivaldi)', () => {
      const hero = createInstallSlot('hero');
      const { docEl } = runInstallCtaSandbox({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0',
        slots: [hero.slot],
      });

      expect(docEl.getAttribute('data-yearly-platform')).toBe('desktop_other_chromium');
      expect(hero.primary.getAttribute('href')).toBe(CHROME_STORE_URL);
      expect(hero.primaryLabel.textContent).toBe('Add to Chrome');
      expect(hero.secondary?.getAttribute('href')).toBe(WORKSPACE_URL);
      expect(hero.note?.classList.contains('hidden')).toBe(true);
    });

    it('supports standalone [data-install-role="single"] links and [data-install-visibility="chrome-only"] blocks', () => {
      const standalone = new MockElement(
        'a',
        {
          href: CHROME_STORE_URL,
          'data-install-role': 'single',
          'data-cta-location': 'inline_banner',
        },
        ['inline-flex']
      );
      standalone.append(new MockElement('span', { 'data-install-label': '' }, [], 'Add to Chrome'));

      const chromeOnlyBlock = new MockElement('div', { 'data-install-visibility': 'chrome-only' }, [
        'inline-flex',
      ]);

      const { YearlyInstallCta } = runInstallCtaSandbox({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        singles: [standalone],
        chromeOnly: [chromeOnlyBlock],
      });

      expect(standalone.getAttribute('href')).toBe(WORKSPACE_URL);
      expect(standalone.querySelector('[data-install-label]')?.textContent).toBe(
        'Install Workspace Add-on'
      );
      expect(chromeOnlyBlock.classList.contains('hidden')).toBe(true);

      // Cycling back to desktop_edge restores chrome-only block and updates standalone link
      YearlyInstallCta.applyAdaptiveCtas('desktop_edge');
      expect(standalone.getAttribute('href')).toBe(CHROME_STORE_URL);
      expect(standalone.querySelector('[data-install-label]')?.textContent).toBe(
        'Add to Edge (Chrome Store)'
      );
      expect(chromeOnlyBlock.classList.contains('hidden')).toBe(false);
    });

    it('respects YEARLY_GWM_MARKETPLACE_APPROVED toggling on trust pages without exposing Workspace URLs when disabled', () => {
      const trustHeader = createInstallSlot('header', {
        primaryHref: '/#install',
        primaryLabel: 'Add to Calendar',
        withIcons: false,
      });
      const chromeOnlyBlock = new MockElement('div', { 'data-install-visibility': 'chrome-only' }, [
        'inline-flex',
      ]);

      const { windowMock, YearlyInstallCta } = runInstallCtaSandbox({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        gwmApproved: false,
        slots: [trustHeader.slot],
        chromeOnly: [chromeOnlyBlock],
      });

      // Flag disabled on mobile: restores /#install fallback and hides secondary + Workspace URL
      expect(trustHeader.primary.getAttribute('href')).toBe('/#install');
      expect(trustHeader.primary.getAttribute('target')).toBeNull();
      expect(trustHeader.primary.getAttribute('rel')).toBeNull();
      expect(trustHeader.primaryLabel.textContent).toBe('Add to Calendar');
      expect(trustHeader.secondary?.classList.contains('hidden')).toBe(true);
      expect(trustHeader.secondary?.getAttribute('href')).toBeNull();
      expect(trustHeader.note?.classList.contains('hidden')).toBe(true);
      expect(chromeOnlyBlock.classList.contains('hidden')).toBe(false);

      // Enable flag dynamically and re-apply
      windowMock.YEARLY_GWM_MARKETPLACE_APPROVED = true;
      YearlyInstallCta.applyAdaptiveCtas('mobile');
      expect(trustHeader.primary.getAttribute('href')).toBe(WORKSPACE_URL);
      expect(trustHeader.primaryLabel.textContent).toBe('Install Workspace Add-on');
      expect(trustHeader.secondary?.classList.contains('hidden')).toBe(true);
      expect(chromeOnlyBlock.classList.contains('hidden')).toBe(true);

      // Toggle flag back off and confirm clean static HTML snapshot restoration
      windowMock.YEARLY_GWM_MARKETPLACE_APPROVED = false;
      YearlyInstallCta.applyAdaptiveCtas('desktop_non_chromium');
      expect(trustHeader.primary.getAttribute('href')).toBe('/#install');
      expect(trustHeader.primaryLabel.textContent).toBe('Add to Calendar');
      expect(trustHeader.secondary?.classList.contains('hidden')).toBe(true);
      expect(trustHeader.secondary?.getAttribute('href')).toBeNull();
      expect(chromeOnlyBlock.classList.contains('hidden')).toBe(false);
    });
  });

  describe('Consolidated Google Ads & GA4 store click tracking', () => {
    it('fires exactly one AW-18531225974 conversion event with platform-tagged event_label when coordinated with analytics.js', () => {
      const quizResults = createInstallSlot('quiz_results');
      const { dataLayer, YearlyAnalytics, dispatchClick } = runInstallCtaSandbox({
        url: 'https://yearly.click/quiz/?utm_source=whatsapp&utm_medium=social',
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        slots: [quizResults.slot],
        loadAnalytics: true,
      });

      YearlyAnalytics?.setContext({ quiz_tier: 'improviser' });
      dispatchClick(quizResults.primary);

      const events = dataLayer
        .map((args) => Array.from(args))
        .filter((entry) => entry[0] === 'event');

      const conversions = events.filter((e) => e[1] === 'conversion');
      expect(conversions).toHaveLength(1);
      expect(conversions[0][2]).toMatchObject({
        send_to: 'AW-18531225974/JaYtCLP6lKYdEPaisIRF',
        event_label: 'workspace_addon_result_primary_mobile',
        cta_channel: 'workspace_marketplace',
        cta_location: 'result_primary',
        install_slot: 'quiz_results',
        detected_platform: 'mobile',
        device_type: 'mobile',
        quiz_tier: 'improviser',
        utm_source: 'whatsapp',
        utm_medium: 'social',
      });

      const workspaceClicks = events.filter((e) => e[1] === 'workspace_addon_click');
      expect(workspaceClicks).toHaveLength(1);
      expect(workspaceClicks[0][2]).toMatchObject({
        event_label: 'workspace_addon_result_primary_mobile',
        install_slot: 'quiz_results',
        detected_platform: 'mobile',
        device_type: 'mobile',
      });
    });

    it('registers zero click listeners and delegates all store click tracking to analytics.js', () => {
      const installCtaCode = fs.readFileSync(INSTALL_CTA_PATH, 'utf8');
      expect(installCtaCode).not.toContain('GOOGLE_ADS_CONVERSION_SEND_TO');
      expect(installCtaCode).not.toMatch(/addEventListener\(\s*['"]click['"]/);

      const quizResults = createInstallSlot('quiz_results');
      const { dataLayer, dispatchClick, YearlyInstallCta } = runInstallCtaSandbox({
        url: 'https://yearly.click/quiz/',
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        slots: [quizResults.slot],
        loadAnalytics: false,
      });

      expect(Object.keys(YearlyInstallCta).sort()).toEqual([
        '_initialized',
        'applyAdaptiveCtas',
        'detectPlatform',
        'getPlatform',
        'urls',
      ]);

      dispatchClick(quizResults.primary);
      expect(dataLayer).toHaveLength(0);
    });

    it('decorates dynamically rewritten Workspace Marketplace CTAs with stored UTM params (without gclid) before user click', () => {
      const hero = createInstallSlot('hero');
      runInstallCtaSandbox({
        url: 'https://yearly.click/?gclid=abc123&utm_source=google&utm_medium=cpc&utm_campaign=us_ca_search',
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        slots: [hero.slot],
        loadAnalytics: true,
      });

      const primaryUrl = new URL(hero.primary.getAttribute('href') || '');
      expect(primaryUrl.origin + primaryUrl.pathname).toBe(WORKSPACE_URL);
      expect(primaryUrl.searchParams.get('utm_source')).toBe('google');
      expect(primaryUrl.searchParams.get('utm_medium')).toBe('cpc');
      expect(primaryUrl.searchParams.get('utm_campaign')).toBe('us_ca_search');
      expect(primaryUrl.searchParams.has('gclid')).toBe(false);
    });
  });

  describe('HTML integration & progressive enhancement', () => {
    it('annotates all 6 required install slots and loads install-cta.js on / and /quiz/', () => {
      const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
      const quizHtml = fs.readFileSync(QUIZ_HTML_PATH, 'utf8');

      expect(indexHtml).toContain('<script src="assets/install-cta.js" defer></script>');
      expect(indexHtml).toContain('data-install-slot="header"');
      expect(indexHtml).toContain('data-install-slot="mobile_menu"');
      expect(indexHtml).toContain('data-install-slot="hero"');
      expect(indexHtml).toContain('data-install-slot="bottom_install"');
      // Keep #integrations comparison cards intact
      expect(indexHtml).toContain('id="integrations"');
      expect(indexHtml).toContain('Yearly Chrome Extension');
      expect(indexHtml).toContain('Yearly Google Workspace™ Add-on');

      expect(quizHtml).toContain('<script src="../assets/install-cta.js" defer></script>');
      expect(quizHtml).toContain('data-install-slot="quiz_header"');
      expect(quizHtml).toContain('data-install-slot="quiz_results"');
      // Raw HTML progressive enhancement links
      expect(quizHtml).toContain(`href="${CHROME_STORE_URL}"`);
      expect(quizHtml).toContain(`href="${WORKSPACE_URL}"`);
    });

    it('defaults docs/index.html to visible live Marketplace CTAs, hidden prerelease fallbacks, and daily 24-hour / 365-day sync copy', () => {
      const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');

      // gwm-release-flag.js loads with defer before install-cta.js
      const gwmIdx = indexHtml.indexOf('<script src="assets/gwm-release-flag.js" defer></script>');
      const installCtaIdx = indexHtml.indexOf(
        '<script src="assets/install-cta.js" defer></script>'
      );
      expect(gwmIdx).toBeGreaterThan(-1);
      expect(installCtaIdx).toBeGreaterThan(gwmIdx);

      const getAttr = (tag: string, name: string): string => {
        const match = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag);
        return match ? match[1] : '';
      };
      const getClasses = (tag: string): string[] =>
        getAttr(tag, 'class').split(/\s+/).filter(Boolean);

      // All six static [data-gwm-cta] anchors have live href/target/rel and live display classes
      const gwmAnchors = [...indexHtml.matchAll(/<a\b[^>]*\bdata-gwm-cta="[^"]+"[^>]*>/gi)].map(
        (m) => m[0]
      );
      expect(gwmAnchors).toHaveLength(6);

      const anchorsBySlot = new Map<string, string>();
      for (const anchorTag of gwmAnchors) {
        const slot = getAttr(anchorTag, 'data-gwm-cta');
        anchorsBySlot.set(slot, anchorTag);
        expect(getAttr(anchorTag, 'href')).toBe(WORKSPACE_URL);
        expect(getAttr(anchorTag, 'target')).toBe('_blank');
        expect(getAttr(anchorTag, 'rel')).toBe('noopener noreferrer');
      }

      expect(getClasses(anchorsBySlot.get('header') || '')).toContain('xl:inline-flex');

      const mobileClasses = getClasses(anchorsBySlot.get('mobile') || '');
      expect(mobileClasses).toContain('block');
      expect(mobileClasses).not.toContain('hidden');

      for (const slot of ['hero', 'card', 'bottom']) {
        const classes = getClasses(anchorsBySlot.get(slot) || '');
        expect(classes).toContain('inline-flex');
        expect(classes).not.toContain('hidden');
      }

      expect(getClasses(anchorsBySlot.get('footer') || '')).not.toContain('hidden');
      const footerContainerMatch = indexHtml.match(
        /<li\b[^>]*\bdata-gwm-cta-container="footer"[^>]*>/i
      );
      expect(footerContainerMatch).not.toBeNull();
      expect(getClasses(footerContainerMatch?.[0] || '')).not.toContain('hidden');

      // All [data-gwm-prerelease] blocks are hidden in static HTML; all [data-gwm-approved] blocks omit hidden
      const prereleaseTags = [
        ...indexHtml.matchAll(/<[a-z0-9]+\b[^>]*\bdata-gwm-prerelease\b[^>]*>/gi),
      ].map((m) => m[0]);
      expect(prereleaseTags.length).toBeGreaterThanOrEqual(4);
      for (const tag of prereleaseTags) {
        expect(getClasses(tag)).toContain('hidden');
      }

      const approvedTags = [
        ...indexHtml.matchAll(/<[a-z0-9]+\b[^>]*\bdata-gwm-approved\b[^>]*>/gi),
      ].map((m) => m[0]);
      expect(approvedTags.length).toBeGreaterThanOrEqual(3);
      for (const tag of approvedTags) {
        expect(getClasses(tag)).not.toContain('hidden');
      }

      // Zero stale "weekly 30-day" claims anywhere on docs/index.html
      expect(indexHtml).not.toMatch(/weekly\s+30-day/i);
      expect(indexHtml).not.toMatch(/30\s+days\s+on\s+a\s+weekly/i);

      // Accurate "daily 24-hour" and "365-day" sync copy in both JSON-LD and body copy
      const jsonLdMatch = indexHtml.match(
        /<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i
      );
      expect(jsonLdMatch).not.toBeNull();
      const jsonLdText = jsonLdMatch?.[1] || '';
      expect(jsonLdText).toMatch(/daily\s+24-hour/i);
      expect(jsonLdText).toMatch(/365-day/i);

      const bodyMatch = indexHtml.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
      expect(bodyMatch).not.toBeNull();
      const bodyText = bodyMatch?.[1] || '';
      expect(bodyText).toMatch(/daily\s+24-hour/i);
      expect(bodyText).toMatch(/365-day/i);
    });

    const INTENT_HUBS = [
      {
        relPath: 'docs/google-calendar-birthday-reminders/index.html',
        expectedSlots: ['header', 'mobile_menu', 'hero'],
      },
      {
        relPath: 'docs/send-flowers-from-google-calendar/index.html',
        expectedSlots: [
          'header',
          'mobile_menu',
          'hero',
          'bottom_install',
          'bouquet_card_best_day',
          'bouquet_card_pink_posh',
          'bouquet_card_high_style',
          'bouquet_card_french_garden',
        ],
      },
      {
        relPath: 'docs/how-to-never-forget-birthdays/index.html',
        expectedSlots: ['header', 'mobile_menu', 'hero'],
      },
      {
        relPath: 'docs/yearly-vs-calendar-reminders-and-florists/index.html',
        expectedSlots: ['header', 'mobile_menu', 'bottom_install'],
      },
    ];

    it.each(INTENT_HUBS)(
      'wires install-cta.js after gwm-release-flag.js, data-install-slot containers, static Workspace hrefs, and accurate copy on $relPath',
      ({ relPath, expectedSlots }) => {
        const html = fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');

        // Requirement 1: load ../assets/install-cta.js with defer after ../assets/gwm-release-flag.js
        const gwmIdx = html.indexOf('<script src="../assets/gwm-release-flag.js" defer></script>');
        const installCtaIdx = html.indexOf(
          '<script src="../assets/install-cta.js" defer></script>'
        );
        expect(gwmIdx).toBeGreaterThan(-1);
        expect(installCtaIdx).toBeGreaterThan(gwmIdx);

        // Requirement 2: data-install-slot wiring and adaptive role/label/icon/note attributes
        for (const slot of expectedSlots) {
          expect(html).toContain(`data-install-slot="${slot}"`);
        }
        expect(html).toContain('data-install-role="primary"');
        expect(html).toContain('data-install-role="secondary"');
        expect(html).toContain('data-cta-location=');
        expect(html).toContain('data-install-label');
        expect(html).toContain('data-install-icon="workspace"');
        expect(html).toContain('data-install-note');

        // Requirement 3: id="hero" and static Workspace Marketplace href/target/rel on every [data-gwm-cta]
        expect(html).toMatch(/<section\b[^>]*\bid="hero"/i);
        const gwmAnchors = [...html.matchAll(/<a\b[^>]*\bdata-gwm-cta="[^"]+"[^>]*>/gi)].map(
          (m) => m[0]
        );
        expect(gwmAnchors.length).toBeGreaterThanOrEqual(3);
        for (const anchorTag of gwmAnchors) {
          expect(anchorTag).toContain(`href="${WORKSPACE_URL}"`);
          expect(anchorTag).toContain('target="_blank"');
          expect(anchorTag).toContain('rel="noopener noreferrer"');
        }
        expect(html).toContain(`href="${CHROME_STORE_URL}"`);

        // Requirements 4 & 5: zero stale pre-release review text and zero "weekly 30-day" claims
        expect(html).not.toMatch(/Under\s+Review/i);
        expect(html).not.toMatch(/once\s+published/i);
        expect(html).not.toMatch(/weekly\s+30-day/i);
        expect(html).not.toMatch(/30\s+days\s+on\s+a\s+weekly/i);

        // Accurate sync copy present
        expect(html).toMatch(/daily\s+24-hour/i);
        expect(html).toMatch(/365-day/i);
      }
    );

    it('upgrades docs/send-flowers-from-google-calendar/index.html with hero preview card, French Garden plant card with per-card install CTAs, and #install bottom band', () => {
      const sfHtml = fs.readFileSync(
        path.join(ROOT_DIR, 'docs', 'send-flowers-from-google-calendar', 'index.html'),
        'utf8'
      );

      expect(sfHtml).toContain('id="hero-calendar-preview"');
      expect(sfHtml).toContain("Mom's Birthday (7d Reminder)");
      expect(sfHtml).toContain('French Garden');
      expect(sfHtml).toContain('https://cdn.floristone.com/large/C23-4886_d1.jpg');
      expect(sfHtml).not.toContain('F1-CPP');
      expect(sfHtml).toContain('Install Yearly to Send');
      expect(sfHtml).toContain('FTC 16 CFR Part 255');
      expect(sfHtml).toMatch(/<section\b[^>]*\bid="install"/i);
    });

    const ALL_PUBLIC_PAGES = [
      { relPath: 'index.html', assetPrefix: 'assets/' },
      { relPath: 'about.html', assetPrefix: 'assets/' },
      { relPath: 'support.html', assetPrefix: 'assets/' },
      { relPath: 'privacy.html', assetPrefix: 'assets/' },
      { relPath: 'terms.html', assetPrefix: 'assets/' },
      { relPath: 'quiz/index.html', assetPrefix: '../assets/' },
      { relPath: 'google-calendar-birthday-reminders/index.html', assetPrefix: '../assets/' },
      { relPath: 'send-flowers-from-google-calendar/index.html', assetPrefix: '../assets/' },
      { relPath: 'how-to-never-forget-birthdays/index.html', assetPrefix: '../assets/' },
      {
        relPath: 'yearly-vs-calendar-reminders-and-florists/index.html',
        assetPrefix: '../assets/',
      },
    ];

    it.each(ALL_PUBLIC_PAGES)(
      'loads only install-cta.js with defer (after analytics.js and gwm-release-flag.js) with unified attributes and zero device-cta.js references on docs/$relPath',
      ({ relPath, assetPrefix }) => {
        const html = fs.readFileSync(path.join(ROOT_DIR, 'docs', relPath), 'utf8');
        const analyticsScript = `<script src="${assetPrefix}analytics.js" defer></script>`;
        const gwmScript = `<script src="${assetPrefix}gwm-release-flag.js" defer></script>`;
        const installCtaScript = `<script src="${assetPrefix}install-cta.js" defer></script>`;
        const a11yNavScript = `<script src="${assetPrefix}a11y-nav.js" defer></script>`;

        const analyticsIdx = html.indexOf(analyticsScript);
        const gwmIdx = html.indexOf(gwmScript);
        const installCtaIdx = html.indexOf(installCtaScript);
        const a11yNavIdx = html.indexOf(a11yNavScript);
        expect(analyticsIdx).toBeGreaterThan(-1);
        expect(gwmIdx).toBeGreaterThan(analyticsIdx);
        expect(installCtaIdx).toBeGreaterThan(gwmIdx);
        expect(a11yNavIdx).toBeGreaterThan(installCtaIdx);

        if (relPath === 'quiz/index.html') {
          const quizIdx = html.indexOf(`<script src="${assetPrefix}quiz.js" defer></script>`);
          expect(quizIdx).toBeGreaterThan(installCtaIdx);
          expect(a11yNavIdx).toBeGreaterThan(quizIdx);
        }

        expect(html).not.toContain('device-cta.js');
        expect(html).not.toContain('data-install-cta=');
        expect(html).not.toContain('data-cta-slot=');
        expect(html).not.toContain('data-cta-secondary-class=');
        expect(html).toContain('data-install-slot=');
        expect(html).toContain('data-install-role="primary"');
        expect(html).toContain('data-install-role="secondary"');
      }
    );

    it('removes docs/assets/device-cta.js and preserves /#install static fallbacks on trust pages', () => {
      expect(fs.existsSync(path.join(ROOT_DIR, 'docs', 'assets', 'device-cta.js'))).toBe(false);

      for (const page of ['about.html', 'support.html', 'privacy.html', 'terms.html']) {
        const html = fs.readFileSync(path.join(ROOT_DIR, 'docs', page), 'utf8');
        expect(html).toContain('href="/#install"');
        expect(html).toContain('<script src="assets/gwm-release-flag.js" defer></script>');
        expect(html).toContain('<script src="assets/install-cta.js" defer></script>');
        expect(html).not.toContain('device-cta.js');
      }
    });

    it('aligns #mobile-quiz-handoff in docs/index.html and delegates quiz platform detection to window.YearlyInstallCta', () => {
      const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
      expect(indexHtml).not.toContain('Chrome™ extension installs on desktop');
      expect(indexHtml).not.toContain(
        'Or install the Google Workspace™ Add-on below — works on mobile &amp; any browser.'
      );
      expect(indexHtml).toContain(
        'Or install the Google Workspace™ Add-on above — works on mobile &amp; any browser.'
      );
      expect(indexHtml.indexOf('id="mobile-quiz-handoff"')).toBeGreaterThan(
        indexHtml.indexOf('data-install-slot="hero"')
      );

      const quizJs = fs.readFileSync(path.join(ROOT_DIR, 'docs', 'assets', 'quiz.js'), 'utf8');
      expect(quizJs).not.toContain('YearlyDeviceCta');
      expect(quizJs).toContain('window.YearlyInstallCta.detectPlatform()');
      expect(quizJs).toContain('window.YearlyInstallCta.applyAdaptiveCtas()');
      expect(quizJs).toContain('detected_platform: deviceContext.platform');
      expect(quizJs).toContain('device_type: deviceContext.platform');
    });

    it('renders clean, non-redundant bouquet card accessible labels with zero nested parentheses across all 4 SEO guides and platform modes', () => {
      const seoGuidePaths = [
        'docs/google-calendar-birthday-reminders/index.html',
        'docs/how-to-never-forget-birthdays/index.html',
        'docs/send-flowers-from-google-calendar/index.html',
        'docs/yearly-vs-calendar-reminders-and-florists/index.html',
      ];

      let totalBouquetLinks = 0;

      for (const relPath of seoGuidePaths) {
        const html = fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
        expect(html).not.toContain('(<span data-install-label>');

        const slotMatches = [
          ...html.matchAll(
            /<div\s+data-install-slot="(bouquet_card_[^"]+)">\s*<a\b([^>]*)>([\s\S]*?)<\/a>\s*<\/div>/gi
          ),
        ];
        expect(slotMatches).toHaveLength(4);

        for (const match of slotMatches) {
          totalBouquetLinks += 1;
          const slotName = match[1];
          const innerHtml = match[3];
          expect(innerHtml).toContain('Install Yearly to Send');
          expect(innerHtml).toMatch(/<span\s+class="sr-only"\s+data-install-label>/i);

          const slotEl = new MockElement('div', { 'data-install-slot': slotName });
          const anchor = slotEl.append(
            new MockElement('a', {
              href: CHROME_STORE_URL,
              'data-install-role': 'primary',
              'data-cta-location': slotName,
              'data-cta-target': 'chrome_web_store',
            })
          );
          const srLabel = anchor.append(
            new MockElement(
              'span',
              { 'data-install-label': '' },
              ['sr-only'],
              'via Chrome Web Store'
            )
          );

          const { YearlyInstallCta } = runInstallCtaSandbox({ slots: [slotEl] });

          const expectedByPlatform: Record<string, { suffix: string; href: string }> = {
            desktop_chrome: { suffix: 'via Chrome Web Store', href: CHROME_STORE_URL },
            desktop_edge: { suffix: 'on Edge via Chrome Web Store', href: CHROME_STORE_URL },
            desktop_non_chromium: {
              suffix: 'via Google Workspace Add-on',
              href: WORKSPACE_URL,
            },
            mobile: { suffix: 'via Google Workspace Add-on', href: WORKSPACE_URL },
          };

          for (const [platform, expected] of Object.entries(expectedByPlatform)) {
            YearlyInstallCta.applyAdaptiveCtas(platform);
            expect(anchor.getAttribute('href')).toBe(expected.href);
            expect(srLabel.textContent).toBe(expected.suffix);

            const fullAccessibleName = `Install Yearly to Send ${srLabel.textContent}`;
            const installCount = (fullAccessibleName.match(/\bInstall\b/gi) || []).length;
            expect(installCount).toBe(1);
            expect(fullAccessibleName).not.toMatch(/\([^)]*\(/);
            expect(fullAccessibleName).not.toContain('(');
            expect(fullAccessibleName).not.toContain(')');
          }
        }
      }

      expect(totalBouquetLinks).toBe(16);

      // Quiz header secondary CTA uses compact label on desktop_non_chromium
      const quizHeaderSlot = createInstallSlot('quiz_header');
      runInstallCtaSandbox({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        slots: [quizHeaderSlot.slot],
      });
      expect(quizHeaderSlot.primary.getAttribute('href')).toBe(WORKSPACE_URL);
      expect(quizHeaderSlot.secondary?.getAttribute('href')).toBe(CHROME_STORE_URL);
      expect(quizHeaderSlot.secondaryLabel?.textContent).toBe('Chrome Extension');
    });

    it('scopes decorateLinks to changed CTA anchors, skips decorateLinks when no href changes, and runs 1 full-document scan on attributed docs/index.html load', () => {
      // 1) Skipping decorateLinks when no CTA href changes (e.g. mobile with GWM flag disabled)
      const mobileSlot = createInstallSlot('hero', { withSecondary: true });
      const decorateCalls: unknown[][] = [];
      const installCode = fs.readFileSync(INSTALL_CTA_PATH, 'utf8');
      const analyticsCode = fs.readFileSync(ANALYTICS_PATH, 'utf8');

      const docUnchanged = {
        readyState: 'interactive',
        documentElement: new MockElement('html'),
        querySelectorAll: (sel: string) => {
          if (sel === '[data-install-slot]') return [mobileSlot.slot];
          return [];
        },
        addEventListener: () => {},
      };
      const winUnchanged: Record<string, unknown> = {
        YEARLY_GWM_MARKETPLACE_APPROVED: false,
        navigator: {
          userAgent:
            'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
        },
        YearlyAnalytics: {
          setContext: () => {},
          decorateLinks: (...args: unknown[]) => {
            decorateCalls.push(args);
          },
        },
      };
      winUnchanged.window = winUnchanged;
      winUnchanged.document = docUnchanged;
      vm.runInContext(
        installCode,
        vm.createContext({
          window: winUnchanged,
          document: docUnchanged,
          navigator: winUnchanged.navigator,
          console,
        })
      );
      expect(decorateCalls).toHaveLength(0);

      // 2) Scoped decoration when platform switch rewrites CTA href
      winUnchanged.YEARLY_GWM_MARKETPLACE_APPROVED = true;
      (
        winUnchanged.YearlyInstallCta as { applyAdaptiveCtas: (p?: string) => void }
      ).applyAdaptiveCtas('mobile');
      expect(decorateCalls).toHaveLength(1);
      expect(Array.isArray(decorateCalls[0][0])).toBe(true);
      expect(decorateCalls[0][0]).toEqual([mobileSlot.primary]);

      // 3) Full attributed docs/index.html load: analytics.js + install-cta.js -> 1 full-document a[href] scan
      const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
      const anchors: MockElement[] = [];
      const slots: MockElement[] = [];
      const singles: MockElement[] = [];
      const anchorRegex = /<a\b([^>]*)>/gi;
      let match: RegExpExecArray | null;
      while ((match = anchorRegex.exec(indexHtml)) !== null) {
        const attrs: Record<string, string> = {};
        const attrRe = /([a-zA-Z0-9_-]+)(?:="([^"]*)")?/g;
        let attrMatch: RegExpExecArray | null;
        while ((attrMatch = attrRe.exec(match[1])) !== null) {
          attrs[attrMatch[1]] = attrMatch[2] !== undefined ? attrMatch[2] : '';
        }
        if (Object.prototype.hasOwnProperty.call(attrs, 'href')) {
          const el = new MockElement('a', attrs);
          anchors.push(el);
          const role = el.getAttribute('data-install-role');
          if (role === 'primary' || role === 'secondary') {
            const slot = new MockElement('div', {
              'data-install-slot': el.getAttribute('data-cta-location') || 'slot',
            });
            slot.append(el);
            slots.push(slot);
          } else if (role === 'single') {
            singles.push(el);
          }
        }
      }

      let fullDocScans = 0;
      let urlParses = 0;
      const sessionMap = new Map<string, string>();
      const winListeners: Record<string, Array<() => void>> = {};
      const CountingURL = function (input: string, base?: string) {
        urlParses += 1;
        return new URL(input, base);
      };

      const docLanding: Record<string, unknown> = {
        readyState: 'interactive',
        documentElement: new MockElement('html'),
        body: new MockElement('body'),
        head: { appendChild: () => {} },
        getElementsByTagName: () => [{ appendChild: () => {} }],
        getElementById: () => null,
        createElement: (tag: string) => new MockElement(tag),
        createTextNode: (text: string) => ({ textContent: text }),
        querySelector: () => null,
        querySelectorAll: (sel: string) => {
          if (sel === 'a[href]') {
            fullDocScans += 1;
            return anchors;
          }
          if (sel === '[data-install-slot]') return slots;
          if (sel === '[data-install-role="single"]') return singles;
          return [];
        },
        addEventListener: () => {},
      };

      const winLanding: Record<string, unknown> = {
        YEARLY_GWM_APPROVED: true,
        location: new URL(
          'https://yearly.click/?utm_source=google&utm_medium=cpc&utm_campaign=landing_test&gclid=gclid_idx'
        ),
        navigator: {
          userAgent:
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
        },
        sessionStorage: {
          getItem: (k: string) => (sessionMap.has(k) ? sessionMap.get(k)! : null),
          setItem: (k: string, v: string) => sessionMap.set(k, String(v)),
          removeItem: (k: string) => sessionMap.delete(k),
        },
        localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
        addEventListener: (type: string, cb: () => void) => {
          if (!winListeners[type]) winListeners[type] = [];
          winListeners[type].push(cb);
        },
        Intl,
        URL: CountingURL,
        URLSearchParams,
        WeakMap,
      };
      winLanding.window = winLanding;
      winLanding.document = docLanding;

      const ctx = vm.createContext({
        window: winLanding,
        document: docLanding,
        navigator: winLanding.navigator,
        URL: CountingURL,
        URLSearchParams,
        Intl,
        WeakMap,
        console,
      });

      vm.runInContext(analyticsCode, ctx);
      vm.runInContext(installCode, ctx);
      for (const cb of winListeners.load || []) cb();

      expect(fullDocScans).toBe(1);
      // 55 initial valid anchors + only rewritten CTA anchors (down from 4 full passes / 220 parses)
      expect(urlParses).toBeLessThan(80);
      const primaryStoreAnchors = anchors.filter(
        (a) => a.getAttribute('data-install-role') === 'primary'
      );
      expect(primaryStoreAnchors.length).toBeGreaterThan(0);
      for (const a of primaryStoreAnchors) {
        const parsed = new URL(a.getAttribute('href') || '');
        expect(parsed.searchParams.get('utm_source')).toBe('google');
        expect(parsed.searchParams.get('utm_campaign')).toBe('landing_test');
        expect(parsed.searchParams.has('gclid')).toBe(false);
      }
    });
  });
});
