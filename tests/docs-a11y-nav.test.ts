import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');
const COMPILED_STYLES_PATH = path.join(DOCS_DIR, 'assets', 'styles.css');

interface DocsPageInfo {
  relPath: string;
  assetPrefix: string;
}

function discoverDocsHtmlPages(dir: string, results: DocsPageInfo[] = []): DocsPageInfo[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      discoverDocsHtmlPages(fullPath, results);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.html')) {
      const relPath = path.relative(DOCS_DIR, fullPath).split(path.sep).join('/');
      const depth = relPath.split('/').length - 1;
      const assetPrefix = `${'../'.repeat(depth)}assets/`;
      results.push({ relPath, assetPrefix });
    }
  }
  return results.sort((a, b) => a.relPath.localeCompare(b.relPath));
}

const ALL_DOCS_PAGES = discoverDocsHtmlPages(DOCS_DIR);
const NAV_MENU_PAGES = ALL_DOCS_PAGES.filter(({ relPath }) => {
  const html = fs.readFileSync(path.join(DOCS_DIR, relPath), 'utf8');
  return /\bid=["']mobile-menu-btn["']/i.test(html) || /\bid=["']mobile-menu["']/i.test(html);
});

describe('Shared accessibility navigation, focus, landmarks, headings, tables, and decorative assets', () => {
  beforeAll(() => {
    execFileSync(process.execPath, [path.join(ROOT_DIR, 'scripts', 'build-docs-css.mjs')], {
      cwd: ROOT_DIR,
      stdio: 'pipe',
    });
  });

  test('dynamically discovers all docs/ HTML pages without hardcoded exclusions', () => {
    expect(ALL_DOCS_PAGES.length).toBeGreaterThanOrEqual(9);
    expect(NAV_MENU_PAGES.length).toBeGreaterThanOrEqual(8);
  });

  test('compiled styles.css bundles shared-layout, a11y-nav, and contrast-tokens rules and shared a11y-nav.js includes disclosure behaviors', () => {
    const jsPath = path.join(DOCS_DIR, 'assets', 'a11y-nav.js');

    expect(fs.existsSync(COMPILED_STYLES_PATH)).toBe(true);
    expect(fs.existsSync(jsPath)).toBe(true);

    const css = fs.readFileSync(COMPILED_STYLES_PATH, 'utf8');
    const js = fs.readFileSync(jsPath, 'utf8');

    // shared-layout.css (SC 2.4.11 sticky header scroll offsets)
    expect(css).toContain('scroll-padding-top');
    expect(css).toContain('scroll-margin-top');

    // a11y-nav.css (SC 2.4.1, 2.4.7 skip link, focus-visible + fallback, mobile menu esc hint)
    expect(css).toContain('.skip-link');
    expect(css).toContain(':focus-visible');
    expect(css).toContain('@supports not selector(:focus-visible)');
    expect(css).toContain('.mobile-menu-esc-hint');
    expect(css).toContain('.keyboard-only-hint');
    expect(css).toMatch(
      /@media\s*\(\s*hover\s*:\s*hover\s*\)\s*and\s*\(\s*pointer\s*:\s*fine\s*\)/
    );

    // contrast-tokens.css (WCAG 2.2 AA semantic color tokens)
    expect(css).toContain('--yearly-text-muted');

    // a11y-nav.js (SC 4.1.2, 2.1.1 disclosure state, Escape dismissal, focus return)
    expect(js).toContain('aria-expanded');
    expect(js).toContain('aria-controls');
    expect(js).toContain('Escape');
    expect(js).toContain('btn.focus()');
  });

  test.each(ALL_DOCS_PAGES)(
    'docs/$relPath links only compiled styles.css, loads deferred a11y-nav.js, has skip-link as first focusable element, and <main id="main-content" tabindex="-1">',
    ({ relPath, assetPrefix }) => {
      const html = fs.readFileSync(path.join(DOCS_DIR, relPath), 'utf8');
      const stylesheetLinks =
        html.match(/<link\b[^>]*\brel\s*=\s*["']stylesheet["'][^>]*>/gi) || [];

      expect(stylesheetLinks).toHaveLength(1);
      expect(stylesheetLinks[0]).toContain(`href="${assetPrefix}styles.css"`);
      expect(html).not.toContain(`href="${assetPrefix}a11y-nav.css"`);
      expect(html).not.toContain(`href="${assetPrefix}shared-layout.css"`);
      expect(html).not.toContain(`href="${assetPrefix}contrast-tokens.css"`);

      const escapedPrefix = assetPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      expect(html).toMatch(
        new RegExp(`<script\\b[^>]*src="${escapedPrefix}a11y-nav\\.js"[^>]*\\bdefer\\b[^>]*>`, 'i')
      );
      expect(html).toMatch(
        /<body\b[^>]*>\s*<a\b[^>]*href="#main-content"[^>]*class="skip-link"[^>]*>Skip to main content<\/a>/i
      );
      expect(html).toMatch(/<main\b[^>]*id="main-content"[^>]*tabindex="-1"[^>]*>/i);
    }
  );

  test.each(NAV_MENU_PAGES)(
    'docs/$relPath removes focus:outline-none from #mobile-menu-btn, adds disclosure attributes, labels primary/mobile nav landmarks, and includes Escape hint',
    ({ relPath }) => {
      const html = fs.readFileSync(path.join(DOCS_DIR, relPath), 'utf8');

      const btnMatch = html.match(/<button\b[^>]*id="mobile-menu-btn"[^>]*>/i);
      expect(btnMatch).not.toBeNull();
      const btnTag = btnMatch![0];
      expect(btnTag).not.toContain('focus:outline-none');
      expect(btnTag).toMatch(/\baria-expanded="false"/i);
      expect(btnTag).toMatch(/\baria-controls="mobile-menu"/i);

      expect(html).toMatch(/<nav\b[^>]*aria-label="Primary"[^>]*>/i);
      expect(html).toMatch(
        /<div\b[^>]*id="mobile-menu"[^>]*>[\s\S]*?<nav\b[^>]*aria-label="Mobile navigation"[^>]*>[\s\S]*?<p\b[^>]*class="[^"]*\bmobile-menu-esc-hint\b[^"]*\bkeyboard-only-hint\b[^"]*"[^>]*>/i
      );
      expect(html).toMatch(/\baria-current="page"/i);
      expect(html).not.toContain("menu.classList.toggle('hidden')");
    }
  );

  test('all nine pages pass scripts/sync-docs-chrome.mjs --check with zero header or footer drift', () => {
    const output = execFileSync(
      process.execPath,
      [path.join(ROOT_DIR, 'scripts', 'sync-docs-chrome.mjs'), '--check'],
      { cwd: ROOT_DIR, encoding: 'utf8', stdio: 'pipe' }
    );
    expect(output).toContain('All 9 docs/ HTML pages match');
  });

  test('docs/privacy.html (12 sections) and docs/terms.html (11 sections) render collapsed mobile <details> TOCs above <article>', () => {
    const legalPages = [
      { relPath: 'privacy.html', expectedLinks: 12 },
      { relPath: 'terms.html', expectedLinks: 11 },
    ];

    for (const { relPath, expectedLinks } of legalPages) {
      const html = fs.readFileSync(path.join(DOCS_DIR, relPath), 'utf8');
      const tocMatch = html.match(/<details\b[^>]*id="mobile-toc"[^>]*>([\s\S]*?)<\/details>/i);
      expect(tocMatch).not.toBeNull();
      const detailsTag = html.match(/<details\b[^>]*id="mobile-toc"[^>]*>/i)![0];
      expect(detailsTag).toContain('lg:hidden');
      expect(detailsTag).not.toMatch(/\bopen\b/i);

      const links = [...tocMatch![1].matchAll(/<a\b[^>]*href="#[^"]+"[^>]*>/gi)];
      expect(links).toHaveLength(expectedLinks);

      const tocIndex = html.indexOf('id="mobile-toc"');
      const articleIndex = html.indexOf('<article');
      expect(tocIndex).toBeGreaterThan(-1);
      expect(articleIndex).toBeGreaterThan(tocIndex);
    }
  });

  test('every .overflow-x-auto table across docs/ has a keyboard-scrollable labeled region and scoped column/row headers', () => {
    let totalOverflowTables = 0;

    for (const { relPath } of ALL_DOCS_PAGES) {
      const html = fs.readFileSync(path.join(DOCS_DIR, relPath), 'utf8');
      const wrapperRegex =
        /(<div\b[^>]*class="[^"]*\boverflow-x-auto\b[^"]*"[^>]*>)\s*(<table\b[\s\S]*?<\/table>)/gi;

      let match: RegExpExecArray | null;
      while ((match = wrapperRegex.exec(html)) !== null) {
        totalOverflowTables += 1;
        const wrapperTag = match[1];
        const tableHtml = match[2];

        expect(wrapperTag).toMatch(/\btabindex="0"/i);
        expect(wrapperTag).toMatch(/\brole="region"/i);
        expect(wrapperTag).toMatch(/\baria-label="[^"]+"/i);

        const theadMatch = tableHtml.match(/<thead\b[^>]*>([\s\S]*?)<\/thead>/i);
        expect(theadMatch).not.toBeNull();
        const colHeaders = [...theadMatch![1].matchAll(/<th\b[^>]*>/gi)].map((m) => m[0]);
        expect(colHeaders.length).toBeGreaterThan(0);
        for (const thTag of colHeaders) {
          expect(thTag).toMatch(/\bscope="col"/i);
        }

        const tbodyMatch = tableHtml.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i);
        expect(tbodyMatch).not.toBeNull();
        const rows = [...tbodyMatch![1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => m[1]);
        expect(rows.length).toBeGreaterThan(0);
        for (const rowHtml of rows) {
          const firstCellMatch = rowHtml.match(/<(th|td)\b[^>]*>/i);
          expect(firstCellMatch).not.toBeNull();
          expect(firstCellMatch![1].toLowerCase()).toBe('th');
          expect(firstCellMatch![0]).toMatch(/\bscope="row"/i);
        }
      }
    }

    expect(totalOverflowTables).toBeGreaterThanOrEqual(3);
  });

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

    // #keyboard-hint uses shared .keyboard-only-hint class for touch-device gating
    expect(html).toMatch(
      /<p\b[^>]*id="keyboard-hint"[^>]*class="[^"]*\bkeyboard-only-hint\b[^"]*"[^>]*>/i
    );

    // #btn-toggle-motion has 44x44px mobile touch target (w-11 h-11) and quiz header includes Workspace CTA
    const motionBtnMatch = html.match(/<button\b[^>]*id="btn-toggle-motion"[^>]*>/i);
    expect(motionBtnMatch).not.toBeNull();
    expect(motionBtnMatch![0]).toMatch(/\bw-11\b/);
    expect(motionBtnMatch![0]).toMatch(/\bh-11\b/);
    expect(html).toMatch(
      /data-install-slot="quiz_header"[\s\S]*?data-install-role="secondary"[\s\S]*?Google Workspace™ Add-on/i
    );
  });

  test('all decorative SVGs have aria-hidden="true" and focusable="false", and all brand logos across docs/ have alt=""', () => {
    let totalLogos = 0;
    let totalSvgs = 0;

    for (const { relPath } of ALL_DOCS_PAGES) {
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

    expect(totalSvgs).toBeGreaterThanOrEqual(66);
    expect(totalLogos).toBe(ALL_DOCS_PAGES.length * 2);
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

  test('every Order on FloristOne link across all discovered docs/ HTML pages satisfies WCAG 2.2 SC 2.5.3 Label in Name', () => {
    let totalFloristOneLinks = 0;

    for (const { relPath } of ALL_DOCS_PAGES) {
      const html = fs.readFileSync(path.join(DOCS_DIR, relPath), 'utf8');
      const anchorMatches = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)];

      for (const match of anchorMatches) {
        const attrs = match[1];
        const innerHtml = match[2];
        const visibleText = innerHtml
          .replace(/<[^>]*\baria-hidden="true"[^>]*>[\s\S]*?<\/[^>]+>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();

        if (!/Order on FloristOne/i.test(visibleText)) {
          continue;
        }

        totalFloristOneLinks += 1;
        const ariaLabelMatch = attrs.match(/\baria-label="([^"]*)"/i);
        expect(ariaLabelMatch).not.toBeNull();

        const ariaLabel = ariaLabelMatch![1].trim();
        expect(ariaLabel).toContain('Order on FloristOne');
        expect(ariaLabel.startsWith('Order on FloristOne:')).toBe(true);
      }
    }

    expect(totalFloristOneLinks).toBeGreaterThanOrEqual(23);
  });
});
