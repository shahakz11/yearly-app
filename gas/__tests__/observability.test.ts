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

describe('Observability & Webhook Alerting Suite (gas/Observability.js)', () => {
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

  describe('2. Whitelisted Webhook Dispatcher (No MailApp Fallback)', () => {
    it('saves and retrieves webhook URL via PropertiesService', () => {
      const testWebhook = 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=123';
      Observability.setWebhookUrl(testWebhook);
      expect(Observability.getWebhookUrl()).toBe(testWebhook);
    });

    it('returns false without calling UrlFetchApp or MailApp when no webhook URL is configured', () => {
      expect(Observability.sendEmailAlert).toBeUndefined();
      const ok = Observability.sendWebhookAlert({
        traceId: 'tr_none',
        timestamp: new Date().toISOString(),
        severity: 'ERROR',
        component: 'Test',
        message: 'No webhook configured'
      });
      expect(ok).toBe(false);
      expect(MockUrlFetchApp.requests.length).toBe(0);
    });

    it('rejects webhook URLs outside urlFetchWhitelist', () => {
      Observability.setWebhookUrl('https://evil.example.com/hook');
      const ok = Observability.sendWebhookAlert({
        traceId: 'tr_blocked',
        timestamp: new Date().toISOString(),
        severity: 'ERROR',
        component: 'Test',
        message: 'Should be blocked'
      });
      expect(ok).toBe(false);
      expect(MockUrlFetchApp.requests.length).toBe(0);
    });

    it('dispatches rich Card v2 webhook on ERROR and CRITICAL events when Google Chat URL is configured', () => {
      const testWebhook = 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=123';
      Observability.setWebhookUrl(testWebhook);

      Observability.log('ERROR', 'CelebrationScanner', 'Calendar quota reached', {}, new Error('QuotaExceeded'));

      expect(MockUrlFetchApp.requests.length).toBe(1);
      const req = MockUrlFetchApp.requests[0];
      expect(req.url).toBe(testWebhook);
      expect(req.params.method).toBe('post');

      const parsedBody = JSON.parse(req.params.payload);
      expect(parsedBody.cardsV2).toBeDefined();
      expect(parsedBody.cardsV2.length).toBe(1);
      expect(parsedBody.cardsV2[0].card.header.title).toContain('ERROR');
      expect(parsedBody.cardsV2[0].card.header.subtitle).toBe('gas_addon');
    });

    it('supports whitelisted Discord, Slack, and ntfy.sh webhook URLs', () => {
      const urls = [
        'https://discord.com/api/webhooks/12345/abcdef',
        'https://hooks.slack.com/services/T00/B00/XXX',
        'https://ntfy.sh/yearly-alerts'
      ];

      for (const url of urls) {
        MockUrlFetchApp.reset();
        Observability.setWebhookUrl(url);
        const ok = Observability.sendWebhookAlert({
          traceId: 'tr_multi',
          timestamp: new Date().toISOString(),
          severity: 'CRITICAL',
          component: 'Scanner',
          message: 'Alert test'
        });
        expect(ok).toBe(true);
        expect(MockUrlFetchApp.requests.length).toBe(1);
        expect(MockUrlFetchApp.requests[0].url).toBe(url);
      }
    });

    it('sendTestAlert sends test card and returns success status', () => {
      const testWebhook = 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=123';
      const outcome = Observability.sendTestAlert(testWebhook);
      expect(outcome.success).toBe(true);
      expect(MockUrlFetchApp.requests.length).toBe(1);
    });
  });

  describe('3. Google Workspace AddOn Settings & Actions Integration', () => {
    it('creates health & alert section in AddOn settings card', () => {
      const section = AddOn.createHealthAndAlertSettingsSection();
      expect(section).toBeDefined();
      const built = section.build();
      expect(built.header).toContain('Health');
    });

    it('onSaveAndTestChatWebhook updates webhook property and sends test alert', () => {
      const testWebhook = 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=999';
      const event = {
        formInputs: {
          gchat_webhook: [testWebhook]
        }
      };

      const response = AddOn.onSaveAndTestChatWebhook(event);
      expect(response).toBeDefined();
      expect(Observability.getWebhookUrl()).toBe(testWebhook);
      expect(MockUrlFetchApp.requests.length).toBe(1);
    });

    it('onViewHealthLogsCard renders Cloud Logging diagnostics card without SheetsLogger', () => {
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

    it('doPost handles authenticated action=telemetry and logs redacted batch entries', () => {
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
    });

    it('doPost authorizes telemetry, test_alert, and health_logs with AUTOGIFTER_API_TOKEN as well', () => {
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

      const okAlert = WebApp.doPost({
        postData: {
          contents: JSON.stringify({
            action: 'test_alert',
            url: 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=123',
            token: apiToken
          })
        }
      });
      expect(JSON.parse(okAlert.getContent()).status).toBe('ok');
      expect(MockUrlFetchApp.requests.length).toBe(1);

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

    it('doGet rejects action=test_alert with 405 and triggers zero outbound alerts or settings writes', () => {
      configureTelemetryToken();
      const resp = WebApp.doGet({
        parameter: {
          action: 'test_alert',
          token: TEST_TOKEN,
          url: 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=123'
        }
      });
      const body = JSON.parse(resp.getContent());
      expect(body.status).toBe('error');
      expect(body.code).toBe(405);
      expect(MockUrlFetchApp.requests.length).toBe(0);
      expect(Observability.getWebhookUrl()).toBeNull();
    });

    it('doPost rejects unauthenticated action=test_alert and non-allowlisted webhook URLs', () => {
      configureTelemetryToken();
      const unauthResp = WebApp.doPost({
        postData: {
          contents: JSON.stringify({
            action: 'test_alert',
            url: 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=123'
          })
        }
      });
      expect(JSON.parse(unauthResp.getContent()).code).toBe(401);
      expect(MockUrlFetchApp.requests.length).toBe(0);

      const disallowedResp = WebApp.doPost({
        postData: {
          contents: JSON.stringify({
            action: 'test_alert',
            token: TEST_TOKEN,
            url: 'https://evil.example.com/exfiltrate'
          })
        }
      });
      expect(JSON.parse(disallowedResp.getContent()).code).toBe(400);
      expect(MockUrlFetchApp.requests.length).toBe(0);

      const allowedResp = WebApp.doPost({
        postData: {
          contents: JSON.stringify({
            action: 'test_alert',
            token: TEST_TOKEN,
            url: 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=123'
          })
        }
      });
      const allowedBody = JSON.parse(allowedResp.getContent());
      expect(allowedBody.status).toBe('ok');
      expect(MockUrlFetchApp.requests.length).toBe(1);
      // Should not overwrite saved webhook settings when triggered via WebApp test_alert
      expect(Observability.getWebhookUrl()).toBeNull();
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

    it('enforces CacheService rate limits on telemetry and test_alert', () => {
      configureTelemetryToken();
      const logSpy = jest.spyOn(Observability, 'log');
      try {
        for (let i = 0; i < WebApp.TEST_ALERT_RATE_LIMIT_MAX; i++) {
          const okResp = WebApp.doPost({
            postData: {
              contents: JSON.stringify({
                action: 'test_alert',
                token: TEST_TOKEN,
                url: 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=123'
              })
            }
          });
          expect(JSON.parse(okResp.getContent()).status).toBe('ok');
        }
        const limitedResp = WebApp.doPost({
          postData: {
            contents: JSON.stringify({
              action: 'test_alert',
              token: TEST_TOKEN,
              url: 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=123'
            })
          }
        });
        expect(JSON.parse(limitedResp.getContent()).code).toBe(429);
        expect(MockUrlFetchApp.requests.length).toBe(WebApp.TEST_ALERT_RATE_LIMIT_MAX);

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
    it('redacts celebrant names, event titles, emails, and query URLs before console and webhook sinks', () => {
      const testWebhook = 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=123';
      Observability.setWebhookUrl(testWebhook);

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

        expect(MockUrlFetchApp.requests.length).toBe(1);
        const webhookBody = MockUrlFetchApp.requests[0].params.payload;
        expect(webhookBody).not.toContain('Sarah Connor');
        expect(webhookBody).not.toContain('sarah@example.com');
        expect(webhookBody).not.toContain('eid=secret123');
        // HTML escaping still preserved in Google Chat cards
        expect(webhookBody).toContain('&lt;script&gt;');
        expect(webhookBody).not.toContain('<script>');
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

  describe('6. Webhook URL Allowlist & test_alert Auth Hardening', () => {
    afterEach(() => {
      delete (global as any).Session;
    });

    it('validateWebhookUrl accepts allowlisted HTTPS provider endpoints and returns parsed provider', () => {
      const cases = [
        { url: 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=123&token=abc', provider: 'google_chat' },
        { url: 'https://discord.com/api/webhooks/123456789/abcdef-token', provider: 'discord' },
        { url: 'https://hooks.slack.com/services/T000/B000/XXXX', provider: 'slack' },
        { url: 'https://ntfy.sh/yearly-alerts-topic', provider: 'ntfy' }
      ];

      for (const tc of cases) {
        const res = Observability.validateWebhookUrl(tc.url);
        expect(res.valid).toBe(true);
        expect(res.provider).toBe(tc.provider);
        expect(Observability.isAllowedWebhookUrl(tc.url)).toBe(true);
      }
    });

    it('validateWebhookUrl rejects non-HTTPS, arbitrary hosts, substring-spoofed URLs, credentials, custom ports, and bad paths', () => {
      const invalidUrls = [
        'http://chat.googleapis.com/v1/spaces/AAA/messages?key=123',
        'http://ntfy.sh/yearly-alerts',
        'javascript:alert(1)',
        'https://example.invalid/ssrf-canary',
        'https://example.invalid/?ntfy.sh',
        'https://example.invalid/?discord.com/api/webhooks/1/2',
        'https://ntfy.sh.example.invalid/yearly-alerts',
        'https://chat.googleapis.com.example.invalid/v1/spaces/AAA/messages',
        'https://user:pass@ntfy.sh/yearly-alerts',
        'https://chat.googleapis.com@example.invalid/v1/spaces/AAA/messages',
        'https://ntfy.sh:8443/yearly-alerts',
        'https://chat.googleapis.com:443/v1/spaces/AAA/messages',
        'https://chat.googleapis.com/v1/spaces/',
        'https://chat.googleapis.com/v2/other',
        'https://discord.com/api/webhooks/',
        'https://discord.com/api/other',
        'https://hooks.slack.com/services/',
        'https://hooks.slack.com/other',
        'https://ntfy.sh/',
        'https://ntfy.sh/?topic=abc',
        'https://chat.googleapis.com/v1/spaces/AAA/../../other',
        'https://ntfy.sh/%2e%2e/admin'
      ];

      for (const badUrl of invalidUrls) {
        const res = Observability.validateWebhookUrl(badUrl);
        expect(res.valid).toBe(false);
        expect(Observability.isAllowedWebhookUrl(badUrl)).toBe(false);

        const sent = Observability.sendWebhookAlert({
          traceId: 'tr_invalid',
          timestamp: new Date().toISOString(),
          severity: 'ERROR',
          component: 'Test',
          message: 'Must not send'
        }, badUrl);
        expect(sent).toBe(false);
      }
      expect(MockUrlFetchApp.requests.length).toBe(0);
    });

    it('setWebhookUrl rejects invalid non-empty URLs without overwriting saved webhook and allows clearing with empty string', () => {
      const validUrl = 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=123';
      expect(Observability.setWebhookUrl(validUrl)).toBe(true);
      expect(Observability.getWebhookUrl()).toBe(validUrl);

      expect(Observability.setWebhookUrl('https://example.invalid/ssrf-canary')).toBe(false);
      expect(Observability.setWebhookUrl('https://example.invalid/?ntfy.sh')).toBe(false);
      expect(Observability.getWebhookUrl()).toBe(validUrl);

      expect(Observability.setWebhookUrl('')).toBe(true);
      expect(Observability.getWebhookUrl()).toBeNull();
    });

    it('sendWebhookAlert enforces HTTP 2xx status checking for ntfy.sh responses', () => {
      const ntfyUrl = 'https://ntfy.sh/yearly-alerts';
      MockUrlFetchApp.mockResponse = {
        getResponseCode: () => 500,
        getContentText: () => 'Internal Server Error'
      };

      const ok = Observability.sendWebhookAlert({
        traceId: 'tr_ntfy_500',
        timestamp: new Date().toISOString(),
        severity: 'ERROR',
        component: 'Test',
        message: 'Failure status check'
      }, ntfyUrl);

      expect(ok).toBe(false);
      expect(MockUrlFetchApp.requests.length).toBe(1);
    });

    it('sendTestAlert never mutates AUTOGIFTER_GCHAT_WEBHOOK even when customUrl succeeds or fails', () => {
      const savedUrl = 'https://hooks.slack.com/services/T00/B00/ORIGINAL';
      const customValidUrl = 'https://discord.com/api/webhooks/12345/abcdef';
      Observability.setWebhookUrl(savedUrl);

      const okResult = Observability.sendTestAlert(customValidUrl);
      expect(okResult.success).toBe(true);
      expect(MockUrlFetchApp.requests.length).toBe(1);
      expect(MockUrlFetchApp.requests[0].url).toBe(customValidUrl);
      expect(Observability.getWebhookUrl()).toBe(savedUrl);

      MockUrlFetchApp.reset();
      const badResult = Observability.sendTestAlert('https://example.invalid/ssrf-canary');
      expect(badResult.success).toBe(false);
      expect(MockUrlFetchApp.requests.length).toBe(0);
      expect(Observability.getWebhookUrl()).toBe(savedUrl);
    });

    it('WebApp doPost and doGet block unauthenticated test_alert requests and prevent SSRF/poisoning', () => {
      const canaryUrl = 'https://example.invalid/ssrf-canary';

      const postResp = WebApp.doPost({
        postData: { contents: JSON.stringify({ action: 'test_alert', url: canaryUrl }) }
      });
      const postBody = JSON.parse(postResp.getContent());
      expect(postBody.status).toBe('error');
      expect(postBody.error).toMatch(/Unauthorized/i);

      const getResp = WebApp.doGet({
        parameter: { action: 'test_alert', url: canaryUrl }
      });
      const getBody = JSON.parse(getResp.getContent());
      expect(getBody.status).toBe('error');
      expect(getBody.code).toBe(401);
      expect(getBody.error).toMatch(/Unauthorized/i);

      Observability.log('ERROR', 'DiagnosticProbe', 'Synthetic error', {}, new Error('INERT_STACK_MARKER'), 'gas_addon');

      expect(MockUrlFetchApp.requests.length).toBe(0);
      expect(Observability.getWebhookUrl()).toBeNull();
      expect(MockPropertiesService.getUserProperties().getProperty('AUTOGIFTER_GCHAT_WEBHOOK')).toBeNull();
    });

    it('WebApp test_alert succeeds with valid shared secret or authenticated Session while still validating url and never persisting it', () => {
      MockPropertiesService.getScriptProperties().setProperty('AUTOGIFTER_TEST_ALERT_SECRET', 'super-secret-token');
      const validDiscord = 'https://discord.com/api/webhooks/12345/abcdef';

      // Wrong secret is rejected
      const wrongResp = WebApp.doPost({
        postData: { contents: JSON.stringify({ action: 'test_alert', url: validDiscord, secret: 'wrong-secret' }) }
      });
      expect(JSON.parse(wrongResp.getContent()).status).toBe('error');
      expect(MockUrlFetchApp.requests.length).toBe(0);

      // Valid secret with canary URL is still rejected by allowlist
      const canaryResp = WebApp.doPost({
        postData: { contents: JSON.stringify({ action: 'test_alert', url: 'https://example.invalid/ssrf-canary', secret: 'super-secret-token' }) }
      });
      expect(JSON.parse(canaryResp.getContent()).status).toBe('error');
      expect(MockUrlFetchApp.requests.length).toBe(0);
      expect(Observability.getWebhookUrl()).toBeNull();

      // Valid secret with allowlisted URL succeeds without persisting
      const validResp = WebApp.doPost({
        postData: { contents: JSON.stringify({ action: 'test_alert', url: validDiscord, secret: 'super-secret-token' }) }
      });
      expect(JSON.parse(validResp.getContent()).status).toBe('ok');
      expect(MockUrlFetchApp.requests.length).toBe(1);
      expect(MockUrlFetchApp.requests[0].url).toBe(validDiscord);
      expect(Observability.getWebhookUrl()).toBeNull();

      // Authenticated deploying user via Session also succeeds on doPost without secret
      MockUrlFetchApp.reset();
      (global as any).Session = {
        getActiveUser: () => ({ getEmail: () => 'owner@example.com' }),
        getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' })
      };
      const sessionResp = WebApp.doPost({
        postData: { contents: JSON.stringify({ action: 'test_alert', url: validDiscord }) }
      });
      expect(JSON.parse(sessionResp.getContent()).status).toBe('ok');
      expect(MockUrlFetchApp.requests.length).toBe(1);
      expect(Observability.getWebhookUrl()).toBeNull();
    });

    it('AddOn.onSaveAndTestChatWebhook validates before testing/saving and preserves existing valid webhook on invalid input', () => {
      const existingUrl = 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=123';
      Observability.setWebhookUrl(existingUrl);

      // Invalid URL must not overwrite existingUrl or call UrlFetchApp.fetch
      AddOn.onSaveAndTestChatWebhook({
        formInputs: { gchat_webhook: ['https://example.invalid/?ntfy.sh'] }
      });
      expect(Observability.getWebhookUrl()).toBe(existingUrl);
      expect(MockUrlFetchApp.requests.length).toBe(0);

      // Empty URL clears persisted webhook
      AddOn.onSaveAndTestChatWebhook({
        formInputs: { gchat_webhook: [''] }
      });
      expect(Observability.getWebhookUrl()).toBeNull();
      expect(MockUrlFetchApp.requests.length).toBe(0);
    });
  });

  describe('7. Bounded UserProperties Ring Buffers & Explicit Storage Error Logging', () => {
    it('persists health logs in UserProperties ring buffer strictly under 9 KB and renders them in onViewHealthLogsCard', () => {
      for (let i = 0; i < 40; i++) {
        Observability.log('INFO', 'RingBufferTest', `Diagnostic entry #${i} ` + 'x'.repeat(160), { durationMs: i }, null, 'gas_addon');
      }

      const raw = MockPropertiesService.getUserProperties().getProperty(Observability.HEALTH_LOGS_PROP_KEY);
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

    it('onManualMarkSent writes bounded gift history records to UserProperties under 9 KB', () => {
      for (let i = 0; i < 45; i++) {
        const resp = AddOn.onManualMarkSent({
          parameters: {
            eventId: `evt_${i}`,
            recipientName: `Friend ${i}`,
            celebrationType: 'birthday'
          }
        });
        expect(resp.type).toBe('ActionResponse');
      }

      const raw = MockPropertiesService.getUserProperties().getProperty(Observability.GIFT_HISTORY_PROP_KEY);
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
      const setPropSpy = jest.spyOn(MockPropertiesService.getUserProperties(), 'setProperty').mockImplementation(() => {
        throw new Error('Simulated UserProperties quota exceeded');
      });
      const getPropSpy = jest.spyOn(MockPropertiesService.getUserProperties(), 'getProperty').mockImplementation(() => {
        throw new Error('Simulated UserProperties read failure');
      });

      try {
        Observability.log('INFO', 'ErrorTest', 'Testing storage failure visibility', {}, null, 'gas_addon');
        AddOn.onViewHealthLogsCard({});
        AddOn.onManualMarkSent({ parameters: { recipientName: 'Alex', eventId: 'evt_err' } });

        const errorMessages = errorSpy.mock.calls.map(args => args.join(' ')).join('\n');
        expect(errorMessages).toContain('Simulated UserProperties');
      } finally {
        errorSpy.mockRestore();
        setPropSpy.mockRestore();
        getPropSpy.mockRestore();
      }
    });
  });
});
