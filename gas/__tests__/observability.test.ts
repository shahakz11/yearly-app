import {
  setupGasGlobals,
  resetGasGlobals,
  MockPropertiesService,
  MockUrlFetchApp,
} from './mocks/GasMocks';

setupGasGlobals();

const Observability = require('../Observability');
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
    it('does not expose external webhook configuration UI or handlers in AddOn', () => {
      expect(AddOn.createHealthAndAlertSettingsSection).toBeUndefined();
      expect(AddOn.onSaveAndTestChatWebhook).toBeUndefined();
    });

    it('onViewHealthLogsCard renders Cloud Logging diagnostics card without external webhooks', () => {
      const card = AddOn.onViewHealthLogsCard({});
      expect(card).toBeDefined();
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
    it('persists health logs in UserProperties ring buffer strictly under 9 KB and renders them in onViewHealthLogsCard', () => {
      for (let i = 0; i < 40; i++) {
        Observability.log(
          'INFO',
          'RingBufferTest',
          `Diagnostic entry #${i} ` + 'x'.repeat(160),
          { durationMs: i },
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

      const card = AddOn.onViewHealthLogsCard({});
      expect(card.sections[0].header).toContain('Cloud Logging');
      expect(card.sections[0].widgets.length).toBeGreaterThan(1);
      expect(JSON.stringify(card)).toContain('Diagnostic entry #39');
    });

    it('getHealthLogs returns stored entries newest-first, respects limit, handles invalid limits, and returns empty array when unset', () => {
      // Empty UserProperties returns [] cleanly
      expect(Observability.getHealthLogs()).toEqual([]);
      expect(Observability.getHealthLogs(5)).toEqual([]);

      const emptyCard = AddOn.onViewHealthLogsCard({});
      expect(JSON.stringify(emptyCard)).toContain('No recent diagnostic entries recorded yet.');
      const emptyBtnSet = emptyCard.sections[0].widgets.find((w: any) => w.type === 'ButtonSet');
      expect(emptyBtnSet).toBeDefined();
      expect(emptyBtnSet.buttons[0].onClickAction.functionName).toBe('onCalendarHomepage');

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

    it('onManualMarkSent writes bounded gift history records to UserProperties under 9 KB', () => {
      for (let i = 0; i < 45; i++) {
        const resp = AddOn.onManualMarkSent({
          parameters: {
            eventId: `evt_${i}`,
            recipientName: `Friend ${i}`,
            celebrationType: 'birthday',
          },
        });
        expect(resp.type).toBe('ActionResponse');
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
      expect(history[0].status).toBe('sent');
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
          'INFO',
          'ErrorTest',
          'Testing storage failure visibility',
          {},
          null,
          'gas_addon'
        );
        AddOn.onViewHealthLogsCard({});
        AddOn.onManualMarkSent({ parameters: { recipientName: 'Alex', eventId: 'evt_err' } });

        const errorMessages = errorSpy.mock.calls.map((args) => args.join(' ')).join('\n');
        expect(errorMessages).toContain('Simulated UserProperties');
      } finally {
        errorSpy.mockRestore();
        setPropSpy.mockRestore();
        getPropSpy.mockRestore();
      }
    });
  });
});
