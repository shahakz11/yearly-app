import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT_DIR = path.resolve(__dirname, '..');
const QUIZ_HTML_PATH = path.join(ROOT_DIR, 'docs', 'quiz', 'index.html');
const QUIZ_JS_PATH = path.join(ROOT_DIR, 'docs', 'assets', 'quiz.js');
const QUIZ_EXTRAS_JS_PATH = path.join(ROOT_DIR, 'docs', 'assets', 'quiz-results-extras.js');
const INSTALL_CTA_JS_PATH = path.join(ROOT_DIR, 'docs', 'assets', 'install-cta.js');

const CHROME_STORE_URL =
  'https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn';
const WORKSPACE_URL = 'https://workspace.google.com/marketplace/app/yearly/729862306327';

type EventHandler = (event?: Record<string, unknown>) => unknown;

class MockDomElement {
  tagName: string;
  id: string;
  attrs: Record<string, string> = {};
  children: MockDomElement[] = [];
  parent: MockDomElement | null = null;
  textContent = '';
  private _innerHTML = '';
  value = '';
  href = '';
  type = '';
  name = '';
  checked = false;
  disabled = false;
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  onclick: EventHandler | null = null;
  private listeners: Record<string, EventHandler[]> = {};
  private classSet: Set<string>;

  constructor(
    tagName: string,
    attrs: Record<string, string> = {},
    classes: string[] = [],
    textContent = ''
  ) {
    this.tagName = tagName.toUpperCase();
    this.id = attrs.id || '';
    this.attrs = { ...attrs };
    if (attrs.href) this.href = attrs.href;
    const classFromAttr = attrs.class ? attrs.class.split(/\s+/).filter(Boolean) : [];
    this.classSet = new Set([...classFromAttr, ...classes]);
    this.textContent = textContent;
  }

  get innerHTML(): string {
    return this._innerHTML;
  }

  set innerHTML(val: string) {
    this._innerHTML = String(val || '');
    if (this._innerHTML === '') {
      this.children = [];
    }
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

  appendChild(child: MockDomElement): MockDomElement {
    child.parent = this;
    this.children.push(child);
    return child;
  }

  append(child: MockDomElement): MockDomElement {
    return this.appendChild(child);
  }

  getAttribute(name: string): string | null {
    if (name === 'href' && this.href) return this.href;
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
  }

  setAttribute(name: string, value: string): void {
    const strVal = String(value);
    this.attrs[name] = strVal;
    if (name === 'href') this.href = strVal;
    if (name === 'id') this.id = strVal;
  }

  removeAttribute(name: string): void {
    delete this.attrs[name];
    if (name === 'href') this.href = '';
  }

  addEventListener(type: string, handler: EventHandler): void {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(handler);
  }

  dispatchEvent(type: string, event: Record<string, unknown> = {}): void {
    const handlers = this.listeners[type] || [];
    for (const handler of handlers) {
      handler(event);
    }
  }

  click(): void {
    if (typeof this.onclick === 'function') {
      this.onclick({ preventDefault() {} });
    }
    this.dispatchEvent('click', { preventDefault() {} });
  }

  focus(): void {}

  select(): void {}

  matches(selector: string): boolean {
    if (selector === 'label') return this.tagName === 'LABEL';
    if (selector === 'input[type="radio"]') {
      return this.tagName === 'INPUT' && this.type === 'radio';
    }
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

  closest(selector: string): MockDomElement | null {
    if (this.matches(selector)) return this;
    let cur: MockDomElement | null = this.parent;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parent;
    }
    return null;
  }

  querySelectorAll(selector: string): MockDomElement[] {
    const out: MockDomElement[] = [];
    const visit = (node: MockDomElement) => {
      for (const child of node.children) {
        if (child.matches(selector)) out.push(child);
        visit(child);
      }
    };
    visit(this);
    return out;
  }

  querySelector(selector: string): MockDomElement | null {
    return this.querySelectorAll(selector)[0] || null;
  }
}

interface QuizRuntimeOptions {
  url?: string;
  attribution?: Record<string, string>;
  shareImpl?: ((data: Record<string, unknown>) => Promise<void>) | null;
  clipboardWriteText?: (text: string) => Promise<void>;
  resultsExtrasImpl?: () => Promise<Record<string, unknown>>;
  headerHeight?: number;
  screenQuestionsTop?: number;
  initialScrollY?: number;
}

function loadQuizRuntime(options: QuizRuntimeOptions = {}) {
  const elements = new Map<string, MockDomElement>();
  const getOrCreateById = (id: string): MockDomElement => {
    if (!elements.has(id)) {
      const el = new MockDomElement('div', { id });
      elements.set(id, el);
    }
    return elements.get(id)!;
  };

  const trackedEvents: Array<{ name: string; params: Record<string, unknown> }> = [];
  const clipboardWrites: string[] = [];
  const scrollCalls: Array<{ top: number; behavior: string }> = [];

  const mockHeader =
    typeof options.headerHeight === 'number'
      ? Object.assign(new MockDomElement('header'), {
          getBoundingClientRect: () => ({ height: options.headerHeight! }),
        })
      : null;

  if (typeof options.screenQuestionsTop === 'number') {
    const screenQuestionsEl = getOrCreateById('screen-questions');
    Object.assign(screenQuestionsEl, {
      getBoundingClientRect: () => ({ top: options.screenQuestionsTop! }),
    });
  }

  const mockDocument = {
    readyState: 'complete',
    currentScript: null,
    documentElement: new MockDomElement('html'),
    body: new MockDomElement('body'),
    getElementById: (id: string) => getOrCreateById(id),
    createElement: (tag: string) => new MockDomElement(tag),
    querySelector: (selector: string) => (selector === 'header' ? mockHeader : null),
    querySelectorAll: () => [],
    addEventListener: () => {},
  };

  const mockNavigator: Record<string, unknown> = {
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    clipboard: {
      writeText:
        options.clipboardWriteText ??
        (async (text: string) => {
          clipboardWrites.push(text);
        }),
    },
  };
  if (options.shareImpl !== null && options.shareImpl !== undefined) {
    mockNavigator.share = options.shareImpl;
  }

  const mockWindow: Record<string, unknown> = {
    location: new URL(options.url || 'https://yearly.click/quiz/'),
    scrollY: options.initialScrollY ?? 0,
    scrollTo: (opts: { top: number; behavior: string }) => {
      scrollCalls.push(opts);
    },
    matchMedia: (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      addEventListener: () => {},
      addListener: () => {},
    }),
    YearlyAnalytics: {
      getAttributionParams: () => ({ ...(options.attribution || {}) }),
      setContext: () => {},
      decorateLinks: () => {},
      trackEvent: (name: string, params: Record<string, unknown> = {}) => {
        trackedEvents.push({ name, params });
      },
    },
    YearlyInstallCta: {
      detectPlatform: () => ({
        platform: 'mobile',
        browserName: 'Safari',
        isMobile: true,
        isDesktopChrome: false,
        isDesktopEdge: false,
        isDesktopChromium: false,
        isNonChromium: true,
      }),
      applyAdaptiveCtas: () => ({
        platform: 'mobile',
        browserName: 'Safari',
        isMobile: true,
        isDesktopChrome: false,
        isDesktopEdge: false,
        isDesktopChromium: false,
        isNonChromium: true,
      }),
    },
  };
  mockWindow.window = mockWindow;
  mockWindow.document = mockDocument;
  mockWindow.navigator = mockNavigator;

  const queuedTimers = new Map<number, () => void>();
  let nextTimerId = 1;
  const context = vm.createContext({
    window: mockWindow,
    document: mockDocument,
    navigator: mockNavigator,
    URL,
    URLSearchParams,
    console,
    setTimeout: (fn: () => void) => {
      const id = nextTimerId++;
      queuedTimers.set(id, fn);
      return id;
    },
    clearTimeout: (id: number) => {
      queuedTimers.delete(id);
    },
    setInterval: () => nextTimerId++,
    clearInterval: () => {},
    __mockImportResultsExtras: options.resultsExtrasImpl,
  });

  const flushTimers = () => {
    const callbacks = Array.from(queuedTimers.values());
    queuedTimers.clear();
    callbacks.forEach((cb) => cb());
  };

  let quizSource = fs.readFileSync(QUIZ_JS_PATH, 'utf8');
  if (options.resultsExtrasImpl) {
    quizSource = quizSource.replace('import(RESULTS_EXTRAS_URL)', '__mockImportResultsExtras()');
  }
  vm.runInContext(quizSource, context, { filename: QUIZ_JS_PATH });

  const completeAllQuestions = (optionIndex = 0) => {
    getOrCreateById('btn-start-quiz').click();
    const optionsContainer = getOrCreateById('options-container');
    const btnNext = getOrCreateById('btn-next-question');

    for (let i = 0; i < 6; i++) {
      const radios = optionsContainer.querySelectorAll('input[type="radio"]');
      const targetRadio = radios[optionIndex] || null;
      expect(targetRadio).not.toBeNull();
      targetRadio!.checked = true;
      targetRadio!.dispatchEvent('change');
      btnNext.click();
      flushTimers();
    }
  };

  const cleanup = () => {
    queuedTimers.clear();
  };

  return {
    elements,
    getOrCreateById,
    trackedEvents,
    clipboardWrites,
    scrollCalls,
    completeAllQuestions,
    cleanup,
  };
}

function parseTagAttributes(tagHtml: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of tagHtml.matchAll(/([a-zA-Z0-9_-]+)="([^"]*)"/g)) {
    attrs[match[1]] = match[2];
  }
  return attrs;
}

describe('Milestone Memory Quiz runtime VM/DOM behavior', () => {
  describe('buildHandoffStoreUrl attribution hygiene', () => {
    it('strips gclid, preserves inbound utm_source/utm_medium/utm_campaign/utm_term, and sets utm_content per handoff action', async () => {
      const runtime = loadQuizRuntime({
        attribution: {
          gclid: 'EAIaIQobChMI-secret-click-id',
          utm_source: 'google_ads',
          utm_medium: 'cpc',
          utm_campaign: 'spring_birthdays',
          utm_term: 'birthday_reminder',
          utm_content: 'inbound_ad_variant',
        },
      });

      try {
        runtime.completeAllQuestions();

        // Calendar handoff
        const calendarHref = runtime.getOrCreateById('btn-handoff-ics').href;
        const calendarParams = new URL(calendarHref).searchParams;
        const calendarDetails = calendarParams.get('details') || '';
        const calendarUrls = calendarDetails.match(/https:\/\/[^\s]+/g) || [];
        expect(calendarUrls).toHaveLength(2);
        for (const rawUrl of calendarUrls) {
          const parsed = new URL(rawUrl);
          expect(parsed.searchParams.has('gclid')).toBe(false);
          expect(parsed.searchParams.get('utm_source')).toBe('google_ads');
          expect(parsed.searchParams.get('utm_medium')).toBe('cpc');
          expect(parsed.searchParams.get('utm_campaign')).toBe('spring_birthdays');
          expect(parsed.searchParams.get('utm_term')).toBe('birthday_reminder');
          expect(parsed.searchParams.get('utm_content')).toBe('calendar');
        }

        // Email handoff
        const emailHref = runtime.getOrCreateById('btn-handoff-email').href;
        const emailBody = decodeURIComponent(emailHref.split('&body=')[1] || '');
        const emailUrls = emailBody.match(/https:\/\/[^\s]+/g) || [];
        expect(emailUrls).toHaveLength(2);
        for (const rawUrl of emailUrls) {
          const parsed = new URL(rawUrl);
          expect(parsed.searchParams.has('gclid')).toBe(false);
          expect(parsed.searchParams.get('utm_source')).toBe('google_ads');
          expect(parsed.searchParams.get('utm_medium')).toBe('cpc');
          expect(parsed.searchParams.get('utm_campaign')).toBe('spring_birthdays');
          expect(parsed.searchParams.get('utm_term')).toBe('birthday_reminder');
          expect(parsed.searchParams.get('utm_content')).toBe('email');
        }

        // SMS handoff
        const smsHref = runtime.getOrCreateById('btn-handoff-sms').href;
        const smsBody = decodeURIComponent(smsHref.split('body=')[1] || '');
        const smsUrls = smsBody.match(/https:\/\/[^\s]+/g) || [];
        expect(smsUrls).toHaveLength(1);
        const smsParsed = new URL(smsUrls[0]!);
        expect(smsParsed.searchParams.has('gclid')).toBe(false);
        expect(smsParsed.searchParams.get('utm_source')).toBe('google_ads');
        expect(smsParsed.searchParams.get('utm_medium')).toBe('cpc');
        expect(smsParsed.searchParams.get('utm_content')).toBe('sms');

        // Copy handoff
        runtime.getOrCreateById('btn-handoff-copy').click();
        await Promise.resolve();
        expect(runtime.clipboardWrites).toHaveLength(1);
        const copyParsed = new URL(runtime.clipboardWrites[0]);
        expect(copyParsed.searchParams.has('gclid')).toBe(false);
        expect(copyParsed.searchParams.get('utm_source')).toBe('google_ads');
        expect(copyParsed.searchParams.get('utm_medium')).toBe('cpc');
        expect(copyParsed.searchParams.get('utm_content')).toBe('copy');
      } finally {
        runtime.cleanup();
      }
    });

    it('falls back to utm_source=quiz_handoff and utm_medium=mobile_handoff when inbound UTMs are absent', async () => {
      const runtime = loadQuizRuntime({
        attribution: {
          gclid: 'gclid-only-should-be-stripped',
        },
      });

      try {
        runtime.completeAllQuestions();

        const smsHref = runtime.getOrCreateById('btn-handoff-sms').href;
        const smsBody = decodeURIComponent(smsHref.split('body=')[1] || '');
        const smsUrls = smsBody.match(/https:\/\/[^\s]+/g) || [];
        expect(smsUrls).toHaveLength(1);
        const smsUrl = new URL(smsUrls[0]!);
        expect(smsUrl.searchParams.has('gclid')).toBe(false);
        expect(smsUrl.searchParams.get('utm_source')).toBe('quiz_handoff');
        expect(smsUrl.searchParams.get('utm_medium')).toBe('mobile_handoff');
        expect(smsUrl.searchParams.get('utm_content')).toBe('sms');

        runtime.getOrCreateById('btn-handoff-copy').click();
        await Promise.resolve();
        const copyUrl = new URL(runtime.clipboardWrites[0]);
        expect(copyUrl.searchParams.has('gclid')).toBe(false);
        expect(copyUrl.searchParams.get('utm_source')).toBe('quiz_handoff');
        expect(copyUrl.searchParams.get('utm_medium')).toBe('mobile_handoff');
        expect(copyUrl.searchParams.get('utm_content')).toBe('copy');
      } finally {
        runtime.cleanup();
      }
    });
  });

  describe('btnNativeShare.onclick telemetry accuracy', () => {
    it('fires quiz_share with share_method=native_share only after navigator.share resolves', async () => {
      let resolveShare!: () => void;
      const sharePromise = new Promise<void>((resolve) => {
        resolveShare = resolve;
      });
      const runtime = loadQuizRuntime({
        shareImpl: () => sharePromise,
      });

      try {
        runtime.completeAllQuestions();
        const btnNativeShare = runtime.getOrCreateById('btn-native-share');
        expect(typeof btnNativeShare.onclick).toBe('function');

        const clickPromise = btnNativeShare.onclick!() as Promise<void>;
        await Promise.resolve();

        // Must not fire before navigator.share resolves
        expect(runtime.trackedEvents.filter((e) => e.name === 'quiz_share')).toHaveLength(0);

        resolveShare();
        await clickPromise;

        const shareEvents = runtime.trackedEvents.filter((e) => e.name === 'quiz_share');
        expect(shareEvents).toHaveLength(1);
        expect(shareEvents[0].params.method).toBe('native_share');
        expect(shareEvents[0].params.share_channel).toBe('native_share');
        expect(shareEvents[0].params.score).toBe(100);
      } finally {
        runtime.cleanup();
      }
    });

    it('fires zero quiz_share events when navigator.share rejects with AbortError', async () => {
      const abortErr = Object.assign(new Error('Share canceled'), { name: 'AbortError' });
      const runtime = loadQuizRuntime({
        shareImpl: () => Promise.reject(abortErr),
      });

      try {
        runtime.completeAllQuestions();
        const btnNativeShare = runtime.getOrCreateById('btn-native-share');
        await (btnNativeShare.onclick!() as Promise<void>);

        expect(runtime.trackedEvents.filter((e) => e.name === 'quiz_share')).toHaveLength(0);
        expect(runtime.clipboardWrites).toHaveLength(0);
      } finally {
        runtime.cleanup();
      }
    });

    it('fires native_share_fallback and copies link when navigator.share rejects with a non-abort error', async () => {
      const runtime = loadQuizRuntime({
        shareImpl: () => Promise.reject(new Error('NotAllowedError')),
      });

      try {
        runtime.completeAllQuestions();
        const btnNativeShare = runtime.getOrCreateById('btn-native-share');
        await (btnNativeShare.onclick!() as Promise<void>);

        const shareEvents = runtime.trackedEvents.filter((e) => e.name === 'quiz_share');
        expect(shareEvents).toHaveLength(1);
        expect(shareEvents[0].params.method).toBe('native_share_fallback');
        expect(shareEvents[0].params.share_channel).toBe('native_share_fallback');
        expect(runtime.clipboardWrites).toHaveLength(1);
      } finally {
        runtime.cleanup();
      }
    });

    it('fires native_share_fallback and copies link when navigator.share is unavailable', async () => {
      const runtime = loadQuizRuntime({
        shareImpl: null,
      });

      try {
        runtime.completeAllQuestions();
        const btnNativeShare = runtime.getOrCreateById('btn-native-share');
        await (btnNativeShare.onclick!() as Promise<void>);

        const shareEvents = runtime.trackedEvents.filter((e) => e.name === 'quiz_share');
        expect(shareEvents).toHaveLength(1);
        expect(shareEvents[0].params.method).toBe('native_share_fallback');
        expect(shareEvents[0].params.share_channel).toBe('native_share_fallback');
        expect(runtime.clipboardWrites).toHaveLength(1);
      } finally {
        runtime.cleanup();
      }
    });
  });

  describe('generateStoryCardBlob system font stack', () => {
    it('renders the 9:16 story card using loaded system UI fonts with zero Plus Jakarta Sans references', async () => {
      const extrasSource = fs.readFileSync(QUIZ_EXTRAS_JS_PATH, 'utf8');
      expect(extrasSource).not.toContain('Plus Jakarta Sans');

      const recordedFonts: string[] = [];
      const mockGrad = { addColorStop: () => {} };
      const mockCtx = {
        _font: '',
        get font() {
          return this._font;
        },
        set font(val: string) {
          this._font = val;
          recordedFonts.push(val);
        },
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 0,
        lineCap: '',
        textAlign: '',
        textBaseline: '',
        createLinearGradient: () => mockGrad,
        createRadialGradient: () => mockGrad,
        fillRect: () => {},
        beginPath: () => {},
        moveTo: () => {},
        arcTo: () => {},
        arc: () => {},
        closePath: () => {},
        fill: () => {},
        stroke: () => {},
        measureText: (txt: string) => ({ width: String(txt).length * 14 }),
        fillText: () => {},
      };

      const fakeBlob = { type: 'image/png', size: 1234 };
      const mockCanvas = {
        width: 0,
        height: 0,
        getContext: () => mockCtx,
        toBlob: (cb: (blob: unknown) => void) => cb(fakeBlob),
      };

      const transformedSource = `${extrasSource.replace(/^export\s+/gm, '')}
        globalThis.__exports = { generateStoryCardBlob };`;

      const context = vm.createContext({
        document: {
          fonts: { ready: Promise.resolve() },
          createElement: (tag: string) => (tag === 'canvas' ? mockCanvas : new MockDomElement(tag)),
          getElementById: () => null,
        },
        navigator: { userAgent: 'Mozilla/5.0' },
        URL,
        setTimeout,
        clearTimeout,
        console,
      });

      vm.runInContext(transformedSource, context, { filename: QUIZ_EXTRAS_JS_PATH });
      const { generateStoryCardBlob } = (
        context as unknown as {
          __exports: {
            generateStoryCardBlob: (
              score: number,
              tier: Record<string, string>,
              incomingChallenge?: Record<string, unknown> | null
            ) => Promise<unknown>;
          };
        }
      ).__exports;

      const blob = await generateStoryCardBlob(
        92,
        {
          badge: 'Proactive Planner',
          title: 'The Milestone Master',
          summary: 'You already have strong habits.',
          color: '#10b981',
        },
        { score: 75 }
      );

      expect(blob).toBe(fakeBlob);
      expect(recordedFonts.length).toBeGreaterThan(0);
      for (const fontDecl of recordedFonts) {
        expect(fontDecl).not.toContain('Plus Jakarta Sans');
        expect(fontDecl).toContain(
          'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
        );
      }
    });

    it('renders a PNG Data URL in #story-preview-image for Instagram WebViews via toBlob + FileReader without calling toDataURL, shows WebView controls, copies or falls back cleanly, clears src on close, and reopens from cache', async () => {
      const extrasSource = fs.readFileSync(QUIZ_EXTRAS_JS_PATH, 'utf8');
      const mockGrad = { addColorStop: () => {} };
      const mockCtx = {
        font: '',
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 0,
        lineCap: '',
        textAlign: '',
        textBaseline: '',
        createLinearGradient: () => mockGrad,
        createRadialGradient: () => mockGrad,
        fillRect: () => {},
        beginPath: () => {},
        moveTo: () => {},
        arcTo: () => {},
        arc: () => {},
        closePath: () => {},
        fill: () => {},
        stroke: () => {},
        measureText: (txt: string) => ({ width: String(txt).length * 14 }),
        fillText: () => {},
      };

      const fakeDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
      let canvasCreateCalls = 0;
      let toBlobCalls = 0;
      let toDataUrlCalls = 0;
      let fileReaderCalls = 0;
      const mockCanvas = {
        width: 0,
        height: 0,
        getContext: () => mockCtx,
        toDataURL: (type: string) => {
          toDataUrlCalls += 1;
          expect(type).toBe('image/png');
          return fakeDataUrl;
        },
        toBlob: (cb: (blob: unknown) => void) => {
          toBlobCalls += 1;
          cb({ type: 'image/png', size: 1234 });
        },
      };

      class MockFileReader {
        result: string | null = null;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        readAsDataURL(_blob: unknown) {
          fileReaderCalls += 1;
          this.result = fakeDataUrl;
          if (this.onload) this.onload();
        }
      }

      const elements = new Map<string, MockDomElement>();
      const register = (id: string, tag = 'div', classes = '') => {
        const el = new MockDomElement(tag, { id, class: classes });
        elements.set(id, el);
        return el;
      };

      const modal = register('story-preview-modal', 'div', 'hidden');
      register('story-preview-modal-panel', 'div');
      register('story-preview-modal-badge', 'div');
      const modalDesc = register('story-preview-modal-desc', 'span');
      const previewImg = register('story-preview-image', 'img');
      let imgSrcAttr: string | null = null;
      Object.defineProperty(previewImg, 'src', {
        get: () => imgSrcAttr || '',
        set: (val: string) => {
          imgSrcAttr = val;
          previewImg.setAttribute('src', val);
        },
      });
      const origRemoveAttr = previewImg.removeAttribute.bind(previewImg);
      previewImg.removeAttribute = (name: string) => {
        if (name === 'src') imgSrcAttr = null;
        origRemoveAttr(name);
      };

      register('btn-close-story-modal', 'button');
      const downloadBtn = register('btn-story-modal-download', 'button', 'hidden');
      const copyBtn = register('btn-story-modal-copy', 'button', 'inline-flex');
      const copyLabel = register('story-modal-copy-label', 'span');
      copyLabel.textContent = 'Copy Challenge Link';
      const copyFallback = register('story-modal-copy-fallback', 'div', 'hidden');
      const copyFallbackInput = register('story-modal-copy-fallback-input', 'input');
      const safariHint = register('story-modal-safari-hint', 'p', 'hidden');
      register('btn-story-modal-done', 'button');
      register('btn-download-story', 'button');

      const transformedSource = `${extrasSource.replace(/^export\s+/gm, '')}
        globalThis.__exports = { handleDownloadStoryCard, closeStoryPreviewModal };`;

      const mockDocument = {
        fonts: { ready: Promise.resolve() },
        body: { style: { overflow: '' } },
        activeElement: null,
        createElement: (tag: string) => {
          if (tag === 'canvas') {
            canvasCreateCalls += 1;
            return mockCanvas;
          }
          return new MockDomElement(tag);
        },
        getElementById: (id: string) => elements.get(id) || null,
        addEventListener: () => {},
      };

      const context = vm.createContext({
        document: mockDocument,
        HTMLElement: MockDomElement,
        FileReader: MockFileReader,
        navigator: {
          userAgent:
            'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21E219 Instagram 320.0.0.0',
          maxTouchPoints: 5,
        },
        URL,
        setTimeout,
        clearTimeout,
        console,
      });

      vm.runInContext(transformedSource, context, { filename: QUIZ_EXTRAS_JS_PATH });
      const { handleDownloadStoryCard, closeStoryPreviewModal } = (
        context as unknown as {
          __exports: {
            handleDownloadStoryCard: (
              score: number,
              tier: Record<string, string>,
              shareUrl: string,
              options?: Record<string, unknown>
            ) => Promise<void>;
            closeStoryPreviewModal: () => void;
          };
        }
      ).__exports;

      const challengeUrl =
        'https://yearly.click/quiz/?score=75&tier=improviser&utm_source=quiz_share&utm_medium=referral&utm_content=story_card';
      const copiedCalls: Array<{
        url: string;
        fallbackContainer: unknown;
        fallbackInput: unknown;
      }> = [];

      await handleDownloadStoryCard(
        75,
        {
          badge: 'Work In Progress',
          title: 'The Last-Minute Improviser',
          tagline: 'A few early alerts will save you.',
          color: '#f43f5e',
        },
        challengeUrl,
        {
          isMobile: true,
          copyShareLink: async (
            url: string,
            opts: { fallbackContainer?: MockDomElement; fallbackInput?: MockDomElement }
          ) => {
            copiedCalls.push({
              url,
              fallbackContainer: opts?.fallbackContainer,
              fallbackInput: opts?.fallbackInput,
            });
            // Simulate blocked clipboard on first click -> reveals fallback input
            if (copiedCalls.length === 1 && opts?.fallbackContainer && opts?.fallbackInput) {
              opts.fallbackContainer.classList.remove('hidden');
              (opts.fallbackInput as unknown as { value: string }).value = url;
              return false;
            }
            return true;
          },
        }
      );

      expect(canvasCreateCalls).toBe(1);
      expect(toBlobCalls).toBe(1);
      expect(toDataUrlCalls).toBe(0);
      expect(fileReaderCalls).toBe(1);
      expect(previewImg.getAttribute('src')).toBe(fakeDataUrl);
      expect(modal.classList.contains('hidden')).toBe(false);
      expect(modalDesc.textContent).toBe('Press and hold the image to save to Photos');
      expect(downloadBtn.classList.contains('hidden')).toBe(true);
      expect(copyBtn.classList.contains('hidden')).toBe(false);
      expect(safariHint.classList.contains('hidden')).toBe(false);

      // First click simulates blocked clipboard -> reveals modal fallback input
      copyBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(copiedCalls).toHaveLength(1);
      expect(copiedCalls[0].url).toBe(challengeUrl);
      expect(copyFallback.classList.contains('hidden')).toBe(false);
      expect((copyFallbackInput as unknown as { value: string }).value).toBe(challengeUrl);

      // Second click simulates successful clipboard copy -> updates button label
      copyBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(copyLabel.textContent).toBe('Link Copied!');

      // Closing clears the Data URL from #story-preview-image and hides fallback
      closeStoryPreviewModal();
      expect(modal.classList.contains('hidden')).toBe(true);
      expect(previewImg.getAttribute('src')).toBeNull();
      expect(copyFallback.classList.contains('hidden')).toBe(true);

      // Reopening with the same result serves from cache with zero redraws or re-encodes
      await handleDownloadStoryCard(
        75,
        {
          badge: 'Work In Progress',
          title: 'The Last-Minute Improviser',
          tagline: 'A few early alerts will save you.',
          color: '#f43f5e',
        },
        challengeUrl,
        { isMobile: true }
      );
      expect(canvasCreateCalls).toBe(1);
      expect(toBlobCalls).toBe(1);
      expect(toDataUrlCalls).toBe(0);
      expect(fileReaderCalls).toBe(1);
      expect(previewImg.getAttribute('src')).toBe(fakeDataUrl);
    });

    it('keeps direct PNG download via single-pass toBlob without toDataURL and hides Safari hint on desktop browsers', async () => {
      const extrasSource = fs.readFileSync(QUIZ_EXTRAS_JS_PATH, 'utf8');
      const mockGrad = { addColorStop: () => {} };
      const mockCtx = {
        font: '',
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 0,
        lineCap: '',
        textAlign: '',
        textBaseline: '',
        createLinearGradient: () => mockGrad,
        createRadialGradient: () => mockGrad,
        fillRect: () => {},
        beginPath: () => {},
        moveTo: () => {},
        arcTo: () => {},
        arc: () => {},
        closePath: () => {},
        fill: () => {},
        stroke: () => {},
        measureText: (txt: string) => ({ width: String(txt).length * 14 }),
        fillText: () => {},
      };

      const fakeDataUrl = 'data:image/png;base64,desktopPreview';
      let toBlobCalls = 0;
      let toDataUrlCalls = 0;
      const mockCanvas = {
        width: 0,
        height: 0,
        getContext: () => mockCtx,
        toDataURL: () => {
          toDataUrlCalls += 1;
          return fakeDataUrl;
        },
        toBlob: (cb: (blob: unknown) => void) => {
          toBlobCalls += 1;
          cb({ type: 'image/png', size: 2048 });
        },
      };

      class MockFileReader {
        result: string | null = null;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        readAsDataURL(_blob: unknown) {
          this.result = fakeDataUrl;
          if (this.onload) this.onload();
        }
      }

      const elements = new Map<string, MockDomElement>();
      const register = (id: string, tag = 'div', classes = '') => {
        const el = new MockDomElement(tag, { id, class: classes });
        elements.set(id, el);
        return el;
      };

      register('story-preview-modal', 'div', 'hidden');
      register('story-preview-modal-panel', 'div');
      const modalDesc = register('story-preview-modal-desc', 'span');
      const previewImg = register('story-preview-image', 'img');
      Object.defineProperty(previewImg, 'src', {
        get: () => previewImg.getAttribute('src') || '',
        set: (val: string) => previewImg.setAttribute('src', val),
      });
      register('btn-close-story-modal', 'button');
      const downloadBtn = register('btn-story-modal-download', 'button', 'hidden');
      register('btn-story-modal-copy', 'button', 'inline-flex');
      const safariHint = register('story-modal-safari-hint', 'p', 'hidden');
      register('btn-story-modal-done', 'button');
      register('btn-download-story', 'button');

      const transformedSource = `${extrasSource.replace(/^export\s+/gm, '')}
        globalThis.__exports = { handleDownloadStoryCard };`;

      const context = vm.createContext({
        document: {
          fonts: { ready: Promise.resolve() },
          body: { style: { overflow: '' } },
          activeElement: null,
          createElement: (tag: string) => (tag === 'canvas' ? mockCanvas : new MockDomElement(tag)),
          getElementById: (id: string) => elements.get(id) || null,
          addEventListener: () => {},
        },
        HTMLElement: MockDomElement,
        FileReader: MockFileReader,
        navigator: {
          userAgent:
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          maxTouchPoints: 0,
        },
        URL,
        setTimeout,
        clearTimeout,
        console,
      });

      vm.runInContext(transformedSource, context, { filename: QUIZ_EXTRAS_JS_PATH });
      const { handleDownloadStoryCard } = (
        context as unknown as {
          __exports: {
            handleDownloadStoryCard: (
              score: number,
              tier: Record<string, string>,
              shareUrl: string,
              options?: Record<string, unknown>
            ) => Promise<void>;
          };
        }
      ).__exports;

      await handleDownloadStoryCard(
        92,
        {
          badge: 'Proactive Planner',
          title: 'The Milestone Master',
          tagline: 'Always ahead of the curve.',
          color: '#10b981',
        },
        'https://yearly.click/quiz/?score=92&tier=master',
        { isMobile: false }
      );

      expect(toBlobCalls).toBe(1);
      expect(toDataUrlCalls).toBe(0);
      expect(previewImg.getAttribute('src')).toBe(fakeDataUrl);
      expect(modalDesc.textContent).toBe('Click Download PNG to save your card');
      expect(downloadBtn.classList.contains('hidden')).toBe(false);
      expect(downloadBtn.classList.contains('inline-flex')).toBe(true);
      expect(safariHint.classList.contains('hidden')).toBe(true);
    });

    it('encodes once on Web Share fallback, deduplicates concurrent clicks, invalidates cache on result changes, and falls back to toDataURL only when toBlob is absent', async () => {
      const extrasSource = fs.readFileSync(QUIZ_EXTRAS_JS_PATH, 'utf8');
      const createHarness = (opts: {
        hasToBlob?: boolean;
        canShare?: boolean;
        shareReject?: Error | null;
        deferToBlob?: boolean;
      }) => {
        const mockGrad = { addColorStop: () => {} };
        const mockCtx = {
          font: '',
          fillStyle: '',
          strokeStyle: '',
          lineWidth: 0,
          lineCap: '',
          textAlign: '',
          textBaseline: '',
          createLinearGradient: () => mockGrad,
          createRadialGradient: () => mockGrad,
          fillRect: () => {},
          beginPath: () => {},
          moveTo: () => {},
          arcTo: () => {},
          arc: () => {},
          closePath: () => {},
          fill: () => {},
          stroke: () => {},
          measureText: (txt: string) => ({ width: String(txt).length * 14 }),
          fillText: () => {},
        };

        const counters = {
          canvasCreated: 0,
          toBlobCalls: 0,
          toDataUrlCalls: 0,
          fileReaderCalls: 0,
        };
        const pendingBlobCallbacks: Array<() => void> = [];

        const makeCanvas = () => {
          counters.canvasCreated += 1;
          const renderIdx = counters.canvasCreated;
          const canvas: Record<string, unknown> = {
            width: 0,
            height: 0,
            getContext: () => mockCtx,
            toDataURL: () => {
              counters.toDataUrlCalls += 1;
              return `data:image/png;base64,legacy-${renderIdx}`;
            },
          };
          if (opts.hasToBlob !== false) {
            canvas.toBlob = (cb: (blob: unknown) => void) => {
              counters.toBlobCalls += 1;
              const emit = () => cb({ type: 'image/png', size: 1000 + renderIdx, id: renderIdx });
              if (opts.deferToBlob) {
                pendingBlobCallbacks.push(emit);
              } else {
                emit();
              }
            };
          }
          return canvas;
        };

        class MockFileReader {
          result: string | null = null;
          onload: (() => void) | null = null;
          onerror: (() => void) | null = null;
          readAsDataURL(blob: { id?: number }) {
            counters.fileReaderCalls += 1;
            this.result = `data:image/png;base64,blob-${blob?.id ?? 0}`;
            if (this.onload) this.onload();
          }
        }

        class MockFile {
          parts: unknown[];
          name: string;
          type: string;
          constructor(parts: unknown[], name: string, fileOpts: { type?: string } = {}) {
            this.parts = parts;
            this.name = name;
            this.type = fileOpts.type || '';
          }
        }

        const elements = new Map<string, MockDomElement>();
        const register = (id: string, tag = 'div', classes = '') => {
          const el = new MockDomElement(tag, { id, class: classes });
          elements.set(id, el);
          return el;
        };
        register('story-preview-modal', 'div', 'hidden');
        register('story-preview-modal-panel', 'div');
        register('story-preview-modal-desc', 'span');
        const previewImg = register('story-preview-image', 'img');
        Object.defineProperty(previewImg, 'src', {
          get: () => previewImg.getAttribute('src') || '',
          set: (val: string) => previewImg.setAttribute('src', val),
        });
        register('btn-close-story-modal', 'button');
        register('btn-story-modal-download', 'button', 'hidden');
        register('btn-story-modal-copy', 'button', 'inline-flex');
        register('story-modal-safari-hint', 'p', 'hidden');
        register('btn-story-modal-done', 'button');
        register('btn-download-story', 'button');

        const transformedSource = `${extrasSource.replace(/^export\s+/gm, '')}
          globalThis.__exports = { handleDownloadStoryCard, closeStoryPreviewModal };`;

        const mockNavigator: Record<string, unknown> = {
          userAgent:
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          maxTouchPoints: 0,
        };
        if (opts.canShare !== undefined) {
          mockNavigator.canShare = () => Boolean(opts.canShare);
          mockNavigator.share = async () => {
            if (opts.shareReject) throw opts.shareReject;
          };
        }

        const context = vm.createContext({
          document: {
            fonts: { ready: Promise.resolve() },
            body: { style: { overflow: '' } },
            activeElement: null,
            createElement: (tag: string) =>
              tag === 'canvas' ? makeCanvas() : new MockDomElement(tag),
            getElementById: (id: string) => elements.get(id) || null,
            addEventListener: () => {},
          },
          HTMLElement: MockDomElement,
          File: MockFile,
          FileReader: MockFileReader,
          navigator: mockNavigator,
          URL,
          setTimeout,
          clearTimeout,
          console,
        });

        vm.runInContext(transformedSource, context, { filename: QUIZ_EXTRAS_JS_PATH });
        const exportsObj = (
          context as unknown as {
            __exports: {
              handleDownloadStoryCard: (
                score: number,
                tier: Record<string, string>,
                shareUrl: string,
                options?: Record<string, unknown>
              ) => Promise<boolean>;
              closeStoryPreviewModal: () => void;
            };
          }
        ).__exports;
        return { ...exportsObj, counters, previewImg, pendingBlobCallbacks };
      };

      const tierA = {
        badge: 'Proactive Planner',
        title: 'The Milestone Master',
        tagline: 'Always ahead of the curve.',
        color: '#10b981',
      };
      const tierB = {
        badge: 'Work In Progress',
        title: 'The Last-Minute Improviser',
        tagline: 'A few early alerts will save you.',
        color: '#f43f5e',
      };

      // 1. Web Share fallback (non-abort error) encodes via toBlob once and calls toDataURL 0 times
      const fallbackHarness = createHarness({
        canShare: true,
        shareReject: new Error('Share sheet unavailable'),
      });
      await expect(
        fallbackHarness.handleDownloadStoryCard(92, tierA, 'https://yearly.click/quiz/?score=92')
      ).resolves.toBe(true);
      expect(fallbackHarness.counters).toEqual({
        canvasCreated: 1,
        toBlobCalls: 1,
        toDataUrlCalls: 0,
        fileReaderCalls: 1,
      });
      expect(fallbackHarness.previewImg.getAttribute('src')).toBe('data:image/png;base64,blob-1');

      // 2. Reopen modal with same result -> 0 redraws, 0 toBlob, 0 FileReader
      fallbackHarness.closeStoryPreviewModal();
      await expect(
        fallbackHarness.handleDownloadStoryCard(92, tierA, 'https://yearly.click/quiz/?score=92')
      ).resolves.toBe(true);
      expect(fallbackHarness.counters).toEqual({
        canvasCreated: 1,
        toBlobCalls: 1,
        toDataUrlCalls: 0,
        fileReaderCalls: 1,
      });

      // 3. Cache invalidates on score, tier, or incomingChallenge change
      await fallbackHarness.handleDownloadStoryCard(
        80,
        tierA,
        'https://yearly.click/quiz/?score=80'
      );
      expect(fallbackHarness.counters.canvasCreated).toBe(2);
      expect(fallbackHarness.counters.toBlobCalls).toBe(2);
      expect(fallbackHarness.counters.toDataUrlCalls).toBe(0);
      expect(fallbackHarness.previewImg.getAttribute('src')).toBe('data:image/png;base64,blob-2');

      await fallbackHarness.handleDownloadStoryCard(
        80,
        tierB,
        'https://yearly.click/quiz/?score=80'
      );
      expect(fallbackHarness.counters.canvasCreated).toBe(3);
      expect(fallbackHarness.counters.toBlobCalls).toBe(3);
      expect(fallbackHarness.previewImg.getAttribute('src')).toBe('data:image/png;base64,blob-3');

      await fallbackHarness.handleDownloadStoryCard(
        80,
        tierB,
        'https://yearly.click/quiz/?score=80',
        { incomingChallenge: { score: 65 } }
      );
      expect(fallbackHarness.counters.canvasCreated).toBe(4);
      expect(fallbackHarness.counters.toBlobCalls).toBe(4);
      expect(fallbackHarness.counters.toDataUrlCalls).toBe(0);
      expect(fallbackHarness.previewImg.getAttribute('src')).toBe('data:image/png;base64,blob-4');

      // 4. Concurrent clicks with the same key deduplicate in-flight canvas/toBlob generation
      const concurrentHarness = createHarness({ deferToBlob: true });
      const p1 = concurrentHarness.handleDownloadStoryCard(
        92,
        tierA,
        'https://yearly.click/quiz/?score=92'
      );
      const p2 = concurrentHarness.handleDownloadStoryCard(
        92,
        tierA,
        'https://yearly.click/quiz/?score=92'
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(concurrentHarness.pendingBlobCallbacks).toHaveLength(1);
      concurrentHarness.pendingBlobCallbacks[0]();
      await expect(Promise.all([p1, p2])).resolves.toEqual([true, true]);
      expect(concurrentHarness.counters.canvasCreated).toBe(1);
      expect(concurrentHarness.counters.toBlobCalls).toBe(1);
      expect(concurrentHarness.counters.toDataUrlCalls).toBe(0);

      // 5. Legacy runtime without canvas.toBlob falls back to canvas.toDataURL('image/png') once and caches it
      const legacyHarness = createHarness({ hasToBlob: false });
      await expect(
        legacyHarness.handleDownloadStoryCard(92, tierA, 'https://yearly.click/quiz/?score=92')
      ).resolves.toBe(true);
      expect(legacyHarness.counters).toEqual({
        canvasCreated: 1,
        toBlobCalls: 0,
        toDataUrlCalls: 1,
        fileReaderCalls: 0,
      });
      expect(legacyHarness.previewImg.getAttribute('src')).toBe('data:image/png;base64,legacy-1');

      legacyHarness.closeStoryPreviewModal();
      await expect(
        legacyHarness.handleDownloadStoryCard(92, tierA, 'https://yearly.click/quiz/?score=92')
      ).resolves.toBe(true);
      expect(legacyHarness.counters.canvasCreated).toBe(1);
      expect(legacyHarness.counters.toDataUrlCalls).toBe(1);
    });
  });

  describe('#result-secondary-cta quiet mode and #story-preview-image WebView save CSS', () => {
    it('applies data-install-quiet-class to #result-secondary-cta under desktop_non_chromium', () => {
      const quizHtml = fs.readFileSync(QUIZ_HTML_PATH, 'utf8');
      const secondaryMatch = quizHtml.match(/<a\b[^>]*\bid="result-secondary-cta"[^>]*>/i);
      expect(secondaryMatch).not.toBeNull();
      const secondaryAttrs = parseTagAttributes(secondaryMatch![0]);

      expect(secondaryAttrs['data-gwm-cta']).toBe('result_secondary');
      expect(secondaryAttrs['data-install-quiet-class']).toBeTruthy();

      const slot = new MockDomElement('div', { 'data-install-slot': 'quiz_results' });
      const primary = slot.append(
        new MockDomElement('a', {
          id: 'result-primary-cta',
          href: CHROME_STORE_URL,
          'data-install-role': 'primary',
          'data-cta-location': 'result_primary',
          'data-cta-target': 'chrome_web_store',
        })
      );
      primary.append(new MockDomElement('span', { 'data-install-label': '' }, [], 'Add to Chrome'));

      const secondary = slot.append(new MockDomElement('a', secondaryAttrs));
      secondary.append(
        new MockDomElement('span', { 'data-install-label': '' }, [], 'Google Workspace Add-on')
      );

      const mockDoc = {
        readyState: 'complete',
        querySelectorAll: (selector: string) => {
          if (selector === '[data-install-slot]') return [slot];
          return [];
        },
        addEventListener: () => {},
      };

      const mockWindow: Record<string, unknown> = {
        YEARLY_GWM_MARKETPLACE_APPROVED: true,
        document: mockDoc,
      };
      mockWindow.window = mockWindow;

      const context = vm.createContext({
        window: mockWindow,
        document: mockDoc,
        navigator: {
          userAgent:
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:134.0) Gecko/20100101 Firefox/134.0',
          maxTouchPoints: 0,
        },
        console,
      });

      const installCtaSource = fs.readFileSync(INSTALL_CTA_JS_PATH, 'utf8');
      vm.runInContext(installCtaSource, context, { filename: INSTALL_CTA_JS_PATH });

      const api = mockWindow.YearlyInstallCta as {
        applyAdaptiveCtas: (override?: string) => { platform: string };
      };
      api.applyAdaptiveCtas('desktop_non_chromium');

      expect(primary.getAttribute('href')).toBe(WORKSPACE_URL);
      expect(secondary.getAttribute('href')).toBe(CHROME_STORE_URL);
      expect(secondary.getAttribute('data-cta-target')).toBe('chrome_web_store');
      expect(secondary.className).toBe(secondaryAttrs['data-install-quiet-class']);
      expect(secondary.classList.contains('bg-slate-800')).toBe(false);
      expect(secondary.classList.contains('border-slate-700')).toBe(false);
    });

    it('removes select-none from #story-preview-image and enables -webkit-touch-callout: default', () => {
      const quizHtml = fs.readFileSync(QUIZ_HTML_PATH, 'utf8');
      const imgMatch = quizHtml.match(/<img\b[^>]*\bid="story-preview-image"[^>]*>/i);
      expect(imgMatch).not.toBeNull();
      const imgAttrs = parseTagAttributes(imgMatch![0]);
      const classes = (imgAttrs.class || '').split(/\s+/).filter(Boolean);

      expect(classes).not.toContain('select-none');
      expect(quizHtml).toMatch(
        /<style>[\s\S]*?#story-preview-image\s*\{[^}]*-webkit-touch-callout\s*:\s*default\s*;?[^}]*\}[\s\S]*?<\/style>/i
      );
    });
  });

  describe('transitionToScreen dynamic sticky header scroll offset', () => {
    it('measures live sticky header height so starting the quiz clears the announcement bar cleanly', () => {
      const runtime = loadQuizRuntime({
        headerHeight: 65,
        screenQuestionsTop: 146,
        initialScrollY: 0,
      });

      try {
        runtime.getOrCreateById('btn-start-quiz').click();
        expect(runtime.scrollCalls).toHaveLength(1);
        // 146 (targetTop) - 65 (headerHeight) - 16 (scrollGap) = 65 (>= 49px announcement bar)
        expect(runtime.scrollCalls[0].top).toBe(65);
      } finally {
        runtime.cleanup();
      }
    });
  });

  describe('quiz funnel telemetry, viral attribution, and challenge context', () => {
    it('adds utm_campaign=quiz_challenge alongside utm_source, utm_medium, and utm_content on challenge share links', async () => {
      const sharedPayloads: Array<Record<string, unknown>> = [];
      const runtime = loadQuizRuntime({
        shareImpl: async (data) => {
          sharedPayloads.push(data);
        },
      });

      try {
        runtime.completeAllQuestions(0);

        const clipboardUrl = new URL(runtime.getOrCreateById('share-copy-fallback-input').value);
        expect(clipboardUrl.searchParams.get('utm_source')).toBe('quiz_share');
        expect(clipboardUrl.searchParams.get('utm_medium')).toBe('referral');
        expect(clipboardUrl.searchParams.get('utm_campaign')).toBe('quiz_challenge');
        expect(clipboardUrl.searchParams.get('utm_content')).toBe('clipboard');

        const smsHref = runtime.getOrCreateById('btn-share-sms').href;
        const smsBody = decodeURIComponent(smsHref.split('body=')[1] || '');
        const smsUrlMatch = smsBody.match(/https:\/\/yearly\.click\/quiz\/\?[^\s]+/);
        expect(smsUrlMatch).not.toBeNull();
        const smsUrl = new URL(smsUrlMatch![0]);
        expect(smsUrl.searchParams.get('utm_campaign')).toBe('quiz_challenge');
        expect(smsUrl.searchParams.get('utm_content')).toBe('sms');

        const whatsappHref = runtime.getOrCreateById('btn-share-whatsapp').href;
        const whatsappText = decodeURIComponent(whatsappHref.split('text=')[1] || '');
        const whatsappUrlMatch = whatsappText.match(/https:\/\/yearly\.click\/quiz\/\?[^\s]+/);
        expect(whatsappUrlMatch).not.toBeNull();
        const whatsappUrl = new URL(whatsappUrlMatch![0]);
        expect(whatsappUrl.searchParams.get('utm_campaign')).toBe('quiz_challenge');
        expect(whatsappUrl.searchParams.get('utm_content')).toBe('whatsapp');

        const twitterHref = runtime.getOrCreateById('btn-share-twitter').href;
        const twitterUrlParam = new URL(twitterHref).searchParams.get('url') || '';
        const twitterChallengeUrl = new URL(twitterUrlParam);
        expect(twitterChallengeUrl.searchParams.get('utm_campaign')).toBe('quiz_challenge');
        expect(twitterChallengeUrl.searchParams.get('utm_content')).toBe('twitter');

        await (runtime.getOrCreateById('btn-native-share').onclick!() as Promise<void>);
        expect(sharedPayloads).toHaveLength(1);
        const nativeUrl = new URL(String(sharedPayloads[0].url));
        expect(nativeUrl.searchParams.get('utm_campaign')).toBe('quiz_challenge');
        expect(nativeUrl.searchParams.get('utm_content')).toBe('native_share');
      } finally {
        runtime.cleanup();
      }
    });

    it('emits quiz_question_answer for all 6 steps with 1-based index, question_id, category, option_index, and device_type', () => {
      const runtime = loadQuizRuntime();

      try {
        runtime.completeAllQuestions(1);

        const stepEvents = runtime.trackedEvents.filter((e) => e.name === 'quiz_question_answer');
        expect(stepEvents).toHaveLength(6);
        expect(stepEvents.map((e) => e.params.question_index)).toEqual([1, 2, 3, 4, 5, 6]);
        expect(stepEvents.map((e) => e.params.question_id)).toEqual([1, 2, 3, 4, 5, 6]);
        expect(stepEvents.map((e) => e.params.question_category)).toEqual([
          'Recall Timing',
          'Date Precision',
          'Advance Planning',
          'Tracking Setup',
          'Gift Preparedness',
          'Biggest Reminder Challenge',
        ]);
        for (const ev of stepEvents) {
          expect(ev.params.event_category).toBe('quiz');
          expect(ev.params.option_index).toBe(1);
          expect(ev.params.device_type).toBe('mobile');
        }
      } finally {
        runtime.cleanup();
      }
    });

    it('attaches challenge context to quiz_start and quiz_complete for unchallenged and beat/tied/lost challenged sessions', () => {
      const unchallenged = loadQuizRuntime();
      try {
        unchallenged.completeAllQuestions(0);
        const startEv = unchallenged.trackedEvents.find((e) => e.name === 'quiz_start');
        const completeEv = unchallenged.trackedEvents.find((e) => e.name === 'quiz_complete');

        expect(startEv?.params.is_challenged).toBe(false);
        expect(startEv?.params).not.toHaveProperty('challenger_score');
        expect(completeEv?.params.is_challenged).toBe(false);
        expect(completeEv?.params.challenge_outcome).toBe('none');
        expect(completeEv?.params).not.toHaveProperty('challenger_score');
      } finally {
        unchallenged.cleanup();
      }

      const outcomes: Array<{
        optionIndex: number;
        expectedScore: number;
        expectedOutcome: string;
      }> = [
        { optionIndex: 0, expectedScore: 100, expectedOutcome: 'beat' },
        { optionIndex: 1, expectedScore: 50, expectedOutcome: 'tied' },
        { optionIndex: 3, expectedScore: 0, expectedOutcome: 'lost' },
      ];

      for (const tc of outcomes) {
        const challenged = loadQuizRuntime({
          url: 'https://yearly.click/quiz/?score=50&tier=improviser&utm_campaign=quiz_challenge',
        });
        try {
          challenged.completeAllQuestions(tc.optionIndex);
          const startEv = challenged.trackedEvents.find((e) => e.name === 'quiz_start');
          const completeEv = challenged.trackedEvents.find((e) => e.name === 'quiz_complete');

          expect(startEv?.params.is_challenged).toBe(true);
          expect(startEv?.params.challenger_score).toBe(50);

          expect(completeEv?.params.score).toBe(tc.expectedScore);
          expect(completeEv?.params.is_challenged).toBe(true);
          expect(completeEv?.params.challenger_score).toBe(50);
          expect(completeEv?.params.challenge_outcome).toBe(tc.expectedOutcome);
        } finally {
          challenged.cleanup();
        }
      }
    });
  });

  describe('story_card deferred telemetry and handleDownloadStoryCard return status', () => {
    function loadExtrasHandleDownload(options: {
      shareImpl?: (data: Record<string, unknown>) => Promise<void>;
      canShareImpl?: (data: Record<string, unknown>) => boolean;
      toBlobFail?: boolean;
    }) {
      const extrasSource = fs.readFileSync(QUIZ_EXTRAS_JS_PATH, 'utf8');
      const mockGrad = { addColorStop: () => {} };
      const mockCtx = {
        font: '',
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 0,
        lineCap: '',
        textAlign: '',
        textBaseline: '',
        createLinearGradient: () => mockGrad,
        createRadialGradient: () => mockGrad,
        fillRect: () => {},
        beginPath: () => {},
        moveTo: () => {},
        arcTo: () => {},
        arc: () => {},
        closePath: () => {},
        fill: () => {},
        stroke: () => {},
        measureText: (txt: string) => ({ width: String(txt).length * 14 }),
        fillText: () => {},
      };
      const fakeBlob = { type: 'image/png', size: 1234 };
      const mockCanvas = {
        width: 0,
        height: 0,
        getContext: () => (options.toBlobFail ? null : mockCtx),
        toBlob: (cb: (blob: unknown) => void) => cb(options.toBlobFail ? null : fakeBlob),
        toDataURL: () => 'data:image/png;base64,bW9jay1zdG9yeS1jYXJk',
      };

      const elements = new Map<string, MockDomElement>();
      const getById = (id: string) => {
        if (!elements.has(id)) {
          elements.set(id, new MockDomElement('div', { id }));
        }
        return elements.get(id)!;
      };

      class MockFile {
        parts: unknown[];
        name: string;
        type: string;
        constructor(parts: unknown[], name: string, opts: { type?: string } = {}) {
          this.parts = parts;
          this.name = name;
          this.type = opts.type || '';
        }
      }

      class MockFileReader {
        result: string | null = null;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        readAsDataURL(_blob: unknown) {
          this.result = 'data:image/png;base64,bW9jay1zdG9yeS1jYXJk';
          if (this.onload) this.onload();
        }
      }

      const transformedSource = `${extrasSource.replace(/^export\s+/gm, '')}
        globalThis.__exports = { handleDownloadStoryCard };`;

      const mockNavigator: Record<string, unknown> = {
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0.0.0',
      };
      if (options.canShareImpl) {
        mockNavigator.canShare = options.canShareImpl;
      }
      if (options.shareImpl) {
        mockNavigator.share = options.shareImpl;
      }

      const context = vm.createContext({
        HTMLElement: MockDomElement,
        document: {
          fonts: { ready: Promise.resolve() },
          activeElement: null,
          body: new MockDomElement('body'),
          createElement: (tag: string) => (tag === 'canvas' ? mockCanvas : new MockDomElement(tag)),
          getElementById: getById,
          addEventListener: () => {},
        },
        navigator: mockNavigator,
        File: MockFile,
        FileReader: MockFileReader,
        URL: {
          createObjectURL: () => 'blob:mock-story-card',
          revokeObjectURL: () => {},
        },
        setTimeout,
        clearTimeout,
        console,
      });

      vm.runInContext(transformedSource, context, { filename: QUIZ_EXTRAS_JS_PATH });
      return (
        context as unknown as {
          __exports: {
            handleDownloadStoryCard: (
              score: number,
              tier: Record<string, string>,
              shareUrl: string,
              opts?: Record<string, unknown>
            ) => Promise<boolean>;
          };
        }
      ).__exports.handleDownloadStoryCard;
    }

    it('returns true on native share or preview modal fallback, and false on AbortError or export failure', async () => {
      const sampleTier = {
        badge: 'Proactive Planner',
        title: 'The Milestone Master',
        summary: 'Strong habits.',
        color: '#047857',
      };
      const sampleUrl =
        'https://yearly.click/quiz/?score=100&tier=master&utm_campaign=quiz_challenge';

      // 1. Native share resolves -> true
      const nativeSuccess = loadExtrasHandleDownload({
        canShareImpl: () => true,
        shareImpl: async () => {},
      });
      await expect(nativeSuccess(100, sampleTier, sampleUrl)).resolves.toBe(true);

      // 2. Native share rejects with AbortError -> false
      const abortErr = Object.assign(new Error('Canceled'), { name: 'AbortError' });
      const nativeAbort = loadExtrasHandleDownload({
        canShareImpl: () => true,
        shareImpl: async () => {
          throw abortErr;
        },
      });
      await expect(nativeAbort(100, sampleTier, sampleUrl)).resolves.toBe(false);

      // 3. Preview modal fallback (no navigator.share) -> true
      const previewFallback = loadExtrasHandleDownload({});
      await expect(previewFallback(100, sampleTier, sampleUrl)).resolves.toBe(true);

      // 4. Canvas export failure -> false
      const exportFailure = loadExtrasHandleDownload({ toBlobFail: true });
      await expect(exportFailure(100, sampleTier, sampleUrl)).resolves.toBe(false);
    });

    it('defers story_card quiz_share until handleDownloadStoryCard resolves true and emits 0 events on false or rejection', async () => {
      let resolveExport!: (result: boolean) => void;
      const exportPromise = new Promise<boolean>((resolve) => {
        resolveExport = resolve;
      });
      let capturedStoryUrl = '';

      const runtimeSuccess = loadQuizRuntime({
        resultsExtrasImpl: async () => ({
          initStoryPreviewModal: () => {},
          triggerConfetti: () => {},
          handleDownloadStoryCard: async (_score: number, _tier: unknown, shareUrl: string) => {
            capturedStoryUrl = shareUrl;
            return exportPromise;
          },
        }),
      });

      try {
        runtimeSuccess.completeAllQuestions(0);
        const btnDownloadStory = runtimeSuccess.getOrCreateById('btn-download-story');
        const clickPromise = btnDownloadStory.onclick!() as Promise<void>;
        await Promise.resolve();

        // Must not fire before handleDownloadStoryCard resolves
        expect(runtimeSuccess.trackedEvents.filter((e) => e.name === 'quiz_share')).toHaveLength(0);

        resolveExport(true);
        await clickPromise;

        const shareEvents = runtimeSuccess.trackedEvents.filter((e) => e.name === 'quiz_share');
        expect(shareEvents).toHaveLength(1);
        expect(shareEvents[0].params.method).toBe('story_card');
        expect(shareEvents[0].params.share_channel).toBe('story_card');
        expect(new URL(capturedStoryUrl).searchParams.get('utm_campaign')).toBe('quiz_challenge');
        expect(new URL(capturedStoryUrl).searchParams.get('utm_content')).toBe('story_card');
      } finally {
        runtimeSuccess.cleanup();
      }

      // AbortError / false return -> 0 share events
      const runtimeAborted = loadQuizRuntime({
        resultsExtrasImpl: async () => ({
          initStoryPreviewModal: () => {},
          triggerConfetti: () => {},
          handleDownloadStoryCard: async () => false,
        }),
      });
      try {
        runtimeAborted.completeAllQuestions(0);
        await (runtimeAborted.getOrCreateById('btn-download-story').onclick!() as Promise<void>);
        expect(runtimeAborted.trackedEvents.filter((e) => e.name === 'quiz_share')).toHaveLength(0);
      } finally {
        runtimeAborted.cleanup();
      }

      // Module load / export rejection -> 0 share events
      const runtimeRejected = loadQuizRuntime({
        resultsExtrasImpl: async () => {
          throw new Error('Chunk load failed');
        },
      });
      try {
        runtimeRejected.completeAllQuestions(0);
        await (runtimeRejected.getOrCreateById('btn-download-story').onclick!() as Promise<void>);
        expect(runtimeRejected.trackedEvents.filter((e) => e.name === 'quiz_share')).toHaveLength(
          0
        );
      } finally {
        runtimeRejected.cleanup();
      }
    });
  });

  describe('attributed quiz load and completion anchor decoration budgets', () => {
    it('runs 1 full-document a[href] scan on attributed docs/quiz/index.html load and 0 full-document scans on quiz completion while preserving attribution and quiz_tier context', () => {
      const analyticsCode = fs.readFileSync(
        path.join(ROOT_DIR, 'docs', 'assets', 'analytics.js'),
        'utf8'
      );
      const installCtaCode = fs.readFileSync(INSTALL_CTA_JS_PATH, 'utf8');
      const quizCode = fs.readFileSync(QUIZ_JS_PATH, 'utf8');
      const quizHtml = fs.readFileSync(QUIZ_HTML_PATH, 'utf8');

      const anchors: MockDomElement[] = [];
      const slots: MockDomElement[] = [];
      const singles: MockDomElement[] = [];
      const anchorRegex = /<a\b([^>]*)>/gi;
      let match: RegExpExecArray | null;
      while ((match = anchorRegex.exec(quizHtml)) !== null) {
        const attrs: Record<string, string> = {};
        const attrRe = /([a-zA-Z0-9_-]+)(?:="([^"]*)")?/g;
        let attrMatch: RegExpExecArray | null;
        while ((attrMatch = attrRe.exec(match[1])) !== null) {
          attrs[attrMatch[1]] = attrMatch[2] !== undefined ? attrMatch[2] : '';
        }
        if (Object.prototype.hasOwnProperty.call(attrs, 'href')) {
          const el = new MockDomElement('a', attrs);
          anchors.push(el);
          const role = el.getAttribute('data-install-role');
          if (role === 'primary' || role === 'secondary') {
            const slot = new MockDomElement('div', {
              'data-install-slot': el.getAttribute('data-cta-location') || 'slot',
            });
            slot.appendChild(el);
            slots.push(slot);
          } else if (role === 'single') {
            singles.push(el);
          }
        }
      }

      const elementsById = new Map<string, MockDomElement>();
      const getOrCreateById = (id: string): MockDomElement => {
        if (!elementsById.has(id)) {
          elementsById.set(id, new MockDomElement('div', { id }));
        }
        return elementsById.get(id)!;
      };

      let fullDocScans = 0;
      let urlParses = 0;
      const sessionMap = new Map<string, string>();
      const winListeners: Record<string, Array<() => void>> = {};
      const queuedTimers = new Map<number, () => void>();
      let nextTimerId = 1;

      const CountingURL = function (input: string, base?: string) {
        urlParses += 1;
        return new URL(input, base);
      };

      const mockDocument: Record<string, unknown> = {
        readyState: 'interactive',
        currentScript: null,
        documentElement: new MockDomElement('html'),
        body: new MockDomElement('body'),
        head: { appendChild: () => {} },
        getElementsByTagName: () => [{ appendChild: () => {} }],
        getElementById: (id: string) => getOrCreateById(id),
        createElement: (tag: string) => new MockDomElement(tag),
        createTextNode: (text: string) => ({ textContent: text }),
        querySelector: () => null,
        querySelectorAll: (selector: string) => {
          if (selector === 'a[href]') {
            fullDocScans += 1;
            return anchors;
          }
          if (selector === '[data-install-slot]') return slots;
          if (selector === '[data-install-role="single"]') return singles;
          return [];
        },
        addEventListener: () => {},
      };

      const mockNavigator = {
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
      };

      const mockWindow: Record<string, unknown> = {
        YEARLY_GWM_APPROVED: true,
        location: new URL(
          'https://yearly.click/quiz/?utm_source=google&utm_medium=cpc&utm_campaign=quiz_perf&gclid=gclid_quiz'
        ),
        navigator: mockNavigator,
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
        matchMedia: (query: string) => ({
          matches: query.includes('prefers-reduced-motion'),
          addEventListener: () => {},
          addListener: () => {},
        }),
        scrollY: 0,
        scrollTo: () => {},
        Intl,
        URL: CountingURL,
        URLSearchParams,
        WeakMap,
      };
      mockWindow.window = mockWindow;
      mockWindow.document = mockDocument;

      const context = vm.createContext({
        window: mockWindow,
        document: mockDocument,
        navigator: mockNavigator,
        URL: CountingURL,
        URLSearchParams,
        Intl,
        WeakMap,
        console,
        setTimeout: (fn: () => void) => {
          const id = nextTimerId++;
          queuedTimers.set(id, fn);
          return id;
        },
        clearTimeout: (id: number) => {
          queuedTimers.delete(id);
        },
      });

      vm.runInContext(analyticsCode, context);
      vm.runInContext(installCtaCode, context);
      vm.runInContext(quizCode, context);
      for (const cb of winListeners.load || []) cb();

      const loadScans = fullDocScans;
      const loadParses = urlParses;

      // Baseline was 6 full-document load passes (354+ URL parses) -> now 1 pass (59 initial + only rewritten CTA anchors)
      expect(loadScans).toBe(1);
      expect(loadParses).toBeLessThan(80);

      const analyticsApi = mockWindow.YearlyAnalytics as {
        getContext: () => Record<string, unknown>;
      };
      expect(analyticsApi.getContext().quiz_tier).toBe('pre_result');

      // Complete all 6 quiz questions and measure completion passes
      getOrCreateById('btn-start-quiz').click();
      const optionsContainer = getOrCreateById('options-container');
      const btnNext = getOrCreateById('btn-next-question');
      for (let q = 0; q < 6; q++) {
        const radios = optionsContainer.querySelectorAll('input[type="radio"]');
        const targetRadio = radios[0] || null;
        expect(targetRadio).not.toBeNull();
        targetRadio!.checked = true;
        targetRadio!.dispatchEvent('change');
        btnNext.click();
        for (const [id, fn] of Array.from(queuedTimers.entries())) {
          queuedTimers.delete(id);
          fn();
        }
      }

      const completionScans = fullDocScans - loadScans;
      const completionParses = urlParses - loadParses;

      // Baseline was 2+ full-document completion passes (118+ URL parses) -> now 0 full-document scans
      expect(completionScans).toBe(0);
      // Only newly created FloristOne links (3) + handoff URLs are parsed
      expect(completionParses).toBeLessThan(15);
      expect(analyticsApi.getContext().quiz_tier).toBe('master');

      // Verify newly created FloristOne bouquet strip links were still decorated via scoped target
      const strip = getOrCreateById('result-gifting-bouquet-strip');
      const floristLinks = strip.querySelectorAll('a[href]');
      expect(floristLinks).toHaveLength(3);
      for (const link of floristLinks) {
        const subId = new URL(link.getAttribute('href') || '').searchParams.get('sub_id') || '';
        expect(subId).toContain('__src_google__cmp_quiz_perf');
      }
    });
  });
});
