import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT_DIR = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');
const DEVICE_CTA_PATH = path.join(DOCS_DIR, 'assets', 'device-cta.js');
const ANALYTICS_PATH = path.join(DOCS_DIR, 'assets', 'analytics.js');

const CHROME_STORE_URL =
  'https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn';
const WORKSPACE_ADDON_URL = 'https://workspace.google.com/marketplace/app/yearly/729862306327';

const ALL_NINE_PAGES = [
  { relPath: 'index.html', assetPrefix: 'assets/' },
  { relPath: 'quiz/index.html', assetPrefix: '../assets/' },
  { relPath: 'google-calendar-birthday-reminders/index.html', assetPrefix: '../assets/' },
  { relPath: 'how-to-never-forget-birthdays/index.html', assetPrefix: '../assets/' },
  { relPath: 'send-flowers-from-google-calendar/index.html', assetPrefix: '../assets/' },
  { relPath: 'yearly-vs-calendar-reminders-and-florists/index.html', assetPrefix: '../assets/' },
  { relPath: 'support.html', assetPrefix: 'assets/' },
  { relPath: 'privacy.html', assetPrefix: 'assets/' },
  { relPath: 'terms.html', assetPrefix: 'assets/' },
];

class MockElement {
  tagName: string;
  attrs: Record<string, string>;
  children: MockElement[] = [];
  parent: MockElement | null = null;
  textContent = '';
  style: Record<string, string> = {};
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

  addEventListener(): void {
    // no-op for unit tests
  }

  appendChild(child: MockElement | { textContent: string }): MockElement | { textContent: string } {
    if (child instanceof MockElement) {
      child.parent = this;
      this.children.push(child);
    }
    return child;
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

  matchesSingle(selector: string): boolean {
    const trimmed = selector.trim();
    if (trimmed === 'a[href]') {
      return this.tagName === 'A' && this.getAttribute('href') !== null;
    }
    const attrEq = trimmed.match(/^\[([^=\]]+)="([^"]*)"\]$/);
    if (attrEq) {
      return this.getAttribute(attrEq[1]) === attrEq[2];
    }
    const attrExists = trimmed.match(/^\[([^=\]]+)\]$/);
    if (attrExists) {
      return this.getAttribute(attrExists[1]) !== null;
    }
    return false;
  }

  matches(selector: string): boolean {
    return selector.split(',').some((part) => this.matchesSingle(part));
  }

  querySelectorAll(selector: string): MockElement[] {
    const found: MockElement[] = [];
    const walk = (node: MockElement) => {
      for (const child of node.children) {
        if (child.matches(selector)) found.push(child);
        walk(child);
      }
    };
    walk(this);
    return found;
  }

  querySelector(selector: string): MockElement | null {
    const matches = this.querySelectorAll(selector);
    return matches.length > 0 ? matches[0] : null;
  }
}

function buildCtaGroup(options: {
  slotName: string;
  primaryHref?: string;
  primaryLabel?: string;
  secondaryLabel?: string;
  includeIcons?: boolean;
  includeSecondary?: boolean;
  includeNote?: boolean;
}) {
  const group = new MockElement('div', {
    'data-install-cta': 'group',
    'data-cta-slot': options.slotName,
  });

  const primary = new MockElement(
    'a',
    {
      href: options.primaryHref ?? CHROME_STORE_URL,
      'data-install-cta': 'primary',
      'data-cta-location': options.slotName,
    },
    ['inline-flex', 'bg-rose-600', 'text-white']
  );

  let chromeIcon: MockElement | null = null;
  let workspaceIcon: MockElement | null = null;
  if (options.includeIcons !== false) {
    chromeIcon = new MockElement('svg', { 'data-install-icon': 'chrome' }, ['w-5', 'h-5']);
    workspaceIcon = new MockElement('svg', { 'data-install-icon': 'workspace' }, [
      'hidden',
      'w-5',
      'h-5',
    ]);
    primary.append(chromeIcon);
    primary.append(workspaceIcon);
  }

  const primaryLabel = new MockElement(
    'span',
    { 'data-install-label': '' },
    [],
    options.primaryLabel ?? 'Add to Chrome'
  );
  primary.append(primaryLabel);
  group.append(primary);

  let secondary: MockElement | null = null;
  let secondaryLabel: MockElement | null = null;
  if (options.includeSecondary !== false) {
    secondary = new MockElement(
      'a',
      {
        'data-gwm-cta': options.slotName,
        'data-gwm-show-class': 'inline-flex',
        'data-install-cta': 'secondary',
        'data-cta-secondary-class': 'inline-flex text-sm text-slate-600 underline',
      },
      ['hidden', 'bg-white', 'border-2', 'text-slate-800']
    );
    secondaryLabel = new MockElement(
      'span',
      { 'data-install-label': '' },
      [],
      options.secondaryLabel ?? 'Google Workspace™ Add-on'
    );
    secondary.append(secondaryLabel);
    group.append(secondary);
  }

  let note: MockElement | null = null;
  if (options.includeNote) {
    note = new MockElement('p', { 'data-install-cta': 'note' }, ['hidden', 'text-xs']);
    group.append(note);
  }

  return {
    group,
    primary,
    primaryLabel,
    chromeIcon,
    workspaceIcon,
    secondary,
    secondaryLabel,
    note,
  };
}

interface SandboxOptions {
  userAgent?: string;
  userAgentData?: { mobile?: boolean; brands?: Array<{ brand: string; version?: string }> } | null;
  maxTouchPoints?: number;
  innerWidth?: number;
  gwmApproved?: boolean;
  groups?: MockElement[];
  singles?: MockElement[];
  chromeOnly?: MockElement[];
  search?: string;
  loadAnalytics?: boolean;
}

function createDeviceCtaSandbox(opts: SandboxOptions = {}) {
  const docRoot = new MockElement('html');
  const groups = opts.groups || [];
  const singles = opts.singles || [];
  const chromeOnly = opts.chromeOnly || [];

  const allRoots = [...groups, ...singles, ...chromeOnly];
  const allAnchors = (): MockElement[] => {
    const found: MockElement[] = [];
    const walk = (el: MockElement) => {
      if (el.tagName === 'A' && el.getAttribute('href') !== null) found.push(el);
      el.children.forEach(walk);
    };
    allRoots.forEach(walk);
    return found;
  };

  const windowListeners: Record<string, Array<() => void>> = {};
  const setContextCalls: Array<Record<string, unknown>> = [];
  let decorateLinksCalls = 0;

  const documentMock: Record<string, unknown> = {
    readyState: 'complete',
    documentElement: docRoot,
    head: { appendChild: () => undefined },
    body: { appendChild: () => undefined },
    createElement: (tag: string) => new MockElement(tag),
    createTextNode: (text: string) => ({ textContent: text }),
    getElementById: () => null,
    getElementsByTagName: () => [],
    addEventListener: () => undefined,
    querySelector: () => null,
    querySelectorAll: (selector: string) => {
      if (selector === '[data-install-cta="group"]') return groups;
      if (selector === '[data-install-cta="single"]') return singles;
      if (selector === '[data-install-cta="chrome-only"]') return chromeOnly;
      if (selector === 'a[href]') return allAnchors();
      return [];
    },
  };

  const storageMap = new Map<string, string>();
  const storageMock = {
    getItem: (k: string) => (storageMap.has(k) ? storageMap.get(k)! : null),
    setItem: (k: string, v: string) => storageMap.set(k, String(v)),
    removeItem: (k: string) => storageMap.delete(k),
  };

  const windowMock: Record<string, unknown> = {
    location: {
      href: `https://yearly.click/${opts.search || ''}`,
      origin: 'https://yearly.click',
      pathname: '/',
      search: opts.search || '',
      protocol: 'https:',
    },
    navigator: {
      userAgent:
        opts.userAgent ??
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      userAgentData: opts.userAgentData ?? null,
      maxTouchPoints: opts.maxTouchPoints ?? 0,
    },
    innerWidth: opts.innerWidth ?? 1280,
    YEARLY_GWM_MARKETPLACE_APPROVED: opts.gwmApproved !== undefined ? opts.gwmApproved : true,
    localStorage: storageMock,
    sessionStorage: storageMock,
    document: documentMock,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    addEventListener: (eventName: string, fn: () => void) => {
      if (!windowListeners[eventName]) windowListeners[eventName] = [];
      windowListeners[eventName].push(fn);
    },
  };

  if (!opts.loadAnalytics) {
    windowMock.YearlyAnalytics = {
      setContext: (ctx: Record<string, unknown>) => {
        setContextCalls.push({ ...ctx });
      },
      decorateLinks: () => {
        decorateLinksCalls += 1;
      },
    };
  }

  windowMock.window = windowMock;
  const ctx = vm.createContext(windowMock);

  if (opts.loadAnalytics) {
    const analyticsCode = fs.readFileSync(ANALYTICS_PATH, 'utf8');
    vm.runInContext(analyticsCode, ctx, { filename: 'analytics.js' });
  }

  const deviceCtaCode = fs.readFileSync(DEVICE_CTA_PATH, 'utf8');
  vm.runInContext(deviceCtaCode, ctx, { filename: 'device-cta.js' });

  return {
    window: windowMock as Record<string, unknown> & {
      YearlyDeviceCta: {
        _initialized: boolean;
        urls: { chromeWebStore: string; workspaceMarketplace: string };
        detectDeviceContext: (options?: Record<string, unknown>) => {
          isMobile: boolean;
          isDesktopChrome: boolean;
          isDesktopNonChrome: boolean;
          isDesktopChromium: boolean;
          browserType: string;
          deviceClass: string;
        };
        applyDeviceAwareCtas: (options?: string | Record<string, unknown>) => {
          isMobile: boolean;
          isDesktopChrome: boolean;
          isDesktopNonChrome: boolean;
          browserType: string;
        };
      };
    },
    docRoot,
    setContextCalls,
    getDecorateLinksCalls: () => decorateLinksCalls,
    triggerResize: () => {
      (windowListeners.resize || []).forEach((fn) => fn());
    },
  };
}

describe('Shared device-aware CTA module (docs/assets/device-cta.js)', () => {
  describe('detectDeviceContext()', () => {
    it('classifies desktop Chrome via user agent and userAgentData', () => {
      const { window } = createDeviceCtaSandbox();
      const macChrome = window.YearlyDeviceCta.detectDeviceContext({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        viewportWidth: 1280,
      });
      expect(macChrome.browserType).toBe('desktop_chrome');
      expect(macChrome.isDesktopChrome).toBe(true);
      expect(macChrome.isMobile).toBe(false);
      expect(macChrome.isDesktopNonChrome).toBe(false);

      const brandChrome = window.YearlyDeviceCta.detectDeviceContext({
        userAgent: 'Mozilla/5.0 Chrome/131.0.0.0',
        userAgentData: { mobile: false, brands: [{ brand: 'Google Chrome', version: '131' }] },
        viewportWidth: 1440,
      });
      expect(brandChrome.browserType).toBe('desktop_chrome');
    });

    it('classifies desktop Safari, Firefox, and Edge as desktop_non_chrome', () => {
      const { window } = createDeviceCtaSandbox();

      const safari = window.YearlyDeviceCta.detectDeviceContext({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        viewportWidth: 1280,
      });
      expect(safari.browserType).toBe('desktop_non_chrome');
      expect(safari.isDesktopNonChrome).toBe(true);
      expect(safari.isDesktopChrome).toBe(false);

      const firefox = window.YearlyDeviceCta.detectDeviceContext({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0',
        viewportWidth: 1280,
      });
      expect(firefox.browserType).toBe('desktop_non_chrome');

      const edge = window.YearlyDeviceCta.detectDeviceContext({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
        viewportWidth: 1280,
      });
      expect(edge.browserType).toBe('desktop_non_chrome');
    });

    it('classifies mobile UA, iPad desktop mode, userAgentData.mobile, and narrow viewports as mobile', () => {
      const { window } = createDeviceCtaSandbox();

      const iphone = window.YearlyDeviceCta.detectDeviceContext({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
        viewportWidth: 390,
      });
      expect(iphone.browserType).toBe('mobile');
      expect(iphone.isMobile).toBe(true);

      const android = window.YearlyDeviceCta.detectDeviceContext({
        userAgent:
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
        viewportWidth: 412,
      });
      expect(android.browserType).toBe('mobile');

      const ipadDesktop = window.YearlyDeviceCta.detectDeviceContext({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
        maxTouchPoints: 5,
        viewportWidth: 1024,
      });
      expect(ipadDesktop.browserType).toBe('mobile');

      const narrowViewport = window.YearlyDeviceCta.detectDeviceContext({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        viewportWidth: 390,
      });
      expect(narrowViewport.browserType).toBe('mobile');
    });
  });

  describe('applyDeviceAwareCtas()', () => {
    it('keeps Chrome Web Store primary and Workspace Add-on secondary on desktop Chrome', () => {
      const hero = buildCtaGroup({ slotName: 'hero', includeNote: true });
      const { docRoot, setContextCalls, getDecorateLinksCalls } = createDeviceCtaSandbox({
        groups: [hero.group],
        innerWidth: 1280,
      });

      expect(docRoot.getAttribute('data-yearly-device')).toBe('desktop_chrome');
      expect(hero.primary.getAttribute('href')).toBe(CHROME_STORE_URL);
      expect(hero.primary.classList.contains('bg-rose-600')).toBe(true);
      expect(hero.primaryLabel.textContent).toBe('Add to Chrome');
      expect(hero.chromeIcon?.classList.contains('hidden')).toBe(false);
      expect(hero.workspaceIcon?.classList.contains('hidden')).toBe(true);

      expect(hero.secondary?.getAttribute('href')).toBe(WORKSPACE_ADDON_URL);
      expect(hero.secondary?.classList.contains('hidden')).toBe(false);
      expect(hero.secondaryLabel?.textContent).toBe('Google Workspace™ Add-on');
      expect(hero.note?.classList.contains('hidden')).toBe(true);

      expect(setContextCalls[0]).toEqual({
        device_type: 'desktop_chrome',
        detected_platform: 'desktop_chrome',
      });
      expect(getDecorateLinksCalls()).toBe(1);
    });

    it('promotes Google Workspace Add-on primary and Chrome Web Store secondary on desktop Safari/Firefox', () => {
      const hero = buildCtaGroup({ slotName: 'hero', includeNote: true });
      const { docRoot } = createDeviceCtaSandbox({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        groups: [hero.group],
        innerWidth: 1280,
      });

      expect(docRoot.getAttribute('data-yearly-device')).toBe('desktop_non_chrome');
      expect(hero.primary.getAttribute('href')).toBe(WORKSPACE_ADDON_URL);
      expect(hero.primary.getAttribute('data-cta-target')).toBe('workspace_marketplace');
      expect(hero.primaryLabel.textContent).toBe('Install Workspace Add-on');
      expect(hero.chromeIcon?.classList.contains('hidden')).toBe(true);
      expect(hero.workspaceIcon?.classList.contains('hidden')).toBe(false);

      expect(hero.secondary?.getAttribute('href')).toBe(CHROME_STORE_URL);
      expect(hero.secondary?.getAttribute('data-cta-target')).toBe('chrome_web_store');
      expect(hero.secondary?.classList.contains('hidden')).toBe(false);
      expect(hero.secondaryLabel?.textContent).toBe('Using Chrome? Add Chrome Extension');
      expect(hero.note?.classList.contains('hidden')).toBe(false);
    });

    it('promotes Google Workspace Add-on primary and hides secondary & chrome-only prompts on mobile', () => {
      const hero = buildCtaGroup({ slotName: 'hero', includeNote: true });
      const chromeOnlyCard = new MockElement('div', { 'data-install-cta': 'chrome-only' }, [
        'inline-flex',
      ]);
      const { docRoot } = createDeviceCtaSandbox({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
        groups: [hero.group],
        chromeOnly: [chromeOnlyCard],
        innerWidth: 390,
      });

      expect(docRoot.getAttribute('data-yearly-device')).toBe('mobile');
      expect(hero.primary.getAttribute('href')).toBe(WORKSPACE_ADDON_URL);
      expect(hero.primaryLabel.textContent).toBe('Install Workspace Add-on');
      expect(hero.chromeIcon?.classList.contains('hidden')).toBe(true);
      expect(hero.workspaceIcon?.classList.contains('hidden')).toBe(false);

      expect(hero.secondary?.classList.contains('hidden')).toBe(true);
      expect(chromeOnlyCard.classList.contains('hidden')).toBe(true);
      expect(hero.note?.classList.contains('hidden')).toBe(false);
    });

    it('upgrades /#install trust-page links to best store URL while respecting YEARLY_GWM_MARKETPLACE_APPROVED=false', () => {
      const trustHeader = buildCtaGroup({
        slotName: 'header',
        primaryHref: '/#install',
        primaryLabel: 'Add to Calendar',
        includeIcons: false,
      });

      // With flag enabled on desktop Safari
      createDeviceCtaSandbox({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        groups: [trustHeader.group],
        gwmApproved: true,
      });
      expect(trustHeader.primary.getAttribute('href')).toBe(WORKSPACE_ADDON_URL);
      expect(trustHeader.secondary?.getAttribute('href')).toBe(CHROME_STORE_URL);

      // With flag disabled on mobile — must NEVER promote Workspace Marketplace URL
      const flagOffHeader = buildCtaGroup({
        slotName: 'header',
        primaryHref: '/#install',
        primaryLabel: 'Add to Calendar',
        includeIcons: false,
      });
      createDeviceCtaSandbox({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
        groups: [flagOffHeader.group],
        gwmApproved: false,
        innerWidth: 390,
      });
      expect(flagOffHeader.primary.getAttribute('href')).toBe('/#install');
      expect(flagOffHeader.primary.getAttribute('href')).not.toContain('workspace.google.com');
      expect(flagOffHeader.secondary?.classList.contains('hidden')).toBe(true);
      expect(flagOffHeader.secondary?.getAttribute('href')).toBeNull();
    });

    it('is idempotent across repeated calls and preserves analytics UTM decoration on swapped links', () => {
      const hero = buildCtaGroup({ slotName: 'hero', includeNote: true });
      const { window } = createDeviceCtaSandbox({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        groups: [hero.group],
        search: '?utm_source=google&utm_medium=cpc&utm_campaign=device_cta_test',
        loadAnalytics: true,
      });

      const swappedUrl = new URL(hero.primary.getAttribute('href') || '');
      expect(swappedUrl.origin + swappedUrl.pathname).toBe(WORKSPACE_ADDON_URL);
      expect(swappedUrl.searchParams.get('utm_source')).toBe('google');
      expect(swappedUrl.searchParams.get('utm_campaign')).toBe('device_cta_test');

      // Cycle across classes and back to desktop_chrome
      window.YearlyDeviceCta.applyDeviceAwareCtas('mobile');
      expect(hero.secondary?.classList.contains('hidden')).toBe(true);

      window.YearlyDeviceCta.applyDeviceAwareCtas('desktop_chrome');
      const chromeUrl = new URL(hero.primary.getAttribute('href') || '');
      expect(chromeUrl.origin + chromeUrl.pathname).toBe(CHROME_STORE_URL);
      expect(chromeUrl.searchParams.get('utm_source')).toBe('google');
      expect(hero.primaryLabel.textContent).toBe('Add to Chrome');
      expect(hero.secondary?.classList.contains('hidden')).toBe(false);
    });
  });

  describe('All nine static docs pages integration', () => {
    test.each(ALL_NINE_PAGES)(
      'docs/$relPath loads device-cta.js after gwm-release-flag.js and wires data-install-cta attributes',
      ({ relPath, assetPrefix }) => {
        const html = fs.readFileSync(path.join(DOCS_DIR, relPath), 'utf8');
        const gwmScript = `<script src="${assetPrefix}gwm-release-flag.js"></script>`;
        const deviceScript = `<script src="${assetPrefix}device-cta.js"></script>`;

        const gwmIdx = html.indexOf(gwmScript);
        const deviceIdx = html.indexOf(deviceScript);

        expect(gwmIdx).toBeGreaterThan(-1);
        expect(deviceIdx).toBeGreaterThan(gwmIdx);
        expect(html).toContain('data-install-cta="group"');
        expect(html).toContain('data-install-cta="primary"');
        expect(html).toContain('data-install-cta="secondary"');
      }
    );

    it('keeps /#install static fallback on support, privacy, and terms pages', () => {
      for (const page of ['support.html', 'privacy.html', 'terms.html']) {
        const html = fs.readFileSync(path.join(DOCS_DIR, page), 'utf8');
        expect(html).toContain('href="/#install"');
        expect(html).toContain('<script src="assets/gwm-release-flag.js"></script>');
        expect(html).toContain('<script src="assets/device-cta.js"></script>');
      }
    });

    it('aligns #mobile-quiz-handoff in docs/index.html and delegates quiz device detection to window.YearlyDeviceCta', () => {
      const indexHtml = fs.readFileSync(path.join(DOCS_DIR, 'index.html'), 'utf8');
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

      const quizJs = fs.readFileSync(path.join(DOCS_DIR, 'assets', 'quiz.js'), 'utf8');
      expect(quizJs).toContain('window.YearlyDeviceCta.detectDeviceContext()');
      expect(quizJs).toContain('window.YearlyDeviceCta.applyDeviceAwareCtas()');
    });
  });
});
