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
    it('doPost handles action=telemetry and logs batch entries when authorized', () => {
      const testToken = `obs-token-${Date.now()}`;
      MockPropertiesService.getScriptProperties().setProperty('AUTOGIFTER_API_TOKEN', testToken);

      const telemetryBatch = {
        action: 'telemetry',
        token: testToken,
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

    it('doPost rejects unauthenticated action=test_alert without calling UrlFetchApp', () => {
      const testToken = `obs-alert-${Date.now()}`;
      MockPropertiesService.getScriptProperties().setProperty('AUTOGIFTER_API_TOKEN', testToken);

      const resp = WebApp.doPost({
        postData: {
          contents: JSON.stringify({
            action: 'test_alert',
            url: 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=123'
          })
        }
      });
      const body = JSON.parse(resp.getContent());
      expect(body.status).toBe('error');
      expect(body.error).toMatch(/Unauthorized/i);
      expect(MockUrlFetchApp.requests.length).toBe(0);

      // Authorized call succeeds
      const okResp = WebApp.doPost({
        postData: {
          contents: JSON.stringify({
            action: 'test_alert',
            url: 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=123',
            token: testToken
          })
        }
      });
      const okBody = JSON.parse(okResp.getContent());
      expect(okBody.status).toBe('ok');
      expect(MockUrlFetchApp.requests.length).toBe(1);
    });

    it('doGet returns empty logs array with action=health_logs in zero-database mode when authorized', () => {
      const testToken = `obs-health-${Date.now()}`;
      MockPropertiesService.getUserProperties().setProperty('AUTOGIFTER_API_TOKEN', testToken);

      const getEvent = {
        parameter: {
          action: 'health_logs',
          limit: '5',
          token: testToken
        }
      };

      const resp = WebApp.doGet(getEvent);
      expect(resp).toBeDefined();
      const body = JSON.parse(resp.getContent());
      expect(body.status).toBe('ok');
      expect(Array.isArray(body.logs)).toBe(true);
      expect(body.logs).toHaveLength(0);
    });
  });
});
