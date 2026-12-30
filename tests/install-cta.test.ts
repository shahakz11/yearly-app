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
  options: { withSecondary?: boolean; withNote?: boolean } = {}
) {
  const slot = new MockElement('div', { 'data-install-slot': slotName });

  const primary = slot.append(
    new MockElement(
      'a',
      {
        href: CHROME_STORE_URL,
        'data-install-role': 'primary',
        'data-cta-location': slotName === 'quiz_results' ? 'result_primary' : slotName,
      },
      ['inline-flex', 'bg-rose-600']
    )
  );
  const primaryChromeIcon = primary.append(
    new MockElement('svg', { 'data-install-icon': 'chrome' }, ['w-5', 'h-5'])
  );
  const primaryWorkspaceIcon = primary.append(
    new MockElement('svg', { 'data-install-icon': 'workspace' }, ['hidden', 'w-5', 'h-5'])
  );
  const primaryLabel = primary.append(
    new MockElement('span', { 'data-install-label': '' }, [], 'Add to Chrome')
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
  slots?: MockElement[];
  loadAnalytics?: boolean;
}) {
  const urlObj = new URL(options.url || 'https://yearly.click/');
  const listeners: Record<string, Array<(ev: unknown) => void>> = {};
  const docEl = new MockElement('html');
  const slots = options.slots || [];
  const allAnchors: MockElement[] = [];
  for (const s of slots) {
    allAnchors.push(...s.querySelectorAll('a[href]'));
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
      expect(hero.primaryChromeIcon.classList.contains('hidden')).toBe(true);
      expect(hero.primaryWorkspaceIcon.classList.contains('hidden')).toBe(false);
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

    it('keeps Add to Chrome primary and Google Workspace Add-on secondary on desktop Chrome', () => {
      const hero = createInstallSlot('hero');
      runInstallCtaSandbox({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        slots: [hero.slot],
      });

      expect(hero.primary.getAttribute('href')).toBe(CHROME_STORE_URL);
      expect(hero.primaryLabel.textContent).toBe('Add to Chrome');
      expect(hero.primaryChromeIcon.classList.contains('hidden')).toBe(false);
      expect(hero.primaryWorkspaceIcon.classList.contains('hidden')).toBe(true);
      expect(hero.secondary?.getAttribute('href')).toBe(WORKSPACE_URL);
      expect(hero.secondary?.classList.contains('hidden')).toBe(false);
      expect(hero.note?.classList.contains('hidden')).toBe(true);
    });

    it('updates primary label to Add to Edge (Chrome Store) with Edge note on desktop Edge', () => {
      const hero = createInstallSlot('hero');
      runInstallCtaSandbox({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
        slots: [hero.slot],
      });

      expect(hero.primary.getAttribute('href')).toBe(CHROME_STORE_URL);
      expect(hero.primaryLabel.textContent).toBe('Add to Edge (Chrome Store)');
      expect(hero.note?.classList.contains('hidden')).toBe(false);
      expect(hero.note?.textContent).toContain('Microsoft Edge');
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
        detected_platform: 'mobile',
        quiz_tier: 'improviser',
        utm_source: 'whatsapp',
        utm_medium: 'social',
      });

      const workspaceClicks = events.filter((e) => e[1] === 'workspace_addon_click');
      expect(workspaceClicks).toHaveLength(1);
      expect(workspaceClicks[0][2]).toMatchObject({
        event_label: 'workspace_addon_result_primary_mobile',
        detected_platform: 'mobile',
      });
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

      expect(indexHtml).toContain('<script src="assets/install-cta.js"></script>');
      expect(indexHtml).toContain('data-install-slot="header"');
      expect(indexHtml).toContain('data-install-slot="mobile_menu"');
      expect(indexHtml).toContain('data-install-slot="hero"');
      expect(indexHtml).toContain('data-install-slot="bottom_install"');
      // Keep #integrations comparison cards intact
      expect(indexHtml).toContain('id="integrations"');
      expect(indexHtml).toContain('Yearly Chrome Extension');
      expect(indexHtml).toContain('Yearly Google Workspace™ Add-on');

      expect(quizHtml).toContain('<script src="../assets/install-cta.js"></script>');
      expect(quizHtml).toContain('data-install-slot="quiz_header"');
      expect(quizHtml).toContain('data-install-slot="quiz_results"');
      // Raw HTML progressive enhancement links
      expect(quizHtml).toContain(`href="${CHROME_STORE_URL}"`);
      expect(quizHtml).toContain(`href="${WORKSPACE_URL}"`);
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
          'bouquet_card_peace_lily',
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

        // Requirement 1: load ../assets/install-cta.js after ../assets/gwm-release-flag.js
        const gwmIdx = html.indexOf('<script src="../assets/gwm-release-flag.js"></script>');
        const installCtaIdx = html.indexOf('<script src="../assets/install-cta.js"></script>');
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

    it('upgrades docs/send-flowers-from-google-calendar/index.html with hero preview card, Peace Lily Plant card with per-card install CTAs, and #install bottom band', () => {
      const sfHtml = fs.readFileSync(
        path.join(ROOT_DIR, 'docs', 'send-flowers-from-google-calendar', 'index.html'),
        'utf8'
      );

      expect(sfHtml).toContain('id="hero-calendar-preview"');
      expect(sfHtml).toContain("Mom's Birthday (7d Reminder)");
      expect(sfHtml).toContain('Peace Lily Plant');
      expect(sfHtml).toContain('https://cdn.floristone.com/large/F1-CPP_d1.jpg');
      expect(sfHtml).toContain('Install Yearly to Send');
      expect(sfHtml).toContain('FTC 16 CFR Part 255');
      expect(sfHtml).toMatch(/<section\b[^>]*\bid="install"/i);
    });
  });
});
