/**
 * Lightweight, zero-dependency DOM and Chrome Extension runtime mock
 * for testing Chrome Extension MV3 content scripts and popup UI in Jest.
 */

export class MockDOMTokenList {
  private classes: Set<string> = new Set();

  constructor(initialClass = '') {
    if (initialClass) {
      initialClass
        .trim()
        .split(/\s+/)
        .forEach((c) => this.classes.add(c));
    }
  }

  public add(...tokens: string[]): void {
    tokens.forEach((t) => this.classes.add(t));
  }

  public remove(...tokens: string[]): void {
    tokens.forEach((t) => this.classes.delete(t));
  }

  public contains(token: string): boolean {
    return this.classes.has(token);
  }

  public toggle(token: string, force?: boolean): boolean {
    if (force === true) {
      this.classes.add(token);
      return true;
    } else if (force === false) {
      this.classes.delete(token);
      return false;
    }
    if (this.classes.has(token)) {
      this.classes.delete(token);
      return false;
    }
    this.classes.add(token);
    return true;
  }

  public toString(): string {
    return Array.from(this.classes).join(' ');
  }
}

export class MockEvent {
  public type: string;
  public defaultPrevented = false;
  public propagationStopped = false;
  public target: any = null;
  public currentTarget: any = null;
  public key?: string;
  public shiftKey = false;

  constructor(type: string, init?: { key?: string; shiftKey?: boolean; bubbles?: boolean }) {
    this.type = type;
    if (init && init.key !== undefined) {
      this.key = init.key;
    }
    if (init && init.shiftKey !== undefined) {
      this.shiftKey = Boolean(init.shiftKey);
    }
  }

  public preventDefault(): void {
    this.defaultPrevented = true;
  }

  public stopPropagation(): void {
    this.propagationStopped = true;
  }
}

export class MockElement {
  public tagName: string;
  public id: string = '';
  public attributes: Record<string, string> = {};
  public dataset: Record<string, string> = {};
  public children: MockElement[] = [];
  public parentNode: MockElement | null = null;
  public classList: MockDOMTokenList;
  public listeners: Record<string, Array<(...args: any[]) => any>> = {};

  public type: string = '';
  public checked: boolean = false;
  public value: string = '';
  public rows: number = 2;
  public target: string = '';
  public rel: string = '';
  public title: string = '';
  public open: boolean = false;
  public disabled: boolean = false;
  public showModalCalled: boolean = false;
  public ownerDocument: MockDocument | null = null;
  public shadowRoot: MockShadowRoot | null = null;
  public src: string = '';
  public alt: string = '';
  public loading: string = '';
  public decoding: string = '';
  public width: number = 0;
  public height: number = 0;

  public style: Record<string, string> = {};

  private _textContent: string = '';

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
    this.classList = new MockDOMTokenList();
    this.style = {};
  }

  get className(): string {
    return this.classList.toString();
  }

  set className(val: string) {
    this.classList = new MockDOMTokenList(val);
  }

  get textContent(): string {
    if (this.children.length === 0) {
      return this._textContent;
    }
    return (
      this.children.map((c) => c.textContent).join(' ') +
      (this._textContent ? ' ' + this._textContent : '')
    );
  }

  set textContent(val: string) {
    this._textContent = String(val);
  }

  get innerText(): string {
    return this.textContent;
  }

  set innerText(val: string) {
    this.textContent = val;
  }

  get innerHTML(): string {
    return this.textContent;
  }

  set innerHTML(val: string) {
    // Basic parser for simple text/innerHTML assignments
    this.children = [];
    this._textContent = val
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  public setAttribute(name: string, value: string): void {
    const val = String(value);
    this.attributes[name] = val;
    if (name === 'id') this.id = val;
    if (name === 'class') this.className = val;
    if (name === 'title') this.title = val;
    if (name.startsWith('data-')) {
      // Convert data-attr-name to camelCase dataset key
      const camel = name.slice(5).replace(/-([a-z])/g, (_, g) => g.toUpperCase());
      this.dataset[camel] = val;
    }
  }

  public getAttribute(name: string): string | null {
    if (name === 'class') return this.className;
    if (name === 'id') return this.id;
    if (name === 'title') return this.title;
    if (name in this.attributes) return this.attributes[name];
    if (name.startsWith('data-')) {
      const camel = name.slice(5).replace(/-([a-z])/g, (_, g) => g.toUpperCase());
      if (camel in this.dataset) return this.dataset[camel];
    }
    return null;
  }

  public removeAttribute(name: string): void {
    delete this.attributes[name];
    if (name === 'id') this.id = '';
    if (name.startsWith('data-')) {
      const camel = name.slice(5).replace(/-([a-z])/g, (_, g) => g.toUpperCase());
      delete this.dataset[camel];
    }
  }

  public appendChild(child: MockElement): MockElement {
    if (child.tagName === '#DOCUMENT-FRAGMENT') {
      const fragmentChildren = child.children.splice(0);
      for (const fragmentChild of fragmentChildren) {
        fragmentChild.parentNode = this;
        this.children.push(fragmentChild);
      }
      return child;
    }
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  get firstChild(): MockElement | null {
    return this.children.length > 0 ? this.children[0] : null;
  }

  public insertBefore(newNode: MockElement, referenceNode: MockElement | null): MockElement {
    newNode.parentNode = this;
    if (!referenceNode) {
      this.children.push(newNode);
      return newNode;
    }
    const idx = this.children.indexOf(referenceNode);
    if (idx === -1) {
      this.children.push(newNode);
    } else {
      this.children.splice(idx, 0, newNode);
    }
    return newNode;
  }

  public removeChild(child: MockElement): MockElement {
    const idx = this.children.indexOf(child);
    if (idx !== -1) {
      child.parentNode = null;
      this.children.splice(idx, 1);
    }
    return child;
  }

  public addEventListener(type: string, handler: (...args: any[]) => any): void {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(handler);
  }

  public removeEventListener(type: string, handler: (...args: any[]) => any): void {
    if (!this.listeners[type]) return;
    this.listeners[type] = this.listeners[type].filter((h) => h !== handler);
  }

  public dispatchEvent(event: MockEvent): boolean {
    if (!event.target) {
      event.target = this;
    }
    event.currentTarget = this;
    const handlers = [...(this.listeners[event.type] || [])];
    for (const h of handlers) {
      h(event);
      if (event.propagationStopped) break;
    }
    if (!event.propagationStopped && this.parentNode) {
      this.parentNode.dispatchEvent(event);
    }
    return !event.defaultPrevented;
  }

  public click(): boolean {
    const evt = new MockEvent('click', { bubbles: true });
    return this.dispatchEvent(evt);
  }

  public focus(): void {
    const doc = this.ownerDocument || (global as any).document;
    const rootNode = this.getRootNode();
    if (rootNode && rootNode !== doc && (rootNode as any).isShadowRoot) {
      (rootNode as MockShadowRoot).activeElement = this;
    }
    if (doc) {
      doc.activeElement = this;
    }
  }

  public blur(): void {
    const doc = this.ownerDocument || (global as any).document;
    const rootNode = this.getRootNode();
    if (
      rootNode &&
      (rootNode as any).isShadowRoot &&
      (rootNode as MockShadowRoot).activeElement === this
    ) {
      (rootNode as MockShadowRoot).activeElement = null;
    }
    if (doc && doc.activeElement === this) {
      doc.activeElement = doc.body || null;
    }
  }

  public attachShadow(init: { mode: 'open' | 'closed' }): MockShadowRoot {
    const sr = new MockShadowRoot(this, init.mode);
    sr.ownerDocument = this.ownerDocument;
    if (init.mode === 'open') {
      this.shadowRoot = sr;
    }
    return sr;
  }

  public getRootNode(): MockElement {
    if (!this.parentNode) return this;
    let current: MockElement = this.parentNode;
    while (current.parentNode) {
      current = current.parentNode;
    }
    return current;
  }

  public matches(selector: string): boolean {
    return this.matchesSelector(selector);
  }

  public showModal(): void {
    this.open = true;
    this.showModalCalled = true;
    this.setAttribute('open', '');
  }

  public close(): void {
    this.open = false;
    this.removeAttribute('open');
  }

  public contains(node: MockElement | null): boolean {
    let current = node;
    while (current) {
      if (current === this) return true;
      current = current.parentNode;
    }
    return false;
  }

  private matchesSelector(selector: string): boolean {
    const trimmed = selector.trim();
    if (!trimmed) return false;

    // Split multiple comma-separated selectors
    if (trimmed.includes(',')) {
      return trimmed.split(',').some((s) => this.matchesSelector(s));
    }

    // Match id
    if (trimmed.startsWith('#')) {
      return this.id === trimmed.slice(1);
    }

    // Match class
    if (trimmed.startsWith('.')) {
      return this.classList.contains(trimmed.slice(1));
    }

    // Match attribute: [attr] or [attr="val"] or tag[attr] or [attr*="val" i]
    const attrMatch = trimmed.match(
      /^([a-zA-Z0-9_-]*)\[([a-zA-Z0-9_-]+)(?:([*~|^$]?=)(?:"|')?([^"']*)(?:"|')?)?\]\s*(?:\[.*\])?$/
    );
    if (attrMatch) {
      const tag = attrMatch[1];
      const attrName = attrMatch[2];
      const op = attrMatch[3];
      const expectedVal = attrMatch[4];

      if (tag && this.tagName.toLowerCase() !== tag.toLowerCase()) {
        return false;
      }

      const actualVal = this.getAttribute(attrName);
      if (actualVal === null || actualVal === undefined) {
        return false;
      }

      if (!op) return true; // [attr] exists
      if (op === '=') return actualVal === expectedVal;
      if (op === '*=') return actualVal.toLowerCase().includes((expectedVal || '').toLowerCase());
      return true;
    }

    // Match tag name
    if (/^[a-zA-Z0-9]+$/.test(trimmed)) {
      return this.tagName.toLowerCase() === trimmed.toLowerCase();
    }

    return false;
  }

  public querySelector(selector: string): MockElement | null {
    const all = this.querySelectorAll(selector);
    return all.length > 0 ? all[0] : null;
  }

  public querySelectorAll(selector: string): MockElement[] {
    const results: MockElement[] = [];

    const search = (node: MockElement) => {
      for (const child of node.children) {
        if (child.matchesSelector(selector)) {
          results.push(child);
        }
        search(child);
      }
    };

    search(this);
    return results;
  }
}

export class MockShadowRoot extends MockElement {
  public readonly isShadowRoot = true;
  public host: MockElement;
  public mode: 'open' | 'closed';
  public activeElement: MockElement | null = null;

  constructor(host: MockElement, mode: 'open' | 'closed' = 'open') {
    super('#shadow-root');
    this.host = host;
    this.mode = mode;
  }

  public getElementById(id: string): MockElement | null {
    const search = (node: MockElement): MockElement | null => {
      if (node !== this && node.id === id) return node;
      for (const child of node.children) {
        const found = search(child);
        if (found) return found;
      }
      return null;
    };
    return search(this);
  }
}

export class MockDocument extends MockElement {
  public body: MockElement;
  public documentElement: MockElement;
  public activeElement: MockElement | null = null;
  public readyState: string = 'complete';

  constructor() {
    super('#document');
    this.documentElement = new MockElement('html');
    this.documentElement.ownerDocument = this;
    this.body = new MockElement('body');
    this.body.parentNode = this;
    this.body.ownerDocument = this;
    this.activeElement = this.body;
    this.children.push(this.body);
  }

  public createElement(tagName: string): MockElement {
    const el = new MockElement(tagName);
    el.ownerDocument = this;
    return el;
  }

  public createDocumentFragment(): MockElement {
    return new MockElement('#document-fragment');
  }

  public getElementById(id: string): MockElement | null {
    const search = (node: MockElement): MockElement | null => {
      if (node.id === id) return node;
      for (const child of node.children) {
        const found = search(child);
        if (found) return found;
      }
      return null;
    };
    return search(this);
  }

  public querySelector(selector: string): MockElement | null {
    return this.body.querySelector(selector) || super.querySelector(selector);
  }

  public querySelectorAll(selector: string): MockElement[] {
    return this.body.querySelectorAll(selector);
  }
}

export class MockMutationObserver {
  private callback: (mutations: any[]) => void;
  public target: any = null;
  public options: any = null;

  constructor(callback: (mutations: any[]) => void) {
    this.callback = callback;
  }

  public observe(target: any, options: any): void {
    this.target = target;
    this.options = options;
  }

  public disconnect(): void {
    this.target = null;
  }

  public trigger(mutations: any[]): void {
    this.callback(mutations);
  }
}

export function setupMockEnvironment(): {
  document: MockDocument;
  window: any;
  chrome: any;
  openedUrls: string[];
} {
  const doc = new MockDocument();
  const openedUrls: string[] = [];

  const mockWindow: any = {
    document: doc,
    location: {
      search: '',
      pathname: '/popup/popup.html',
      href: 'chrome-extension://lhifmijfheppabhbjphipdeafeklnpnn/popup/popup.html',
    },
    history: {
      replaceState: (_state: unknown, _title: string, url?: string) => {
        if (typeof url === 'string') {
          mockWindow.location.pathname = url.split('?')[0];
          mockWindow.location.search = url.includes('?') ? '?' + url.split('?')[1] : '';
        }
      },
    },
    open: (url: string) => {
      openedUrls.push(url);
      return {};
    },
    matchMedia: (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
    getComputedStyle: (el: MockElement) => ({
      backgroundColor: (el && el.style && el.style.backgroundColor) || '',
      display: (el && el.style && el.style.display) || '',
      visibility: (el && el.style && el.style.visibility) || '',
    }),
    addEventListener: doc.addEventListener.bind(doc),
    removeEventListener: doc.removeEventListener.bind(doc),
  };

  const localStorageMap: Record<string, any> = {};
  const syncStorageMap: Record<string, any> = {};
  const alarmsMap: Record<string, any> = {};
  const storageOnChangedListeners: Array<(...args: any[]) => any> = [];

  const mockChrome: any = {
    storage: {
      _localMap: localStorageMap,
      _syncMap: syncStorageMap,
      local: {
        get: (keys: any, cb: (...args: any[]) => any) => {
          const res: Record<string, any> = {};
          const keyList = Array.isArray(keys) ? keys : [keys];
          keyList.forEach((k) => {
            if (localStorageMap[k] !== undefined) res[k] = localStorageMap[k];
          });
          if (cb) cb(res);
          return Promise.resolve(res);
        },
        set: (items: Record<string, any>, cb?: (...args: any[]) => any) => {
          const changes: Record<string, { oldValue: any; newValue: any }> = {};
          Object.keys(items).forEach((k) => {
            changes[k] = { oldValue: localStorageMap[k], newValue: items[k] };
            localStorageMap[k] = items[k];
          });
          storageOnChangedListeners.forEach((fn) => fn(changes, 'local'));
          if (cb) cb();
          return Promise.resolve();
        },
        remove: (keys: any, cb?: (...args: any[]) => any) => {
          const keyList = Array.isArray(keys) ? keys : [keys];
          const changes: Record<string, { oldValue: any; newValue: any }> = {};
          keyList.forEach((k) => {
            if (localStorageMap[k] !== undefined) {
              changes[k] = { oldValue: localStorageMap[k], newValue: undefined };
              delete localStorageMap[k];
            }
          });
          if (Object.keys(changes).length > 0) {
            storageOnChangedListeners.forEach((fn) => fn(changes, 'local'));
          }
          if (cb) cb();
          return Promise.resolve();
        },
        clear: (cb?: (...args: any[]) => any) => {
          Object.keys(localStorageMap).forEach((k) => delete localStorageMap[k]);
          if (cb) cb();
          return Promise.resolve();
        },
      },
      sync: {
        get: (keys: any, cb: (...args: any[]) => any) => {
          const res: Record<string, any> = {};
          const keyList = Array.isArray(keys) ? keys : [keys];
          keyList.forEach((k) => {
            if (syncStorageMap[k] !== undefined) res[k] = syncStorageMap[k];
          });
          if (cb) cb(res);
          return Promise.resolve(res);
        },
        set: (items: Record<string, any>, cb?: (...args: any[]) => any) => {
          const changes: Record<string, { oldValue: any; newValue: any }> = {};
          Object.keys(items).forEach((k) => {
            changes[k] = { oldValue: syncStorageMap[k], newValue: items[k] };
            syncStorageMap[k] = items[k];
          });
          storageOnChangedListeners.forEach((fn) => fn(changes, 'sync'));
          if (cb) cb();
          return Promise.resolve();
        },
        clear: (cb?: (...args: any[]) => any) => {
          Object.keys(syncStorageMap).forEach((k) => delete syncStorageMap[k]);
          if (cb) cb();
          return Promise.resolve();
        },
      },
      onChanged: {
        _listeners: storageOnChangedListeners,
        addListener: (fn: (...args: any[]) => any) => {
          storageOnChangedListeners.push(fn);
        },
        removeListener: (fn: (...args: any[]) => any) => {
          const idx = storageOnChangedListeners.indexOf(fn);
          if (idx !== -1) storageOnChangedListeners.splice(idx, 1);
        },
      },
    },
    action: {
      _badgeText: '',
      _badgeColor: '',
      setBadgeText: ({ text }: { text: string }) => {
        mockChrome.action._badgeText = text;
      },
      setBadgeBackgroundColor: ({ color }: { color: string }) => {
        mockChrome.action._badgeColor = color;
      },
    },
    alarms: {
      _alarms: alarmsMap,
      create: (name: string, alarmInfo: any) => {
        alarmsMap[name] = { name, ...alarmInfo };
      },
      clear: (name: string, cb?: (...args: any[]) => any) => {
        const existed = Object.prototype.hasOwnProperty.call(alarmsMap, name);
        delete alarmsMap[name];
        if (cb) cb(existed);
        return Promise.resolve(existed);
      },
      get: (name: string, cb: (...args: any[]) => any) => {
        if (cb) cb(alarmsMap[name] || undefined);
        return Promise.resolve(alarmsMap[name] || undefined);
      },
      onAlarm: {
        _listeners: [] as Array<(...args: any[]) => any>,
        addListener: (fn: (...args: any[]) => any) => {
          mockChrome.alarms.onAlarm._listeners.push(fn);
        },
        _trigger: (alarm: any) => {
          mockChrome.alarms.onAlarm._listeners.forEach((fn: (...args: any[]) => any) => fn(alarm));
        },
      },
    },
    permissions: {
      _grantedPermissions: new Set<string>(),
      _requestResult: true,
      contains: (perms: { permissions?: string[] }, cb?: (...args: any[]) => any) => {
        const requested = (perms && perms.permissions) || [];
        const hasAll = requested.every((p) => mockChrome.permissions._grantedPermissions.has(p));
        if (cb) cb(hasAll);
        return Promise.resolve(hasAll);
      },
      request: (perms: { permissions?: string[] }, cb?: (...args: any[]) => any) => {
        const granted = Boolean(mockChrome.permissions._requestResult);
        if (granted && perms && Array.isArray(perms.permissions)) {
          perms.permissions.forEach((p) => mockChrome.permissions._grantedPermissions.add(p));
        }
        if (cb) cb(granted);
        return Promise.resolve(granted);
      },
    },
    notifications: {
      _created: [] as Array<{ id: string; options: any }>,
      _cleared: [] as string[],
      create: (id: string, options: any, cb?: (...args: any[]) => any) => {
        const notifId = id || 'notif_' + (mockChrome.notifications._created.length + 1);
        mockChrome.notifications._created.push({ id: notifId, options });
        if (cb) cb(notifId);
        return Promise.resolve(notifId);
      },
      clear: (id: string, cb?: (...args: any[]) => any) => {
        mockChrome.notifications._cleared.push(id);
        if (cb) cb(true);
        return Promise.resolve(true);
      },
      onClicked: {
        _listeners: [] as Array<(...args: any[]) => any>,
        addListener: (fn: (...args: any[]) => any) => {
          mockChrome.notifications.onClicked._listeners.push(fn);
        },
        _trigger: (notificationId: string) => {
          mockChrome.notifications.onClicked._listeners.forEach((fn: (...args: any[]) => any) =>
            fn(notificationId)
          );
        },
      },
      onButtonClicked: {
        _listeners: [] as Array<(...args: any[]) => any>,
        addListener: (fn: (...args: any[]) => any) => {
          mockChrome.notifications.onButtonClicked._listeners.push(fn);
        },
        _trigger: (notificationId: string, buttonIndex: number) => {
          mockChrome.notifications.onButtonClicked._listeners.forEach(
            (fn: (...args: any[]) => any) => fn(notificationId, buttonIndex)
          );
        },
      },
    },
    windows: {
      _focusedWindowId: null as number | null,
      update: (windowId: number, updateInfo: any, cb?: (...args: any[]) => any) => {
        if (updateInfo && updateInfo.focused) {
          mockChrome.windows._focusedWindowId = windowId;
        }
        if (cb) cb({ id: windowId, ...updateInfo });
      },
    },
    tabs: {
      create: ({ url }: { url: string }, cb?: (...args: any[]) => any) => {
        openedUrls.push(url);
        const tab = { id: 99, url, active: true };
        if (cb) cb(tab);
        return Promise.resolve(tab);
      },
      update: (tabId: number, updateProps: any, cb?: (...args: any[]) => any) => {
        const updated = { id: tabId, ...updateProps };
        if (cb) cb(updated);
        return Promise.resolve(updated);
      },
      query: (queryInfo: any, cb: (...args: any[]) => any) => {
        const tabs = mockChrome.tabs._mockTabs || [
          { id: 1, windowId: 10, url: 'https://calendar.google.com/calendar/u/0/r' },
        ];
        if (cb) cb(tabs);
        return Promise.resolve(tabs);
      },
      getCurrent: (cb?: (...args: any[]) => any) => {
        const currentTab = mockChrome.tabs._currentTab;
        if (cb) cb(currentTab);
        return Promise.resolve(currentTab);
      },
      _currentTab: {
        id: 1,
        windowId: 10,
        url: 'chrome-extension://lhifmijfheppabhbjphipdeafeklnpnn/popup/popup.html',
      } as any,
      sendMessage: (tabId: number, message: any, cb?: (...args: any[]) => any) => {
        if (mockChrome.tabs._messageHandler) {
          const res = mockChrome.tabs._messageHandler(tabId, message);
          if (cb) cb(res);
          return Promise.resolve(res);
        }
        if (cb) cb({ ok: true, celebrations: [] });
        return Promise.resolve({ ok: true, celebrations: [] });
      },
      _mockTabs: [{ id: 1, windowId: 10, url: 'https://calendar.google.com/calendar/u/0/r' }],
      _messageHandler: null,
    },
    identity: {
      getAuthToken: (options: any, cb: (...args: any[]) => any) => {
        if (mockChrome.identity._authError) {
          mockChrome.runtime.lastError = mockChrome.identity._authError;
          if (cb) cb(null);
          return;
        }
        mockChrome.runtime.lastError = null;
        const token =
          mockChrome.identity._mockToken !== undefined
            ? mockChrome.identity._mockToken
            : 'mock-valid-google-token';
        if (cb) cb(token);
      },
      launchWebAuthFlow: (details: any, cb: (...args: any[]) => any) => {
        if (mockChrome.identity._webAuthError) {
          mockChrome.runtime.lastError = mockChrome.identity._webAuthError;
          if (cb) cb(null);
          return;
        }
        mockChrome.runtime.lastError = null;
        if (cb) cb(mockChrome.identity._webAuthResponseUrl || null);
      },
      removeCachedAuthToken: (details: { token: string }, cb?: (...args: any[]) => any) => {
        mockChrome.identity._removedTokens.push(details.token);
        if (cb) cb();
      },
      getRedirectURL: () => 'https://lhifmijfheppabhbjphipdeafeklnpnn.chromiumapp.org/',
      _mockToken: 'mock-valid-google-token' as string | null,
      _authError: null as any,
      _webAuthResponseUrl: null as string | null,
      _webAuthError: null as any,
      _removedTokens: [] as string[],
    },
    runtime: {
      id: 'lhifmijfheppabhbjphipdeafeklnpnn',
      lastError: null as any,
      getURL: (relativePath: string) =>
        'chrome-extension://lhifmijfheppabhbjphipdeafeklnpnn/' +
        String(relativePath || '').replace(/^\/+/, ''),
      sendMessage: (message: any, cb?: (...args: any[]) => any) => {
        if (mockChrome.runtime._sendMessageHandler) {
          mockChrome.runtime._sendMessageHandler(message, cb);
          return;
        }
        if (cb) cb(null);
      },
      _sendMessageHandler: null as ((...args: any[]) => any) | null,
      onInstalled: {
        _listeners: [] as Array<(...args: any[]) => any>,
        addListener: (fn: (...args: any[]) => any) => {
          mockChrome.runtime.onInstalled._listeners.push(fn);
        },
        _trigger: (details: any) => {
          mockChrome.runtime.onInstalled._listeners.forEach((fn: (...args: any[]) => any) =>
            fn(details)
          );
        },
      },
      onStartup: {
        _listeners: [] as Array<(...args: any[]) => any>,
        addListener: (fn: (...args: any[]) => any) => {
          mockChrome.runtime.onStartup._listeners.push(fn);
        },
        _trigger: () => {
          mockChrome.runtime.onStartup._listeners.forEach((fn: (...args: any[]) => any) => fn());
        },
      },
      onMessage: {
        _listeners: [] as Array<(...args: any[]) => any>,
        addListener: (fn: (...args: any[]) => any) => {
          mockChrome.runtime.onMessage._listeners.push(fn);
        },
        removeListener: (fn: (...args: any[]) => any) => {
          const idx = mockChrome.runtime.onMessage._listeners.indexOf(fn);
          if (idx !== -1) mockChrome.runtime.onMessage._listeners.splice(idx, 1);
        },
        _trigger: (message: any, sender: any, sendResponse: (...args: any[]) => any) => {
          let handled = false;
          mockChrome.runtime.onMessage._listeners.forEach((fn: (...args: any[]) => any) => {
            const res = fn(message, sender, sendResponse);
            if (res === true) handled = true;
          });
          return handled;
        },
      },
    },
  };

  (global as any).document = doc;
  (global as any).window = mockWindow;
  (global as any).MutationObserver = MockMutationObserver;
  (global as any).chrome = mockChrome;
  (global as any).HTMLElement = MockElement;

  return {
    document: doc,
    window: mockWindow,
    chrome: mockChrome,
    openedUrls,
  };
}
