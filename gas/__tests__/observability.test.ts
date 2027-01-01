import {
  setupGasGlobals,
  resetGasGlobals,
  MockPropertiesService,
  MockUrlFetchApp,
} from './mocks/GasMocks';

setupGasGlobals();

const Observability = require('../Observability');
const PiiRedactor = require('../PiiRedactor');
const AddOn = require('../AddOn');
const AutoGifterCore = require('../CoreEngine');

describe('Observability Suite (gas/Observability.js — Cloud Logging Only)', () => {
  beforeEach(() => {
    resetGasGlobals();
    (global as any).AutoGifterCore = AutoGifterCore;
  });

  describe('1. Structured Logging & Error Capture', () => {
    it('creates structured log entry with traceId, timestamp, and severity', () => {
      const entry = Observability.log('INFO', 'TestComponent', 'Operation successful', {
        itemCount: 5,
      });
      expect(entry).toBeDefined();
      expect(entry.traceId).toBeDefined();
      expect(entry.severity).toBe('INFO');
      expect(entry.component).toBe('TestComponent');
      expect(entry.message).toBe('Operation successful');
      expect(entry.meta.itemCount).toBe(5);
    });

    it('measures execution time and logs duration on success and failure', () => {
      const result = Observability.measure('TestComponent', 'calculateSomething', () => {
        return 42;
      });
      expect(result).toBe(42);

      expect(() => {
        Observability.measure('TestComponent', 'failingOperation', () => {
          throw new Error('Simulation Failure');
        });
      }).toThrow('Simulation Failure');
    });
  });

  describe('2. Zero External Webhook or Email Alerts', () => {
    it('does not expose any external webhook or email alert dispatchers', () => {
      expect(Observability.sendWebhookAlert).toBeUndefined();
      expect(Observability.sendGoogleChatAlert).toBeUndefined();
      expect(Observability.sendEmailAlert).toBeUndefined();
      expect(Observability.sendTestAlert).toBeUndefined();
      expect(Observability.getWebhookUrl).toBeUndefined();
      expect(Observability.setWebhookUrl).toBeUndefined();
      expect(Observability.validateWebhookUrl).toBeUndefined();
      expect(Observability.isAllowedWebhookUrl).toBeUndefined();
    });

    it('sends zero UrlFetchApp requests when logging ERROR and CRITICAL events', () => {
      Observability.log(
        'ERROR',
        'CelebrationScanner',
        'Calendar quota reached',
        {},
        new Error('QuotaExceeded')
      );
      Observability.log('CRITICAL', 'AddOn', 'Unhandled failure', {}, new Error('CriticalFailure'));

      expect(MockUrlFetchApp.requests.length).toBe(0);
    });
  });

  describe('3. Google Workspace AddOn Diagnostics Integration', () => {
    it('does not expose external webhook configuration in AddOn while exposing wired mark-sent and health logs handlers', () => {
      expect(AddOn.createHealthAndAlertSettingsSection).toBeUndefined();
      expect(AddOn.onSaveAndTestChatWebhook).toBeUndefined();
      expect(typeof AddOn.onManualMarkSent).toBe('function');
      expect(typeof AddOn.onViewHealthLogsCard).toBe('function');
    });

    it('onViewHealthLogsCard renders Cloud Logging diagnostics UniversalActionResponse without external webhooks', () => {
      const response = AddOn.onViewHealthLogsCard({});
      expect(response).toBeDefined();
      expect(response.type).toBe('UniversalActionResponse');
      expect(Array.isArray(response.cards)).toBe(true);
      expect(response.cards).toHaveLength(1);
      const card = response.cards[0];
      expect(card.type).toBe('Card');
      expect(card.sections[0].header).toContain('Cloud Logging');
    });
  });

  describe('5. PII Redaction Pipeline across Observability & AddOn', () => {
    it('redacts celebrant names, event titles, emails, and query URLs before Cloud Logging with zero external webhook requests', () => {
      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const err = new Error(
          "Failed for Sarah Connor's Birthday (sarah@example.com) at https://calendar.google.com/calendar/r?eid=secret123"
        );
        err.stack =
          "Error: Failed for Sarah Connor's Birthday\n    at https://calendar.google.com/calendar/r?eid=secret123";

        const entry = Observability.log(
          'ERROR',
          'AddOn',
          "Enrich failed for Sarah Connor's Birthday <script>alert(1)</script> sarah@example.com",
          {
            recipientName: 'Sarah Connor',
            eventTitle: "Sarah Connor's Birthday",
            email: 'sarah@example.com',
            durationMs: 120,
          },
          err
        );

        expect(entry.meta.recipientName).toBe('[REDACTED_NAME]');
        expect(entry.meta.eventTitle).toBe('[REDACTED_TITLE]');
        expect(entry.meta.email).toBe('[REDACTED_EMAIL]');
        expect(entry.meta.durationMs).toBe(120);

        const consolePayload = String(errSpy.mock.calls[0][0]);
        expect(consolePayload).not.toContain('Sarah Connor');
        expect(consolePayload).not.toContain('sarah@example.com');
        expect(consolePayload).not.toContain('eid=secret123');
        expect(MockUrlFetchApp.requests.length).toBe(0);
      } finally {
        errSpy.mockRestore();
      }
    });

    it('AddOn onCalendarEventOpen and onEnrichCalendarEvent do not log raw titles, celebrant names, or serialized events', () => {
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      try {
        (global as any).Calendar.addEvent('primary', {
          id: 'evt-pii-1',
          summary: "Victoria Sterling's Birthday",
          description: 'Call victoria.sterling@example.com',
          start: { date: '2026-10-15' },
          end: { date: '2026-10-16' },
        });

        AddOn.onCalendarEventOpen({
          calendar: { calendarId: 'primary', id: 'evt-pii-1' },
        });

        AddOn.onEnrichCalendarEvent({
          parameters: {
            calendarId: 'primary',
            eventId: 'evt-pii-1',
            recipientName: 'Victoria Sterling',
            celebrationType: 'birthday',
          },
        });

        const allLogged = logSpy.mock.calls.map((c) => c.join(' ')).join('\n');
        expect(allLogged).not.toContain('Victoria Sterling');
        expect(allLogged).not.toContain('victoria.sterling@example.com');
        expect(allLogged).toContain('hasTitle=true');
        expect(allLogged).toContain('hasRecipient=true');
        expect(allLogged).toContain('onEnrichCalendarEvent triggered: hasEventId=true');
      } finally {
        logSpy.mockRestore();
      }
    });
  });
  describe('6. Bounded UserProperties Ring Buffers & Explicit Storage Error Logging', () => {
    it('persists health logs in UserProperties ring buffer strictly under 9 KB', () => {
      for (let i = 0; i < 40; i++) {
        Observability.log(
          'INFO',
          'RingBufferTest',
          `Diagnostic entry #${i} ` + 'x'.repeat(160),
          { durationMs: i, persistHealthLog: true },
          null,
          'gas_addon'
        );
      }

      const raw = MockPropertiesService.getUserProperties().getProperty(
        Observability.HEALTH_LOGS_PROP_KEY
      );
      expect(raw).toBeTruthy();
      expect(Buffer.byteLength(raw!, 'utf8')).toBeLessThanOrEqual(Observability.MAX_PROPERTY_BYTES);
      expect(Buffer.byteLength(raw!, 'utf8')).toBeLessThan(9216);

      const logs = Observability.getHealthLogs();
      expect(logs.length).toBeGreaterThan(0);
      expect(logs.length).toBeLessThanOrEqual(Observability.MAX_HEALTH_LOG_ENTRIES);
      expect(logs[0].message).toContain('Diagnostic entry #39');
    });

    it('enforces UTF-8 byte cap accurately for multibyte accented, CJK, and 4-byte emoji payloads', () => {
      const newBlobSpy = jest.spyOn((global as any).Utilities, 'newBlob');
      try {
        // Each entry contains 2-byte accented, 3-byte CJK, and 4-byte emoji UTF-8 sequences
        const multibyteChunk = 'Café résumé naïve — 誕生日おめでとう — 🎂🎉🥳🎁 '.repeat(6);
        for (let i = 0; i < 25; i++) {
          Observability.log(
            'INFO',
            'MultibyteRingBufferTest',
            `Entry #${i}: ${multibyteChunk}`,
            { durationMs: i, persistHealthLog: true },
            null,
            'gas_addon'
          );
        }

        expect(newBlobSpy).toHaveBeenCalled();

        const raw = MockPropertiesService.getUserProperties().getProperty(
          Observability.HEALTH_LOGS_PROP_KEY
        );
        expect(raw).toBeTruthy();
        const actualBytes = Buffer.byteLength(raw!, 'utf8');
        expect(actualBytes).toBeGreaterThan(raw!.length);
        expect(actualBytes).toBeLessThanOrEqual(Observability.MAX_PROPERTY_BYTES);
        expect(actualBytes).toBeLessThan(9216);

        const logs = Observability.getHealthLogs();
        expect(logs.length).toBeGreaterThan(0);
        expect(logs.length).toBeLessThan(25);
        expect(logs[0].message).toContain('Entry #24');
        expect(logs[0].message).toContain('Café résumé');
        expect(logs[0].message).toContain('誕生日おめでとう');
        expect(logs[0].message).toContain('🎂🎉🥳🎁');

        // Verify fallback to Buffer.byteLength when Utilities.newBlob is absent
        const origNewBlob = (global as any).Utilities.newBlob;
        try {
          (global as any).Utilities.newBlob = undefined;
          Observability.log(
            'INFO',
            'MultibyteFallbackTest',
            `Fallback entry: ${multibyteChunk}`,
            { durationMs: 99, persistHealthLog: true },
            null,
            'gas_addon'
          );
          const rawFallback = MockPropertiesService.getUserProperties().getProperty(
            Observability.HEALTH_LOGS_PROP_KEY
          );
          expect(rawFallback).toBeTruthy();
          expect(Buffer.byteLength(rawFallback!, 'utf8')).toBeLessThanOrEqual(
            Observability.MAX_PROPERTY_BYTES
          );
        } finally {
          (global as any).Utilities.newBlob = origNewBlob;
        }
      } finally {
        newBlobSpy.mockRestore();
      }
    });

    it('getHealthLogs returns stored entries newest-first, respects limit, handles invalid limits, and returns empty array when unset', () => {
      // Empty UserProperties returns [] cleanly
      expect(Observability.getHealthLogs()).toEqual([]);
      expect(Observability.getHealthLogs(5)).toEqual([]);

      const emptyResp = AddOn.onViewHealthLogsCard({});
      expect(emptyResp.type).toBe('UniversalActionResponse');
      expect(emptyResp.cards).toHaveLength(1);
      const emptyCard = emptyResp.cards[0];
      expect(JSON.stringify(emptyCard)).toContain('No recent diagnostic entries recorded yet.');
      const emptyBtnSet = emptyCard.sections[0].widgets.find((w: any) => w.type === 'ButtonSet');
      expect(emptyBtnSet).toBeDefined();
      expect(emptyBtnSet.buttons[0].onClickAction.functionName).toBe('onBackToHome');

      for (let i = 1; i <= 12; i++) {
        Observability.recordHealthLog({
          severity: 'INFO',
          component: 'LimitTest',
          message: `Entry #${i}`,
          durationMs: i * 10,
        });
      }

      const top3 = Observability.getHealthLogs(3);
      expect(top3).toHaveLength(3);
      expect(top3[0].message).toBe('Entry #12');
      expect(top3[1].message).toBe('Entry #11');
      expect(top3[2].message).toBe('Entry #10');

      // Invalid / non-positive limits fall back to all stored entries (bounded at 25)
      expect(Observability.getHealthLogs(0)).toHaveLength(12);
      expect(Observability.getHealthLogs(-5)).toHaveLength(12);
      expect(Observability.getHealthLogs(Number.NaN)).toHaveLength(12);
      expect(Observability.getHealthLogs(100)).toHaveLength(12);
    });

    it('recordGiftHistory writes bounded gift history records to UserProperties under 9 KB', () => {
      for (let i = 0; i < 45; i++) {
        const persisted = Observability.recordGiftHistory({
          eventId: `evt_${i}`,
          recipientName: `Friend ${i}`,
          celebrationType: 'birthday',
          status: 'sent',
        });
        expect(persisted).toBe(true);
      }

      const raw = MockPropertiesService.getUserProperties().getProperty(
        Observability.GIFT_HISTORY_PROP_KEY
      );
      expect(raw).toBeTruthy();
      expect(Buffer.byteLength(raw!, 'utf8')).toBeLessThanOrEqual(Observability.MAX_PROPERTY_BYTES);
      expect(Buffer.byteLength(raw!, 'utf8')).toBeLessThan(9216);

      const history = Observability.getGiftHistory();
      expect(history.length).toBeLessThanOrEqual(Observability.MAX_GIFT_HISTORY_ENTRIES);
      expect(history[0].recipientName).toBe('Friend 44');
      expect(history[0].status).toBe('ordered');
    });

    it('logs persistence failures explicitly to console.error instead of silently swallowing them', () => {
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const setPropSpy = jest
        .spyOn(MockPropertiesService.getUserProperties(), 'setProperty')
        .mockImplementation(() => {
          throw new Error('Simulated UserProperties quota exceeded');
        });
      const getPropSpy = jest
        .spyOn(MockPropertiesService.getUserProperties(), 'getProperty')
        .mockImplementation(() => {
          throw new Error('Simulated UserProperties read failure');
        });

      try {
        Observability.log(
          'WARN',
          'ErrorTest',
          'Testing storage failure visibility',
          {},
          null,
          'gas_addon'
        );
        Observability.getHealthLogs();
        Observability.recordGiftHistory({ recipientName: 'Alex', eventId: 'evt_err' });

        const errorMessages = errorSpy.mock.calls.map((args) => args.join(' ')).join('\n');
        expect(errorMessages).toContain('Simulated UserProperties');
      } finally {
        errorSpy.mockRestore();
        setPropSpy.mockRestore();
        getPropSpy.mockRestore();
      }
    });
  });

  describe('7. Selective Persistence (WARN/ERROR/CRITICAL & Milestones), Single-Pass Redaction & RPC Budget', () => {
    it('writes routine INFO and DEBUG logs only to Cloud Logging with 0 PropertiesService RPCs', () => {
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      const userProps = MockPropertiesService.getUserProperties();
      const getPropSpy = jest.spyOn(userProps, 'getProperty');
      const setPropSpy = jest.spyOn(userProps, 'setProperty');

      try {
        Observability.log(
          'INFO',
          'AddOn',
          "Routine open for Sarah Connor's Birthday (sarah@example.com)",
          { recipientName: 'Sarah Connor', email: 'sarah@example.com' }
        );
        Observability.log('DEBUG', 'AddOn', 'Debug trace without persistence flag', {
          step: 'lookup',
        });

        expect(logSpy).toHaveBeenCalledTimes(2);
        const firstPayload = String(logSpy.mock.calls[0][0]);
        expect(firstPayload).not.toContain('Sarah Connor');
        expect(firstPayload).not.toContain('sarah@example.com');
        expect(firstPayload).toContain('[REDACTED_EMAIL]');

        expect(getPropSpy).not.toHaveBeenCalled();
        expect(setPropSpy).not.toHaveBeenCalled();
        expect(Observability.getHealthLogs()).toEqual([]);
      } finally {
        logSpy.mockRestore();
        getPropSpy.mockRestore();
        setPropSpy.mockRestore();
      }
    });

    it('persists WARN, ERROR, CRITICAL, and persistHealthLog:true entries under MAX_PROPERTY_BYTES and renders them in onViewHealthLogsCard', () => {
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      try {
        Observability.log('WARN', 'AddOn', 'Slow card render (1800ms)', { durationMs: 1800 });
        Observability.log('ERROR', 'AddOn', 'Calendar API timeout', {}, new Error('Timeout'));
        Observability.log('CRITICAL', 'AddOn', 'Fatal initialization failure');
        Observability.log('INFO', 'AddOn', 'Sync milestone complete', {
          persistHealthLog: true,
          durationMs: 420,
        });

        const raw = MockPropertiesService.getUserProperties().getProperty(
          Observability.HEALTH_LOGS_PROP_KEY
        );
        expect(raw).toBeTruthy();
        expect(Buffer.byteLength(raw!, 'utf8')).toBeLessThanOrEqual(
          Observability.MAX_PROPERTY_BYTES
        );

        const logs = Observability.getHealthLogs();
        expect(logs).toHaveLength(4);
        expect(logs.map((l: any) => l.severity)).toEqual(['INFO', 'CRITICAL', 'ERROR', 'WARN']);
        expect(logs[0].message).toBe('Sync milestone complete');

        const resp = AddOn.onViewHealthLogsCard({});
        expect(resp.type).toBe('UniversalActionResponse');
        expect(resp.cards).toHaveLength(1);
        const card = resp.cards[0];
        const serializedCard = JSON.stringify(card);
        expect(serializedCard).toContain('Slow card render (1800ms)');
        expect(serializedCard).toContain('Calendar API timeout');
        expect(serializedCard).toContain('Fatal initialization failure');
        expect(serializedCard).toContain('Sync milestone complete');
      } finally {
        logSpy.mockRestore();
        warnSpy.mockRestore();
        errorSpy.mockRestore();
      }
    });

    it('invokes PiiRedactor.redactEntry exactly once per Observability.log call while direct recordHealthLog still redacts PII', () => {
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const redactSpy = jest.spyOn(PiiRedactor, 'redactEntry');

      try {
        Observability.log('INFO', 'AddOn', 'Routine info message');
        expect(redactSpy).toHaveBeenCalledTimes(1);

        redactSpy.mockClear();
        Observability.log('WARN', 'AddOn', 'Warning message persisted');
        expect(redactSpy).toHaveBeenCalledTimes(1);

        redactSpy.mockClear();
        Observability.log('ERROR', 'AddOn', 'Error message persisted');
        expect(redactSpy).toHaveBeenCalledTimes(1);

        redactSpy.mockClear();
        Observability.log('INFO', 'AddOn', 'Milestone message persisted', {
          persistHealthLog: true,
        });
        expect(redactSpy).toHaveBeenCalledTimes(1);

        redactSpy.mockClear();
        Observability.recordHealthLog({
          severity: 'WARN',
          component: 'DirectCaller',
          message: "Direct log for Sarah Connor's Birthday (sarah@example.com)",
        });
        expect(redactSpy).toHaveBeenCalledTimes(1);

        const logs = Observability.getHealthLogs(1);
        expect(logs).toHaveLength(1);
        expect(logs[0].message).not.toContain('Sarah Connor');
        expect(logs[0].message).not.toContain('sarah@example.com');
        expect(logs[0].message).toContain('[REDACTED_EMAIL]');
      } finally {
        logSpy.mockRestore();
        warnSpy.mockRestore();
        errorSpy.mockRestore();
        redactSpy.mockRestore();
      }
    });

    it('benchmark & regression: happy-path onCalendarEventOpen performs 0 logging storage RPCs', () => {
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      const userProps = MockPropertiesService.getUserProperties();
      const getPropSpy = jest.spyOn(userProps, 'getProperty');
      const setPropSpy = jest.spyOn(userProps, 'setProperty');

      try {
        (global as any).Calendar.addEvent('primary', {
          id: 'evt-bench-open-1',
          summary: "Alex's Birthday",
          description: '',
          start: { date: '2026-11-15' },
          end: { date: '2026-11-16' },
        });

        const card = AddOn.onCalendarEventOpen({
          calendar: { calendarId: 'primary', id: 'evt-bench-open-1' },
        });
        expect(card).toBeDefined();
        expect(card.type).toBe('Card');

        const healthLogGets = getPropSpy.mock.calls.filter(
          (call) => call[0] === Observability.HEALTH_LOGS_PROP_KEY
        );
        const healthLogSets = setPropSpy.mock.calls.filter(
          (call) => call[0] === Observability.HEALTH_LOGS_PROP_KEY
        );
        expect(healthLogGets).toHaveLength(0);
        expect(healthLogSets).toHaveLength(0);
        expect(setPropSpy).not.toHaveBeenCalled();
      } finally {
        logSpy.mockRestore();
        getPropSpy.mockRestore();
        setPropSpy.mockRestore();
      }
    });

    it('benchmark & regression: 10-event onSyncAllCelebrations enrichment performs at most 2 logging storage RPCs', () => {
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      const userProps = MockPropertiesService.getUserProperties();
      const getPropSpy = jest.spyOn(userProps, 'getProperty');
      const setPropSpy = jest.spyOn(userProps, 'setProperty');

      try {
        const now = new Date();
        for (let i = 1; i <= 10; i++) {
          const startDate = new Date(now.getTime() + i * 24 * 60 * 60 * 1000);
          const endDate = new Date(startDate.getTime() + 24 * 60 * 60 * 1000);
          const fmt = (d: Date) =>
            `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
          (global as any).Calendar.addEvent('primary', {
            id: `evt-bench-sync-${i}`,
            summary: `Friend${i}'s Birthday`,
            description: '',
            start: { date: fmt(startDate) },
            end: { date: fmt(endDate) },
          });
        }

        const resp = AddOn.onSyncAllCelebrations({
          parameters: { enrichEvents: 'true' },
        });
        expect(resp).toBeDefined();

        const healthLogGets = getPropSpy.mock.calls.filter(
          (call) => call[0] === Observability.HEALTH_LOGS_PROP_KEY
        );
        const healthLogSets = setPropSpy.mock.calls.filter(
          (call) => call[0] === Observability.HEALTH_LOGS_PROP_KEY
        );
        const totalLoggingRpcs = healthLogGets.length + healthLogSets.length;
        expect(totalLoggingRpcs).toBeLessThanOrEqual(2);
        expect(healthLogSets).toHaveLength(1);

        const logs = Observability.getHealthLogs();
        expect(logs).toHaveLength(1);
        expect(logs[0].message).toContain('Batch sync complete');
        expect(logs[0].message).toContain('Newly enriched: 10');
      } finally {
        logSpy.mockRestore();
        getPropSpy.mockRestore();
        setPropSpy.mockRestore();
      }
    });

    it('regression: prior WARN/ERROR/CRITICAL logs survive 30 routine INFO logs and a full autoSyncWeeklyTrigger run', () => {
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      try {
        Observability.log('ERROR', 'AddOn', 'Prior quota error must survive');
        Observability.log('WARN', 'AddOn', 'Prior slow render warning must survive');
        Observability.log('CRITICAL', 'AddOn', 'Prior critical alert must survive');

        for (let i = 0; i < 30; i++) {
          Observability.log('INFO', 'AddOn', `Routine INFO log #${i}`);
        }

        const afterRoutineInfo = Observability.getHealthLogs();
        expect(afterRoutineInfo).toHaveLength(3);
        expect(afterRoutineInfo.map((l: any) => l.message)).toEqual([
          'Prior critical alert must survive',
          'Prior slow render warning must survive',
          'Prior quota error must survive',
        ]);

        // Seed upcoming celebrations and run weekly background sync
        MockPropertiesService.getUserProperties().setProperty('autogifter_auto_enrich', 'true');
        const now = new Date();
        for (let i = 1; i <= 5; i++) {
          const startDate = new Date(now.getTime() + i * 24 * 60 * 60 * 1000);
          const endDate = new Date(startDate.getTime() + 24 * 60 * 60 * 1000);
          const fmt = (d: Date) =>
            `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
          (global as any).Calendar.addEvent('primary', {
            id: `evt-weekly-survive-${i}`,
            summary: `Colleague${i}'s Birthday`,
            description: '',
            start: { date: fmt(startDate) },
            end: { date: fmt(endDate) },
          });
        }

        const weeklySummary = AddOn.autoSyncWeeklyTrigger();
        expect(weeklySummary).toBeDefined();
        expect(weeklySummary.persistHealthLog).toBeUndefined();

        const afterWeeklySync = Observability.getHealthLogs();
        expect(afterWeeklySync).toHaveLength(4);
        expect(afterWeeklySync[0].message).toBe('Weekly background sync summary');
        expect(afterWeeklySync[0].component).toBe('AddOn:autoSyncWeeklyTrigger');
        expect(afterWeeklySync.map((l: any) => l.message)).toContain(
          'Prior quota error must survive'
        );
        expect(afterWeeklySync.map((l: any) => l.message)).toContain(
          'Prior slow render warning must survive'
        );
        expect(afterWeeklySync.map((l: any) => l.message)).toContain(
          'Prior critical alert must survive'
        );
      } finally {
        logSpy.mockRestore();
        warnSpy.mockRestore();
        errorSpy.mockRestore();
      }
    });
  });

  describe('7. Gift History Calendar Context & Backward Compatibility', () => {
    it('persists calendarId when provided and omits optional calendarId/brand when absent', () => {
      const saved = Observability.recordGiftHistory({
        eventId: 'evt-cal-1',
        calendarId: 'family@group.calendar.google.com',
        recipientName: 'Maya',
        celebrationType: 'birthday',
        eventDate: '2026-09-14',
        giftName: 'Gift sent',
      });
      expect(saved).toBe(true);

      const history = Observability.getGiftHistory();
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({
        eventId: 'evt-cal-1',
        calendarId: 'family@group.calendar.google.com',
        recipientName: 'Maya',
        eventDate: '2026-09-14',
        year: 2026,
        giftName: 'Gift sent',
        status: 'ordered',
      });
      expect(history[0].brand).toBeUndefined();
    });

    it('keeps legacy AUTOGIFTER_GIFT_HISTORY entries without calendarId or brand readable and maps legacy sent status to ordered', () => {
      const legacyEntries = [
        {
          timestamp: '2026-05-01T12:00:00.000Z',
          eventId: 'evt-legacy-1',
          recipientName: 'Alex',
          celebrationType: 'birthday',
          eventDate: '2026-05-02',
          year: 2026,
          status: 'sent',
        },
      ];
      MockPropertiesService.getUserProperties().setProperty(
        Observability.GIFT_HISTORY_PROP_KEY,
        JSON.stringify(legacyEntries)
      );

      const history = Observability.getGiftHistory();
      expect(history).toHaveLength(1);
      expect(history[0].eventId).toBe('evt-legacy-1');
      expect(history[0].status).toBe('ordered');
      expect(history[0].calendarId).toBeUndefined();
      expect(history[0].brand).toBeUndefined();
      expect(Observability.findGiftHistoryRecord({ eventId: 'evt-legacy-1', year: 2026 })).toEqual({
        ...legacyEntries[0],
        status: 'ordered',
      });
    });

    it('reads gift history from preloaded userProps map with zero PropertiesService RPCs', () => {
      const preloadedUserProps = {
        [Observability.GIFT_HISTORY_PROP_KEY]: JSON.stringify([
          {
            timestamp: '2026-06-01T10:00:00.000Z',
            eventId: 'evt-preloaded-1',
            recipientName: 'Jordan',
            celebrationType: 'birthday',
            eventDate: '2026-06-02',
            year: 2026,
            giftName: 'Sunflowers',
            status: 'sent',
          },
          {
            timestamp: '2026-07-01T10:00:00.000Z',
            eventId: 'evt-preloaded-2',
            recipientName: 'Taylor',
            celebrationType: 'anniversary',
            eventDate: '2026-07-02',
            year: 2026,
            giftName: 'Orchids',
            status: 'sent',
          },
        ]),
      };

      const userProps = MockPropertiesService.getUserProperties();
      const getPropSpy = jest.spyOn(userProps, 'getProperty');
      const getPropsSpy = jest.spyOn(userProps, 'getProperties');

      try {
        const allHistory = Observability.getGiftHistory(undefined, preloadedUserProps);
        expect(allHistory).toHaveLength(2);
        expect(allHistory[0].eventId).toBe('evt-preloaded-2');

        const limited = Observability.getCelebrationHistory(1, preloadedUserProps);
        expect(limited).toHaveLength(1);
        expect(limited[0].recipientName).toBe('Taylor');

        const foundFromMap = Observability.findGiftHistoryRecord(
          { eventId: 'evt-preloaded-1', year: 2026 },
          preloadedUserProps
        );
        expect(foundFromMap?.giftName).toBe('Sunflowers');

        const foundFromArray = Observability.findGiftHistoryRecord(
          { eventId: 'evt-preloaded-2', year: 2026 },
          allHistory
        );
        expect(foundFromArray?.giftName).toBe('Orchids');

        expect(getPropSpy).not.toHaveBeenCalled();
        expect(getPropsSpy).not.toHaveBeenCalled();
      } finally {
        getPropSpy.mockRestore();
        getPropsSpy.mockRestore();
      }
    });
  });

  describe('8. Enriched Gift Tracker Schema, Update Helper & 7500-Byte Budget', () => {
    it('updates status, https:// trackingUrl, and thankYouNote in place via updateGiftHistory and rejects non-HTTPS URLs', () => {
      Observability.recordGiftHistory({
        eventId: 'evt-track-1',
        recipientName: 'Maya Patel',
        celebrationType: 'birthday',
        eventDate: '2026-03-14',
        giftName: 'Sunny Citrus Bouquet',
        brand: 'FloristOne',
        giftCode: 'T152-1A',
        status: 'ordered',
      });

      const rejectedHttp = Observability.updateGiftHistory('evt-track-1', {
        trackingUrl: 'http://insecure.example.com/track/1',
      });
      expect(rejectedHttp.ok).toBe(false);
      expect(rejectedHttp.error).toContain('https://');

      const rejectedJs = Observability.updateGiftHistory('evt-track-1', {
        trackingUrl: 'javascript:alert(1)',
      });
      expect(rejectedJs.ok).toBe(false);

      const longNote = 'A'.repeat(200);
      const updated = Observability.updateGiftHistory('evt-track-1', {
        status: 'delivered',
        trackingUrl: 'https://carrier.example.com/track/9988',
        thankYouNote: longNote,
      });
      expect(updated.ok).toBe(true);
      expect(updated.record?.status).toBe('delivered');
      expect(updated.record?.trackingUrl).toBe('https://carrier.example.com/track/9988');
      expect(updated.record?.thankYouNote).toHaveLength(140);

      const reloaded = Observability.getGiftHistory();
      expect(reloaded[0]).toMatchObject({
        eventId: 'evt-track-1',
        status: 'delivered',
        trackingUrl: 'https://carrier.example.com/track/9988',
        giftCode: 'T152-1A',
      });
      expect(reloaded[0].thankYouNote).toHaveLength(140);
    });

    it('keeps UserProperties writes strictly under 7500 bytes even when 30 entries include max-length notes and tracking URLs', () => {
      const maxNote = 'N'.repeat(160);
      const maxUrl = 'https://track.example.com/order/' + 'x'.repeat(220);

      for (let i = 0; i < 30; i++) {
        const persisted = Observability.recordGiftHistory({
          eventId: `evt_full_${i}`,
          recipientName: `Recipient Number ${i}`,
          celebrationType: 'birthday',
          eventDate: `2026-04-${String((i % 28) + 1).padStart(2, '0')}`,
          giftName: `Bouquet Arrangement ${i}`,
          brand: 'FloristOne',
          status: 'delivered',
          trackingUrl: maxUrl,
          thankYouNote: maxNote,
          giftCode: 'T152-1A',
        });
        expect(persisted).toBe(true);

        const raw = MockPropertiesService.getUserProperties().getProperty(
          Observability.GIFT_HISTORY_PROP_KEY
        );
        expect(raw).toBeTruthy();
        expect(Buffer.byteLength(raw!, 'utf8')).toBeLessThanOrEqual(
          Observability.MAX_PROPERTY_BYTES
        );
      }

      const history = Observability.getGiftHistory();
      expect(history.length).toBeGreaterThan(0);
      expect(history[0].thankYouNote).toHaveLength(140);
      expect(history[0].trackingUrl).toHaveLength(200);
    });
  });

  describe('9. Exported utf8ByteLength & Consolidated Ring-Buffer Helpers', () => {
    it('exports Observability.utf8ByteLength and computes exact UTF-8 byte lengths with Buffer fallback', () => {
      expect(typeof Observability.utf8ByteLength).toBe('function');
      expect(Observability.utf8ByteLength('')).toBe(0);
      expect(Observability.utf8ByteLength(null as any)).toBe(0);
      expect(Observability.utf8ByteLength('hello')).toBe(5);
      // 2-byte accented, 3-byte CJK, 4-byte emoji
      const sample = 'Café 誕生日 🎂';
      const expected = Buffer.byteLength(sample, 'utf8');
      expect(Observability.utf8ByteLength(sample)).toBe(expected);

      const origNewBlob = (global as any).Utilities.newBlob;
      try {
        (global as any).Utilities.newBlob = undefined;
        expect(Observability.utf8ByteLength(sample)).toBe(expected);
      } finally {
        (global as any).Utilities.newBlob = origNewBlob;
      }
    });

    it('appendBoundedUserRingBuffer logs corrupted JSON reset once and persists new record via writeBoundedUserRingBuffer', () => {
      const userProps = MockPropertiesService.getUserProperties();
      userProps.setProperty(Observability.HEALTH_LOGS_PROP_KEY, '{corrupted-json');
      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const ok = Observability.recordHealthLog({
          severity: 'WARN',
          component: 'CorruptRecovery',
          message: 'Recovered after corrupt JSON',
        });
        expect(ok).toBe(true);
        const corruptCalls = errSpy.mock.calls.filter((args) =>
          args.join(' ').includes('Corrupted JSON')
        );
        expect(corruptCalls).toHaveLength(1);

        const logs = Observability.getHealthLogs();
        expect(logs).toHaveLength(1);
        expect(logs[0].message).toBe('Recovered after corrupt JSON');
      } finally {
        errSpy.mockRestore();
      }
    });

    it('appendBoundedUserRingBuffer logs getProperty and setProperty failures exactly once each', () => {
      const userProps = MockPropertiesService.getUserProperties();
      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const getPropSpy = jest.spyOn(userProps, 'getProperty').mockImplementationOnce(() => {
        throw new Error('Simulated getProperty boom');
      });
      try {
        expect(
          Observability.recordHealthLog({
            severity: 'ERROR',
            component: 'FailureCountTest',
            message: 'getProperty failure',
          })
        ).toBe(false);
        expect(errSpy).toHaveBeenCalledTimes(1);
        expect(errSpy.mock.calls[0].join(' ')).toContain('Simulated getProperty boom');
      } finally {
        getPropSpy.mockRestore();
        errSpy.mockRestore();
      }

      const errSpy2 = jest.spyOn(console, 'error').mockImplementation(() => {});
      const setPropSpy = jest.spyOn(userProps, 'setProperty').mockImplementationOnce(() => {
        throw new Error('Simulated setProperty boom');
      });
      try {
        expect(
          Observability.recordHealthLog({
            severity: 'ERROR',
            component: 'FailureCountTest',
            message: 'setProperty failure',
          })
        ).toBe(false);
        expect(errSpy2).toHaveBeenCalledTimes(1);
        expect(errSpy2.mock.calls[0].join(' ')).toContain('Simulated setProperty boom');
      } finally {
        setPropSpy.mockRestore();
        errSpy2.mockRestore();
      }
    });

    it('getGiftHistory returns newest-first entries, normalizes legacy status, and respects positive limits', () => {
      for (let i = 1; i <= 5; i++) {
        Observability.recordGiftHistory({
          eventId: `evt_order_${i}`,
          recipientName: `Person ${i}`,
          celebrationType: 'birthday',
          eventDate: `2026-06-0${i}`,
          status: 'sent',
        });
      }

      const top2 = Observability.getGiftHistory(2);
      expect(top2).toHaveLength(2);
      expect(top2[0].eventId).toBe('evt_order_5');
      expect(top2[0].status).toBe('ordered');
      expect(top2[1].eventId).toBe('evt_order_4');

      expect(Observability.getGiftHistory(0)).toHaveLength(5);
      expect(Observability.getGiftHistory(-2)).toHaveLength(5);
    });

    it('updateGiftHistory preserves untouched optional fields, clears all four via empty string or null, and validates reorderUrl', () => {
      Observability.recordGiftHistory({
        eventId: 'evt-partial-clear-1',
        recipientName: 'Samira',
        celebrationType: 'birthday',
        eventDate: '2026-08-19',
        status: 'ordered',
        trackingUrl: 'https://carrier.example.com/track/100',
        thankYouNote: 'Loved the lilies!',
        giftCode: 'F1-900',
        reorderUrl: 'https://shop.example.com/reorder/100',
      });

      const invalidReorder = Observability.updateGiftHistory('evt-partial-clear-1', {
        reorderUrl: 'http://insecure.example.com/reorder/100',
      });
      expect(invalidReorder).toEqual({
        ok: false,
        error: 'Reorder URL must be a valid https:// URL.',
      });

      // Passing undefined / omitting optional fields must leave existing values untouched
      const statusOnly = Observability.updateGiftHistory('evt-partial-clear-1', {
        status: 'shipped',
        trackingUrl: undefined,
        thankYouNote: undefined,
        giftCode: undefined,
        reorderUrl: undefined,
      });
      expect(statusOnly.ok).toBe(true);
      expect(statusOnly.record).toMatchObject({
        status: 'shipped',
        trackingUrl: 'https://carrier.example.com/track/100',
        thankYouNote: 'Loved the lilies!',
        giftCode: 'F1-900',
        reorderUrl: 'https://shop.example.com/reorder/100',
      });

      // Passing "" or null clears each of the four optional fields
      const clearedWithEmpty = Observability.updateGiftHistory('evt-partial-clear-1', {
        trackingUrl: '',
        thankYouNote: null,
        giftCode: '',
        reorderUrl: null,
      });
      expect(clearedWithEmpty.ok).toBe(true);
      expect(clearedWithEmpty.record?.trackingUrl).toBeUndefined();
      expect(clearedWithEmpty.record?.thankYouNote).toBeUndefined();
      expect(clearedWithEmpty.record?.giftCode).toBeUndefined();
      expect(clearedWithEmpty.record?.reorderUrl).toBeUndefined();

      const persisted = Observability.getGiftHistory();
      expect(persisted).toHaveLength(1);
      expect(persisted[0].trackingUrl).toBeUndefined();
      expect(persisted[0].thankYouNote).toBeUndefined();
      expect(persisted[0].giftCode).toBeUndefined();
      expect(persisted[0].reorderUrl).toBeUndefined();
    });

    it('writeBoundedUserRingBuffer skips getUserProperties on oversized single entry and logs exact error on setProperty failure', () => {
      const getUserPropsSpy = jest.spyOn(MockPropertiesService, 'getUserProperties');
      try {
        const oversized = [{ payload: 'x'.repeat(Observability.MAX_PROPERTY_BYTES + 100) }];
        expect(
          Observability.writeBoundedUserRingBuffer(
            Observability.GIFT_HISTORY_PROP_KEY,
            oversized,
            10
          )
        ).toBe(false);
        expect(getUserPropsSpy).not.toHaveBeenCalled();
      } finally {
        getUserPropsSpy.mockRestore();
      }

      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const setPropSpy = jest
        .spyOn(MockPropertiesService.getUserProperties(), 'setProperty')
        .mockImplementationOnce(() => {
          throw new Error('Quota limit reached');
        });
      try {
        expect(
          Observability.writeBoundedUserRingBuffer(
            Observability.GIFT_HISTORY_PROP_KEY,
            [{ eventId: 'evt-fail' }],
            10
          )
        ).toBe(false);
        expect(errSpy).toHaveBeenCalledTimes(1);
        expect(errSpy.mock.calls[0][0]).toBe(
          `[Observability] Failed to persist user property "${Observability.GIFT_HISTORY_PROP_KEY}": Quota limit reached`
        );
      } finally {
        setPropSpy.mockRestore();
        errSpy.mockRestore();
      }
    });

    it('keeps internal deduplication helpers module-private', () => {
      expect(Observability.runWithLockedUserProperties).toBeUndefined();
      expect(Observability.applySanitizedGiftOptionalFields).toBeUndefined();
      expect(Observability.validateOptionalHttpsGiftUrl).toBeUndefined();
    });
  });
});
