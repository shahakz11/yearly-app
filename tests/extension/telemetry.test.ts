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
    mockStorageStore.autogifter_gas_webapp_url = 'https://script.google.com/macros/s/example/exec';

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
});
