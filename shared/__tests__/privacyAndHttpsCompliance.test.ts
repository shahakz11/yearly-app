import fs from 'node:fs';
import path from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const CanonicalCoreEngine = require('../CoreEngine.js');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const DOCS_DIR = path.join(REPO_ROOT, 'docs');
const EXTENSION_DIR = path.join(REPO_ROOT, 'extension');
const GAS_DIR = path.join(REPO_ROOT, 'gas');

function walkFiles(dir: string, exts: Set<string>, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '__tests__' || entry.name === 'node_modules') {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, exts, out);
    } else if (exts.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

describe('Zero Tracking & HTTPS-Only Compliance Regression Suite', () => {
  describe('1. Zero tracking in extension/ & gas/ and forbidden third-party ad pixels everywhere', () => {
    const FORBIDDEN_AD_PIXEL_PATTERNS: Array<{ name: string; regex: RegExp }> = [
      { name: 'Facebook Pixel', regex: /connect\.facebook\.net|\bfbq\s*\(/i },
      { name: 'DoubleClick', regex: /doubleclick\.net/i },
      { name: 'TikTok Pixel', regex: /analytics\.tiktok\.com/i },
    ];

    const FORBIDDEN_PRODUCT_TRACKING_PATTERNS: Array<{ name: string; regex: RegExp }> = [
      { name: 'googletagmanager.com', regex: /googletagmanager\.com/i },
      { name: 'google-analytics.com', regex: /google-analytics\.com/i },
      { name: 'gtag.js reference', regex: /gtag\.js/i },
      { name: 'gtag() function or call', regex: /\bgtag\s*\(/i },
      { name: 'gtag_report_conversion', regex: /\bgtag_report_conversion\b/i },
      { name: 'assets/analytics.js script', regex: /analytics\.js/i },
      { name: 'Google Ads tag ID (AW-)', regex: /\bAW-\d{6,}\b/ },
      { name: 'GA4 measurement ID (G-)', regex: /\bG-[A-Z0-9]{8,}\b/ },
      ...FORBIDDEN_AD_PIXEL_PATTERNS,
    ];

    it('zero tracking scripts or analytics tags exist anywhere in extension/ or gas/', () => {
      const productFiles = [
        ...walkFiles(EXTENSION_DIR, new Set(['.js', '.mjs', '.ts', '.html', '.json'])),
        ...walkFiles(GAS_DIR, new Set(['.js', '.gs', '.mjs', '.ts', '.html', '.json'])),
      ];
      expect(productFiles.length).toBeGreaterThan(0);

      const violations: string[] = [];
      for (const file of productFiles) {
        const rel = path.relative(REPO_ROOT, file);
        const content = fs.readFileSync(file, 'utf8');
        for (const { name, regex } of FORBIDDEN_PRODUCT_TRACKING_PATTERNS) {
          if (regex.test(content)) {
            violations.push(`${rel}: matched forbidden product tracking pattern (${name})`);
          }
        }
      }

      expect(violations).toEqual([]);
    });

    it('forbids third-party ad pixels (Facebook, TikTok, DoubleClick) across docs/, extension/, and gas/', () => {
      const files = [
        ...walkFiles(DOCS_DIR, new Set(['.html', '.js', '.mjs', '.txt'])),
        ...walkFiles(EXTENSION_DIR, new Set(['.js', '.mjs', '.ts', '.html', '.json'])),
        ...walkFiles(GAS_DIR, new Set(['.js', '.gs', '.mjs', '.ts', '.html', '.json'])),
      ];
      expect(files.length).toBeGreaterThanOrEqual(9);

      const violations: string[] = [];
      for (const file of files) {
        const rel = path.relative(REPO_ROOT, file);
        const content = fs.readFileSync(file, 'utf8');
        for (const { name, regex } of FORBIDDEN_AD_PIXEL_PATTERNS) {
          if (regex.test(content)) {
            violations.push(`${rel}: matched forbidden third-party ad pixel (${name})`);
          }
        }
      }

      expect(violations).toEqual([]);
    });

    it('allows opt-in Consent Mode v2 docs/assets/analytics.js strictly on docs/', () => {
      const analyticsPath = path.join(DOCS_DIR, 'assets', 'analytics.js');
      expect(fs.existsSync(analyticsPath)).toBe(true);
      const src = fs.readFileSync(analyticsPath, 'utf8');
      expect(src).toContain("gtag('consent', 'default'");
      expect(src).toContain("ad_storage: 'denied'");
      expect(src).toContain("analytics_storage: 'denied'");
    });
  });

  describe('2. HTTPS-only outbound FloristOne URLs across catalog and all CoreEngine bundles', () => {
    const CORE_BUNDLES = [
      'shared/CoreEngine.js',
      'gas/CoreEngine.js',
      'extension/core/CoreEngine.js',
    ];

    it('every detailUrl and cartUrl in shared/catalog.json uses https://www.floristone.com', () => {
      const catalogPath = path.join(REPO_ROOT, 'shared', 'catalog.json');
      const raw = fs.readFileSync(catalogPath, 'utf8');
      expect(raw).not.toMatch(/http:\/\/(?:www\.)?floristone\.com/i);

      const catalog = JSON.parse(raw) as Record<string, Array<{ detailUrl: string; cartUrl: string }>>;
      const occasions = Object.keys(catalog);
      expect(occasions.length).toBeGreaterThan(0);

      let urlCount = 0;
      for (const occasion of occasions) {
        for (const item of catalog[occasion]) {
          expect(item.detailUrl.startsWith('https://www.floristone.com/')).toBe(true);
          expect(item.cartUrl.startsWith('https://www.floristone.com/')).toBe(true);
          urlCount += 2;
        }
      }
      expect(urlCount).toBeGreaterThan(0);
    });

    it('no CoreEngine bundle or sync script emits outbound http:// FloristOne links', () => {
      const filesToCheck = [...CORE_BUNDLES, 'scripts/sync-core-engine.js'];
      const outboundHttpFloristRe = /http:\/\/(?:www\.)?floristone\.com\/(?:cart|detail|index)\.cfm/i;

      for (const rel of filesToCheck) {
        const src = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
        expect(src).not.toMatch(outboundHttpFloristRe);
      }
    });

    it('canonical shared/CoreEngine.js builders emit strictly https:// FloristOne URLs', () => {
      expect(CanonicalCoreEngine.buildGiftUrl('B07')).toMatch(/^https:\/\/www\.floristone\.com\/cart\.cfm\?/);
      expect(CanonicalCoreEngine.getFloristOneCartUrl('B07')).toMatch(/^https:\/\/www\.floristone\.com\/cart\.cfm\?/);
      expect(CanonicalCoreEngine.getFloristOneBrowseUrl('ext_popup', 'birthday')).toMatch(/^https:\/\/www\.floristone\.com\/index\.cfm\?/);

      const enriched = CanonicalCoreEngine.buildEnrichedEventDescription({
        recipientName: 'Alex',
        celebrationType: 'birthday',
      });
      expect(enriched).toContain('https://www.floristone.com/');
      expect(enriched).not.toContain('http://www.floristone.com');
    });

    it('all three CoreEngine.js bundles emit strictly https:// FloristOne URLs', () => {
      for (const rel of CORE_BUNDLES) {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const engine = require(path.join(REPO_ROOT, rel));
        const fullCatalog = engine.getFullCatalog();
        for (const occasion of Object.keys(fullCatalog)) {
          for (const item of fullCatalog[occasion]) {
            expect(item.detailUrl.startsWith('https://www.floristone.com/')).toBe(true);
            expect(item.cartUrl.startsWith('https://www.floristone.com/')).toBe(true);
          }
        }
        expect(engine.buildGiftUrl('B07')).toMatch(/^https:\/\/www\.floristone\.com\/cart\.cfm\?/);
        expect(engine.getFloristOneCartUrl('B07')).toMatch(/^https:\/\/www\.floristone\.com\/cart\.cfm\?/);
        expect(engine.getFloristOneBrowseUrl('gas_addon', 'birthday')).toMatch(/^https:\/\/www\.floristone\.com\/index\.cfm\?/);
      }
    });

    it('preserves legacy http://www.floristone.com cleanup detection in cleanExistingNotes', () => {
      const legacyNote =
        'Bring a card!\n\nhttp://www.floristone.com/cart.cfm?dcode=B07&affiliateid=123';
      expect(CanonicalCoreEngine.cleanExistingNotes(legacyNote)).toBe('Bring a card!');
    });
  });

  describe('3. Local-only diagnostics in extension and GAS add-on', () => {
    it('extension/core/telemetry.js contains zero remote fetch() calls', () => {
      const telemetrySrc = fs.readFileSync(
        path.join(REPO_ROOT, 'extension', 'core', 'telemetry.js'),
        'utf8',
      );
      expect(telemetrySrc).not.toMatch(/\bfetch\s*\(/);
    });

    it('gas/Observability.js contains zero external webhook or email dispatch calls', () => {
      const obsSrc = fs.readFileSync(
        path.join(REPO_ROOT, 'gas', 'Observability.js'),
        'utf8',
      );
      expect(obsSrc).not.toMatch(/\bUrlFetchApp\b/);
      expect(obsSrc).not.toMatch(/\bMailApp\b/);
      expect(obsSrc).not.toMatch(/\bGmailApp\b/);
      expect(obsSrc).not.toMatch(/discord\.com|hooks\.slack\.com|ntfy\.sh|chat\.googleapis\.com/i);
    });

    it('gas/AddOn.js contains no external webhook configuration card or field', () => {
      const addonSrc = fs.readFileSync(
        path.join(REPO_ROOT, 'gas', 'AddOn.js'),
        'utf8',
      );
      expect(addonSrc).not.toContain('gchat_webhook');
      expect(addonSrc).not.toContain('onSaveAndTestChatWebhook');
      expect(addonSrc).not.toContain('createHealthAndAlertSettingsSection');
    });
  });
});
