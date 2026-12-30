import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT_DIR = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');
const ANALYTICS_PATH = path.join(DOCS_DIR, 'assets', 'analytics.js');
const INDEX_HTML_PATH = path.join(DOCS_DIR, 'index.html');
const QUIZ_HTML_PATH = path.join(DOCS_DIR, 'quiz', 'index.html');

const ALL_PUBLIC_HTML_PAGES = [
  'index.html',
  'quiz/index.html',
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

function runAnalyticsSandbox(options: {
  url: string;
  initialSessionStorage?: Record<string, string>;
  initialLocalStorage?: Record<string, string>;
  anchors?: MockAnchor[];
  existingGtagScript?: boolean;
}) {
  const sessionMap = new Map<string, string>(Object.entries(options.initialSessionStorage || {}));
  const localMap = new Map<string, string>(Object.entries(options.initialLocalStorage || {}));
  const listeners: Record<string, Array<(ev: unknown) => void>> = {};
  const anchors = options.anchors || [];
  const urlObj = new URL(options.url);
  const appendedScripts: Array<{ async: boolean; src: string }> = [];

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

  const documentMock = {
    readyState: 'complete',
    cookie: '',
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
    createElement: () => ({ async: false, src: '' }),
    querySelector: (selector: string) =>
      options.existingGtagScript && selector.includes('googletagmanager.com/gtag/js')
        ? { src: 'https://www.googletagmanager.com/gtag/js?id=G-2KK154DBE3' }
        : null,
    querySelectorAll: (selector: string) => (selector === 'a[href]' ? anchors : []),
    addEventListener: (type: string, cb: (ev: unknown) => void) => {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(cb);
    },
  };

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
    addEventListener: (type: string, cb: (ev: unknown) => void) => {
      if (!listeners[`window:${type}`]) listeners[`window:${type}`] = [];
      listeners[`window:${type}`].push(cb);
    },
  };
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
  };

  return {
    windowMock,
    documentMock,
    sessionMap,
    localMap,
    appendedScripts,
    dataLayer,
    YearlyAnalytics,
    dispatchClick: (anchor: MockAnchor) => {
      (listeners.click || []).forEach((cb) => cb({ target: anchor }));
    },
  };
}

describe('Website Consent Mode v2, UTM attribution & mobile handoff', () => {
  it('initializes region-scoped EEA/GB/CH denied defaults followed by global analytics_storage granted default before js/config', () => {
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
    expect(entries[1]).toEqual([
      'consent',
      'default',
      {
        ad_storage: 'denied',
        ad_user_data: 'denied',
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
        ad_personalization: 'granted',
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
    expect(reloadedEntries[3]).toEqual([
      'consent',
      'update',
      {
        ad_storage: 'granted',
        ad_user_data: 'granted',
        ad_personalization: 'granted',
        analytics_storage: 'granted',
      },
    ]);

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

    // Simulate reload with persisted denied opt-out choice overriding global analytics_storage: 'granted'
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
    expect(jsIdx).toBeGreaterThan(3);
  });

  it('includes static gtag.js markup for G-2KK154DBE3 after analytics.js in <head> across all 9 docs/ HTML pages', () => {
    const staticGtagTag =
      '<script async src="https://www.googletagmanager.com/gtag/js?id=G-2KK154DBE3"></script>';
    for (const relPath of ALL_PUBLIC_HTML_PAGES) {
      const html = fs.readFileSync(path.join(DOCS_DIR, relPath), 'utf8');
      const headMatch = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
      expect(headMatch).not.toBeNull();
      const headHtml = headMatch![1];
      const analyticsIdx = headHtml.search(
        /<script\s+src="(?:\.\.\/)?assets\/analytics\.js"><\/script>/
      );
      const gtagIdx = headHtml.indexOf(staticGtagTag);
      expect(analyticsIdx).toBeGreaterThan(-1);
      expect(gtagIdx).toBeGreaterThan(analyticsIdx);
    }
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

  it('includes sm:hidden mobile quiz handoff card, hidden sm:block desktop quiz band, shared GWM flag script, analytics.js, and funnel hooks in docs/index.html and docs/quiz/index.html', () => {
    const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
    const quizHtml = fs.readFileSync(QUIZ_HTML_PATH, 'utf8');

    expect(indexHtml).toContain('id="mobile-quiz-handoff"');
    expect(indexHtml).toContain('class="sm:hidden');
    expect(indexHtml).toContain('id="desktop-quiz-band"');
    expect(indexHtml).toContain('class="hidden sm:block');
    expect(indexHtml).toContain('id="hero-mobile-quiz-cta" href="quiz/"');
    expect(indexHtml).toContain('<script src="assets/gwm-release-flag.js"></script>');
    expect(indexHtml).not.toContain('YEARLY_GWM_MARKETPLACE_APPROVED = false');
    expect(indexHtml).toContain('<script src="assets/analytics.js"></script>');
    expect(indexHtml).toContain("window.YearlyAnalytics.trackEvent('mobile_quiz_handoff_click'");
    expect(quizHtml).toContain('<script src="../assets/analytics.js"></script>');
    expect(quizHtml).toContain("trackQuizEvent('quiz_start'");
    expect(quizHtml).toContain("trackQuizEvent('quiz_complete'");
    expect(quizHtml).toContain("trackQuizEvent('quiz_share'");
    expect(quizHtml).toContain("trackQuizEvent('quiz_desktop_handoff_click'");
    expect(quizHtml).toContain('trackQuizEvent(`quiz_handoff_${action}`');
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
});
