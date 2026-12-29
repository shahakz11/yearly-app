import {
  setupGasGlobals,
  resetGasGlobals,
  MockCalendarAdvancedService,
  MockPropertiesService,
  MockUrlFetchApp,
} from './mocks/GasMocks';

setupGasGlobals();

const AutoGifterCore = require('../CoreEngine');
const Observability = require('../Observability');
const WebApp = require('../WebApp');

describe('GAS WebApp input bounds & telemetry guardrails', () => {
  const TEST_API_TOKEN = 'bounds-test-api-token-12345';
  const MS_PER_DAY = 24 * 60 * 60 * 1000;

  function getSpanDays(args?: { timeMin?: string; timeMax?: string }): number {
    expect(args).toBeDefined();
    expect(args?.timeMin).toBeDefined();
    expect(args?.timeMax).toBeDefined();
    return (
      (new Date(args!.timeMax as string).getTime() - new Date(args!.timeMin as string).getTime()) /
      MS_PER_DAY
    );
  }

  beforeEach(() => {
    resetGasGlobals();
    (global as any).AutoGifterCore = AutoGifterCore;
    MockPropertiesService.getScriptProperties().setProperty('AUTOGIFTER_API_TOKEN', TEST_API_TOKEN);
  });

  describe('clampScanDays helper', () => {
    it('preserves valid scan windows within 1..365', () => {
      expect(WebApp.clampScanDays(1, 14)).toBe(1);
      expect(WebApp.clampScanDays(14, 14)).toBe(14);
      expect(WebApp.clampScanDays('30', 14)).toBe(30);
      expect(WebApp.clampScanDays(90, 90)).toBe(90);
      expect(WebApp.clampScanDays('365', 14)).toBe(365);
      expect(WebApp.clampScanDays(45.9, 14)).toBe(45);
    });

    it('clamps oversized scan windows to MAX_SCAN_DAYS (365)', () => {
      expect(WebApp.MAX_SCAN_DAYS).toBe(365);
      expect(WebApp.clampScanDays(366, 14)).toBe(365);
      expect(WebApp.clampScanDays(365000, 90)).toBe(365);
      expect(WebApp.clampScanDays('365000', 14)).toBe(365);
      expect(WebApp.clampScanDays('1e9', 30)).toBe(365);
    });

    it('falls back to endpoint defaults for missing, non-numeric, negative, zero, or Infinity values', () => {
      const invalidValues: unknown[] = [
        undefined,
        null,
        '',
        '   ',
        'abc',
        '14days',
        0,
        '0',
        -1,
        '-30',
        0.5,
        NaN,
        Infinity,
        -Infinity,
        'Infinity',
        '-Infinity',
        true,
        {},
        [],
      ];

      for (const value of invalidValues) {
        expect(WebApp.clampScanDays(value, 14)).toBe(14);
        expect(WebApp.clampScanDays(value, 30)).toBe(30);
        expect(WebApp.clampScanDays(value, 90)).toBe(90);
      }
    });
  });

  describe('Calendar scan window clamping across endpoints and helpers', () => {
    it('doGet(action=events) clamps oversized days=365000 to 365 and keeps Calendar.Events.list span <= 366 days', () => {
      const listSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'list');
      try {
        const resp = WebApp.doGet({
          parameter: { action: 'events', days: '365000', token: TEST_API_TOKEN },
        });
        const data = JSON.parse(resp.getContent());
        expect(data.status).toBe('ok');
        expect(data.days).toBe(365);
        expect(listSpy).toHaveBeenCalledTimes(1);

        const spanDays = getSpanDays(listSpy.mock.calls[0][1]);
        expect(spanDays).toBeGreaterThan(0);
        expect(spanDays).toBeLessThanOrEqual(365);
      } finally {
        listSpy.mockRestore();
      }
    });

    it('doGet(action=events) falls back to 14 days for invalid or non-finite days parameters', () => {
      for (const badDays of ['abc', '-10', '0', 'Infinity']) {
        const resp = WebApp.doGet({
          parameter: { action: 'events', days: badDays, token: TEST_API_TOKEN },
        });
        const data = JSON.parse(resp.getContent());
        expect(data.status).toBe('ok');
        expect(data.days).toBe(14);
      }
    });

    it('doGet(action=sync_all) with oversized days=365000 is rejected with 405 and scans zero events', () => {
      const listSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'list');
      try {
        const resp = WebApp.doGet({
          parameter: { action: 'sync_all', days: '365000', token: TEST_API_TOKEN },
        });
        const data = JSON.parse(resp.getContent());
        expect(data.status).toBe('error');
        expect(data.code).toBe(405);
        expect(listSpy).not.toHaveBeenCalled();
      } finally {
        listSpy.mockRestore();
      }
    });

    it('doPost(action=sync_all) clamps oversized days=365000 so Calendar.Events.list span <= 366 days', () => {
      const listSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'list');
      try {
        const resp = WebApp.doPost({
          postData: {
            contents: JSON.stringify({
              action: 'sync_all',
              days: 365000,
              token: TEST_API_TOKEN,
            }),
          },
        });
        const data = JSON.parse(resp.getContent());
        expect(data.status).toBe('ok');
        expect(listSpy).toHaveBeenCalled();

        for (const call of listSpy.mock.calls) {
          const spanDays = getSpanDays(call[1]);
          expect(spanDays).toBeGreaterThan(0);
          expect(spanDays).toBeLessThanOrEqual(366);
        }
      } finally {
        listSpy.mockRestore();
      }
    });

    it('doPost(action=sync_all) falls back to 90 days for non-numeric, negative, zero, or Infinity values', () => {
      const listSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'list');
      try {
        for (const badDays of ['abc', -5, 0, 'Infinity']) {
          listSpy.mockClear();
          const resp = WebApp.doPost({
            postData: {
              contents: JSON.stringify({
                action: 'sync_all',
                days: badDays,
                token: TEST_API_TOKEN,
              }),
            },
          });
          const data = JSON.parse(resp.getContent());
          expect(data.status).toBe('ok');
          expect(listSpy).toHaveBeenCalled();
          const spanDays = getSpanDays(listSpy.mock.calls[0][1]);
          expect(spanDays).toBeGreaterThanOrEqual(90);
          expect(spanDays).toBeLessThanOrEqual(92);
        }
      } finally {
        listSpy.mockRestore();
      }
    });

    it('syncAllCelebrations and getUpcomingCelebrations clamp direct oversized and Infinity calls safely', () => {
      const listSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'list');
      try {
        WebApp.syncAllCelebrations(365000);
        WebApp.syncAllCelebrations(Infinity);
        WebApp.getUpcomingCelebrations(365000);
        WebApp.getUpcomingCelebrations(Infinity);

        expect(listSpy.mock.calls.length).toBeGreaterThanOrEqual(4);
        for (const call of listSpy.mock.calls) {
          const spanDays = getSpanDays(call[1]);
          expect(Number.isFinite(spanDays)).toBe(true);
          expect(spanDays).toBeGreaterThan(0);
          expect(spanDays).toBeLessThanOrEqual(366);
        }
      } finally {
        listSpy.mockRestore();
      }
    });
  });

  describe('Telemetry batch bounds, null safety, and field truncation', () => {
    it('rejects non-array payload.logs safely without throwing', () => {
      const resp = WebApp.doPost({
        postData: {
          contents: JSON.stringify({
            action: 'telemetry',
            token: TEST_API_TOKEN,
            logs: { not: 'an-array' },
          }),
        },
      });
      const data = JSON.parse(resp.getContent());
      expect(data.status).toBe('error');
      expect(data.code).toBe(400);
    });

    it('skips null and non-object entries in payload.logs without throwing', () => {
      const logSpy = jest.spyOn(Observability, 'log');
      try {
        const resp = WebApp.doPost({
          postData: {
            contents: JSON.stringify({
              action: 'telemetry',
              token: TEST_API_TOKEN,
              logs: [null, 'bad-string', 42, ['nested'], { severity: 'INFO', message: 'valid' }],
            }),
          },
        });
        const data = JSON.parse(resp.getContent());
        expect(data.status).toBe('ok');
        expect(data.received).toBe(1);
        expect(logSpy).toHaveBeenCalledTimes(1);
      } finally {
        logSpy.mockRestore();
      }
    });

    it('truncates oversized message, component, meta, and error fields before calling Observability.log', () => {
      const logSpy = jest.spyOn(Observability, 'log');
      try {
        const longMessage = 'M'.repeat(2000);
        const longComponent = 'C'.repeat(200);
        const bigMeta = { detail: 'D'.repeat(2500) };
        const longError = {
          name: 'E'.repeat(200),
          message: 'X'.repeat(2000),
          stack: 'S'.repeat(3000),
        };

        const resp = WebApp.doPost({
          postData: {
            contents: JSON.stringify({
              action: 'telemetry',
              token: TEST_API_TOKEN,
              logs: [
                {
                  severity: 'ERROR',
                  component: longComponent,
                  message: longMessage,
                  meta: bigMeta,
                  error: longError,
                },
              ],
            }),
          },
        });

        const data = JSON.parse(resp.getContent());
        expect(data.status).toBe('ok');
        expect(data.received).toBe(1);
        expect(logSpy).toHaveBeenCalledTimes(1);

        const [, component, message, meta, error] = logSpy.mock.calls[0] as [
          string,
          string,
          string,
          { truncated?: boolean; preview?: string },
          { name: string; message: string; stack: string | null },
        ];
        expect(component.length).toBeLessThanOrEqual(64);
        expect(message.length).toBe(WebApp.MAX_TELEMETRY_MESSAGE_LENGTH);
        expect(meta.truncated).toBe(true);
        expect((meta.preview || '').length).toBeLessThanOrEqual(WebApp.MAX_TELEMETRY_META_BYTES);
        expect(error.name.length).toBeLessThanOrEqual(64);
        expect(error.message.length).toBeLessThanOrEqual(500);
        expect((error.stack || '').length).toBeLessThanOrEqual(1000);
      } finally {
        logSpy.mockRestore();
      }
    });
  });

  describe('Combined proof-check regression (200 ERROR telemetry + 365000-day scans)', () => {
    it('blocks oversized telemetry batch and clamps 365000-day calendar scans with zero outbound alerts', () => {
      const listSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'list');
      const recordHealthSpy = jest.spyOn(Observability, 'recordHealthLog');
      try {
        const inertLogs = Array.from({ length: 200 }, (_, i) => ({
          severity: 'ERROR',
          component: 'Canary',
          message: 'inert-telemetry-item-' + i,
        }));

        const telemetryResp = WebApp.doPost({
          postData: {
            contents: JSON.stringify({
              action: 'telemetry',
              token: TEST_API_TOKEN,
              logs: inertLogs,
            }),
          },
        });
        expect(JSON.parse(telemetryResp.getContent()).status).toBe('error');

        const eventsResp = WebApp.doGet({
          parameter: { action: 'events', days: '365000', token: TEST_API_TOKEN },
        });
        expect(JSON.parse(eventsResp.getContent()).days).toBe(365);

        const syncResp = WebApp.doPost({
          postData: {
            contents: JSON.stringify({
              action: 'sync_all',
              days: 365000,
              token: TEST_API_TOKEN,
            }),
          },
        });
        expect(JSON.parse(syncResp.getContent()).status).toBe('ok');

        const webhooksSent = MockUrlFetchApp.requests.length;
        const healthLogsAppended = recordHealthSpy.mock.calls.length;
        const maxSpanDays = listSpy.mock.calls.reduce((max, call) => {
          const span = getSpanDays(call[1]);
          return Math.max(max, span);
        }, 0);

        expect(webhooksSent).toBeLessThanOrEqual(10);
        expect(webhooksSent).toBe(0);
        expect(healthLogsAppended).toBeLessThanOrEqual(50);
        expect(maxSpanDays).toBeGreaterThan(0);
        expect(maxSpanDays).toBeLessThanOrEqual(366);
      } finally {
        listSpy.mockRestore();
        recordHealthSpy.mockRestore();
      }
    });
  });
});
