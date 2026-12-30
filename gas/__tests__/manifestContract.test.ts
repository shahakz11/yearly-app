import fs from 'fs';
import path from 'path';
import { setupGasGlobals, resetGasGlobals, MockCalendarAdvancedService } from './mocks/GasMocks';

setupGasGlobals();
const AutoGifterCore = require('../CoreEngine');
const Observability = require('../Observability');
const AddOn = require('../AddOn');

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
    (global as any).AutoGifterCore = AutoGifterCore;
    AutoGifterCore.resetPartnerCredentials();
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
    expect(prefixes).toContain('https://www.starbucks.com/');
    expect(prefixes).toContain('https://www.doordash.com/');
    expect(prefixes).toContain('https://www.target.com/');
    prefixes.forEach((prefix) => {
      expect(prefix.startsWith('https://')).toBe(true);
      expect(prefix.endsWith('/')).toBe(true);
      expect(prefix.startsWith('mailto:')).toBe(false);
    });

    const addOnSrc = fs.readFileSync(path.join(gasDir, 'AddOn.js'), 'utf8');
    expect(addOnSrc).toContain('buildGmailComposeUrl');
    expect(addOnSrc).not.toContain('buildEmailShareUrl');
    expect(addOnSrc).not.toContain('mailto:');
  });

  it('ensures every openLink URL on US and non-US celebration cards complies with openLinkUrlPrefixes, renders fallback CTA, and updates affiliate disclosure', () => {
    const rawManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      addOns?: { common?: { openLinkUrlPrefixes?: string[] } };
    };
    const allowedPrefixes = rawManifest.addOns?.common?.openLinkUrlPrefixes || [];
    expect(allowedPrefixes.length).toBeGreaterThan(0);

    const collectOpenLinkUrls = (node: unknown, urls: string[] = []): string[] => {
      if (!node || typeof node !== 'object') {
        return urls;
      }
      if (Array.isArray(node)) {
        for (const item of node) {
          collectOpenLinkUrls(item, urls);
        }
        return urls;
      }
      const record = node as Record<string, unknown>;
      if (
        record.openLink &&
        typeof record.openLink === 'object' &&
        typeof (record.openLink as Record<string, unknown>).url === 'string'
      ) {
        urls.push((record.openLink as Record<string, unknown>).url as string);
      }
      for (const value of Object.values(record)) {
        collectOpenLinkUrls(value, urls);
      }
      return urls;
    };

    const classification = {
      isCelebration: true,
      type: 'Birthday',
      category: 'birthday',
      recipientName: 'Alex',
    };

    try {
      const scenarios = [
        {
          name: 'US pre-cutoff',
          locale: 'en-US',
          nowIso: '2026-12-29T15:00:00Z',
          eventDate: '2026-12-29',
          expectFallbackCta: false,
        },
        {
          name: 'US post-cutoff (delivery fallback)',
          locale: 'en-US',
          nowIso: '2026-12-29T23:30:00Z',
          eventDate: '2026-12-29',
          expectFallbackCta: true,
        },
        {
          name: 'non-US locale (delivery fallback)',
          locale: 'en-GB',
          nowIso: '2026-12-29T15:00:00Z',
          eventDate: '2026-12-29',
          expectFallbackCta: true,
        },
      ];

      for (const scenario of scenarios) {
        jest.useFakeTimers({ now: new Date(scenario.nowIso) });
        MockCalendarAdvancedService.addCalendar({
          id: 'primary',
          summary: 'Primary',
          primary: true,
          accessRole: 'owner',
          timeZone: 'America/Los_Angeles',
        });
        const card = AddOn.buildCelebrationCard(
          {
            id: `evt_${scenario.locale}_${scenario.expectFallbackCta ? 'fallback' : 'std'}`,
            summary: "Alex's Birthday",
            start: { date: scenario.eventDate },
            end: { date: '2026-12-30' },
          },
          classification,
          AutoGifterCore,
          'primary',
          `evt_${scenario.locale}`,
          scenario.locale
        );

        const openLinkUrls = collectOpenLinkUrls(card);
        expect(openLinkUrls.length).toBeGreaterThanOrEqual(4);

        const unallowlisted = openLinkUrls.filter(
          (url) => !allowedPrefixes.some((prefix) => url.startsWith(prefix))
        );
        expect(unallowlisted).toEqual([]);

        const floristSection = card.sections.find((s: any) =>
          String(s.header || '').includes('FloristOne')
        );
        expect(floristSection).toBeDefined();

        const fallbackBtn = floristSection.widgets
          .filter((w: any) => w.type === 'ButtonSet')
          .flatMap((bs: any) => bs.buttons)
          .find((b: any) => String(b.text || '').includes('Switch to'));

        // Without verified digital gift card credentials, unmonetized fallback CTAs are omitted.
        expect(fallbackBtn).toBeUndefined();

        const disclosureSection = card.sections.find((s: any) =>
          String(s.header || '').includes('Affiliate Disclosure')
        );
        expect(disclosureSection).toBeDefined();
        const disclosureText = JSON.stringify(disclosureSection);
        expect(disclosureText).toContain('FloristOne');
        expect(disclosureText).not.toContain('Giftcards.com');
        expect(disclosureText).not.toContain('Amazon');
        expect(disclosureText).not.toContain('Starbucks');
        expect(disclosureText).not.toContain('DoorDash');
        expect(disclosureText).not.toContain('Target');
        expect(disclosureText).not.toContain('Goody');

        // With verified digital gift card and Goody credentials configured, all links stay allowlisted,
        // delivery fallback CTAs render for post-cutoff/non-US scenarios, and disclosure updates.
        AutoGifterCore.configurePartnerCredentials({
          GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
          AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
          GOODY_PARTNER_ID: 'prod_goody_123',
        });
        try {
          const verifiedCard = AddOn.buildCelebrationCard(
            {
              id: `evt_${scenario.locale}_${scenario.expectFallbackCta ? 'fallback' : 'std'}_verified`,
              summary: "Alex's Birthday",
              start: { date: scenario.eventDate },
              end: { date: '2026-12-30' },
            },
            classification,
            AutoGifterCore,
            'primary',
            `evt_${scenario.locale}_verified`,
            scenario.locale
          );

          const verifiedOpenLinkUrls = collectOpenLinkUrls(verifiedCard);
          expect(verifiedOpenLinkUrls.length).toBeGreaterThanOrEqual(8);
          expect(
            verifiedOpenLinkUrls.some((url) => url.startsWith('https://www.ongoody.com/send-gift'))
          ).toBe(true);
          const verifiedUnallowlisted = verifiedOpenLinkUrls.filter(
            (url) => !allowedPrefixes.some((prefix) => url.startsWith(prefix))
          );
          expect(verifiedUnallowlisted).toEqual([]);

          const verifiedFloristSection = verifiedCard.sections.find((s: any) =>
            String(s.header || '').includes('FloristOne')
          );
          expect(verifiedFloristSection).toBeDefined();
          const verifiedFallbackBtn = verifiedFloristSection.widgets
            .filter((w: any) => w.type === 'ButtonSet')
            .flatMap((bs: any) => bs.buttons)
            .find((b: any) => String(b.text || '').includes('Switch to'));

          if (scenario.expectFallbackCta) {
            expect(verifiedFallbackBtn).toBeDefined();
            expect(
              allowedPrefixes.some((prefix) =>
                String(verifiedFallbackBtn.openLink?.url).startsWith(prefix)
              )
            ).toBe(true);
          } else {
            expect(verifiedFallbackBtn).toBeUndefined();
          }

          const verifiedDisclosureSection = verifiedCard.sections.find((s: any) =>
            String(s.header || '').includes('Affiliate Disclosure')
          );
          expect(verifiedDisclosureSection).toBeDefined();
          const verifiedDisclosureText = JSON.stringify(verifiedDisclosureSection);
          expect(verifiedDisclosureText).toContain('FloristOne');
          expect(verifiedDisclosureText).toContain('Giftcards.com');
          expect(verifiedDisclosureText).toContain('Amazon');
          expect(verifiedDisclosureText).toContain('Goody');
          expect(verifiedDisclosureText).toContain('gift links');
          expect(verifiedDisclosureText).not.toContain('Goody Gift Link');
        } finally {
          AutoGifterCore.resetPartnerCredentials();
        }
      }
    } finally {
      jest.useRealTimers();
    }
  });

  it('cleanly omits the delivery fallback button when unifiedGiftCards is empty', () => {
    const classification = {
      isCelebration: true,
      type: 'Birthday',
      category: 'birthday',
      recipientName: 'Alex',
    };
    const coreWithoutGiftCards = {
      ...AutoGifterCore,
      queryUnifiedCatalog: (opts: any) =>
        opts && opts.category === 'gift_card' ? [] : AutoGifterCore.queryUnifiedCatalog(opts),
    };

    const card = AddOn.buildCelebrationCard(
      {
        id: 'evt_empty_gc',
        summary: "Alex's Birthday",
        start: { date: '2026-12-29' },
        end: { date: '2026-12-30' },
      },
      classification,
      coreWithoutGiftCards,
      'primary',
      'evt_empty_gc',
      'en-GB'
    );

    const floristSection = card.sections.find((s: any) =>
      String(s.header || '').includes('FloristOne')
    );
    expect(floristSection).toBeDefined();
    const fallbackBtn = floristSection.widgets
      .filter((w: any) => w.type === 'ButtonSet')
      .flatMap((bs: any) => bs.buttons)
      .find((b: any) => String(b.text || '').includes('Switch to'));
    expect(fallbackBtn).toBeUndefined();
  });
});
