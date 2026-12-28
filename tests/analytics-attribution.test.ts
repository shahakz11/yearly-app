import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT_DIR = path.resolve(__dirname, '..');
const ANALYTICS_PATH = path.join(ROOT_DIR, 'docs', 'assets', 'analytics.js');
const INDEX_HTML_PATH = path.join(ROOT_DIR, 'docs', 'index.html');
const QUIZ_HTML_PATH = path.join(ROOT_DIR, 'docs', 'quiz', 'index.html');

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
  anchors?: MockAnchor[];
}) {
  const storageMap = new Map<string, string>(Object.entries(options.initialSessionStorage || {}));
  const listeners: Record<string, Array<(ev: unknown) => void>> = {};
  const anchors = options.anchors || [];
  const urlObj = new URL(options.url);

  const sessionStorage = {
    getItem: (k: string) => (storageMap.has(k) ? storageMap.get(k)! : null),
    setItem: (k: string, v: string) => {
      storageMap.set(k, String(v));
    },
    removeItem: (k: string) => {
      storageMap.delete(k);
    },
    clear: () => storageMap.clear(),
  };

  let cookieValue = '';
  const documentMock = {
    readyState: 'complete',
    cookie: cookieValue,
    head: { appendChild: () => undefined },
    getElementsByTagName: () => [{ appendChild: () => undefined }],
    createElement: () => ({ async: false, src: '' }),
    querySelector: () => null,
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
      pathname: urlObj.pathname,
      search: urlObj.search,
      hash: urlObj.hash,
    },
    sessionStorage,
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
    trackEvent: (name: string, params?: Record<string, unknown>) => void;
    getAttributionParams: () => Record<string, string>;
    decorateLinks: () => void;
    setContext: (ctx: Record<string, unknown>) => void;
  };

  return {
    windowMock,
    documentMock,
    storageMap,
    dataLayer,
    YearlyAnalytics,
    dispatchClick: (anchor: MockAnchor) => {
      (listeners.click || []).forEach((cb) => cb({ target: anchor }));
    },
  };
}

describe('Website UTM attribution & mobile handoff', () => {
  it('captures UTM parameters into sessionStorage without setting cookies', () => {
    const { storageMap, documentMock, YearlyAnalytics } = runAnalyticsSandbox({
      url: 'https://yearly.click/quiz/?utm_source=instagram&utm_medium=social&utm_campaign=bio_link&utm_content=hero_v1',
    });

    const stored = JSON.parse(storageMap.get('yearly_attribution_params') || '{}');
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
      '/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=tuesday_trap',
    );
    expect(toHomeLink.getAttribute('href')).toBe(
      '/?utm_source=instagram&utm_medium=reel&utm_campaign=tuesday_trap',
    );
  });

  it('attaches parsed UTM parameters to trackEvent and store CTA gtag calls', () => {
    const cwsAnchor = createMockAnchor(
      'https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn',
      { 'data-cta-location': 'hero' },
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

  it('includes sm:hidden mobile quiz handoff card in docs/index.html while preserving GWM gating', () => {
    const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
    const quizHtml = fs.readFileSync(QUIZ_HTML_PATH, 'utf8');

    expect(indexHtml).toContain('id="mobile-quiz-handoff"');
    expect(indexHtml).toContain('class="sm:hidden');
    expect(indexHtml).toContain('id="hero-mobile-quiz-cta" href="quiz/"');
    expect(indexHtml).toContain('window.YEARLY_GWM_MARKETPLACE_APPROVED = false');
    expect(indexHtml).toContain('<script src="assets/analytics.js"></script>');
    expect(quizHtml).toContain('<script src="../assets/analytics.js"></script>');
    expect(quizHtml).toContain("trackQuizEvent('quiz_start'");
  });
});
