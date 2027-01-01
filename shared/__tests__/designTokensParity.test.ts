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
const CONTENT_JS_PATH = path.join(ROOT_DIR, 'extension', 'content', 'content.js');
const CONTRAST_TOKENS_CSS_PATH = path.join(ROOT_DIR, 'extension', 'core', 'contrast-tokens.css');
const SYNC_TOKENS_SCRIPT = path.join(ROOT_DIR, 'scripts', 'sync-design-tokens.mjs');
const HYGIENE_SCRIPT = path.join(ROOT_DIR, 'scripts', 'verify-repo-hygiene.mjs');

function extractDefinedCustomProps(cssText: string): Set<string> {
  const defined = new Set<string>();
  const defRe = /(--(?:yearly|popup|ag)-[a-z0-9-]+)\s*:/gi;
  let match: RegExpExecArray | null;
  while ((match = defRe.exec(cssText)) !== null) {
    defined.add(match[1]);
  }
  return defined;
}

function extractReferencedCustomProps(cssText: string): Set<string> {
  const referenced = new Set<string>();
  const refRe = /var\(\s*(--(?:yearly|popup|ag)-[a-z0-9-]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = refRe.exec(cssText)) !== null) {
    referenced.add(match[1]);
  }
  return referenced;
}

function findUndefinedCustomProps(cssText: string, globalDefs: Set<string>): string[] {
  const localDefs = extractDefinedCustomProps(cssText);
  const allDefs = new Set([...globalDefs, ...localDefs]);
  const refs = extractReferencedCustomProps(cssText);
  return [...refs].filter((name) => !allDefs.has(name)).sort();
}

function extractHexDeclarations(cssBlock: string): Record<string, string> {
  const map: Record<string, string> = {};
  const declRe = /(--(?:yearly|popup|ag)-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\b/gi;
  let match: RegExpExecArray | null;
  while ((match = declRe.exec(cssBlock)) !== null) {
    map[match[1]] = match[2].toUpperCase();
  }
  return map;
}

function extractModalShadowCssFromContentJs(contentJs: string): string {
  const startMarker = 'function getModalShadowStyles() {';
  const startIdx = contentJs.indexOf(startMarker);
  if (startIdx === -1) {
    throw new Error('Could not locate getModalShadowStyles() in extension/content/content.js');
  }
  const endMarker = "      ].join('\\n');";
  const endIdx = contentJs.indexOf(endMarker, startIdx);
  if (endIdx === -1) {
    throw new Error(
      'Could not locate end of getModalShadowStyles() in extension/content/content.js'
    );
  }
  const block = contentJs.slice(startIdx, endIdx);
  const lines: string[] = [];
  const lineRe = /^\s*'((?:\\'|[^'])*)',\s*$/gm;
  let match: RegExpExecArray | null;
  while ((match = lineRe.exec(block)) !== null) {
    lines.push(match[1].replace(/\\'/g, "'"));
  }
  return lines.join('\n');
}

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

function createTempHygieneFixture(options: { includeSyncedCopies?: boolean } = {}): string {
  const { includeSyncedCopies = true } = options;
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-token-hygiene-'));
  const filesToCopy = [
    '.clasp.json.example',
    '.github/workflows/deploy.yml',
    'README.md',
    'internal-docs/qa/MANUAL_QA_EXTENSION.md',
    'internal-docs/qa/MANUAL_QA_ADDON.md',
    'shared/tokens.json',
    'shared/tokens/contrast-tokens.css',
    'shared/CoreEngine.js',
    'shared/piiRedactor.js',
    'gas/appsscript.json',
    'gas/AddOn.js',
    'extension/manifest.json',
    'extension/background.js',
    'extension/storage.js',
    'extension/core/contrast-tokens.css',
    'extension/core/partnerConfig.js',
    'extension/core/telemetry.js',
    'extension/shared/a11yHelpers.js',
    'extension/shared/ariaCompositeController.js',
    'extension/shared/chromeStorage.js',
    'extension/shared/runtimeHelpers.js',
    'extension/shared/greetingShareProfileUI.js',
    'extension/shared/floralControlsUI.js',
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

  if (includeSyncedCopies) {
    filesToCopy.push(
      'gas/CoreEngine.js',
      'gas/PiiRedactor.js',
      'extension/core/CoreEngine.js',
      'extension/core/piiRedactor.js'
    );
  }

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
    expect(popupCss).toContain('var(--yearly-slate-neutral)');
    expect(contentCss).toContain('var(--yearly-focus-ring');
    expect(contentCss).not.toContain('--ag-token-');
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

  it('rejects any undefined --yearly-*, --popup-*, or --ag-* CSS custom properties in extension/popup/popup.css and extension/content/content.js', () => {
    const tokensCss = fs.readFileSync(TOKENS_CSS_PATH, 'utf8');
    const contrastCss = fs.readFileSync(CONTRAST_TOKENS_CSS_PATH, 'utf8');
    const popupCss = fs.readFileSync(POPUP_CSS_PATH, 'utf8');
    const contentCss = fs.readFileSync(CONTENT_CSS_PATH, 'utf8');
    const contentJs = fs.readFileSync(CONTENT_JS_PATH, 'utf8');
    const shadowCss = extractModalShadowCssFromContentJs(contentJs);

    const globalDefs = new Set([
      ...extractDefinedCustomProps(tokensCss),
      ...extractDefinedCustomProps(contrastCss),
    ]);

    expect(findUndefinedCustomProps(popupCss, globalDefs)).toEqual([]);
    expect(findUndefinedCustomProps(contentCss, globalDefs)).toEqual([]);
    expect(findUndefinedCustomProps(shadowCss, globalDefs)).toEqual([]);

    // Verify guard catches synthetic undefined token regressions
    expect(
      findUndefinedCustomProps(
        '.broken { background: var(--yearly-rose-tint); color: var(--ag-text); }',
        globalDefs
      )
    ).toEqual(['--ag-text', '--yearly-rose-tint']);
  });

  it('prevents hardcoded light overrides on .empty-filter-* rules below dark media blocks in extension/popup/popup.css', () => {
    const popupCss = fs.readFileSync(POPUP_CSS_PATH, 'utf8');
    const firstDarkIdx = popupCss.indexOf('@media (prefers-color-scheme: dark)');
    expect(firstDarkIdx).toBeGreaterThan(-1);

    const afterFirstDark = popupCss.slice(firstDarkIdx);
    const emptyFilterRuleRe =
      /(\.empty-filter-(?:icon|title|hint)|\.empty-filter-state\s+\.btn-clear-filters(?::hover)?)\s*\{([^}]*)\}/g;
    const matchedSelectors: string[] = [];
    let match: RegExpExecArray | null;
    while ((match = emptyFilterRuleRe.exec(afterFirstDark)) !== null) {
      const selector = match[1];
      const declarations = match[2];
      matchedSelectors.push(selector);
      expect(declarations).not.toMatch(/(?:^|[;\s])(?:color|background|border-color)\s*:\s*#/i);
    }
    expect(matchedSelectors.length).toBeGreaterThanOrEqual(4);
  });

  it('keeps Shadow DOM :host([data-theme="dark"]) and @media (prefers-color-scheme: dark) tokens in sync and WCAG 2.2 AA (>= 4.5:1)', () => {
    const contentJs = fs.readFileSync(CONTENT_JS_PATH, 'utf8');
    const shadowCss = extractModalShadowCssFromContentJs(contentJs);

    const explicitDarkMatch = shadowCss.match(
      /:host\(\[data-theme="dark"\]\),\s*\.autogifter-modal-backdrop\[data-theme="dark"\]\s*\{([\s\S]*?)\}/
    );
    const mediaDarkMatch = shadowCss.match(
      /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:host\(:not\(\[data-theme="light"\]\)\),\s*\.autogifter-modal-backdrop:not\(\[data-theme="light"\]\)\s*\{([\s\S]*?)\}\s*\}/
    );
    expect(explicitDarkMatch).not.toBeNull();
    expect(mediaDarkMatch).not.toBeNull();

    const explicitDarkTokens = extractHexDeclarations(explicitDarkMatch![1]);
    const mediaDarkTokens = extractHexDeclarations(mediaDarkMatch![1]);

    const requiredDarkTokens = [
      '--ag-modal-bg',
      '--ag-surface-bg',
      '--ag-text-primary',
      '--ag-milestone-bg',
      '--ag-milestone-border',
      '--ag-milestone-text',
      '--ag-error-text',
      '--ag-addressless-border',
      '--ag-addressless-active-bg',
      '--ag-addressless-active-border',
      '--ag-addressless-active-text',
      '--ag-focus-ring',
      '--ag-focus-ring-inner',
      '--ag-undo-bg',
      '--ag-undo-border',
      '--ag-undo-text',
      '--ag-undo-accent',
    ];
    for (const tokenName of requiredDarkTokens) {
      expect(explicitDarkTokens[tokenName]).toBeDefined();
      expect(mediaDarkTokens[tokenName]).toBe(explicitDarkTokens[tokenName]);
    }

    // Verify WCAG 2.2 AA (>= 3:1) contrast for dark mode focus ring on modal & inner surfaces
    expect(
      contrastRatio(explicitDarkTokens['--ag-focus-ring'], explicitDarkTokens['--ag-modal-bg'])
    ).toBeGreaterThanOrEqual(3.0);
    expect(
      contrastRatio(
        explicitDarkTokens['--ag-focus-ring'],
        explicitDarkTokens['--ag-focus-ring-inner']
      )
    ).toBeGreaterThanOrEqual(3.0);

    // Verify WCAG 2.2 AA (>= 4.5:1) contrast for dark mode Calendar modal token pairs
    expect(
      contrastRatio(explicitDarkTokens['--ag-text-primary'], explicitDarkTokens['--ag-surface-bg'])
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(
        explicitDarkTokens['--ag-addressless-active-text'],
        explicitDarkTokens['--ag-addressless-active-bg']
      )
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(explicitDarkTokens['--ag-error-text'], explicitDarkTokens['--ag-modal-bg'])
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(explicitDarkTokens['--ag-error-text'], explicitDarkTokens['--ag-surface-bg'])
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(
        explicitDarkTokens['--ag-milestone-text'],
        explicitDarkTokens['--ag-milestone-bg']
      )
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(explicitDarkTokens['--ag-undo-text'], explicitDarkTokens['--ag-undo-bg'])
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(explicitDarkTokens['--ag-undo-accent'], explicitDarkTokens['--ag-undo-bg'])
    ).toBeGreaterThanOrEqual(4.5);

    // Verify supported ZIP banner and undo banner use semantic Shadow DOM tokens
    expect(shadowCss).toContain(
      '.autogifter-zip-status.is-supported { background: var(--ag-notice-bg); border: 1px solid var(--ag-notice-border); color: var(--ag-notice-text); }'
    );
    expect(shadowCss).toContain(
      'background: var(--ag-undo-bg); border: 1px solid var(--ag-undo-border); color: var(--ag-undo-text);'
    );
    expect(shadowCss).toContain(
      '.autogifter-btn-modal-undo { background: transparent; border: none; color: var(--ag-undo-accent);'
    );
  });

  it('prevents hardcoded light hex values in popup floral controls and Sent Gifts History status/feedback rules', () => {
    const popupCss = fs.readFileSync(POPUP_CSS_PATH, 'utf8');
    const floralStart = popupCss.indexOf(
      '/* Inline Destination ZIP & Collapsible Floral Facet Filters */'
    );
    expect(floralStart).toBeGreaterThan(-1);
    const floralSection = popupCss.slice(floralStart);
    const bareHexPropRe = /(?:^|[;\s])(?:color|background|border-color)\s*:\s*#[0-9a-f]{3,6}\b/i;
    expect(floralSection).not.toMatch(bareHexPropRe);

    const historySelectors = [
      '.gift-tracker-status-pill--ordered',
      '.gift-tracker-status-pill--shipped',
      '.gift-tracker-status-pill--delivered',
      '.gift-tracker-status-pill--thanked',
      '.gift-tracker-note-box',
      '.gift-tracker-feedback',
      '.gift-tracker-feedback--error',
      '.gift-tracker-send-again-btn',
    ];
    for (const sel of historySelectors) {
      const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const match = popupCss.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
      expect(match).not.toBeNull();
      expect(match![1]).not.toMatch(bareHexPropRe);
    }
  });

  it('maintains WCAG 2.2 AA (>= 4.5:1) contrast for dark mode semantic tokens in shared/tokens.json and popup.css', () => {
    expect(tokens.colors.dark).toBeDefined();
    expect(
      contrastRatio(tokens.colors.dark.textPrimary, tokens.colors.dark.surface)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.dark.textMuted, tokens.colors.slate['900'])
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.dark.roseActiveText, tokens.colors.dark.roseActiveBg)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.dark.roseActiveText, tokens.colors.dark.roseSurface)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.dark.errorText, tokens.colors.dark.surface)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.dark.milestoneText, tokens.colors.dark.milestoneBg)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.dark.accentText, tokens.colors.dark.surface)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.dark.accentText, tokens.colors.dark.roseSurface)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.dark.successText, tokens.colors.dark.successSurface)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.dark.warningText, tokens.colors.dark.warningSurface)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.dark.warningButtonText, tokens.colors.dark.warningButtonBg)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.dark.statusOrderedText, tokens.colors.dark.statusOrderedBg)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.dark.statusShippedText, tokens.colors.dark.statusShippedBg)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.dark.statusDeliveredText, tokens.colors.dark.statusDeliveredBg)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.dark.statusThankedText, tokens.colors.dark.statusThankedBg)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.dark.textPrimary, tokens.colors.dark.noteSurface)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.dark.feedbackSuccessText, tokens.colors.dark.surface)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.dark.feedbackErrorText, tokens.colors.dark.surface)
    ).toBeGreaterThanOrEqual(4.5);

    // Light mode semantic pairs remain WCAG AA (>= 4.5:1)
    expect(
      contrastRatio(tokens.colors.semantic.roseActiveText, tokens.colors.semantic.roseActiveBg)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.semantic.milestoneText, tokens.colors.semantic.milestoneBg)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.semantic.errorText, tokens.colors.slate.white)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.semantic.accentText, tokens.colors.slate.white)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.semantic.successText, tokens.colors.semantic.successSurface)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.semantic.warningText, tokens.colors.semantic.warningSurface)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(
        tokens.colors.semantic.statusOrderedText,
        tokens.colors.semantic.statusOrderedBg
      )
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(
        tokens.colors.semantic.statusThankedText,
        tokens.colors.semantic.statusThankedBg
      )
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.semantic.feedbackSuccessText, tokens.colors.slate.white)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.semantic.feedbackErrorText, tokens.colors.slate.white)
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps package.json lint:hygiene strictly read-only without calling build:core', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
    expect(pkg.scripts['lint:hygiene']).toBe('node scripts/verify-repo-hygiene.mjs');
    expect(pkg.scripts['lint:hygiene']).not.toContain('build:core');
  });

  it('passes scripts/verify-repo-hygiene.mjs on a clean checkout fixture without gitignored synced copies and does not create them', () => {
    const tempRoot = createTempHygieneFixture({ includeSyncedCopies: false });
    try {
      const gitignoredCopies = [
        'gas/CoreEngine.js',
        'gas/PiiRedactor.js',
        'extension/core/CoreEngine.js',
        'extension/core/piiRedactor.js',
      ];
      for (const rel of gitignoredCopies) {
        expect(fs.existsSync(path.join(tempRoot, rel))).toBe(false);
      }

      const res = runNode(HYGIENE_SCRIPT, ['--root', tempRoot]);
      expect(res.status).toBe(0);
      expect(res.stdout).toContain('CoreEngine.js canonical source present (shared/CoreEngine.js)');
      expect(res.stdout).toContain(
        'piiRedactor.js canonical source present (shared/piiRedactor.js)'
      );

      for (const rel of gitignoredCopies) {
        expect(fs.existsSync(path.join(tempRoot, rel))).toBe(false);
      }
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it.each([
    {
      targetRel: 'gas/CoreEngine.js',
      canonicalRel: 'shared/CoreEngine.js',
      bundleName: 'CoreEngine.js',
    },
    {
      targetRel: 'extension/core/CoreEngine.js',
      canonicalRel: 'shared/CoreEngine.js',
      bundleName: 'CoreEngine.js',
    },
    {
      targetRel: 'gas/PiiRedactor.js',
      canonicalRel: 'shared/piiRedactor.js',
      bundleName: 'piiRedactor.js',
    },
    {
      targetRel: 'extension/core/piiRedactor.js',
      canonicalRel: 'shared/piiRedactor.js',
      bundleName: 'piiRedactor.js',
    },
  ])(
    'fails scripts/verify-repo-hygiene.mjs when present $targetRel drifts from $canonicalRel without overwriting it',
    ({ targetRel, canonicalRel, bundleName }) => {
      const tempRoot = createTempHygieneFixture({ includeSyncedCopies: false });
      try {
        const canonicalPath = path.join(tempRoot, canonicalRel);
        const targetPath = path.join(tempRoot, targetRel);
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        const driftedContent = `${fs.readFileSync(canonicalPath, 'utf8')}\n// intentional drift\n`;
        fs.writeFileSync(targetPath, driftedContent, 'utf8');

        const res = runNode(HYGIENE_SCRIPT, ['--root', tempRoot]);
        expect(res.status).toBe(1);
        expect(res.stderr).toContain(`${bundleName} drift detected`);
        expect(res.stderr).toContain(targetRel);
        expect(res.stderr).toContain('npm run build:core');
        // Verify read-only: the drifted file is not overwritten
        expect(fs.readFileSync(targetPath, 'utf8')).toBe(driftedContent);
      } finally {
        fs.rmSync(tempRoot, { recursive: true, force: true });
      }
    }
  );

  it('fails scripts/verify-repo-hygiene.mjs when canonical shared/CoreEngine.js or shared/piiRedactor.js is missing', () => {
    const tempRoot = createTempHygieneFixture({ includeSyncedCopies: false });
    try {
      fs.rmSync(path.join(tempRoot, 'shared', 'CoreEngine.js'));
      const res = runNode(HYGIENE_SCRIPT, ['--root', tempRoot]);
      expect(res.status).toBe(1);
      expect(res.stderr).toContain('Missing canonical CoreEngine.js bundle: shared/CoreEngine.js');
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
