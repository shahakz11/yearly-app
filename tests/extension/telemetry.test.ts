describe('Chrome Extension Telemetry Suite (extension/core/telemetry.js)', () => {
  let mockStorageStore: Record<string, any> = {};
  let Telemetry: any;

  beforeEach(() => {
    mockStorageStore = {};

    (global as any).chrome = {
      storage: {
        local: {
          get: jest.fn((keys: string[], callback: (res: any) => void) => {
            const result: Record<string, any> = {};
            keys.forEach((k) => {
              if (mockStorageStore[k] !== undefined) {
                result[k] = mockStorageStore[k];
              }
            });
            callback(result);
          }),
          set: jest.fn((items: Record<string, any>, callback?: () => void) => {
            Object.assign(mockStorageStore, items);
            if (callback) callback();
          }),
        },
      },
    };

    Telemetry = require('../../extension/core/telemetry.js');
    Telemetry.clearStoredLogs();
  });

  afterEach(() => {
    delete (global as any).chrome;
  });

  it('generates structured log entries with traceId and redacts PII metadata', () => {
    const entry = Telemetry.log('INFO', 'ContentScript', 'Injected badge for event', {
      recipient: 'Alex',
      confidence: 0.95,
    });

    expect(entry).toBeDefined();
    expect(entry.traceId).toBeDefined();
    expect(entry.severity).toBe('INFO');
    expect(entry.component).toBe('ContentScript');
    expect(entry.message).toBe('Injected badge for event');
    expect(entry.meta.recipient).toBe('[REDACTED_NAME]');
    expect(entry.meta.confidence).toBe(0.95);
  });

  it('captures errors and normalizes stack trace', () => {
    const testErr = new Error('Selector not found');
    const entry = Telemetry.captureError('DOMInjector', testErr, { selector: '.event-chip' });

    expect(entry.severity).toBe('ERROR');
    expect(entry.error).toBeDefined();
    expect(entry.error.name).toBe('Error');
    expect(entry.error.message).toBe('Selector not found');
    expect(entry.error.stack).toBeDefined();
  });

  it('measures synchronous function duration and logs completion', () => {
    const result = Telemetry.measure('PerformanceTest', 'matrixMath', () => {
      let sum = 0;
      for (let i = 0; i < 1000; i++) sum += i;
      return sum;
    });

    expect(result).toBe(499500);
  });

  it('measures asynchronous promise duration and logs completion', async () => {
    const result = await Telemetry.measureAsync('AsyncTest', 'asyncOperation', async () => {
      return 'done';
    });

    expect(result).toBe('done');
  });

  it('buffers logs and persists them into chrome.storage.local', async () => {
    for (let i = 0; i < 6; i++) {
      Telemetry.log('INFO', 'TestBatch', `Message #${i}`);
    }

    await Telemetry.flush();
    const stored = await Telemetry.getStoredLogs();
    expect(stored.length).toBeGreaterThan(0);
    expect(mockStorageStore[Telemetry.LOGS_STORAGE_KEY]).toBeDefined();
  });

  it('exports diagnostic data as a valid formatted JSON string', async () => {
    Telemetry.log('ERROR', 'NetworkModule', 'Failed to reach FloristOne API');
    await Telemetry.flush();

    const jsonStr = await Telemetry.exportDiagnosticsJson();
    expect(typeof jsonStr).toBe('string');

    const parsed = JSON.parse(jsonStr);
    expect(parsed.exportedAt).toBeDefined();
    expect(parsed.environment).toBeDefined();
    expect(parsed.logCount).toBeGreaterThan(0);
    expect(Array.isArray(parsed.logs)).toBe(true);
  });

  it('keeps ERROR and CRITICAL logs strictly local and never POSTs to remote endpoints', async () => {
    const fetchMock = jest.fn();
    (global as any).fetch = fetchMock;

    try {
      Telemetry.log('ERROR', 'Storage', 'Simulated local error');
      Telemetry.log('CRITICAL', 'Auth', 'Simulated critical error');
      await Telemetry.flush();

      expect(fetchMock).not.toHaveBeenCalled();
      const stored = await Telemetry.getStoredLogs();
      expect(stored.some((entry: any) => entry.severity === 'ERROR')).toBe(true);
      expect(stored.some((entry: any) => entry.severity === 'CRITICAL')).toBe(true);
    } finally {
      delete (global as any).fetch;
    }
  });

  it('redacts celebrant names, event titles, emails, and query URLs in stored logs and exportDiagnosticsJson', async () => {
    const prevWindow = (global as any).window;
    (global as any).window = {
      location: {
        href: 'https://calendar.google.com/calendar/u/0/r/eventedit/abc?eid=secretValue&pli=1#frag',
      },
    };

    try {
      Telemetry.log(
        'ERROR',
        'ContentScript',
        "Failed parsing Marcus Vance's Birthday for marcus.vance@example.com at https://calendar.google.com/calendar/r?eid=123",
        {
          recipientName: 'Marcus Vance',
          eventTitle: "Marcus Vance's Birthday",
          email: 'marcus.vance@example.com',
          durationMs: 42,
        },
        new Error('Error handling Marcus Vance (marcus.vance@example.com)')
      );
      await Telemetry.flush();

      const jsonStr = await Telemetry.exportDiagnosticsJson();
      const parsed = JSON.parse(jsonStr);

      expect(parsed.environment.url).toBe(
        'https://calendar.google.com/calendar/u/0/r/eventedit/abc'
      );
      expect(parsed.environment.url).not.toContain('?');
      expect(parsed.environment.url).not.toContain('#');
      expect(jsonStr).not.toContain('Marcus Vance');
      expect(jsonStr).not.toContain('marcus.vance@example.com');
      expect(jsonStr).not.toContain('eid=secretValue');
      expect(jsonStr).not.toContain('eid=123');
      expect(parsed.logs[0].meta.recipientName).toBe('[REDACTED_NAME]');
      expect(parsed.logs[0].meta.eventTitle).toBe('[REDACTED_TITLE]');
      expect(parsed.logs[0].meta.email).toBe('[REDACTED_EMAIL]');
      expect(parsed.logs[0].meta.durationMs).toBe(42);
    } finally {
      if (prevWindow === undefined) {
        delete (global as any).window;
      } else {
        (global as any).window = prevWindow;
      }
    }
  });

  it('builds authenticated, redacted telemetry payloads via buildAuthenticatedTelemetryPayload', () => {
    const payload = Telemetry.buildAuthenticatedTelemetryPayload(
      [
        {
          severity: 'ERROR',
          component: 'Popup',
          message: "Error on Clara Oswald's Birthday (clara@example.com)",
          meta: { recipientName: 'Clara Oswald' },
        },
      ],
      'shared-secret-123'
    );

    expect(payload.action).toBe('telemetry');
    expect(payload.token).toBe('shared-secret-123');
    expect(payload.logs).toHaveLength(1);
    expect(JSON.stringify(payload.logs)).not.toContain('Clara Oswald');
    expect(JSON.stringify(payload.logs)).not.toContain('clara@example.com');
  });

  it('logs privacy-safe outbound clicks stripping all PII fields and persists asynchronously', async () => {
    const entry = Telemetry.logOutboundClick({
      surface: 'ext_modal',
      occasion: 'birthday',
      slot: 'slot1',
      actionType: 'order',
      sku: 'B07',
      // PII fields that MUST be stripped
      recipientName: 'Sarah Connor',
      eventTitle: "Sarah's 40th Birthday",
      email: 'sarah@example.com',
      eventId: 'evt-secret-123',
    });

    expect(entry.component).toBe('AffiliateClick');
    expect(entry.timestamp).toBeDefined();
    expect(entry.meta).toEqual({
      eventType: 'outbound_click',
      surface: 'ext_modal',
      occasion: 'birthday',
      slot: 'slot1',
      actionType: 'order',
      sku: 'B07',
    });

    const serialized = JSON.stringify(entry);
    expect(serialized).not.toContain('Sarah');
    expect(serialized).not.toContain('sarah@example.com');
    expect(serialized).not.toContain('evt-secret-123');
    expect(serialized).not.toContain('40th');

    await new Promise((resolve) => setTimeout(resolve, 0));
    const stored = await Telemetry.getStoredLogs();
    expect(stored.some((e: any) => e.component === 'AffiliateClick' && e.meta.sku === 'B07')).toBe(
      true
    );
  });

  it('includes grouped outbound click counts in exportDiagnosticsJson without breaking error logs', async () => {
    Telemetry.log('ERROR', 'Storage', 'Existing error log');
    Telemetry.logOutboundClick({
      surface: 'ext_modal',
      occasion: 'birthday',
      slot: 'slot1',
      actionType: 'order',
      sku: 'B07',
    });
    Telemetry.logOutboundClick({
      surface: 'ext_modal',
      occasion: 'birthday',
      slot: 'slot1',
      actionType: 'order',
      sku: 'B07',
    });
    Telemetry.logOutboundClick({
      surface: 'ext_popup',
      occasion: 'anniversary',
      slot: 'browse',
      actionType: 'browse',
      sku: null,
    });

    const jsonStr = await Telemetry.exportDiagnosticsJson();
    const parsed = JSON.parse(jsonStr);

    expect(parsed.outboundClicks).toEqual({
      total: 3,
      bySurface: { ext_modal: 2, ext_popup: 1 },
      byOccasion: { birthday: 2, anniversary: 1 },
      bySlot: { slot1: 2, browse: 1 },
      byGroup: {
        ext_modal__birthday__slot1: 2,
        ext_popup__anniversary__browse: 1,
      },
    });
    expect(
      parsed.logs.some((l: any) => l.severity === 'ERROR' && l.message === 'Existing error log')
    ).toBe(true);
  });

  it('flushes single ERROR and CRITICAL log entries immediately without waiting for 5 buffered entries', async () => {
    Telemetry.log('ERROR', 'PopupController', 'Immediate error failure');
    let stored = await Telemetry.getStoredLogs();
    expect(stored).toHaveLength(1);
    expect(stored[0].severity).toBe('ERROR');
    expect(stored[0].message).toBe('Immediate error failure');

    Telemetry.log('CRITICAL', 'AuthEngine', 'Immediate critical failure');
    stored = await Telemetry.getStoredLogs();
    expect(stored).toHaveLength(2);
    expect(stored[1].severity).toBe('CRITICAL');
    expect(stored[1].message).toBe('Immediate critical failure');
  });

  it('flushes buffered INFO and WARN entries on pagehide and visibilitychange to hidden', async () => {
    const windowListeners: Record<string, Array<(...args: any[]) => void>> = {};
    const documentListeners: Record<string, Array<(...args: any[]) => void>> = {};
    const prevWindow = (global as any).window;
    const prevDocument = (global as any).document;

    (global as any).window = {
      location: { href: 'chrome-extension://test/popup/popup.html' },
      addEventListener: jest.fn((event: string, fn: (...args: any[]) => void) => {
        windowListeners[event] = windowListeners[event] || [];
        windowListeners[event].push(fn);
      }),
    };
    (global as any).document = {
      visibilityState: 'visible',
      addEventListener: jest.fn((event: string, fn: (...args: any[]) => void) => {
        documentListeners[event] = documentListeners[event] || [];
        documentListeners[event].push(fn);
      }),
    };

    try {
      jest.resetModules();
      const BrowserTelemetry = require('../../extension/core/telemetry.js');
      await BrowserTelemetry.clearStoredLogs();

      // Buffered INFO entry should not flush yet (< 5 entries)
      BrowserTelemetry.log('INFO', 'Popup', 'Opened settings drawer');
      expect(mockStorageStore[BrowserTelemetry.LOGS_STORAGE_KEY] || []).toHaveLength(0);

      // pagehide should flush buffered logs immediately
      expect(windowListeners.pagehide).toBeDefined();
      windowListeners.pagehide.forEach((fn) => fn());
      expect(mockStorageStore[BrowserTelemetry.LOGS_STORAGE_KEY]).toHaveLength(1);
      expect(mockStorageStore[BrowserTelemetry.LOGS_STORAGE_KEY][0].message).toBe(
        'Opened settings drawer'
      );

      // Buffered WARN entry should not flush on visible visibilitychange, but MUST flush on hidden
      BrowserTelemetry.log('WARN', 'Popup', 'Slow render detected');
      expect(mockStorageStore[BrowserTelemetry.LOGS_STORAGE_KEY]).toHaveLength(1);

      expect(documentListeners.visibilitychange).toBeDefined();
      documentListeners.visibilitychange.forEach((fn) => fn());
      expect(mockStorageStore[BrowserTelemetry.LOGS_STORAGE_KEY]).toHaveLength(1);

      (global as any).document.visibilityState = 'hidden';
      documentListeners.visibilitychange.forEach((fn) => fn());
      expect(mockStorageStore[BrowserTelemetry.LOGS_STORAGE_KEY]).toHaveLength(2);
      expect(mockStorageStore[BrowserTelemetry.LOGS_STORAGE_KEY][1].severity).toBe('WARN');
    } finally {
      if (prevWindow === undefined) delete (global as any).window;
      else (global as any).window = prevWindow;
      if (prevDocument === undefined) delete (global as any).document;
      else (global as any).document = prevDocument;
    }
  });

  it('defaults surface to extension_background and attaches self error and unhandledrejection listeners in MV3 service worker contexts', async () => {
    const selfListeners: Record<string, Array<(...args: any[]) => void>> = {};
    const prevWindow = (global as any).window;
    const prevSelf = (global as any).self;

    delete (global as any).window;
    (global as any).self = {
      addEventListener: jest.fn((event: string, fn: (...args: any[]) => void) => {
        selfListeners[event] = selfListeners[event] || [];
        selfListeners[event].push(fn);
      }),
    };

    try {
      jest.resetModules();
      const WorkerTelemetry = require('../../extension/core/telemetry.js');
      await WorkerTelemetry.clearStoredLogs();

      const infoEntry = WorkerTelemetry.log('INFO', 'BackgroundSync', 'Alarm fired');
      expect(infoEntry.surface).toBe('extension_background');

      expect(selfListeners.error).toBeDefined();
      expect(selfListeners.unhandledrejection).toBeDefined();

      selfListeners.error.forEach((fn) =>
        fn({
          error: new Error('Worker crash for alice@example.com'),
          filename: 'background.js',
          lineno: 42,
          colno: 7,
        })
      );
      selfListeners.unhandledrejection.forEach((fn) =>
        fn({ reason: new Error('Unhandled background promise failure') })
      );

      const stored = await WorkerTelemetry.getStoredLogs();
      expect(stored.some((e: any) => e.component === 'ServiceWorkerGlobal')).toBe(true);
      expect(stored.some((e: any) => e.component === 'ServiceWorkerUnhandledPromise')).toBe(true);
      expect(
        stored
          .filter(
            (e: any) =>
              e.component === 'ServiceWorkerGlobal' ||
              e.component === 'ServiceWorkerUnhandledPromise'
          )
          .every((e: any) => e.surface === 'extension_background')
      ).toBe(true);
      expect(JSON.stringify(stored)).not.toContain('alice@example.com');
    } finally {
      if (prevWindow !== undefined) (global as any).window = prevWindow;
      if (prevSelf === undefined) delete (global as any).self;
      else (global as any).self = prevSelf;
    }
  });

  it('logs high-latency warnings and rethrows errors in measure() and measureAsync()', async () => {
    const perfSpy = jest.spyOn(performance, 'now');
    try {
      // Simulate >300ms synchronous latency
      perfSpy.mockReturnValueOnce(100).mockReturnValueOnce(450);
      const val = Telemetry.measure('PerfSync', 'slowOp', () => 42);
      expect(val).toBe(42);

      // Simulate synchronous throw
      perfSpy.mockReturnValueOnce(100).mockReturnValueOnce(120);
      expect(() =>
        Telemetry.measure('PerfSync', 'failingOp', () => {
          throw new Error('sync boom');
        })
      ).toThrow('sync boom');

      // Simulate >500ms async latency
      perfSpy.mockReturnValueOnce(200).mockReturnValueOnce(800);
      const asyncVal = await Telemetry.measureAsync('PerfAsync', 'slowAsyncOp', async () => 'ok');
      expect(asyncVal).toBe('ok');

      // Simulate async rejection
      perfSpy.mockReturnValueOnce(200).mockReturnValueOnce(240);
      await expect(
        Telemetry.measureAsync('PerfAsync', 'failingAsyncOp', async () => {
          throw new Error('async boom');
        })
      ).rejects.toThrow('async boom');

      await Telemetry.flush();
      const stored = await Telemetry.getStoredLogs();
      expect(stored.some((e: any) => e.severity === 'WARN' && e.message.includes('slowOp'))).toBe(
        true
      );
      expect(
        stored.some((e: any) => e.severity === 'ERROR' && e.message.includes('sync boom'))
      ).toBe(true);
      expect(
        stored.some((e: any) => e.severity === 'WARN' && e.message.includes('slowAsyncOp'))
      ).toBe(true);
      expect(
        stored.some((e: any) => e.severity === 'ERROR' && e.message.includes('async boom'))
      ).toBe(true);
    } finally {
      perfSpy.mockRestore();
    }
  });

  it('handles missing chrome.storage.local gracefully and summarizes empty/non-click logs safely', async () => {
    delete (global as any).chrome;
    Telemetry.log('INFO', 'NoStorage', 'Buffered without chrome.storage');
    await Telemetry.flush();
    const logs = await Telemetry.getStoredLogs();
    expect(Array.isArray(logs)).toBe(true);

    const emptySummary = Telemetry.summarizeOutboundClicks(null);
    expect(emptySummary.total).toBe(0);

    const mixedSummary = Telemetry.summarizeOutboundClicks([
      null,
      { component: 'Other', meta: {} },
      {
        component: 'AffiliateClick',
        surface: 'ext_popup',
        meta: { eventType: 'outbound_click', occasion: 'birthday', slot: 'slot2' },
      },
    ]);
    expect(mixedSummary.total).toBe(1);
    expect(mixedSummary.bySurface.ext_popup).toBe(1);
    expect(mixedSummary.bySlot.slot2).toBe(1);
  });

  it('ignores host-page errors and stackless unhandled rejections on calendar.google.com while capturing extension-origin errors', async () => {
    const windowListeners: Record<string, Array<(...args: any[]) => void>> = {};
    const prevWindow = (global as any).window;
    const prevRuntime = (global as any).chrome.runtime;

    (global as any).chrome.runtime = { id: 'yearly-test-ext-id' };
    (global as any).window = {
      location: {
        protocol: 'https:',
        href: 'https://calendar.google.com/calendar/u/0/r',
      },
      addEventListener: jest.fn((event: string, fn: (...args: any[]) => void) => {
        windowListeners[event] = windowListeners[event] || [];
        windowListeners[event].push(fn);
      }),
    };

    try {
      jest.resetModules();
      const HostTelemetry = require('../../extension/core/telemetry.js');
      await HostTelemetry.clearStoredLogs();

      // 1. Unrelated Google Calendar host error -> ignored
      const hostErr = new Error('Calendar host internal error');
      hostErr.stack =
        'Error: Calendar host internal error\n    at foo (https://calendar.google.com/app.js:10:2)';
      windowListeners.error.forEach((fn) =>
        fn({
          error: hostErr,
          message: hostErr.message,
          filename: 'https://calendar.google.com/app.js',
          lineno: 10,
          colno: 2,
        })
      );

      // 2. Other Chrome extension error -> ignored
      const otherExtErr = new Error('Other extension error');
      otherExtErr.stack =
        'Error: Other extension error\n    at bar (chrome-extension://other-ext-id/content.js:5:1)';
      windowListeners.error.forEach((fn) =>
        fn({
          error: otherExtErr,
          message: otherExtErr.message,
          filename: 'chrome-extension://other-ext-id/content.js',
          lineno: 5,
          colno: 1,
        })
      );

      // 3. Host-page unhandled rejection -> ignored
      const hostRej = new Error('Host promise rejection');
      hostRej.stack =
        'Error: Host promise rejection\n    at baz (https://calendar.google.com/main.js:88:3)';
      windowListeners.unhandledrejection.forEach((fn) => fn({ reason: hostRej }));

      // 4. Stackless unhandled rejections on host page -> dropped
      windowListeners.unhandledrejection.forEach((fn) => fn({ reason: 'plain string rejection' }));
      const stacklessErr = new Error('No stack rejection');
      stacklessErr.stack = '';
      windowListeners.unhandledrejection.forEach((fn) => fn({ reason: stacklessErr }));

      let stored = await HostTelemetry.getStoredLogs();
      expect(stored).toHaveLength(0);

      // 5. Extension-origin error matched by filename -> captured
      const extFileErr = new Error('Content badge render failure');
      extFileErr.stack = '';
      windowListeners.error.forEach((fn) =>
        fn({
          error: extFileErr,
          message: extFileErr.message,
          filename: 'chrome-extension://yearly-test-ext-id/content/content.js',
          lineno: 42,
          colno: 8,
        })
      );

      // 6. Extension-origin error matched by stack trace -> captured
      const extStackErr = new Error('Dialog controller failure');
      extStackErr.stack =
        'Error: Dialog controller failure\n    at open (chrome-extension://yearly-test-ext-id/content/dialogController.js:18:4)';
      windowListeners.error.forEach((fn) =>
        fn({
          error: extStackErr,
          message: extStackErr.message,
          filename: '',
          lineno: 18,
          colno: 4,
        })
      );

      // 7. Extension-origin unhandled rejection -> captured
      const extRej = new Error('Async extension failure');
      extRej.stack =
        'Error: Async extension failure\n    at run (chrome-extension://yearly-test-ext-id/core/CoreEngine.js:55:2)';
      windowListeners.unhandledrejection.forEach((fn) => fn({ reason: extRej }));

      stored = await HostTelemetry.getStoredLogs();
      expect(stored).toHaveLength(3);
      expect(stored.map((e: any) => e.message)).toEqual([
        'Content badge render failure',
        'Dialog controller failure',
        'Async extension failure',
      ]);
      expect(stored.every((e: any) => e.surface === 'extension_content')).toBe(true);
    } finally {
      if (prevWindow === undefined) delete (global as any).window;
      else (global as any).window = prevWindow;
      if (prevRuntime === undefined) delete (global as any).chrome.runtime;
      else (global as any).chrome.runtime = prevRuntime;
    }
  });

  it('keeps full error and unhandledrejection capture active on chrome-extension: pages', async () => {
    const windowListeners: Record<string, Array<(...args: any[]) => void>> = {};
    const prevWindow = (global as any).window;
    const prevRuntime = (global as any).chrome.runtime;

    (global as any).chrome.runtime = { id: 'yearly-test-ext-id' };
    (global as any).window = {
      location: {
        protocol: 'chrome-extension:',
        href: 'chrome-extension://yearly-test-ext-id/popup/popup.html',
      },
      addEventListener: jest.fn((event: string, fn: (...args: any[]) => void) => {
        windowListeners[event] = windowListeners[event] || [];
        windowListeners[event].push(fn);
      }),
    };

    try {
      jest.resetModules();
      const PopupTelemetry = require('../../extension/core/telemetry.js');
      await PopupTelemetry.clearStoredLogs();

      windowListeners.error.forEach((fn) =>
        fn({
          error: new Error('Popup runtime error'),
          message: 'Popup runtime error',
          filename: '',
        })
      );
      windowListeners.unhandledrejection.forEach((fn) =>
        fn({ reason: 'Popup string promise rejection' })
      );

      const stored = await PopupTelemetry.getStoredLogs();
      expect(stored).toHaveLength(2);
      expect(stored[0].component).toBe('WindowGlobal');
      expect(stored[0].message).toBe('Popup runtime error');
      expect(stored[1].component).toBe('UnhandledPromise');
      expect(stored[1].message).toBe('Popup string promise rejection');
    } finally {
      if (prevWindow === undefined) delete (global as any).window;
      else (global as any).window = prevWindow;
      if (prevRuntime === undefined) delete (global as any).chrome.runtime;
      else (global as any).chrome.runtime = prevRuntime;
    }
  });

  describe('flush() error recovery and concurrent waiters', () => {
    beforeEach(() => {
      (global as any).chrome.storage.local.get.mockClear();
      (global as any).chrome.storage.local.set.mockClear();
    });

    it('releases isFlushing, preserves batch, and keeps exportDiagnosticsJson unblocked when storage.get throws synchronously', async () => {
      const storageLocal = (global as any).chrome.storage.local;
      Telemetry.log('INFO', 'FlushTest', 'First entry before get throw');

      storageLocal.get.mockImplementationOnce(() => {
        throw new Error('storage.get sync failure');
      });

      await Telemetry.flush();
      expect(storageLocal.get).toHaveBeenCalledTimes(1);
      expect(storageLocal.set).not.toHaveBeenCalled();

      // Next flush / exportDiagnosticsJson should succeed and persist the preserved entry
      const jsonStr = await Telemetry.exportDiagnosticsJson();
      const parsed = JSON.parse(jsonStr);
      expect(parsed.logs.some((e: any) => e.message === 'First entry before get throw')).toBe(true);
    });

    it('re-queues batch without immediate retry when storage.get reports chrome.runtime.lastError', async () => {
      const storageLocal = (global as any).chrome.storage.local;
      let lastErrorReads = 0;
      (global as any).chrome.runtime = {
        get lastError() {
          lastErrorReads += 1;
          return { message: 'Storage get failed' };
        },
      };

      Telemetry.log('INFO', 'FlushTest', 'Entry preserved on get lastError');

      await Telemetry.flush();
      expect(lastErrorReads).toBeGreaterThan(0);
      expect(storageLocal.get).toHaveBeenCalledTimes(1);
      expect(storageLocal.set).not.toHaveBeenCalled();

      // Clear runtime error and verify the re-queued entry flushes on next trigger
      delete (global as any).chrome.runtime;
      await Telemetry.flush();
      const stored = await Telemetry.getStoredLogs();
      expect(stored.some((e: any) => e.message === 'Entry preserved on get lastError')).toBe(true);
    });

    it('settles concurrent flush waiters and preserves batch when storage.set throws synchronously', async () => {
      const storageLocal = (global as any).chrome.storage.local;
      let triggerGetCallback!: (res: any) => void;

      storageLocal.get.mockImplementationOnce((_keys: string[], cb: (res: any) => void) => {
        triggerGetCallback = cb;
      });
      storageLocal.set.mockImplementationOnce(() => {
        throw new Error('QuotaExceededError');
      });

      Telemetry.log('INFO', 'FlushTest', 'Entry before set sync throw');
      const firstFlush = Telemetry.flush();
      const secondFlush = Telemetry.flush();

      // Only one storage.get should be in flight while second caller waits
      expect(storageLocal.get).toHaveBeenCalledTimes(1);

      triggerGetCallback({});
      await Promise.all([firstFlush, secondFlush]);
      expect(storageLocal.set).toHaveBeenCalledTimes(1);

      // Subsequent flush succeeds and persists the preserved entry
      await Telemetry.flush();
      const stored = await Telemetry.getStoredLogs();
      expect(stored.some((e: any) => e.message === 'Entry before set sync throw')).toBe(true);
    });

    it('prepends failed batch ahead of newer entries and caps buffer to MAX_STORED_LOGS on storage.set lastError', async () => {
      const storageLocal = (global as any).chrome.storage.local;
      let triggerSetCallback!: () => void;

      storageLocal.set.mockImplementationOnce((_items: any, cb: () => void) => {
        triggerSetCallback = cb;
      });

      // Buffer 4 entries (below FLUSH_BATCH_SIZE=5) and start flush manually
      for (let i = 0; i < 4; i++) {
        Telemetry.log('INFO', 'CapTest', `old-${i}`);
      }
      const failedFlush = Telemetry.flush();

      // While flush is in flight, buffer 198 newer entries (total 202 > MAX_STORED_LOGS=200)
      for (let i = 0; i < 198; i++) {
        Telemetry.bufferLog({
          traceId: `t-${i}`,
          timestamp: new Date().toISOString(),
          surface: 'extension_popup',
          severity: 'INFO',
          component: 'CapTest',
          message: `new-${i}`,
          meta: {},
        });
      }

      // Complete the in-flight set with runtime.lastError; should NOT immediately retry
      (global as any).chrome.runtime = { lastError: { message: 'QUOTA_BYTES exceeded' } };
      triggerSetCallback();
      await failedFlush;
      expect(storageLocal.set).toHaveBeenCalledTimes(1);

      // Clear runtime error and flush again: should persist 200 newest entries (old-2, old-3, new-0..new-197)
      delete (global as any).chrome.runtime;
      await Telemetry.flush();
      const stored = await Telemetry.getStoredLogs();
      expect(stored).toHaveLength(200);
      expect(stored[0].message).toBe('old-2');
      expect(stored[1].message).toBe('old-3');
      expect(stored[2].message).toBe('new-0');
      expect(stored[199].message).toBe('new-197');
    });

    it('drains mid-flush buffered entries before resolving concurrent flush() callers on success', async () => {
      const storageLocal = (global as any).chrome.storage.local;
      let firstSetDone!: () => void;

      storageLocal.set.mockImplementationOnce((items: any, cb: () => void) => {
        Object.assign(mockStorageStore, items);
        firstSetDone = cb;
      });

      Telemetry.log('INFO', 'DrainTest', 'batch-1');
      const flush1 = Telemetry.flush();
      const flush2 = Telemetry.flush();

      // Buffer another entry while the first storage.set is pending
      Telemetry.log('INFO', 'DrainTest', 'batch-2');

      firstSetDone();
      await Promise.all([flush1, flush2]);

      const stored = await Telemetry.getStoredLogs();
      expect(stored.map((e: any) => e.message)).toEqual(['batch-1', 'batch-2']);
    });
  });

  describe('Service worker message routing, fallback, and enriched diagnostics export', () => {
    afterEach(() => {
      if (Telemetry && typeof Telemetry.setStorageWriter === 'function') {
        Telemetry.setStorageWriter(null);
      }
      delete (global as any).window;
      delete (global as any).self;
    });

    it('routes flush() and clearStoredLogs() through chrome.runtime.sendMessage in non-background contexts', async () => {
      (global as any).window = {
        location: { href: 'chrome-extension://test-ext/popup/popup.html' },
      };
      (global as any).chrome.storage.local.set.mockClear();

      const sentMessages: any[] = [];
      (global as any).chrome.runtime = {
        sendMessage: jest.fn((msg: any, cb: (res: any) => void) => {
          sentMessages.push(msg);
          if (msg.action === 'TELEMETRY_APPEND_LOGS') {
            const existing = mockStorageStore[Telemetry.LOGS_STORAGE_KEY] || [];
            mockStorageStore[Telemetry.LOGS_STORAGE_KEY] = existing.concat(msg.entries).slice(-200);
            cb({ ok: true, count: mockStorageStore[Telemetry.LOGS_STORAGE_KEY].length });
            return;
          }
          if (msg.action === 'TELEMETRY_CLEAR_LOGS') {
            mockStorageStore[Telemetry.LOGS_STORAGE_KEY] = [];
            cb({ ok: true });
            return;
          }
          cb({ ok: false });
        }),
      };

      Telemetry.log('INFO', 'Popup', 'Routed popup event');
      await Telemetry.flush();

      expect(sentMessages.some((m) => m.action === 'TELEMETRY_APPEND_LOGS')).toBe(true);
      expect((global as any).chrome.storage.local.set).not.toHaveBeenCalled();
      expect(mockStorageStore[Telemetry.LOGS_STORAGE_KEY]).toHaveLength(1);
      expect(mockStorageStore[Telemetry.LOGS_STORAGE_KEY][0].message).toBe('Routed popup event');

      await Telemetry.clearStoredLogs();
      expect(sentMessages.some((m) => m.action === 'TELEMETRY_CLEAR_LOGS')).toBe(true);
      expect(mockStorageStore[Telemetry.LOGS_STORAGE_KEY]).toEqual([]);
    });

    it('falls back safely to direct chrome.storage.local writes when sendMessage returns runtime.lastError or throws', async () => {
      (global as any).window = {
        location: { href: 'https://calendar.google.com/calendar/u/0/r' },
      };

      // Case 1: runtime.lastError
      (global as any).chrome.runtime = {
        lastError: null as any,
        sendMessage: jest.fn((_msg: any, cb: (res: any) => void) => {
          (global as any).chrome.runtime.lastError = {
            message: 'Could not establish connection. Receiving end does not exist.',
          };
          cb(undefined);
          (global as any).chrome.runtime.lastError = null;
        }),
      };

      Telemetry.log('INFO', 'ContentScript', 'Fallback on runtime error');
      await Telemetry.flush();

      let stored = await Telemetry.getStoredLogs();
      expect(stored.map((e: any) => e.message)).toContain('Fallback on runtime error');

      // Case 2: sendMessage throws synchronously
      (global as any).chrome.runtime.sendMessage = jest.fn(() => {
        throw new Error('Extension context invalidated');
      });

      Telemetry.log('INFO', 'ContentScript', 'Fallback on sendMessage throw');
      await Telemetry.flush();

      stored = await Telemetry.getStoredLogs();
      expect(stored.map((e: any) => e.message)).toContain('Fallback on sendMessage throw');

      // clearStoredLogs also falls back safely when sendMessage throws
      await Telemetry.clearStoredLogs();
      stored = await Telemetry.getStoredLogs();
      expect(stored).toEqual([]);
    });

    it('enriches exportDiagnosticsJson() with extensionVersion, PII-redacted syncStatus, and alarmState', async () => {
      mockStorageStore.yearly_sync_status = {
        inProgress: false,
        lastSyncTime: 1735600000000,
        celebrationCount: 4,
        lastError:
          "Failed syncing Clara Oswald's Birthday for clara@example.com with ya29.a0AfH6SMB_secret_token",
      };

      (global as any).chrome.runtime = {
        getManifest: jest.fn(() => ({ version: '1.0.67' })),
      };
      (global as any).chrome.alarms = {
        get: jest.fn((name: string, cb: (alarm: any) => void) => {
          if (name === 'yearly_periodic_sync') {
            cb({
              name: 'yearly_periodic_sync',
              scheduledTime: 1735686400000,
              periodInMinutes: 1440,
            });
          } else {
            cb(null);
          }
        }),
      };

      Telemetry.log('ERROR', 'CalendarSync', 'Sync failed');
      await Telemetry.flush();

      const jsonStr = await Telemetry.exportDiagnosticsJson();
      const parsed = JSON.parse(jsonStr);

      expect(parsed.exportedAt).toBeDefined();
      expect(parsed.extensionVersion).toBe('1.0.67');
      expect(parsed.environment).toBeDefined();
      expect(parsed.logCount).toBe(1);
      expect(parsed.outboundClicks).toBeDefined();
      expect(Array.isArray(parsed.logs)).toBe(true);
      expect(parsed.alarmState).toEqual({
        name: 'yearly_periodic_sync',
        scheduledTime: 1735686400000,
        periodInMinutes: 1440,
      });
      expect(parsed.syncStatus).toBeDefined();
      expect(parsed.syncStatus.celebrationCount).toBe(4);
      expect(jsonStr).not.toContain('clara@example.com');
      expect(jsonStr).not.toContain('Clara Oswald');
      expect(jsonStr).not.toContain('ya29.a0AfH6SMB_secret_token');
    });

    it('gracefully handles missing chrome.runtime.getManifest and chrome.alarms in Node environments', async () => {
      delete (global as any).chrome.runtime;
      delete (global as any).chrome.alarms;

      const jsonStr = await Telemetry.exportDiagnosticsJson();
      const parsed = JSON.parse(jsonStr);

      expect(parsed.extensionVersion).toBe('unknown');
      expect(parsed.syncStatus).toBeNull();
      expect(parsed.alarmState).toBeNull();
    });
  });
});
