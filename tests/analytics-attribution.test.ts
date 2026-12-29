import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT_DIR = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');
const ANALYTICS_PATH = path.join(DOCS_DIR, 'assets', 'analytics.js');
const INDEX_HTML_PATH = path.join(DOCS_DIR, 'index.html');
const QUIZ_HTML_PATH = path.join(DOCS_DIR, 'quiz', 'index.html');

const ALL_PUBLIC_HTML_PAGES = [
  { rel: 'index.html', expectedSrc: 'assets/analytics.js' },
  { rel: 'support.html', expectedSrc: 'assets/analytics.js' },
  { rel: 'privacy.html', expectedSrc: 'assets/analytics.js' },
  { rel: 'terms.html', expectedSrc: 'assets/analytics.js' },
  { rel: 'quiz/index.html', expectedSrc: '../assets/analytics.js' },
  { rel: 'google-calendar-birthday-reminders/index.html', expectedSrc: '../assets/analytics.js' },
  { rel: 'send-flowers-from-google-calendar/index.html', expectedSrc: '../assets/analytics.js' },
  { rel: 'how-to-never-forget-birthdays/index.html', expectedSrc: '../assets/analytics.js' },
  { rel: 'yearly-vs-calendar-reminders-and-florists/index.html', expectedSrc: '../assets/analytics.js' },
];

interface MockElement {
  tagName: string;
  id: string;
  textContent: string;
  async?: boolean;
  src?: string;
  attrs: Record<string, string>;
  children: MockElement[];
  parentNode: MockElement | null;
  listeners: Record<string, Array<(ev?: unknown) => void>>;
  getAttribute: (name: string) => string | null;
  setAttribute: (name: string, val: string) => void;
  appendChild: (child: MockElement) => MockElement;
  removeChild: (child: MockElement) => MockElement;
  addEventListener: (type: string, cb: (ev?: unknown) => void) => void;
  click: () => void;
  closest: (selector: string) => MockElement | null;
}

function createMockElement(tagName: string, initialAttrs: Record<string, string> = {}): MockElement {
  const attrs: Record<string, string> = { ...initialAttrs };
  const listeners: Record<string, Array<(ev?: unknown) => void>> = {};
  const el: MockElement = {
    tagName: tagName.toLowerCase(),
    id: initialAttrs.id || '',
    textContent: '',
    attrs,
    children: [],
    parentNode: null,
    listeners,
    getAttribute(name: string) {
      if (name === 'id' && el.id) return el.id;
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
    setAttribute(name: string, val: string) {
      attrs[name] = String(val);
      if (name === 'id') el.id = String(val);
    },
    appendChild(child: MockElement) {
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    removeChild(child: MockElement) {
      const idx = el.children.indexOf(child);
      if (idx !== -1) {
        el.children.splice(idx, 1);
      }
      child.parentNode = null;
      return child;
    },
    addEventListener(type: string, cb: (ev?: unknown) => void) {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(cb);
    },
    click() {
      (listeners.click || []).forEach((cb) => cb({ target: el }));
    },
    closest(selector: string) {
      if (selector === 'a[href]' && el.tagName === 'a' && attrs.href) return el;
      return null;
    },
  };
  return el;
}

function findElement(root: MockElement, predicate: (el: MockElement) => boolean): MockElement | null {
  if (predicate(root)) return root;
  for (const child of root.children) {
    const found = findElement(child, predicate);
    if (found) return found;
  }
  return null;
}

function runAnalyticsSandbox(options: {
  url: string;
  initialSessionStorage?: Record<string, string>;
  initialLocalStorage?: Record<string, string>;
  anchors?: MockElement[];
}) {
  const sessionMap = new Map<string, string>(Object.entries(options.initialSessionStorage || {}));
  const localMap = new Map<string, string>(Object.entries(options.initialLocalStorage || {}));
  const listeners: Record<string, Array<(ev: unknown) => void>> = {};
  const anchors = options.anchors || [];
  const urlObj = new URL(options.url);

  const headEl = createMockElement('head');
  const bodyEl = createMockElement('body');
  const appendedScripts: MockElement[] = [];

  const origHeadAppend = headEl.appendChild.bind(headEl);
  headEl.appendChild = (child: MockElement) => {
    if (child.tagName === 'script') {
      appendedScripts.push(child);
    }
    return origHeadAppend(child);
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

  const documentMock = {
    readyState: 'complete',
    cookie: '',
    head: headEl,
    body: bodyEl,
    getElementsByTagName: (tag: string) => (tag === 'head' ? [headEl] : []),
    createElement: (tag: string) => createMockElement(tag),
    getElementById: (id: string) =>
      findElement(bodyEl, (el) => el.id === id) || findElement(headEl, (el) => el.id === id),
    querySelector: () => null,
    querySelectorAll: (selector: string) => {
      if (selector === 'a[href]') return anchors;
      return [];
    },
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

  const dataLayer = (windowMock.dataLayer as unknown[][]).map((args) => Array.from(args));
  const getDataLayerEntries = () =>
    (windowMock.dataLayer as unknown[][]).map((args) => Array.from(args));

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
    getConsentState: () => {
      status: string;
      ad_storage: string;
      ad_user_data: string;
      ad_personalization: string;
      analytics_storage: string;
    };
    updateConsent: (granted: boolean) => {
      status: string;
      ad_storage: string;
      ad_user_data: string;
      ad_personalization: string;
      analytics_storage: string;
    };
  };

  return {
    windowMock,
    documentMock,
    bodyEl,
    appendedScripts,
    sessionMap,
    localMap,
    dataLayer,
    getDataLayerEntries,
    YearlyAnalytics,
    dispatchClick: (anchor: MockElement) => {
      (listeners.click || []).forEach((cb) => cb({ target: anchor }));
    },
  };
}

describe('Website Consent Mode v2, UTM attribution & quiz telemetry', () => {
  it('initializes Consent Mode v2 with denied defaults and url_passthrough before gtag.js config', () => {
    const { dataLayer, appendedScripts, YearlyAnalytics } = runAnalyticsSandbox({
      url: 'https://yearly.click/',
    });

    const consentDefaultIdx = dataLayer.findIndex(
      (entry) => entry[0] === 'consent' && entry[1] === 'default',
    );
    const urlPassthroughIdx = dataLayer.findIndex(
      (entry) => entry[0] === 'set' && entry[1] === 'url_passthrough' && entry[2] === true,
    );
    const jsIdx = dataLayer.findIndex((entry) => entry[0] === 'js');
    const adsConfigIdx = dataLayer.findIndex(
      (entry) => entry[0] === 'config' && entry[1] === 'AW-18531225974',
    );
    const ga4ConfigIdx = dataLayer.findIndex(
      (entry) => entry[0] === 'config' && entry[1] === 'G-2KK154DBE3',
    );

    expect(consentDefaultIdx).toBe(0);
    expect(dataLayer[consentDefaultIdx][2]).toMatchObject({
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied',
    });
    expect(urlPassthroughIdx).toBeGreaterThan(consentDefaultIdx);
    expect(jsIdx).toBeGreaterThan(urlPassthroughIdx);
    expect(adsConfigIdx).toBeGreaterThan(jsIdx);
    expect(ga4ConfigIdx).toBeGreaterThan(jsIdx);

    // No consent update fired before user explicitly accepts
    const consentUpdates = dataLayer.filter(
      (entry) => entry[0] === 'consent' && entry[1] === 'update',
    );
    expect(consentUpdates).toEqual([]);

    expect(appendedScripts.length).toBe(1);
    expect(appendedScripts[0].src).toBe(
      'https://www.googletagmanager.com/gtag/js?id=G-2KK154DBE3',
    );
    expect(YearlyAnalytics.getConsentState()).toEqual({
      status: 'pending',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied',
    });
  });

  it('renders an accessible opt-in consent control that grants only on explicit accept and stays denied on decline', () => {
    const acceptRun = runAnalyticsSandbox({ url: 'https://yearly.click/' });
    const acceptBanner = findElement(acceptRun.bodyEl, (el) => el.id === 'yearly-consent-banner');
    expect(acceptBanner).not.toBeNull();
    expect(acceptBanner!.getAttribute('role')).toBe('region');
    expect(acceptBanner!.getAttribute('aria-label')).toBeTruthy();

    const acceptBtn = findElement(
      acceptBanner!,
      (el) => el.getAttribute('data-consent-action') === 'accept',
    );
    expect(acceptBtn).not.toBeNull();
    acceptBtn!.click();

    const acceptUpdates = acceptRun
      .getDataLayerEntries()
      .filter((entry) => entry[0] === 'consent' && entry[1] === 'update');
    expect(acceptUpdates).toHaveLength(1);
    expect(acceptUpdates[0][2]).toEqual({
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
      analytics_storage: 'granted',
    });
    expect(acceptRun.localMap.get('yearly_consent_choice')).toBe('granted');
    expect(acceptRun.YearlyAnalytics.getConsentState().analytics_storage).toBe('granted');
    expect(findElement(acceptRun.bodyEl, (el) => el.id === 'yearly-consent-banner')).toBeNull();

    // Decline path: must NOT call gtag('consent', 'update', ...) and must keep storage denied
    const declineRun = runAnalyticsSandbox({ url: 'https://yearly.click/' });
    const declineBanner = findElement(declineRun.bodyEl, (el) => el.id === 'yearly-consent-banner');
    const declineBtn = findElement(
      declineBanner!,
      (el) => el.getAttribute('data-consent-action') === 'decline',
    );
    expect(declineBtn).not.toBeNull();
    declineBtn!.click();

    const declineUpdates = declineRun
      .getDataLayerEntries()
      .filter((entry) => entry[0] === 'consent' && entry[1] === 'update');
    expect(declineUpdates).toEqual([]);
    expect(declineRun.localMap.get('yearly_consent_choice')).toBe('denied');
    expect(declineRun.YearlyAnalytics.getConsentState()).toEqual({
      status: 'denied',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied',
    });
    expect(findElement(declineRun.bodyEl, (el) => el.id === 'yearly-consent-banner')).toBeNull();
  });

  it('captures gclid and UTM parameters into sessionStorage without setting cookies', () => {
    const { sessionMap, documentMock, YearlyAnalytics } = runAnalyticsSandbox({
      url: 'https://yearly.click/quiz/?gclid=test_gclid_123&utm_source=instagram&utm_medium=social&utm_campaign=bio_link&utm_content=hero_v1',
    });

    const stored = JSON.parse(sessionMap.get('yearly_attribution_params') || '{}');
    expect(stored).toEqual({
      gclid: 'test_gclid_123',
      utm_source: 'instagram',
      utm_medium: 'social',
      utm_campaign: 'bio_link',
      utm_content: 'hero_v1',
    });
    expect(YearlyAnalytics.getAttributionParams()).toEqual(stored);
    expect(documentMock.cookie).toBe('');
  });

  it('forwards stored gclid and UTM parameters across internal links and UTMs to outbound store links', () => {
    const toQuizLink = createMockElement('a', { href: 'quiz/' });
    const toHomeLink = createMockElement('a', { href: '/' });
    const cwsLink = createMockElement('a', {
      href: 'https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn',
    });
    const gwmLink = createMockElement('a', {
      href: 'https://workspace.google.com/marketplace/app/yearly/123456',
    });

    runAnalyticsSandbox({
      url: 'https://yearly.click/?gclid=abc123&utm_source=instagram&utm_medium=reel&utm_campaign=tuesday_trap',
      anchors: [toQuizLink, toHomeLink, cwsLink, gwmLink],
    });

    expect(toQuizLink.getAttribute('href')).toBe(
      '/quiz/?gclid=abc123&utm_source=instagram&utm_medium=reel&utm_campaign=tuesday_trap',
    );
    expect(toHomeLink.getAttribute('href')).toBe(
      '/?gclid=abc123&utm_source=instagram&utm_medium=reel&utm_campaign=tuesday_trap',
    );
    expect(cwsLink.getAttribute('href')).toBe(
      'https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn?utm_source=instagram&utm_medium=reel&utm_campaign=tuesday_trap',
    );
    expect(gwmLink.getAttribute('href')).toBe(
      'https://workspace.google.com/marketplace/app/yearly/123456?utm_source=instagram&utm_medium=reel&utm_campaign=tuesday_trap',
    );
  });

  it('attaches parsed UTM parameters to quiz events and delegated store CTA gtag calls', () => {
    const cwsAnchor = createMockElement('a', {
      href: 'https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn',
      'data-cta-location': 'hero',
    });
    const gwmAnchor = createMockElement('a', {
      href: 'https://workspace.google.com/marketplace/app/yearly/123456',
      'data-cta-location': 'results',
    });

    const { getDataLayerEntries, YearlyAnalytics, dispatchClick } = runAnalyticsSandbox({
      url: 'https://yearly.click/quiz/?utm_source=instagram&utm_medium=social&utm_campaign=bio_link',
      anchors: [cwsAnchor, gwmAnchor],
    });

    YearlyAnalytics.trackEvent('quiz_start', {
      event_category: 'quiz',
      device_type: 'mobile',
    });
    YearlyAnalytics.trackEvent('quiz_complete', {
      event_category: 'quiz',
      score: 85,
      quiz_tier: 'improviser',
    });
    YearlyAnalytics.trackEvent('quiz_share', {
      event_category: 'quiz',
      method: 'clipboard',
      score: 85,
    });

    dispatchClick(cwsAnchor);
    dispatchClick(gwmAnchor);

    const events = getDataLayerEntries().filter((entry) => entry[0] === 'event');

    for (const expectedName of ['quiz_start', 'quiz_complete', 'quiz_share']) {
      const evt = events.find((e) => e[1] === expectedName);
      expect(evt).toBeDefined();
      expect(evt![2]).toMatchObject({
        utm_source: 'instagram',
        utm_medium: 'social',
        utm_campaign: 'bio_link',
      });
    }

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

    const gwmClick = events.find((e) => e[1] === 'workspace_addon_click');
    expect(gwmClick).toBeDefined();
    expect(gwmClick![2]).toMatchObject({
      cta_channel: 'workspace_marketplace',
      utm_source: 'instagram',
      utm_medium: 'social',
      utm_campaign: 'bio_link',
    });
  });

  it('includes analytics.js across all 9 public HTML pages and restores quiz & mobile handoff hooks', () => {
    expect(fs.existsSync(ANALYTICS_PATH)).toBe(true);

    for (const { rel, expectedSrc } of ALL_PUBLIC_HTML_PAGES) {
      const html = fs.readFileSync(path.join(DOCS_DIR, rel), 'utf8');
      expect(html).toContain(`<script src="${expectedSrc}"></script>`);
    }

    const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
    const quizHtml = fs.readFileSync(QUIZ_HTML_PATH, 'utf8');

    expect(indexHtml).toContain('id="mobile-quiz-handoff"');
    expect(indexHtml).toContain('class="sm:hidden');
    expect(indexHtml).toContain('id="hero-mobile-quiz-cta" href="quiz/"');
    expect(indexHtml).toContain('window.YEARLY_GWM_MARKETPLACE_APPROVED = false');
    expect(indexHtml).toContain("trackEvent('mobile_quiz_handoff_click'");

    expect(quizHtml).toContain("trackQuizEvent('quiz_start'");
    expect(quizHtml).toContain("trackQuizEvent('quiz_complete'");
    expect(quizHtml).toContain("trackQuizEvent('quiz_share'");
  });
});
