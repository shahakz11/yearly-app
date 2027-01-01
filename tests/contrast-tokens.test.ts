import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');
const DOCS_ASSETS_DIR = path.join(DOCS_DIR, 'assets');
const SHARED_TOKENS_PATH = path.join(ROOT_DIR, 'shared', 'tokens', 'contrast-tokens.css');
const DOCS_STYLES_PATH = path.join(ROOT_DIR, 'docs', 'assets', 'styles.css');
const EXTENSION_TOKENS_PATH = path.join(ROOT_DIR, 'extension', 'core', 'contrast-tokens.css');

const FORBIDDEN_DOCS_ACCENT_CLASS_RE = /\b(?:[a-z0-9-]+:)*text-(?:rose|emerald|amber)-600\b/g;

function discoverDocsHtmlPages(dir = DOCS_DIR): Array<{ relPath: string; expectedHref: string }> {
  const pages: Array<{ relPath: string; expectedHref: string }> = [];

  function walk(currentDir: string): void {
    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.html')) {
        const relPath = path.relative(ROOT_DIR, fullPath).split(path.sep).join('/');
        const expectedHref = path
          .relative(path.dirname(fullPath), DOCS_STYLES_PATH)
          .split(path.sep)
          .join('/');
        pages.push({ relPath, expectedHref });
      }
    }
  }

  walk(dir);
  return pages.sort((a, b) => a.relPath.localeCompare(b.relPath));
}

function discoverDocsAssetScripts(dir = DOCS_ASSETS_DIR): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.js'))
    .map((entry) => path.relative(ROOT_DIR, path.join(dir, entry.name)).split(path.sep).join('/'))
    .sort();
}

/**
 * Removes CSS comments and `@media (prefers-color-scheme: dark) { ... }` blocks
 * so light-mode foreground color declarations can be checked deterministically.
 */
function stripDarkModeMediaBlocks(cssText: string): string {
  const withoutComments = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  const darkMediaRe = /@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)\s*\{/gi;
  let result = '';
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = darkMediaRe.exec(withoutComments)) !== null) {
    result += withoutComments.slice(cursor, match.index);
    let depth = 1;
    let i = match.index + match[0].length;
    while (i < withoutComments.length && depth > 0) {
      if (withoutComments[i] === '{') depth += 1;
      else if (withoutComments[i] === '}') depth -= 1;
      i += 1;
    }
    cursor = i;
    darkMediaRe.lastIndex = cursor;
  }

  result += withoutComments.slice(cursor);
  return result;
}

const DOCS_PAGES = discoverDocsHtmlPages();
const DOCS_ASSET_SCRIPTS = discoverDocsAssetScripts();

/**
 * Expands 3-digit hex colors (e.g. #fff from cssnano minification) to 6-digit lowercase hex.
 */
function normalizeHex(hex: string): string {
  const lower = hex.toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(lower)) {
    return `#${lower[1]}${lower[1]}${lower[2]}${lower[2]}${lower[3]}${lower[3]}`;
  }
  return lower;
}

/**
 * Parses `:root` CSS custom properties with hex color values from a stylesheet.
 */
function parseHexTokens(cssText: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  const tokenRe = /(--yearly-[a-z0-9-]+)\s*:\s*(#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3}))\b/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(cssText)) !== null) {
    tokens[match[1]] = normalizeHex(match[2]);
  }
  return tokens;
}

/**
 * Computes WCAG 2.2 relative luminance for a 6-digit hex color.
 * https://www.w3.org/TR/WCAG22/#dfn-relative-luminance
 */
function relativeLuminance(hex: string): number {
  const clean = hex.replace(/^#/, '');
  const channels = [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ].map((c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));

  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

/**
 * Computes WCAG 2.2 contrast ratio between two 6-digit hex colors.
 * https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio
 */
function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('Shared semantic contrast tokens & WCAG 2.2 AA CI gate', () => {
  const canonicalCss = fs.readFileSync(SHARED_TOKENS_PATH, 'utf8');
  const tokens = parseHexTokens(canonicalCss);

  beforeAll(() => {
    execFileSync(process.execPath, [path.join(ROOT_DIR, 'scripts', 'build-docs-css.mjs')], {
      cwd: ROOT_DIR,
      stdio: 'pipe',
    });
  });

  test('extension/core/contrast-tokens.css is byte-identical to shared/tokens/contrast-tokens.css and all tokens are bundled into docs/assets/styles.css', () => {
    const canonicalBuf = fs.readFileSync(SHARED_TOKENS_PATH);
    const extBuf = fs.readFileSync(EXTENSION_TOKENS_PATH);
    expect(extBuf.equals(canonicalBuf)).toBe(true);

    expect(fs.existsSync(DOCS_STYLES_PATH)).toBe(true);
    const compiledDocsCss = fs.readFileSync(DOCS_STYLES_PATH, 'utf8');
    const compiledTokens = parseHexTokens(compiledDocsCss);
    for (const [tokenName, expectedHex] of Object.entries(tokens)) {
      expect(compiledTokens[tokenName]).toBe(expectedHex);
    }
  });

  const normalTextPairs: Array<{
    label: string;
    fg: string;
    bg: string;
    minRatio: number;
  }> = [
    {
      label: 'muted text on light surface (#ffffff)',
      fg: '--yearly-text-muted',
      bg: '--yearly-surface-light',
      minRatio: 4.5,
    },
    {
      label: 'muted text on subtle slate surface (#f8fafc)',
      fg: '--yearly-text-muted',
      bg: '--yearly-surface-subtle',
      minRatio: 4.5,
    },
    {
      label: 'muted text on rose preview card (#fff5f6)',
      fg: '--yearly-text-muted',
      bg: '--yearly-surface-rose',
      minRatio: 4.5,
    },
    {
      label: 'muted text on rose tint (#fff1f2)',
      fg: '--yearly-text-muted',
      bg: '--yearly-surface-rose-tint',
      minRatio: 4.5,
    },
    {
      label: 'muted text on dark footer/surface (#0f172a)',
      fg: '--yearly-text-muted-on-dark',
      bg: '--yearly-surface-dark',
      minRatio: 4.5,
    },
    {
      label: 'emerald florist label on light surface (#ffffff)',
      fg: '--yearly-text-emerald',
      bg: '--yearly-surface-light',
      minRatio: 4.5,
    },
    {
      label: 'emerald florist label on subtle surface (#f8fafc)',
      fg: '--yearly-text-emerald',
      bg: '--yearly-surface-subtle',
      minRatio: 4.5,
    },
    {
      label: 'rose accent text on light surface (#ffffff)',
      fg: '--yearly-text-rose-accent',
      bg: '--yearly-surface-light',
      minRatio: 4.5,
    },
    {
      label: 'rose accent text on subtle slate surface (#f8fafc)',
      fg: '--yearly-text-rose-accent',
      bg: '--yearly-surface-subtle',
      minRatio: 4.5,
    },
    {
      label: 'rose accent active mobile drawer link on rose-50 (#fff1f2)',
      fg: '--yearly-text-rose-accent',
      bg: '--yearly-surface-rose-tint',
      minRatio: 4.5,
    },
    {
      label: 'rose price badge text on rose-100 (#ffe4e6)',
      fg: '--yearly-text-rose-accent',
      bg: '--yearly-bg-rose-badge',
      minRatio: 4.5,
    },
    {
      label: 'rose accent text on dark surface (#0f172a)',
      fg: '--yearly-text-rose-accent-dark',
      bg: '--yearly-surface-dark',
      minRatio: 4.5,
    },
    {
      label: 'rose accent text on dark elevated surface (#1e293b)',
      fg: '--yearly-text-rose-accent-dark',
      bg: '--yearly-surface-dark-elevated',
      minRatio: 4.5,
    },
    {
      label: 'amber accent text on light surface (#ffffff)',
      fg: '--yearly-text-amber',
      bg: '--yearly-surface-light',
      minRatio: 4.5,
    },
    {
      label: 'amber accent text on subtle surface (#f8fafc)',
      fg: '--yearly-text-amber',
      bg: '--yearly-surface-subtle',
      minRatio: 4.5,
    },
    {
      label: 'WhatsApp primary button text on WhatsApp green',
      fg: '--yearly-whatsapp-fg',
      bg: '--yearly-whatsapp-bg',
      minRatio: 4.5,
    },
    {
      label: 'WhatsApp primary button text on WhatsApp hover green',
      fg: '--yearly-whatsapp-fg',
      bg: '--yearly-whatsapp-bg-hover',
      minRatio: 4.5,
    },
  ];

  test.each(normalTextPairs)(
    'SC 1.4.3 / G18 normal text contrast (>= $minRatio:1): $label',
    ({ fg, bg, minRatio }) => {
      expect(tokens[fg]).toBeDefined();
      expect(tokens[bg]).toBeDefined();
      const ratio = contrastRatio(tokens[fg], tokens[bg]);
      expect(ratio).toBeGreaterThanOrEqual(minRatio);
    }
  );

  const nonTextAndLargePairs: Array<{
    label: string;
    fg: string;
    bg: string;
    minRatio: number;
  }> = [
    {
      label: 'unselected radio control border on #ffffff',
      fg: '--yearly-ui-border-control',
      bg: '--yearly-surface-light',
      minRatio: 3.0,
    },
    {
      label: 'dark mode interactive control border on #0f172a',
      fg: '--yearly-ui-border-control-dark',
      bg: '--yearly-surface-dark',
      minRatio: 3.0,
    },
    {
      label: 'dark mode interactive control border on #1e293b',
      fg: '--yearly-ui-border-control-dark',
      bg: '--yearly-surface-dark-elevated',
      minRatio: 3.0,
    },
    {
      label: 'quiz SVG score gauge track on #ffffff',
      fg: '--yearly-gauge-track',
      bg: '--yearly-surface-light',
      minRatio: 3.0,
    },
    {
      label: 'quiz SVG gauge tier stroke (master) on #ffffff',
      fg: '--yearly-gauge-tier-master',
      bg: '--yearly-surface-light',
      minRatio: 3.0,
    },
    {
      label: 'quiz SVG gauge tier stroke (improviser) on #ffffff',
      fg: '--yearly-gauge-tier-improviser',
      bg: '--yearly-surface-light',
      minRatio: 3.0,
    },
    {
      label: 'quiz SVG gauge tier stroke (scrambler) on #ffffff',
      fg: '--yearly-gauge-tier-scrambler',
      bg: '--yearly-surface-light',
      minRatio: 3.0,
    },
    {
      label: 'quiz SVG gauge tier stroke (amnesiac) on #ffffff',
      fg: '--yearly-gauge-tier-amnesiac',
      bg: '--yearly-surface-light',
      minRatio: 3.0,
    },
    {
      label: 'light mode focus ring on #ffffff',
      fg: '--yearly-focus-ring',
      bg: '--yearly-surface-light',
      minRatio: 3.0,
    },
    {
      label: 'dark mode focus ring on #0f172a',
      fg: '--yearly-focus-ring-dark',
      bg: '--yearly-surface-dark',
      minRatio: 3.0,
    },
  ];

  test.each(nonTextAndLargePairs)(
    'SC 1.4.11 / G145 / G207 non-text & large graphic contrast (>= $minRatio:1): $label',
    ({ fg, bg, minRatio }) => {
      expect(tokens[fg]).toBeDefined();
      expect(tokens[bg]).toBeDefined();
      const ratio = contrastRatio(tokens[fg], tokens[bg]);
      expect(ratio).toBeGreaterThanOrEqual(minRatio);
    }
  );

  test('recursively discovers all static docs/**/*.html pages', () => {
    expect(DOCS_PAGES.length).toBeGreaterThanOrEqual(9);
  });

  test.each(DOCS_PAGES)(
    '$relPath loads only single compiled stylesheet $expectedHref (with bundled contrast tokens)',
    ({ relPath, expectedHref }) => {
      const html = fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
      const stylesheetLinks =
        html.match(/<link\b[^>]*\brel\s*=\s*["']stylesheet["'][^>]*>/gi) || [];
      expect(stylesheetLinks).toHaveLength(1);
      expect(stylesheetLinks[0]).toContain(`href="${expectedHref}"`);
      expect(html).not.toContain('contrast-tokens.css');
    }
  );

  test.each(DOCS_PAGES)(
    '$relPath contains zero forbidden low-contrast 600-scale foreground accent classes',
    ({ relPath }) => {
      const html = fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
      const matches = html.match(FORBIDDEN_DOCS_ACCENT_CLASS_RE) || [];
      expect(matches).toEqual([]);
    }
  );

  test.each(DOCS_ASSET_SCRIPTS)(
    '%s contains zero forbidden low-contrast 600-scale foreground accent classes',
    (relPath) => {
      const script = fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
      const matches = script.match(FORBIDDEN_DOCS_ACCENT_CLASS_RE) || [];
      expect(matches).toEqual([]);
    }
  );

  test('Chrome extension manifest and popup HTML load core/contrast-tokens.css first', () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, 'extension', 'manifest.json'), 'utf8')
    );
    const contentCss: string[] = manifest.content_scripts?.[0]?.css ?? [];
    expect(contentCss[0]).toBe('core/contrast-tokens.css');
    expect(contentCss).toContain('content/content.css');

    const popupHtml = fs.readFileSync(
      path.join(ROOT_DIR, 'extension', 'popup', 'popup.html'),
      'utf8'
    );
    const tokensIdx = popupHtml.indexOf('href="../core/contrast-tokens.css"');
    const popupCssIdx = popupHtml.indexOf('href="popup.css"');
    expect(tokensIdx).toBeGreaterThan(-1);
    expect(popupCssIdx).toBeGreaterThan(tokensIdx);
  });

  test('extension stylesheets reference shared contrast tokens instead of failing low-contrast hex values', () => {
    const contentCss = fs.readFileSync(
      path.join(ROOT_DIR, 'extension', 'content', 'content.css'),
      'utf8'
    );
    const contentJs = fs.readFileSync(
      path.join(ROOT_DIR, 'extension', 'content', 'content.js'),
      'utf8'
    );
    const popupCss = fs.readFileSync(
      path.join(ROOT_DIR, 'extension', 'popup', 'popup.css'),
      'utf8'
    );

    expect(contentCss).toContain('var(--yearly-focus-ring');
    expect(contentCss).not.toContain('--ag-token-');
    expect(contentJs).toContain('--ag-accent-text:');
    expect(contentJs).toContain('--ag-whatsapp-bg:');
    expect(contentJs).toContain('--ag-text-muted:');
    expect(contentJs).toContain('background: var(--ag-cta-bg); color: var(--ag-cta-text);');
    expect(contentJs).toContain('@media (prefers-reduced-motion: reduce)');

    expect(popupCss).toContain('var(--yearly-text-rose-accent');
    expect(popupCss).toContain('var(--yearly-rose-accent-text');
    expect(popupCss).toContain('var(--yearly-ui-border-control');
    expect(popupCss).toContain('var(--yearly-whatsapp-bg');
    expect(popupCss).toContain('var(--yearly-text-muted');
    expect(popupCss).not.toMatch(/#25D366/i);
    expect(popupCss).not.toMatch(/#20ba5a/i);

    const lightModePopupCss = stripDarkModeMediaBlocks(popupCss);
    expect(lightModePopupCss).not.toMatch(
      /(?:^|[;{\s])color\s*:\s*var\(\s*--yearly-rose-primary\b/i
    );
  });

  test('docs/quiz/index.html uses accessible gauge track, tier strokes, and unselected radio borders', () => {
    const quizHtml = fs.readFileSync(path.join(ROOT_DIR, 'docs', 'quiz', 'index.html'), 'utf8');
    const quizJs = fs.readFileSync(path.join(ROOT_DIR, 'docs', 'assets', 'quiz.js'), 'utf8');

    expect(quizHtml).toContain('stroke="var(--yearly-gauge-track, #64748b)"');
    expect(quizJs).toContain('color: "#047857"');
    expect(quizJs).toContain('color: "#b45309"');
    expect(quizJs).toContain('color: "#c2410c"');
    expect(quizJs).toContain('color: "#be123c"');
    expect(quizJs).toContain('yearly-control-border');
    expect(quizHtml).not.toContain('stroke="#f1f5f9"');
  });
});
