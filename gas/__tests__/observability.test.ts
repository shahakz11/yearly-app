import {
  setupGasGlobals,
  resetGasGlobals,
  MockUrlFetchApp,
  MockPropertiesService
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
    it('doPost handles action=telemetry and logs batch entries', () => {
      const telemetryBatch = {
        action: 'telemetry',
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

    it('doGet returns empty logs array with action=health_logs in zero-database mode', () => {
      const getEvent = {
        parameter: {
          action: 'health_logs',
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
  });

  describe('5. Webhook URL Allowlist & test_alert Auth Hardening', () => {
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

      // Authenticated deploying user via Session also succeeds on doGet
      MockUrlFetchApp.reset();
      (global as any).Session = {
        getActiveUser: () => ({ getEmail: () => 'owner@example.com' }),
        getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' })
      };
      const sessionResp = WebApp.doGet({
        parameter: { action: 'test_alert', url: validDiscord }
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
});
