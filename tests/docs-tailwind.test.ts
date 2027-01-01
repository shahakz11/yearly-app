import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');
const COMPILED_STYLES_PATH = path.join(DOCS_DIR, 'assets', 'styles.css');

const CORE_PUBLIC_PAGES = [
  'index.html',
  'quiz/index.html',
  'about.html',
  'support.html',
  'privacy.html',
  'terms.html',
];

function findHtmlFiles(dir: string, results: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      findHtmlFiles(fullPath, results);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.html')) {
      results.push(fullPath);
    }
  }
  return results;
}

describe('Compiled Tailwind CSS guardrails for docs/', () => {
  const allHtmlFiles = findHtmlFiles(DOCS_DIR).sort();

  beforeAll(() => {
    execFileSync(process.execPath, [path.join(ROOT_DIR, 'scripts', 'build-docs-css.mjs')], {
      cwd: ROOT_DIR,
      stdio: 'pipe',
    });
  });

  test('covers all five core public pages', () => {
    for (const relPath of CORE_PUBLIC_PAGES) {
      expect(fs.existsSync(path.join(DOCS_DIR, relPath))).toBe(true);
    }
  });

  test('zero cdn.tailwindcss.com or inline tailwind.config references exist in any docs/ HTML file', () => {
    const violations: string[] = [];
    for (const file of allHtmlFiles) {
      const html = fs.readFileSync(file, 'utf8');
      if (/cdn\.tailwindcss\.com|tailwind\.config/i.test(html)) {
        violations.push(path.relative(DOCS_DIR, file));
      }
    }
    expect(violations).toEqual([]);
  });

  test('every docs/ HTML page links to exactly 1 compiled shared stylesheet', () => {
    const violations: string[] = [];
    for (const file of allHtmlFiles) {
      const relPath = path.relative(DOCS_DIR, file).split(path.sep).join('/');
      const expectedHref = relPath.includes('/') ? '../assets/styles.css' : 'assets/styles.css';
      const html = fs.readFileSync(file, 'utf8');
      const stylesheetLinks =
        html.match(/<link\b[^>]*\brel\s*=\s*["']stylesheet["'][^>]*>/gi) || [];
      const linkRe = new RegExp(
        `<link\\b[^>]*\\brel\\s*=\\s*["']stylesheet["'][^>]*\\bhref\\s*=\\s*["']${expectedHref.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>`,
        'i'
      );
      if (stylesheetLinks.length !== 1 || !linkRe.test(stylesheetLinks[0])) {
        violations.push(
          `${relPath} (expected exactly 1 link to ${expectedHref}, found ${stylesheetLinks.length})`
        );
      }
    }
    expect(violations).toEqual([]);
  });

  test('unbundled shared CSS source files are not staged under docs/assets/', () => {
    const staleAssets = [
      'responsive-base.css',
      'shared-layout.css',
      'a11y-nav.css',
      'contrast-tokens.css',
    ];
    for (const fileName of staleAssets) {
      expect(fs.existsSync(path.join(DOCS_DIR, 'assets', fileName))).toBe(false);
    }
  });

  test('compiled docs/assets/styles.css is minified and bundles all shared rules in cascade order after Tailwind', () => {
    expect(fs.existsSync(COMPILED_STYLES_PATH)).toBe(true);
    const css = fs.readFileSync(COMPILED_STYLES_PATH, 'utf8');

    // Minification checks: no non-license comments and compact line count
    const nonLicenseComments = [...css.matchAll(/\/\*[\s\S]*?\*\//g)].filter(
      (m) => !/^\/\*\s*!/.test(m[0])
    );
    expect(nonLicenseComments).toEqual([]);
    expect(css.split('\n').length).toBeLessThanOrEqual(20);

    // Tailwind utilities + all 4 shared stylesheets present
    expect(css).toContain('.bg-slate-50');
    expect(css).toContain('.table-container');
    expect(css).toContain('@container site-header');
    expect(css).toContain('--sticky-header-offset');
    expect(css).toContain('.skip-link');
    expect(css).toContain(':focus-visible');
    expect(css).toContain('--yearly-text-muted');
    expect(css).toContain('.yearly-whatsapp-btn');

    // Cascade order: Tailwind utilities -> responsive-base -> shared-layout -> a11y-nav -> contrast-tokens
    const tailwindIdx = css.indexOf('.bg-slate-50');
    const responsiveIdx = css.indexOf('.table-container');
    const layoutIdx = css.indexOf('scroll-padding-top:var(--sticky-header-offset)');
    const a11yIdx = css.indexOf('.skip-link');
    const contrastUtilityIdx = css.indexOf('.yearly-text-muted');

    expect(tailwindIdx).toBeGreaterThan(-1);
    expect(responsiveIdx).toBeGreaterThan(tailwindIdx);
    expect(layoutIdx).toBeGreaterThan(responsiveIdx);
    expect(a11yIdx).toBeGreaterThan(layoutIdx);
    expect(contrastUtilityIdx).toBeGreaterThan(a11yIdx);
  });

  test('tailwind.config.js scans docs HTML, preserves custom theme/safelist, and does not override global fontFamily.sans', () => {
    const config = require(path.join(ROOT_DIR, 'tailwind.config.js'));
    expect(config.content).toContain('./docs/**/*.html');
    expect(config.theme?.extend?.fontFamily?.sans).toBeUndefined();
    expect(config.theme?.extend?.colors?.rose).toBeDefined();
    expect(config.theme?.extend?.colors?.indigo).toBeDefined();
    expect(config.theme?.extend?.keyframes?.pulseGlow).toBeDefined();
    expect(config.theme?.extend?.keyframes?.fadeIn).toBeDefined();
    expect(config.theme?.extend?.animation?.['pulse-slow']).toBeDefined();
    expect(config.theme?.extend?.animation?.['fade-in']).toBeDefined();
    expect(config.safelist).toEqual(
      expect.arrayContaining(['bg-emerald-100', 'bg-amber-100', 'bg-orange-100', 'bg-rose-100'])
    );
  });

  test('.gitignore ignores generated docs/assets/styles.css', () => {
    const gitignore = fs.readFileSync(path.join(ROOT_DIR, '.gitignore'), 'utf8');
    expect(gitignore).toMatch(/^docs\/assets\/styles\.css$/m);
  });

  test('CI and Pages deploy workflows compile Tailwind CSS before verification and upload and track shared CSS sources', () => {
    const deployYml = fs.readFileSync(
      path.join(ROOT_DIR, '.github', 'workflows', 'deploy.yml'),
      'utf8'
    );
    const ciYml = fs.readFileSync(path.join(ROOT_DIR, '.github', 'workflows', 'ci.yml'), 'utf8');

    const buildIdx = deployYml.lastIndexOf('npm run build:docs:css');
    const uploadIdx = deployYml.indexOf('actions/upload-pages-artifact');
    expect(buildIdx).toBeGreaterThan(-1);
    expect(uploadIdx).toBeGreaterThan(buildIdx);

    expect(deployYml).toContain('styles/');
    expect(deployYml).toContain('shared/tokens/contrast-tokens.css');
    expect(deployYml).toContain('scripts/build-docs-css.mjs');

    expect(ciYml).toContain('npm run build:docs:css');
  });
});
