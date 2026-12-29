import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');

const CORE_PUBLIC_PAGES = [
  'index.html',
  'quiz/index.html',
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

  test('every docs/ HTML page links to the compiled shared stylesheet', () => {
    const missing: string[] = [];
    for (const file of allHtmlFiles) {
      const relPath = path.relative(DOCS_DIR, file).split(path.sep).join('/');
      const expectedHref = relPath.includes('/') ? '../assets/styles.css' : 'assets/styles.css';
      const html = fs.readFileSync(file, 'utf8');
      const linkRe = new RegExp(
        `<link\\b[^>]*\\brel\\s*=\\s*["']stylesheet["'][^>]*\\bhref\\s*=\\s*["']${expectedHref.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>`,
        'i',
      );
      if (!linkRe.test(html)) {
        missing.push(`${relPath} (expected ${expectedHref})`);
      }
    }
    expect(missing).toEqual([]);
  });

  test('tailwind.config.js scans docs HTML, preserves custom theme/safelist, and does not override global fontFamily.sans', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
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
      expect.arrayContaining([
        'bg-emerald-100',
        'bg-amber-100',
        'bg-orange-100',
        'bg-rose-100',
      ]),
    );
  });

  test('.gitignore ignores generated docs/assets/styles.css', () => {
    const gitignore = fs.readFileSync(path.join(ROOT_DIR, '.gitignore'), 'utf8');
    expect(gitignore).toMatch(/^docs\/assets\/styles\.css$/m);
  });

  test('CI and Pages deploy workflows compile Tailwind CSS before verification and upload', () => {
    const deployYml = fs.readFileSync(
      path.join(ROOT_DIR, '.github', 'workflows', 'deploy.yml'),
      'utf8',
    );
    const ciYml = fs.readFileSync(
      path.join(ROOT_DIR, '.github', 'workflows', 'ci.yml'),
      'utf8',
    );

    const buildIdx = deployYml.lastIndexOf('npm run build:docs:css');
    const uploadIdx = deployYml.indexOf('actions/upload-pages-artifact');
    expect(buildIdx).toBeGreaterThan(-1);
    expect(uploadIdx).toBeGreaterThan(buildIdx);

    expect(ciYml).toContain('npm run build:docs:css');
  });
});
