import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ROOT_DIR = path.resolve(__dirname, '../..');
const TOKENS_JSON_PATH = path.join(ROOT_DIR, 'shared', 'tokens.json');
const TOKENS_CSS_PATH = path.join(ROOT_DIR, 'extension', 'shared', 'tokens.css');
const GAS_MANIFEST_PATH = path.join(ROOT_DIR, 'gas', 'appsscript.json');
const EXT_MANIFEST_PATH = path.join(ROOT_DIR, 'extension', 'manifest.json');
const POPUP_HTML_PATH = path.join(ROOT_DIR, 'extension', 'popup', 'popup.html');
const POPUP_CSS_PATH = path.join(ROOT_DIR, 'extension', 'popup', 'popup.css');
const CONTENT_CSS_PATH = path.join(ROOT_DIR, 'extension', 'content', 'content.css');
const SYNC_TOKENS_SCRIPT = path.join(ROOT_DIR, 'scripts', 'sync-design-tokens.mjs');
const HYGIENE_SCRIPT = path.join(ROOT_DIR, 'scripts', 'verify-repo-hygiene.mjs');

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, '');
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function runNode(scriptPath: string, args: string[] = []) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: ROOT_DIR,
    encoding: 'utf8',
  });
}

function createTempHygieneFixture(): string {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-token-hygiene-'));
  const filesToCopy = [
    '.clasp.json.example',
    'shared/tokens.json',
    'shared/tokens/contrast-tokens.css',
    'shared/CoreEngine.js',
    'shared/piiRedactor.js',
    'gas/appsscript.json',
    'gas/CoreEngine.js',
    'gas/PiiRedactor.js',
    'gas/AddOn.js',
    'extension/manifest.json',
    'extension/background.js',
    'extension/storage.js',
    'extension/core/CoreEngine.js',
    'extension/core/contrast-tokens.css',
    'extension/core/piiRedactor.js',
    'extension/core/telemetry.js',
    'extension/content/dialogController.js',
    'extension/content/calendarDomAdapter.js',
    'extension/content/content.js',
    'extension/content/content.css',
    'extension/popup/popup.html',
    'extension/popup/popup.css',
    'extension/popup/popup.js',
    'extension/shared/tokens.css',
    'extension/icons/icon16.png',
    'extension/icons/icon32.png',
    'extension/icons/icon48.png',
    'extension/icons/icon128.png',
  ];

  for (const rel of filesToCopy) {
    const src = path.join(ROOT_DIR, rel);
    const dst = path.join(tempRoot, rel);
    if (fs.existsSync(src)) {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }
  }
  return tempRoot;
}

describe('Shared Yearly Design Tokens & Automated Parity Checks', () => {
  const tokens = JSON.parse(fs.readFileSync(TOKENS_JSON_PATH, 'utf8'));

  it('defines Yearly rose primary, rose hover, rose light, slate neutral, and disallowed tokens in shared/tokens.json', () => {
    expect(tokens.brand).toBe('Yearly');
    expect(tokens.colors.rose.primary).toBe('#E11D48');
    expect(tokens.colors.rose.hover).toBe('#BE123C');
    expect(tokens.colors.rose.light).toBe('#FFE4E6');
    expect(tokens.colors.rose.subtle).toBe('#FFF1F2');
    expect(tokens.colors.slate.neutral).toBe('#1E293B');
    expect(tokens.colors.slate['900']).toBe('#0F172A');
    expect(tokens.colors.slate['600']).toBe('#475569');

    expect(tokens.disallowed.hexColors).toEqual(
      expect.arrayContaining(['#2563EB', '#0F766E', '#FF3008', '#006241'])
    );
    expect(tokens.disallowed.brandStrings).toEqual(
      expect.arrayContaining([
        'Auto-Gifter Extension',
        'autogifter-diagnostics',
        'Auto-Gifter GAS Backend',
      ])
    );
  });

  it('maintains WCAG AA (>= 4.5:1) contrast for primary surfaces and light tint badges', () => {
    expect(contrastRatio('#FFFFFF', tokens.colors.rose.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#FFFFFF', tokens.colors.rose.hover)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#FFFFFF', tokens.colors.slate.neutral)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens.colors.rose.dark, tokens.colors.rose.light)).toBeGreaterThanOrEqual(
      4.5
    );
    expect(
      contrastRatio(tokens.colors.rose.dark, tokens.colors.rose.subtle)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.slate.neutral, tokens.colors.slate['100'])
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps extension/shared/tokens.css deterministically synced with shared/tokens.json', () => {
    expect(fs.existsSync(TOKENS_CSS_PATH)).toBe(true);
    const res = runNode(SYNC_TOKENS_SCRIPT, ['--check']);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('matches shared/tokens.json');
  });

  it('loads tokens.css before popup.css and content.css, and consumes Yearly CSS variables', () => {
    const popupHtml = fs.readFileSync(POPUP_HTML_PATH, 'utf8');
    expect(popupHtml.indexOf('../shared/tokens.css')).toBeGreaterThan(-1);
    expect(popupHtml.indexOf('../shared/tokens.css')).toBeLessThan(popupHtml.indexOf('popup.css'));

    const manifest = JSON.parse(fs.readFileSync(EXT_MANIFEST_PATH, 'utf8'));
    const cssList: string[] = manifest.content_scripts[0].css;
    expect(cssList.indexOf('shared/tokens.css')).toBeGreaterThan(-1);
    expect(cssList.indexOf('shared/tokens.css')).toBeLessThan(
      cssList.indexOf('content/content.css')
    );

    const popupCss = fs.readFileSync(POPUP_CSS_PATH, 'utf8');
    const contentCss = fs.readFileSync(CONTENT_CSS_PATH, 'utf8');
    expect(popupCss).toContain('var(--yearly-rose-primary)');
    expect(contentCss).toContain('var(--yearly-rose-primary)');
    expect(popupCss).toContain('var(--yearly-slate-neutral)');
    expect(contentCss).toContain('var(--yearly-slate-neutral)');
  });

  it('sets gas/appsscript.json layoutProperties to Yearly rose primary and rose dark secondary', () => {
    const gasManifest = JSON.parse(fs.readFileSync(GAS_MANIFEST_PATH, 'utf8'));
    expect(gasManifest.addOns.common.layoutProperties.primaryColor).toBe('#E11D48');
    expect(gasManifest.addOns.common.layoutProperties.secondaryColor).toBe('#9F1239');
  });

  it('passes scripts/verify-repo-hygiene.mjs on the live repository', () => {
    const res = runNode(HYGIENE_SCRIPT);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('extension/shared/tokens.css matches shared/tokens.json');
    expect(res.stdout).toContain(
      'extension/core/contrast-tokens.css matches shared/tokens/contrast-tokens.css'
    );
    expect(res.stdout).toContain('gas/appsscript.json layoutProperties match Yearly tokens');
  });

  it('syncs extension/core/contrast-tokens.css verbatim from shared/tokens/contrast-tokens.css via scripts/sync-design-tokens.mjs', () => {
    const tempRoot = createTempHygieneFixture();
    try {
      const canonicalPath = path.join(tempRoot, 'shared', 'tokens', 'contrast-tokens.css');
      const extContrastPath = path.join(tempRoot, 'extension', 'core', 'contrast-tokens.css');

      // Remove the extension copy and verify --check fails
      fs.rmSync(extContrastPath);
      const missingCheck = runNode(SYNC_TOKENS_SCRIPT, ['--root', tempRoot, '--check']);
      expect(missingCheck.status).toBe(1);
      expect(missingCheck.stderr).toContain('extension/core/contrast-tokens.css');
      expect(missingCheck.stderr).toContain('npm run build:tokens');

      // Run sync without --check and verify byte-identical copy is restored
      const syncRes = runNode(SYNC_TOKENS_SCRIPT, ['--root', tempRoot]);
      expect(syncRes.status).toBe(0);
      expect(fs.readFileSync(extContrastPath).equals(fs.readFileSync(canonicalPath))).toBe(true);

      // Verify --check now passes
      const passCheck = runNode(SYNC_TOKENS_SCRIPT, ['--root', tempRoot, '--check']);
      expect(passCheck.status).toBe(0);
      expect(passCheck.stdout).toContain(
        'extension/core/contrast-tokens.css matches shared/tokens/contrast-tokens.css'
      );

      // Introduce drift and verify --check fails with actionable message
      fs.appendFileSync(extContrastPath, '\n/* manual contrast drift */\n', 'utf8');
      const driftCheck = runNode(SYNC_TOKENS_SCRIPT, ['--root', tempRoot, '--check']);
      expect(driftCheck.status).toBe(1);
      expect(driftCheck.stderr).toContain(
        'extension/core/contrast-tokens.css is out of sync with shared/tokens/contrast-tokens.css'
      );
      expect(driftCheck.stderr).toContain('npm run build:tokens');
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('fails scripts/verify-repo-hygiene.mjs when extension/core/contrast-tokens.css drifts from shared/tokens/contrast-tokens.css', () => {
    const tempRoot = createTempHygieneFixture();
    try {
      fs.appendFileSync(
        path.join(tempRoot, 'extension', 'core', 'contrast-tokens.css'),
        '\n/* manual contrast drift */\n',
        'utf8'
      );
      const res = runNode(HYGIENE_SCRIPT, ['--root', tempRoot]);
      expect(res.status).toBe(1);
      expect(res.stderr).toContain(
        'extension/core/contrast-tokens.css does not match shared/tokens/contrast-tokens.css'
      );
      expect(res.stderr).toContain('npm run build:tokens');
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('fails scripts/verify-repo-hygiene.mjs when extension/shared/tokens.css drifts from shared/tokens.json', () => {
    const tempRoot = createTempHygieneFixture();
    try {
      fs.appendFileSync(
        path.join(tempRoot, 'extension', 'shared', 'tokens.css'),
        '\n/* manual drift */\n',
        'utf8'
      );
      const res = runNode(HYGIENE_SCRIPT, ['--root', tempRoot]);
      expect(res.status).toBe(1);
      expect(res.stderr).toContain('extension/shared/tokens.css does not match shared/tokens.json');
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('fails scripts/verify-repo-hygiene.mjs when a banned legacy hex color is introduced in extension CSS', () => {
    const tempRoot = createTempHygieneFixture();
    try {
      fs.appendFileSync(
        path.join(tempRoot, 'extension', 'popup', 'popup.css'),
        '\n.legacy-test { background: #0f766e; }\n',
        'utf8'
      );
      const res = runNode(HYGIENE_SCRIPT, ['--root', tempRoot]);
      expect(res.status).toBe(1);
      expect(res.stderr).toContain('disallowed hex #0F766E');
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('fails scripts/verify-repo-hygiene.mjs when gas/appsscript.json reverts to DoorDash red or Starbucks green', () => {
    const tempRoot = createTempHygieneFixture();
    try {
      const manifestPath = path.join(tempRoot, 'gas', 'appsscript.json');
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      manifest.addOns.common.layoutProperties.primaryColor = '#FF3008';
      manifest.addOns.common.layoutProperties.secondaryColor = '#006241';
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

      const res = runNode(HYGIENE_SCRIPT, ['--root', tempRoot]);
      expect(res.status).toBe(1);
      expect(res.stderr).toContain('gas/appsscript.json layoutProperties mismatch');
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('fails scripts/verify-repo-hygiene.mjs when a disallowed legacy Auto-Gifter brand string is introduced', () => {
    const tempRoot = createTempHygieneFixture();
    try {
      fs.appendFileSync(
        path.join(tempRoot, 'extension', 'popup', 'popup.js'),
        '\n// test: "Auto-Gifter Extension"\n',
        'utf8'
      );
      const res = runNode(HYGIENE_SCRIPT, ['--root', tempRoot]);
      expect(res.status).toBe(1);
      expect(res.stderr).toContain("disallowed legacy brand string 'Auto-Gifter Extension'");
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
