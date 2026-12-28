import {
  setupGasGlobals,
  resetGasGlobals,
  MockPropertiesService,
  MockUrlFetchApp
} from './mocks/GasMocks';

setupGasGlobals();

const Observability = require('../Observability');
const AddOn = require('../AddOn');
const WebApp = require('../WebApp');
const AutoGifterCore = require('../CoreEngine');

describe('Observability Suite (gas/Observability.js — Cloud Logging Only)', () => {
  beforeEach(() => {
    resetGasGlobals();
    (global as any).AutoGifterCore = AutoGifterCore;
  });

  describe('1. Structured Logging & Error Capture', () => {
    it('creates structured log entry with traceId, timestamp, and severity', () => {
      const entry = Observability.log('INFO', 'TestComponent', 'Operation successful', { itemCount: 5 });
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
      Observability.log('ERROR', 'CelebrationScanner', 'Calendar quota reached', {}, new Error('QuotaExceeded'));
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

  describe('4. WebApp Telemetry & Diagnostic Endpoints', () => {
    const TEST_TOKEN = 'test-shared-secret-token-987654';

    function configureTelemetryToken(token = TEST_TOKEN) {
      (global as any).PropertiesService.getScriptProperties().setProperty(
        WebApp.TELEMETRY_TOKEN_PROP_KEY,
        token
      );
    }

    it('rejects unauthenticated doPost action=telemetry with 401 and calls Observability.log zero times', () => {
      configureTelemetryToken();
      const logSpy = jest.spyOn(Observability, 'log');
      try {
        const postEvent = {
          postData: {
            contents: JSON.stringify({
              action: 'telemetry',
              logs: [{ severity: 'ERROR', component: 'Popup', message: 'Unauthorized probe' }]
            })
          }
        };
        const resp = WebApp.doPost(postEvent);
        const body = JSON.parse(resp.getContent());
        expect(body.status).toBe('error');
        expect(body.code).toBe(401);
        expect(logSpy).not.toHaveBeenCalled();
        expect(MockUrlFetchApp.requests.length).toBe(0);
      } finally {
        logSpy.mockRestore();
      }
    });

    it('rejects unauthenticated doGet action=health_logs with 401', () => {
      configureTelemetryToken();
      const resp = WebApp.doGet({
        parameter: { action: 'health_logs', token: 'wrong-token' }
      });
      const body = JSON.parse(resp.getContent());
      expect(body.status).toBe('error');
      expect(body.code).toBe(401);
    });

    it('fails closed when no telemetry token is configured in PropertiesService', () => {
      const resp = WebApp.doGet({
        parameter: { action: 'health_logs', token: 'any-token' }
      });
      const body = JSON.parse(resp.getContent());
      expect(body.status).toBe('error');
      expect(body.code).toBe(401);
    });

    it('doPost handles authenticated action=telemetry via Cloud Logging without external webhook calls', () => {
      configureTelemetryToken();
      const telemetryBatch = {
        action: 'telemetry',
        token: TEST_TOKEN,
        logs: [
          {
            severity: 'ERROR',
            component: 'ContentScript',
            message: 'DOM injection selector failed',
            surface: 'extension_content'
          },
          {
            severity: 'WARN',
            component: 'Popup',
            message: 'Slow storage lookup',
            surface: 'extension_popup'
          }
        ]
      };

      const postEvent = {
        postData: {
          contents: JSON.stringify(telemetryBatch)
        }
      };

      const resp = WebApp.doPost(postEvent);
      expect(resp).toBeDefined();
      const body = JSON.parse(resp.getContent());
      expect(body.status).toBe('ok');
      expect(body.received).toBe(2);
      expect(MockUrlFetchApp.requests.length).toBe(0);
    });

    it('doPost authorizes telemetry and health_logs with AUTOGIFTER_API_TOKEN while keeping test_alert removed', () => {
      const apiToken = `obs-api-token-${Date.now()}`;
      MockPropertiesService.getUserProperties().setProperty('AUTOGIFTER_API_TOKEN', apiToken);

      const telemetryResp = WebApp.doPost({
        postData: {
          contents: JSON.stringify({
            action: 'telemetry',
            token: apiToken,
            logs: [{ severity: 'INFO', component: 'Popup', message: 'Authorized via API token' }]
          })
        }
      });
      expect(JSON.parse(telemetryResp.getContent())).toEqual({ status: 'ok', received: 1 });

      const unauthAlert = WebApp.doPost({
        postData: {
          contents: JSON.stringify({
            action: 'test_alert',
            url: 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=123'
          })
        }
      });
      const unauthAlertBody = JSON.parse(unauthAlert.getContent());
      expect(unauthAlertBody.status).toBe('error');
      expect(unauthAlertBody.code).toBe(401);
      expect(unauthAlertBody.error).toMatch(/Unauthorized/i);
      expect(MockUrlFetchApp.requests.length).toBe(0);

      const removedAlert = WebApp.doPost({
        postData: {
          contents: JSON.stringify({
            action: 'test_alert',
            url: 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=123',
            token: apiToken
          })
        }
      });
      const removedAlertBody = JSON.parse(removedAlert.getContent());
      expect(removedAlertBody.status).toBe('error');
      expect(removedAlertBody.error).toMatch(/Unsupported POST action/i);
      expect(MockUrlFetchApp.requests.length).toBe(0);

      const healthResp = WebApp.doGet({
        parameter: { action: 'health_logs', limit: '5', token: apiToken }
      });
      const healthBody = JSON.parse(healthResp.getContent());
      expect(healthBody.status).toBe('ok');
      expect(healthBody.logs).toEqual([]);
    });

    it('doGet returns empty logs array with authenticated action=health_logs in zero-database mode', () => {
      configureTelemetryToken();
      const getEvent = {
        parameter: {
          action: 'health_logs',
          token: TEST_TOKEN,
          limit: '5'
        }
      };

      const resp = WebApp.doGet(getEvent);
      expect(resp).toBeDefined();
      const body = JSON.parse(resp.getContent());
      expect(body.status).toBe('ok');
      expect(Array.isArray(body.logs)).toBe(true);
      expect(body.logs).toHaveLength(0);
    });

    it('doGet and doPost reject removed action=test_alert with zero outbound webhook calls', () => {
      configureTelemetryToken();
      const getResp = WebApp.doGet({
        parameter: {
          action: 'test_alert',
          token: TEST_TOKEN,
          url: 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=123'
        }
      });
      expect(JSON.parse(getResp.getContent()).status).toBe('error');
      expect(MockUrlFetchApp.requests.length).toBe(0);

      const postResp = WebApp.doPost({
        postData: {
          contents: JSON.stringify({
            action: 'test_alert',
            token: TEST_TOKEN,
            url: 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=123'
          })
        }
      });
      expect(JSON.parse(postResp.getContent()).status).toBe('error');
      expect(MockUrlFetchApp.requests.length).toBe(0);
    });

    it('rejects telemetry batches exceeding max length or payload size cap without calling Observability.log', () => {
      configureTelemetryToken();
      const logSpy = jest.spyOn(Observability, 'log');
      try {
        const tooManyLogs = Array.from({ length: WebApp.MAX_TELEMETRY_BATCH_SIZE + 1 }, (_, i) => ({
          severity: 'INFO',
          component: 'Popup',
          message: `msg ${i}`
        }));
        const batchResp = WebApp.doPost({
          postData: {
            contents: JSON.stringify({
              action: 'telemetry',
              token: TEST_TOKEN,
              logs: tooManyLogs
            })
          }
        });
        expect(JSON.parse(batchResp.getContent()).code).toBe(400);
        expect(logSpy).not.toHaveBeenCalled();

        const hugeMessage = 'x'.repeat(WebApp.MAX_PAYLOAD_BYTES + 100);
        const sizeResp = WebApp.doPost({
          postData: {
            contents: JSON.stringify({
              action: 'telemetry',
              token: TEST_TOKEN,
              logs: [{ severity: 'INFO', component: 'Popup', message: hugeMessage }]
            })
          }
        });
        expect(JSON.parse(sizeResp.getContent()).code).toBe(413);
        expect(logSpy).not.toHaveBeenCalled();
      } finally {
        logSpy.mockRestore();
      }
    });

    it('enforces CacheService rate limits on telemetry', () => {
      configureTelemetryToken();
      const logSpy = jest.spyOn(Observability, 'log');
      try {
        for (let j = 0; j < WebApp.TELEMETRY_RATE_LIMIT_MAX; j++) {
          const okTel = WebApp.doPost({
            postData: {
              contents: JSON.stringify({
                action: 'telemetry',
                token: TEST_TOKEN,
                logs: []
              })
            }
          });
          expect(JSON.parse(okTel.getContent()).status).toBe('ok');
        }
        const limitedTel = WebApp.doPost({
          postData: {
            contents: JSON.stringify({
              action: 'telemetry',
              token: TEST_TOKEN,
              logs: [{ severity: 'ERROR', component: 'Popup', message: 'Should not log' }]
            })
          }
        });
        expect(JSON.parse(limitedTel.getContent()).code).toBe(429);
        expect(logSpy).not.toHaveBeenCalled();
      } finally {
        logSpy.mockRestore();
      }
    });
  });

  describe('5. PII Redaction Pipeline across Observability & AddOn', () => {
    it('redacts celebrant names, event titles, emails, and query URLs before Cloud Logging with zero external webhook requests', () => {
      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const err = new Error("Failed for Sarah Connor's Birthday (sarah@example.com) at https://calendar.google.com/calendar/r?eid=secret123");
        err.stack = "Error: Failed for Sarah Connor's Birthday\n    at https://calendar.google.com/calendar/r?eid=secret123";

        const entry = Observability.log(
          'ERROR',
          'AddOn',
          "Enrich failed for Sarah Connor's Birthday <script>alert(1)</script> sarah@example.com",
          {
            recipientName: 'Sarah Connor',
            eventTitle: "Sarah Connor's Birthday",
            email: 'sarah@example.com',
            durationMs: 120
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
          end: { date: '2026-10-16' }
        });

        AddOn.onCalendarEventOpen({
          calendar: { calendarId: 'primary', id: 'evt-pii-1' }
        });

        AddOn.onEnrichCalendarEvent({
          parameters: {
            calendarId: 'primary',
            eventId: 'evt-pii-1',
            recipientName: 'Victoria Sterling',
            celebrationType: 'birthday'
          }
        });

        const allLogged = logSpy.mock.calls.map(c => c.join(' ')).join('\n');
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
});
