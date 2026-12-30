import fs from 'fs';
import path from 'path';
import { setupGasGlobals, resetGasGlobals } from './mocks/GasMocks';

setupGasGlobals();
const Observability = require('../Observability');

export interface GasManifest {
  oauthScopes?: string[];
  urlFetchWhitelist?: string[];
  dependencies?: {
    enabledAdvancedServices?: Array<{ userSymbol: string; serviceId: string; version: string }>;
  };
}

export interface ManifestContractViolation {
  file: string;
  rule: 'oauthScopes' | 'urlFetchWhitelist' | 'enabledAdvancedServices';
  detail: string;
}

/**
 * Validates that every GAS source file's service calls and UrlFetchApp targets
 * are declared in gas/appsscript.json (oauthScopes, urlFetchWhitelist, enabledAdvancedServices).
 */
export function validateGasManifestContracts(
  manifest: GasManifest,
  files: Array<{ name: string; content: string }>
): ManifestContractViolation[] {
  const violations: ManifestContractViolation[] = [];
  const scopes = new Set(manifest.oauthScopes || []);
  const whitelist = manifest.urlFetchWhitelist || [];
  const advancedServices = (manifest.dependencies?.enabledAdvancedServices || []).map(
    (s) => s.userSymbol
  );
  let anyUrlFetchCall = false;

  for (const { name, content } of files) {
    // Strip block comments and line comments to avoid false positives from JSDoc/comments
    const codeOnly = content.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

    if (/\bSpreadsheetApp\b/.test(codeOnly)) {
      if (
        !scopes.has('https://www.googleapis.com/auth/spreadsheets') &&
        !scopes.has('https://www.googleapis.com/auth/spreadsheets.currentonly')
      ) {
        violations.push({
          file: name,
          rule: 'oauthScopes',
          detail: 'Uses SpreadsheetApp without declaring spreadsheets OAuth scope',
        });
      }
    }

    if (/\bMailApp\b/.test(codeOnly)) {
      if (!scopes.has('https://www.googleapis.com/auth/script.send_mail')) {
        violations.push({
          file: name,
          rule: 'oauthScopes',
          detail: 'Uses MailApp without declaring script.send_mail OAuth scope',
        });
      }
    }

    if (/\bCalendarApp\b/.test(codeOnly)) {
      if (
        !scopes.has('https://www.googleapis.com/auth/calendar') &&
        !scopes.has('https://www.googleapis.com/auth/calendar.events')
      ) {
        violations.push({
          file: name,
          rule: 'oauthScopes',
          detail: 'Uses CalendarApp without declaring calendar OAuth scope',
        });
      }
    }

    if (/\bCalendar\.Events\b/.test(codeOnly)) {
      if (
        !scopes.has('https://www.googleapis.com/auth/calendar.events') &&
        !scopes.has('https://www.googleapis.com/auth/calendar')
      ) {
        violations.push({
          file: name,
          rule: 'oauthScopes',
          detail: 'Uses Calendar.Events without declaring calendar.events OAuth scope',
        });
      }
      if (!advancedServices.includes('Calendar')) {
        violations.push({
          file: name,
          rule: 'enabledAdvancedServices',
          detail:
            'Uses Calendar Advanced Service without enabling Calendar in dependencies.enabledAdvancedServices',
        });
      }
    }

    if (/\bCalendar\.CalendarList\b/.test(codeOnly)) {
      if (
        !scopes.has('https://www.googleapis.com/auth/calendar.calendarlist.readonly') &&
        !scopes.has('https://www.googleapis.com/auth/calendar')
      ) {
        violations.push({
          file: name,
          rule: 'oauthScopes',
          detail:
            'Uses Calendar.CalendarList without declaring calendar.calendarlist.readonly OAuth scope',
        });
      }
      if (!advancedServices.includes('Calendar')) {
        violations.push({
          file: name,
          rule: 'enabledAdvancedServices',
          detail:
            'Uses Calendar Advanced Service without enabling Calendar in dependencies.enabledAdvancedServices',
        });
      }
    }

    if (/\bScriptApp\./.test(codeOnly)) {
      if (!scopes.has('https://www.googleapis.com/auth/script.scriptapp')) {
        violations.push({
          file: name,
          rule: 'oauthScopes',
          detail: 'Uses ScriptApp without declaring script.scriptapp OAuth scope',
        });
      }
    }

    if (/\bUrlFetchApp\.fetch\b/.test(codeOnly)) {
      anyUrlFetchCall = true;
      if (!scopes.has('https://www.googleapis.com/auth/script.external_request')) {
        violations.push({
          file: name,
          rule: 'oauthScopes',
          detail: 'Uses UrlFetchApp.fetch without declaring script.external_request OAuth scope',
        });
      }

      // Check literal URLs passed to UrlFetchApp.fetch(...)
      const literalFetchRe = /\bUrlFetchApp\.fetch\s*\(\s*['"`](https?:\/\/[^'"`]+)['"`]/g;
      let match: RegExpExecArray | null;
      while ((match = literalFetchRe.exec(codeOnly)) !== null) {
        const targetUrl = match[1];
        const allowed = whitelist.some((prefix) => targetUrl.startsWith(prefix));
        if (!allowed) {
          violations.push({
            file: name,
            rule: 'urlFetchWhitelist',
            detail: `UrlFetchApp.fetch target "${targetUrl}" is not covered by urlFetchWhitelist`,
          });
        }
      }

      // Check known webhook host references used in alert dispatchers
      const hostChecks: Array<{ pattern: RegExp; expectedPrefix: string }> = [
        { pattern: /chat\.googleapis\.com/i, expectedPrefix: 'https://chat.googleapis.com/' },
        {
          pattern: /discord\.com\/api\/webhooks|discord\.com/i,
          expectedPrefix: 'https://discord.com/api/webhooks/',
        },
        { pattern: /hooks\.slack\.com/i, expectedPrefix: 'https://hooks.slack.com/' },
        { pattern: /ntfy\.sh/i, expectedPrefix: 'https://ntfy.sh/' },
      ];

      for (const hc of hostChecks) {
        if (hc.pattern.test(codeOnly)) {
          const allowed = whitelist.some(
            (prefix) => hc.expectedPrefix.startsWith(prefix) || prefix.startsWith(hc.expectedPrefix)
          );
          if (!allowed) {
            violations.push({
              file: name,
              rule: 'urlFetchWhitelist',
              detail: `Webhook host "${hc.expectedPrefix}" referenced alongside UrlFetchApp.fetch is missing from urlFetchWhitelist`,
            });
          }
        }
      }
    }
  }

  if (!anyUrlFetchCall) {
    if (scopes.has('https://www.googleapis.com/auth/script.external_request')) {
      violations.push({
        file: 'appsscript.json',
        rule: 'oauthScopes',
        detail:
          'Declares unused script.external_request OAuth scope when no UrlFetchApp.fetch call exists',
      });
    }
    if (whitelist.length > 0) {
      violations.push({
        file: 'appsscript.json',
        rule: 'urlFetchWhitelist',
        detail: 'Declares unused urlFetchWhitelist entries when no UrlFetchApp.fetch call exists',
      });
    }
  }

  return violations;
}

describe('GAS Manifest-Contract Enforcement (gas/appsscript.json)', () => {
  const gasDir = path.resolve(__dirname, '..');
  const manifestPath = path.join(gasDir, 'appsscript.json');
  const shippedManifest: GasManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  beforeEach(() => {
    resetGasGlobals();
  });

  it('all shipped gas/*.js modules strictly comply with gas/appsscript.json oauthScopes, urlFetchWhitelist, and enabledAdvancedServices', () => {
    const jsFiles = fs
      .readdirSync(gasDir)
      .filter((f) => f.endsWith('.js'))
      .map((name) => ({
        name,
        content: fs.readFileSync(path.join(gasDir, name), 'utf8'),
      }));

    expect(jsFiles.length).toBeGreaterThanOrEqual(4);
    const violations = validateGasManifestContracts(shippedManifest, jsFiles);
    expect(violations).toEqual([]);
  });

  it('fails contract validation when a gas/ module calls SpreadsheetApp without spreadsheets OAuth scope', () => {
    const violations = validateGasManifestContracts(shippedManifest, [
      {
        name: 'SimulatedSheetWriter.js',
        content: 'function writeLog() { SpreadsheetApp.getActiveSpreadsheet().appendRow([1]); }',
      },
    ]);

    expect(violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          file: 'SimulatedSheetWriter.js',
          rule: 'oauthScopes',
          detail: expect.stringContaining('SpreadsheetApp'),
        }),
      ])
    );
  });

  it('fails contract validation when a gas/ module calls MailApp without script.send_mail OAuth scope', () => {
    const violations = validateGasManifestContracts(shippedManifest, [
      {
        name: 'SimulatedMailer.js',
        content: 'function sendDigest() { MailApp.sendEmail("a@b.com", "Hi", "Body"); }',
      },
    ]);

    expect(violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          file: 'SimulatedMailer.js',
          rule: 'oauthScopes',
          detail: expect.stringContaining('MailApp'),
        }),
      ])
    );
  });

  it('fails contract validation when a gas/ module calls Calendar.CalendarList without calendar.calendarlist.readonly OAuth scope', () => {
    const manifestWithoutCalendarList: GasManifest = {
      ...shippedManifest,
      oauthScopes: (shippedManifest.oauthScopes || []).filter(
        (s) => s !== 'https://www.googleapis.com/auth/calendar.calendarlist.readonly'
      ),
    };

    const violations = validateGasManifestContracts(manifestWithoutCalendarList, [
      {
        name: 'SimulatedCalendarList.js',
        content: 'function listCals() { return Calendar.CalendarList.list(); }',
      },
    ]);

    expect(violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          file: 'SimulatedCalendarList.js',
          rule: 'oauthScopes',
          detail: expect.stringContaining('calendar.calendarlist.readonly'),
        }),
      ])
    );
  });

  it('fails contract validation when script.external_request or urlFetchWhitelist is declared without any UrlFetchApp.fetch call', () => {
    const bloatedManifest: GasManifest = {
      ...shippedManifest,
      oauthScopes: [
        ...(shippedManifest.oauthScopes || []),
        'https://www.googleapis.com/auth/script.external_request',
      ],
      urlFetchWhitelist: ['https://chat.googleapis.com/'],
    };

    const violations = validateGasManifestContracts(bloatedManifest, [
      {
        name: 'CloudLoggingOnly.js',
        content: 'function logEvent() { console.log("ok"); }',
      },
    ]);

    expect(violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          file: 'appsscript.json',
          rule: 'oauthScopes',
          detail: expect.stringContaining('script.external_request'),
        }),
        expect.objectContaining({
          file: 'appsscript.json',
          rule: 'urlFetchWhitelist',
          detail: expect.stringContaining('urlFetchWhitelist'),
        }),
      ])
    );
  });

  it('fails contract validation when a gas/ module calls UrlFetchApp.fetch on an unwhitelisted domain or missing external_request scope', () => {
    const webhookManifest: GasManifest = {
      ...shippedManifest,
      oauthScopes: [
        ...(shippedManifest.oauthScopes || []),
        'https://www.googleapis.com/auth/script.external_request',
      ],
      urlFetchWhitelist: ['https://chat.googleapis.com/'],
    };

    const unwhitelistedViolations = validateGasManifestContracts(webhookManifest, [
      {
        name: 'UnwhitelistedFetch.js',
        content: 'function ping() { UrlFetchApp.fetch("https://evil.example.com/webhook"); }',
      },
    ]);

    expect(unwhitelistedViolations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          file: 'UnwhitelistedFetch.js',
          rule: 'urlFetchWhitelist',
          detail: expect.stringContaining('https://evil.example.com/webhook'),
        }),
      ])
    );

    const syntheticFetchSource =
      'function ping() { UrlFetchApp.fetch("https://chat.googleapis.com/v1/spaces/AAA/messages"); }';
    const missingScopeAndWhitelist = validateGasManifestContracts(shippedManifest, [
      { name: 'SyntheticFetch.js', content: syntheticFetchSource },
    ]);

    expect(missingScopeAndWhitelist.some((v) => v.rule === 'oauthScopes')).toBe(true);
    expect(missingScopeAndWhitelist.some((v) => v.rule === 'urlFetchWhitelist')).toBe(true);
  });

  it('verifies gas/Observability.js never invokes UrlFetchApp.fetch (Cloud Logging only)', () => {
    const fetchSpy = jest.fn();
    (global as any).UrlFetchApp = { fetch: fetchSpy };

    expect(Observability.sendTestAlert).toBeUndefined();
    expect(Observability.sendWebhookAlert).toBeUndefined();

    Observability.log('ERROR', 'ContractCheck', 'Synthetic error', {}, new Error('boom'));
    Observability.log('CRITICAL', 'ContractCheck', 'Synthetic critical', {}, new Error('critical'));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('allowlists HTTPS Gmail compose and WhatsApp in openLinkUrlPrefixes and never uses mailto: in gas/AddOn.js', () => {
    const rawManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      addOns?: { common?: { openLinkUrlPrefixes?: string[] } };
    };
    const prefixes = rawManifest.addOns?.common?.openLinkUrlPrefixes || [];

    expect(prefixes).toContain('https://mail.google.com/');
    expect(prefixes).toContain('https://api.whatsapp.com/');
    prefixes.forEach((prefix) => {
      expect(prefix.startsWith('https://')).toBe(true);
      expect(prefix.startsWith('mailto:')).toBe(false);
    });

    const addOnSrc = fs.readFileSync(path.join(gasDir, 'AddOn.js'), 'utf8');
    expect(addOnSrc).toContain('buildGmailComposeUrl');
    expect(addOnSrc).not.toContain('buildEmailShareUrl');
    expect(addOnSrc).not.toContain('mailto:');
  });
});
