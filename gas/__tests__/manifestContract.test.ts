import fs from 'fs';
import path from 'path';
import {
  setupGasGlobals,
  resetGasGlobals,
  MockCalendarAdvancedService,
  MockPropertiesService,
} from './mocks/GasMocks';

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
  addOns?: {
    common?: {
      openLinkUrlPrefixes?: string[];
    };
  };
}

export interface ManifestContractViolation {
  file: string;
  rule: 'oauthScopes' | 'urlFetchWhitelist' | 'enabledAdvancedServices' | 'openLinkUrlPrefixes';
  detail: string;
}

function normalizeUrlSchemeAndHost(url: string): string {
  const match = /^(https?):\/\/([^/?#]+)(.*)$/i.exec(url.trim());
  if (!match) {
    return url.trim();
  }
  return `${match[1].toLowerCase()}://${match[2].toLowerCase()}${match[3] || ''}`;
}

/**
 * Validates that every GAS source file's service calls, UrlFetchApp targets,
 * and literal CardService.newOpenLink().setUrl(...) calls are declared in
 * gas/appsscript.json (oauthScopes, urlFetchWhitelist, enabledAdvancedServices, openLinkUrlPrefixes).
 */
export function validateGasManifestContracts(
  manifest: GasManifest,
  files: Array<{ name: string; content: string }>
): ManifestContractViolation[] {
  const violations: ManifestContractViolation[] = [];
  const scopes = new Set(manifest.oauthScopes || []);
  const whitelist = manifest.urlFetchWhitelist || [];
  const openLinkPrefixes = manifest.addOns?.common?.openLinkUrlPrefixes || [];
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

    // Check literal URLs passed to CardService.newOpenLink().setUrl(...)
    const literalOpenLinkRe =
      /\bCardService\.newOpenLink\s*\(\s*\)\s*\.setUrl\s*\(\s*(['"`])([^'"`]+)\1/g;
    let openLinkMatch: RegExpExecArray | null;
    while ((openLinkMatch = literalOpenLinkRe.exec(codeOnly)) !== null) {
      const targetUrl = openLinkMatch[2];
      const normalizedTarget = normalizeUrlSchemeAndHost(targetUrl);
      const allowed = openLinkPrefixes.some((prefix) => normalizedTarget.startsWith(prefix));
      if (!allowed) {
        violations.push({
          file: name,
          rule: 'openLinkUrlPrefixes',
          detail: `CardService.newOpenLink().setUrl("${targetUrl}") is not covered by openLinkUrlPrefixes`,
        });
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
            verifiedOpenLinkUrls.some((url) => url.startsWith('https://www.ongoody.com/?'))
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

  it('fails contract validation when a gas/ module passes an unallowlisted literal URL to CardService.newOpenLink().setUrl(...)', () => {
    const violations = validateGasManifestContracts(shippedManifest, [
      {
        name: 'SimulatedOpenLink.js',
        content:
          "function buildBtn() { return CardService.newOpenLink().setUrl('https://unallowlisted.example.com/path'); }",
      },
    ]);

    expect(violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          file: 'SimulatedOpenLink.js',
          rule: 'openLinkUrlPrefixes',
          detail: expect.stringContaining('https://unallowlisted.example.com/path'),
        }),
      ])
    );
  });

  it('keeps AddOn.OPEN_LINK_URL_PREFIXES in exact parity with gas/appsscript.json and normalizes scheme/host in isAllowlistedOpenLinkUrl', () => {
    const manifestPrefixes = shippedManifest.addOns?.common?.openLinkUrlPrefixes || [];
    expect(AddOn.OPEN_LINK_URL_PREFIXES).toEqual(manifestPrefixes);

    expect(manifestPrefixes).toContain('https://contacts.google.com/');
    expect(manifestPrefixes).toContain('https://www.ups.com/');
    expect(manifestPrefixes).toContain('https://www.fedex.com/');
    expect(manifestPrefixes).toContain('https://tools.usps.com/');
    expect(manifestPrefixes).toContain('https://www.dhl.com/');

    expect(
      AddOn.isAllowlistedOpenLinkUrl('HTTPS://WWW.UPS.COM/track?tracknum=1Z999AA10123456784')
    ).toBe(true);
    expect(
      AddOn.isAllowlistedOpenLinkUrl('https://tools.usps.com/go/TrackConfirmAction?tLabels=9400')
    ).toBe(true);
    expect(AddOn.isAllowlistedOpenLinkUrl('https://contacts.google.com/')).toBe(true);
    expect(AddOn.isAllowlistedOpenLinkUrl('https://www.ups.com.evil.com/track')).toBe(false);
    expect(AddOn.isAllowlistedOpenLinkUrl('https://www.ups.com@evil.com/track')).toBe(false);
    expect(AddOn.isAllowlistedOpenLinkUrl('http://www.ups.com/track')).toBe(false);
    expect(AddOn.isAllowlistedOpenLinkUrl('https://custom-carrier.example/track/123')).toBe(false);
  });

  it('ensures read-only celebration cards emit allowlisted Open Google Contacts and all openLink URLs comply with openLinkUrlPrefixes', () => {
    const allowedPrefixes = shippedManifest.addOns?.common?.openLinkUrlPrefixes || [];

    const collectOpenLinkUrls = (node: unknown, urls: string[] = []): string[] => {
      if (!node || typeof node !== 'object') return urls;
      if (Array.isArray(node)) {
        for (const item of node) collectOpenLinkUrls(item, urls);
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

    MockCalendarAdvancedService.addCalendar({
      id: 'addressbook#contacts@group.v.calendar.google.com',
      summary: 'Birthdays',
      primary: false,
      accessRole: 'reader',
      timeZone: 'America/Los_Angeles',
    });

    const card = AddOn.buildCelebrationCard(
      {
        id: 'evt_readonly_contacts',
        summary: "Maya's Birthday",
        start: { date: '2026-12-31' },
        end: { date: '2027-01-01' },
      },
      {
        isCelebration: true,
        type: 'Birthday',
        category: 'birthday',
        recipientName: 'Maya',
      },
      AutoGifterCore,
      'addressbook#contacts@group.v.calendar.google.com',
      'evt_readonly_contacts',
      'en-US'
    );

    const openLinkUrls = collectOpenLinkUrls(card);
    expect(openLinkUrls).toContain('https://contacts.google.com/');
    const unallowlisted = openLinkUrls.filter(
      (url) => !allowedPrefixes.some((prefix) => normalizeUrlSchemeAndHost(url).startsWith(prefix))
    );
    expect(unallowlisted).toEqual([]);
  });

  it('renders Track Order OpenLink for allowlisted carriers and falls back to escaped plain text for unallowlisted tracking and reorder URLs in Gift Tracker', () => {
    const allowedPrefixes = shippedManifest.addOns?.common?.openLinkUrlPrefixes || [];

    const collectOpenLinkUrls = (node: unknown, urls: string[] = []): string[] => {
      if (!node || typeof node !== 'object') return urls;
      if (Array.isArray(node)) {
        for (const item of node) collectOpenLinkUrls(item, urls);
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

    const seeded = [
      {
        timestamp: '2026-12-28T10:00:00.000Z',
        eventId: 'evt_ups',
        calendarId: 'primary',
        recipientName: 'UPS Recipient',
        celebrationType: 'birthday',
        eventDate: '2026-12-31',
        year: 2026,
        giftName: 'Roses',
        brand: 'FloristOne',
        status: 'shipped',
        trackingUrl: 'HTTPS://WWW.UPS.COM/track?tracknum=1Z999AA10123456784',
      },
      {
        timestamp: '2026-12-27T10:00:00.000Z',
        eventId: 'evt_fedex',
        calendarId: 'primary',
        recipientName: 'FedEx Recipient',
        celebrationType: 'birthday',
        eventDate: '2026-12-31',
        year: 2026,
        giftName: 'Tulips',
        brand: 'FloristOne',
        status: 'shipped',
        trackingUrl: 'https://www.fedex.com/fedextrack/?trknbr=123456789012',
      },
      {
        timestamp: '2026-12-26T10:00:00.000Z',
        eventId: 'evt_usps',
        calendarId: 'primary',
        recipientName: 'USPS Recipient',
        celebrationType: 'birthday',
        eventDate: '2026-12-31',
        year: 2026,
        giftName: 'Orchids',
        brand: 'FloristOne',
        status: 'shipped',
        trackingUrl: 'https://tools.usps.com/go/TrackConfirmAction?tLabels=9400111899223',
      },
      {
        timestamp: '2026-12-25T10:00:00.000Z',
        eventId: 'evt_dhl',
        calendarId: 'primary',
        recipientName: 'DHL Recipient',
        celebrationType: 'birthday',
        eventDate: '2026-12-31',
        year: 2026,
        giftName: 'Lilies',
        brand: 'FloristOne',
        status: 'shipped',
        trackingUrl: 'https://www.dhl.com/us-en/home/tracking.html?tracking-id=999999',
      },
      {
        timestamp: '2026-12-24T10:00:00.000Z',
        eventId: 'evt_custom',
        calendarId: 'primary',
        recipientName: 'Custom Carrier Recipient',
        celebrationType: 'anniversary',
        eventDate: '2026-12-30',
        year: 2026,
        giftName: 'Local Box',
        brand: 'Local Shop',
        status: 'delivered',
        trackingUrl: 'https://local-courier.example/track?id=42&tag=<b>vip</b>',
        reorderUrl: 'https://local-shop.example/reorder/42',
      },
    ];

    MockPropertiesService.getUserProperties().setProperty(
      'AUTOGIFTER_GIFT_HISTORY',
      JSON.stringify(seeded)
    );

    const card = AddOn.buildGiftTrackerCard({});
    const openLinkUrls = collectOpenLinkUrls(card);
    const unallowlisted = openLinkUrls.filter(
      (url) => !allowedPrefixes.some((prefix) => normalizeUrlSchemeAndHost(url).startsWith(prefix))
    );
    expect(unallowlisted).toEqual([]);

    const listSection = card.sections.find((s: any) =>
      String(s.header || '').includes('Tracked Gifts (5 of 5)')
    );
    expect(listSection).toBeDefined();

    const allButtons = listSection.widgets
      .filter((w: any) => w.type === 'ButtonSet')
      .flatMap((bs: any) => bs.buttons);
    const trackOrderBtns = allButtons.filter(
      (b: any) =>
        typeof b.text === 'string' && b.text.startsWith('Track Order for ') && b.text.endsWith(' ↗')
    );
    expect(trackOrderBtns).toHaveLength(4);
    expect(trackOrderBtns.map((b: any) => b.openLink.url)).toEqual(
      expect.arrayContaining([
        'https://www.ups.com/track?tracknum=1Z999AA10123456784',
        'https://www.fedex.com/fedextrack/?trknbr=123456789012',
        'https://tools.usps.com/go/TrackConfirmAction?tLabels=9400111899223',
        'https://www.dhl.com/us-en/home/tracking.html?tracking-id=999999',
      ])
    );

    const customWidget = listSection.widgets.find(
      (w: any) => w.type === 'DecoratedText' && String(w.text).includes('Custom Carrier Recipient')
    );
    expect(customWidget).toBeDefined();
    expect(customWidget.text).toContain(
      'Tracking: https://local-courier.example/track?id=42&amp;tag=&lt;b&gt;vip&lt;/b&gt;'
    );
    expect(customWidget.text).not.toContain('<a ');

    const sendAgainBtns = allButtons.filter(
      (b: any) => typeof b.text === 'string' && b.text.startsWith('Send Again to ')
    );
    expect(sendAgainBtns).toHaveLength(5);
    expect(
      sendAgainBtns.some((b: any) => String(b.openLink?.url || '').includes('local-shop.example'))
    ).toBe(false);
    expect(
      AddOn.buildGasGiftReorderUrl(
        {
          celebrationType: 'anniversary',
          reorderUrl: 'https://local-shop.example/reorder/42',
        },
        AutoGifterCore
      )
    ).toMatch(/^https:\/\/www\.floristone\.com\//);
  });

  test('hoists affiliate lookup out of Gift Tracker row loop for O(1) PropertiesService RPCs', () => {
    const makeSeededHistory = (count: number) =>
      Array.from({ length: count }, (_, idx) => ({
        eventId: `ev-tracker-${idx}`,
        recipientName: `Recipient ${idx}`,
        celebrationType: 'birthday',
        eventDate: '2026-12-01',
        year: 2026,
        giftName: `Bouquet ${idx}`,
        brand: 'FloristOne',
        status: 'ordered',
      }));

    const countPropertiesRpcs = (fn: () => void) => {
      const userStore = MockPropertiesService.getUserProperties();
      const scriptStore = MockPropertiesService.getScriptProperties();
      const userGetPropsSpy = jest.spyOn(userStore, 'getProperties');
      const userGetPropSpy = jest.spyOn(userStore, 'getProperty');
      const scriptGetPropsSpy = jest.spyOn(scriptStore, 'getProperties');
      const scriptGetPropSpy = jest.spyOn(scriptStore, 'getProperty');
      try {
        fn();
        const userReads = userGetPropsSpy.mock.calls.length + userGetPropSpy.mock.calls.length;
        const scriptReads =
          scriptGetPropsSpy.mock.calls.length + scriptGetPropSpy.mock.calls.length;
        return {
          total: userReads + scriptReads,
          userReads,
          scriptReads,
        };
      } finally {
        userGetPropsSpy.mockRestore();
        userGetPropSpy.mockRestore();
        scriptGetPropsSpy.mockRestore();
        scriptGetPropSpy.mockRestore();
      }
    };

    for (const count of [0, 1, 10, 30]) {
      resetGasGlobals();
      MockPropertiesService.getUserProperties().setProperty(
        'AUTOGIFTER_GIFT_HISTORY',
        JSON.stringify(makeSeededHistory(count))
      );
      MockPropertiesService.getScriptProperties().setProperty('floristAffiliateId', '777888999');

      let response: any;
      const counts = countPropertiesRpcs(() => {
        response = AddOn.onOpenGiftTracker({ parameters: {} });
      });

      if (count === 0) {
        expect(counts.total).toBeLessThanOrEqual(1);
        expect(counts.scriptReads).toBe(0);
      } else {
        expect(counts.total).toBeLessThanOrEqual(2);
      }

      const card = response.navigation.pushCard || response.navigation.updateCard;
      expect(card).toBeDefined();
      const listSection = card.sections.find((s: any) =>
        String(s.header || '').includes(`Tracked Gifts (${count} of ${count})`)
      );
      expect(listSection).toBeDefined();
      const sendAgainBtns = listSection.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons)
        .filter((b: any) => typeof b.text === 'string' && b.text.startsWith('Send Again to '));
      expect(sendAgainBtns).toHaveLength(count);
      sendAgainBtns.forEach((btn: any) => {
        expect(String(btn.openLink?.url || '')).toContain('777888999');
      });
    }

    // Zero-match filter on non-empty history skips ScriptProperties read
    resetGasGlobals();
    MockPropertiesService.getUserProperties().setProperty(
      'AUTOGIFTER_GIFT_HISTORY',
      JSON.stringify(makeSeededHistory(10))
    );
    const zeroMatchCounts = countPropertiesRpcs(() => {
      AddOn.onOpenGiftTracker({ parameters: { query: 'no-such-recipient-xyz' } });
    });
    expect(zeroMatchCounts.total).toBeLessThanOrEqual(1);
    expect(zeroMatchCounts.scriptReads).toBe(0);

    // Preloaded userProps + scriptProps executes 0 PropertiesService RPCs at N = 30
    resetGasGlobals();
    const preloadedUserProps = {
      AUTOGIFTER_GIFT_HISTORY: JSON.stringify(makeSeededHistory(30)),
    };
    const preloadedScriptProps = {
      floristAffiliateId: '555444333',
    };
    let preloadedCard: any;
    const preloadedCounts = countPropertiesRpcs(() => {
      preloadedCard = AddOn.buildGiftTrackerCard({
        userProps: preloadedUserProps,
        scriptProps: preloadedScriptProps,
      });
    });
    expect(preloadedCounts.total).toBe(0);
    const preloadedSendAgain = preloadedCard.sections
      .flatMap((s: any) => s.widgets || [])
      .filter((w: any) => w.type === 'ButtonSet')
      .flatMap((bs: any) => bs.buttons)
      .filter((b: any) => typeof b.text === 'string' && b.text.startsWith('Send Again to '));
    expect(preloadedSendAgain).toHaveLength(30);
    expect(String(preloadedSendAgain[0].openLink?.url || '')).toContain('555444333');

    // buildGasGiftReorderUrl accepts pre-resolved affiliateId with 0 RPCs
    let preResolvedUrl = '';
    const reorderCounts = countPropertiesRpcs(() => {
      preResolvedUrl = AddOn.buildGasGiftReorderUrl(
        { celebrationType: 'birthday', giftCode: 'F1-509' },
        AutoGifterCore,
        { affiliateId: '111222333' }
      );
    });
    expect(reorderCounts.total).toBe(0);
    expect(preResolvedUrl).toContain('111222333');

    // onUndoMarkSent from gift_tracker forwards scriptProps so refresh adds 0 extra ScriptProperties RPCs
    resetGasGlobals();
    MockPropertiesService.getUserProperties().setProperty(
      'AUTOGIFTER_GIFT_HISTORY',
      JSON.stringify(makeSeededHistory(5))
    );
    MockPropertiesService.getScriptProperties().setProperty('floristAffiliateId', '444333222');
    const undoCounts = countPropertiesRpcs(() => {
      AddOn.onUndoMarkSent({
        parameters: {
          source: 'gift_tracker',
          eventId: 'ev-tracker-0',
          recipientName: 'Recipient 0',
          eventDate: '2026-12-01',
        },
      });
    });
    expect(undoCounts.scriptReads).toBe(1);
  });
});
