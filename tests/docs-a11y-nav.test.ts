import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');
const COMPILED_STYLES_PATH = path.join(DOCS_DIR, 'assets', 'styles.css');

const ALL_FIVE_PAGES = [
  { relPath: 'index.html', assetPrefix: 'assets/' },
  { relPath: 'support.html', assetPrefix: 'assets/' },
  { relPath: 'privacy.html', assetPrefix: 'assets/' },
  { relPath: 'terms.html', assetPrefix: 'assets/' },
  { relPath: 'quiz/index.html', assetPrefix: '../assets/' },
];

const NAV_MENU_PAGES = ['index.html', 'support.html', 'privacy.html', 'terms.html'];

describe('Shared accessibility navigation, focus, landmarks, headings, and decorative assets', () => {
  beforeAll(() => {
    execFileSync(process.execPath, [path.join(ROOT_DIR, 'scripts', 'build-docs-css.mjs')], {
      cwd: ROOT_DIR,
      stdio: 'pipe',
    });
  });

  test('compiled styles.css and shared a11y-nav.js exist and include WCAG focus-visible and disclosure behaviors', () => {
    const jsPath = path.join(DOCS_DIR, 'assets', 'a11y-nav.js');

    expect(fs.existsSync(COMPILED_STYLES_PATH)).toBe(true);
    expect(fs.existsSync(jsPath)).toBe(true);

    const css = fs.readFileSync(COMPILED_STYLES_PATH, 'utf8');
    const js = fs.readFileSync(jsPath, 'utf8');

    expect(css).toContain('.skip-link');
    expect(css).toContain(':focus-visible');
    expect(css).toContain('@supports not selector(:focus-visible)');

    expect(js).toContain('aria-expanded');
    expect(js).toContain('aria-controls');
    expect(js).toContain('Escape');
    expect(js).toContain('btn.focus()');
  });

  test.each(ALL_FIVE_PAGES)(
    'docs/$relPath links only compiled styles.css, loads a11y-nav.js, has skip-link as first focusable element, and <main id="main-content" tabindex="-1">',
    ({ relPath, assetPrefix }) => {
      const html = fs.readFileSync(path.join(DOCS_DIR, relPath), 'utf8');
      const stylesheetLinks =
        html.match(/<link\b[^>]*\brel\s*=\s*["']stylesheet["'][^>]*>/gi) || [];

      expect(stylesheetLinks).toHaveLength(1);
      expect(stylesheetLinks[0]).toContain(`href="${assetPrefix}styles.css"`);
      expect(html).not.toContain(`href="${assetPrefix}a11y-nav.css"`);
      expect(html).toContain(`src="${assetPrefix}a11y-nav.js"`);
      expect(html).toMatch(
        /<body\b[^>]*>\s*<a\b[^>]*href="#main-content"[^>]*class="skip-link"[^>]*>Skip to main content<\/a>/i
      );
      expect(html).toMatch(/<main\b[^>]*id="main-content"[^>]*tabindex="-1"[^>]*>/i);
    }
  );

  test.each(NAV_MENU_PAGES)(
    'docs/%s removes focus:outline-none from #mobile-menu-btn, adds disclosure attributes, and labels primary/mobile nav landmarks',
    (relPath) => {
      const html = fs.readFileSync(path.join(DOCS_DIR, relPath), 'utf8');

      const btnMatch = html.match(/<button\b[^>]*id="mobile-menu-btn"[^>]*>/i);
      expect(btnMatch).not.toBeNull();
      const btnTag = btnMatch![0];
      expect(btnTag).not.toContain('focus:outline-none');
      expect(btnTag).toMatch(/\baria-expanded="false"/i);
      expect(btnTag).toMatch(/\baria-controls="mobile-menu"/i);

      expect(html).toMatch(/<nav\b[^>]*aria-label="Primary"[^>]*>/i);
      expect(html).toMatch(
        /<div\b[^>]*id="mobile-menu"[^>]*>[\s\S]*?<nav\b[^>]*aria-label="Mobile navigation"[^>]*>/i
      );
      expect(html).not.toContain("menu.classList.toggle('hidden')");
    }
  );

  test('docs/index.html wraps all primary sections between </header> and <footer inside <main id="main-content">', () => {
    const html = fs.readFileSync(path.join(DOCS_DIR, 'index.html'), 'utf8');
    const headerEnd = html.indexOf('</header>');
    const mainStart = html.indexOf('<main id="main-content"');
    const mainEnd = html.indexOf('</main>');
    const footerStart = html.indexOf('<footer');

    expect(headerEnd).toBeGreaterThan(-1);
    expect(mainStart).toBeGreaterThan(headerEnd);
    expect(mainEnd).toBeGreaterThan(mainStart);
    expect(footerStart).toBeGreaterThan(mainEnd);

    const betweenHeaderAndMain = html.slice(headerEnd + '</header>'.length, mainStart);
    const betweenMainAndFooter = html.slice(mainEnd + '</main>'.length, footerStart);
    expect(betweenHeaderAndMain).not.toMatch(/<section\b/i);
    expect(betweenMainAndFooter).not.toMatch(/<section\b/i);
  });

  test('docs/quiz/index.html exposes a single <h1> (#intro-heading), <h2> for #question-title and #result-tier-title, and sequential headings on results', () => {
    const html = fs.readFileSync(path.join(DOCS_DIR, 'quiz/index.html'), 'utf8');
    const visibleHtml = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ');

    const h1Tags = visibleHtml.match(/<h1\b[^>]*>/gi) || [];
    expect(h1Tags).toHaveLength(1);
    expect(html).toMatch(/<h1\b[^>]*id="intro-heading"[^>]*tabindex="-1"[^>]*>/i);
    expect(html).toMatch(/<h2\b[^>]*id="question-title"[^>]*tabindex="-1"[^>]*>/i);
    expect(html).toMatch(/<h2\b[^>]*id="result-tier-title"[^>]*tabindex="-1"[^>]*>/i);

    const resultsMatch = html.match(
      /<section\b[^>]*id="screen-results"[^>]*>([\s\S]*?)<\/section>/i
    );
    expect(resultsMatch).not.toBeNull();
    const resultsHeadings = [...resultsMatch![1].matchAll(/<(h[1-6])\b/gi)].map((m) =>
      Number(m[1][1])
    );
    expect(resultsHeadings[0]).toBe(2);
    for (let i = 1; i < resultsHeadings.length; i += 1) {
      expect(resultsHeadings[i]).toBeLessThanOrEqual(resultsHeadings[i - 1] + 1);
    }
    expect(resultsHeadings).not.toContain(1);
    expect(resultsHeadings).not.toContain(4);
  });

  test('all decorative SVGs have aria-hidden="true" and focusable="false", and all 10 brand logos have alt=""', () => {
    let totalLogos = 0;
    let totalSvgs = 0;

    for (const { relPath } of ALL_FIVE_PAGES) {
      const html = fs.readFileSync(path.join(DOCS_DIR, relPath), 'utf8');

      const svgs = [...html.matchAll(/<svg\b[^>]*>/gi)].map((m) => m[0]);
      totalSvgs += svgs.length;
      for (const svgTag of svgs) {
        expect(svgTag).toMatch(/\baria-hidden="true"/i);
        expect(svgTag).toMatch(/\bfocusable="false"/i);
      }

      const logos = [...html.matchAll(/<img\b[^>]*icon-128\.png[^>]*>/gi)].map((m) => m[0]);
      totalLogos += logos.length;
      for (const logoTag of logos) {
        expect(logoTag).toMatch(/\balt=""/i);
        expect(logoTag).not.toMatch(/\balt="Yearly Logo"/i);
      }
    }

    expect(totalSvgs).toBeGreaterThanOrEqual(38);
    expect(totalLogos).toBe(10);
  });

  test('docs/index.html #bouquets CTA links satisfy WCAG 2.2 SC 2.5.3 Label in Name by starting aria-label with visible text', () => {
    const html = fs.readFileSync(path.join(DOCS_DIR, 'index.html'), 'utf8');
    const bouquetsMatch = html.match(/<section\b[^>]*\bid="bouquets"[^>]*>([\s\S]*?)<\/section>/i);
    expect(bouquetsMatch).not.toBeNull();

    const bouquetLinkMatches = [
      ...bouquetsMatch![1].matchAll(
        /<a\b([^>]*href="https:\/\/www\.floristone\.com\/cart\.cfm[^"]*"[^>]*)>([\s\S]*?)<\/a>/gi
      ),
    ];
    expect(bouquetLinkMatches).toHaveLength(4);

    const expectedBouquetNames = [
      'Best Day Bouquet',
      'Pink Posh Bouquet',
      'High Style Bouquet',
      'The True Romance Rose Bouquet',
    ];

    bouquetLinkMatches.forEach((match, index) => {
      const attrs = match[1];
      const innerHtml = match[2];
      const ariaLabelMatch = attrs.match(/\baria-label="([^"]*)"/i);
      expect(ariaLabelMatch).not.toBeNull();

      const ariaLabel = ariaLabelMatch![1].trim();
      const visibleText = innerHtml
        .replace(/<[^>]*\baria-hidden="true"[^>]*>[\s\S]*?<\/[^>]+>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      expect(visibleText).toBe('Order on FloristOne');
      expect(ariaLabel.startsWith(`${visibleText}:`)).toBe(true);
      expect(ariaLabel).toBe(
        `Order on FloristOne: ${expectedBouquetNames[index]} (opens in a new tab)`
      );
    });
  });
});
