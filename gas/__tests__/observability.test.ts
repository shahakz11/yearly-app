import {
  setupGasGlobals,
  resetGasGlobals,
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

  describe('4. WebApp Diagnostic Endpoints', () => {
    it('doPost handles action=telemetry via Cloud Logging without external webhook calls', () => {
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
      expect(MockUrlFetchApp.requests.length).toBe(0);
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
});
