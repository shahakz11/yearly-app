import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');
const INDEX_HTML_PATH = path.join(DOCS_DIR, 'index.html');
const QUIZ_HTML_PATH = path.join(DOCS_DIR, 'quiz', 'index.html');
const CALENDAR_FLOWERS_HTML_PATH = path.join(
  DOCS_DIR,
  'send-flowers-from-google-calendar',
  'index.html'
);
const CORE_ENGINE_PATHS = [
  path.join(ROOT_DIR, 'shared', 'CoreEngine.js'),
  path.join(ROOT_DIR, 'gas', 'CoreEngine.js'),
  path.join(ROOT_DIR, 'extension', 'core', 'CoreEngine.js'),
];
const POPUP_HTML_PATH = path.join(ROOT_DIR, 'extension', 'popup', 'popup.html');

const EXPECTED_SKUS = ['B07', 'B08', 'B11', 'B19-4387'];
const CALENDAR_FLOWERS_EXPECTED_SKUS = ['B07', 'B08', 'B11', 'C23-4886'];
const AFFILIATE_ID = '2026097209';
const CATALOG_PATH = path.join(ROOT_DIR, 'shared', 'catalog.json');
const CATALOG_DATA = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8')) as Record<
  string,
  Array<{ id: string; price: number }>
>;
const CATALOG_SKU_SET = new Set(
  Object.values(CATALOG_DATA)
    .filter((entries) => Array.isArray(entries))
    .flatMap((entries) => entries.map((product) => product.id))
);

function decodeHtmlAttr(val: string): string {
  return val.replace(/&amp;/g, '&');
}

function extractAnchorTags(html: string): string[] {
  return [...html.matchAll(/<a\b[^>]*>/gi)].map((m) => m[0]);
}

function getAttr(tag: string, name: string): string | null {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = tag.match(re);
  if (!match) return null;
  return decodeHtmlAttr((match[1] ?? match[2] ?? '').trim());
}

function collectFilesRecursive(dir: string, exts: string[]): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(fullPath, exts));
    } else if (exts.some((ext) => entry.name.toLowerCase().endsWith(ext))) {
      results.push(fullPath);
    }
  }
  return results;
}

describe('Homepage, Calendar Gifting, and Quiz FloristOne affiliate checkout links', () => {
  const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const quizHtml = fs.readFileSync(QUIZ_HTML_PATH, 'utf8');
  const calendarFlowersHtml = fs.readFileSync(CALENDAR_FLOWERS_HTML_PATH, 'utf8');

  it('links all four featured bouquet cards in docs/index.html #bouquets to attributed HTTPS FloristOne cart URLs with deterministic sub_id', () => {
    const bouquetsMatch = indexHtml.match(
      /<section\b[^>]*\bid\s*=\s*["']bouquets["'][^>]*>([\s\S]*?)<\/section>/i
    );
    expect(bouquetsMatch).not.toBeNull();
    const bouquetsSection = bouquetsMatch![1];
    const anchors = extractAnchorTags(bouquetsSection);

    EXPECTED_SKUS.forEach((sku, idx) => {
      const expectedHref = `https://www.floristone.com/cart.cfm?dcode=${sku}&source_id=aff&affiliateid=${AFFILIATE_ID}&sub_id=web_homepage__featured__slot${idx + 1}`;
      const match = anchors.find((tag) => getAttr(tag, 'href') === expectedHref);
      expect(match).toBeDefined();
      expect(getAttr(match!, 'target')).toBe('_blank');
      expect(getAttr(match!, 'rel')).toBe('noopener noreferrer sponsored');
    });
  });

  it('includes a centered browse-all FloristOne HTTPS link with sub_id and visible affiliate disclosure in docs/index.html #bouquets', () => {
    const bouquetsMatch = indexHtml.match(
      /<section\b[^>]*\bid\s*=\s*["']bouquets["'][^>]*>([\s\S]*?)<\/section>/i
    );
    expect(bouquetsMatch).not.toBeNull();
    const bouquetsSection = bouquetsMatch![1];
    const anchors = extractAnchorTags(bouquetsSection);

    const browseHref = `https://www.floristone.com/index.cfm?source_id=aff&affiliateid=${AFFILIATE_ID}&sub_id=web_homepage__general__browse`;
    const browseAnchor = anchors.find((tag) => getAttr(tag, 'href') === browseHref);
    expect(browseAnchor).toBeDefined();
    expect(getAttr(browseAnchor!, 'target')).toBe('_blank');
    expect(getAttr(browseAnchor!, 'rel')).toBe('noopener noreferrer sponsored');

    expect(bouquetsSection).toMatch(/affiliate disclosure/i);
    expect(bouquetsSection).toMatch(/commission/i);
    // B19-4387 copy must describe mixed red, pink, and fuchsia roses (not E2-4305 seeded eucalyptus)
    expect(bouquetsSection).toMatch(/red,\s*pink,\s*and\s*fuchsia\s*roses/i);
    expect(bouquetsSection).not.toMatch(/seeded eucalyptus/i);
  });

  it('links all four curated bouquet cards and browse-all CTA in docs/send-flowers-from-google-calendar/index.html to attributed HTTPS FloristOne URLs', () => {
    const sectionMatch = calendarFlowersHtml.match(
      /<section\b[^>]*\bid\s*=\s*["']curated-bouquets["'][^>]*>([\s\S]*?)<\/section>/i
    );
    expect(sectionMatch).not.toBeNull();
    const section = sectionMatch![1];
    const anchors = extractAnchorTags(section);

    CALENDAR_FLOWERS_EXPECTED_SKUS.forEach((sku, idx) => {
      const expectedHref = `https://www.floristone.com/cart.cfm?dcode=${sku}&source_id=aff&affiliateid=${AFFILIATE_ID}&sub_id=web_calendar_flowers__featured__slot${idx + 1}`;
      const match = anchors.find((tag) => getAttr(tag, 'href') === expectedHref);
      expect(match).toBeDefined();
      expect(getAttr(match!, 'target')).toBe('_blank');
      expect(getAttr(match!, 'rel')).toBe('noopener noreferrer sponsored');
      expect(getAttr(match!, 'aria-label')).toMatch(
        /^Order on FloristOne: .+ \(opens in a new tab\)$/i
      );
    });

    const browseHref = `https://www.floristone.com/index.cfm?source_id=aff&affiliateid=${AFFILIATE_ID}&sub_id=web_calendar_flowers__general__browse`;
    const browseAnchor = anchors.find(
      (tag) => getAttr(tag, 'id') === 'calendar-bouquets-browse-all-cta'
    );
    expect(browseAnchor).toBeDefined();
    expect(getAttr(browseAnchor!, 'href')).toBe(browseHref);
    expect(getAttr(browseAnchor!, 'target')).toBe('_blank');
    expect(getAttr(browseAnchor!, 'rel')).toBe('noopener noreferrer sponsored');

    const browseIdx = section.indexOf('id="calendar-bouquets-browse-all-cta"');
    const ftcIdx = section.indexOf('FTC 16 CFR Part 255');
    expect(browseIdx).toBeGreaterThan(-1);
    expect(ftcIdx).toBeGreaterThan(browseIdx);
    expect(calendarFlowersHtml).not.toContain('F1-CPP');
  });

  it('includes a secondary attributed HTTPS FloristOne gifting CTA with three bouquet cards, sub_id, and affiliate note in docs/quiz/index.html without displacing primary install CTAs', () => {
    const resultsMatch = quizHtml.match(
      /<section\b[^>]*\bid\s*=\s*["']screen-results["'][^>]*>([\s\S]*?)<\/section>/i
    );
    expect(resultsMatch).not.toBeNull();
    const resultsSection = resultsMatch![1];

    const primaryIdx = resultsSection.indexOf('id="result-primary-cta"');
    const secondaryIdx = resultsSection.indexOf('id="result-secondary-cta"');
    const giftingIdx = resultsSection.indexOf('id="result-gifting-cta"');

    expect(primaryIdx).toBeGreaterThan(-1);
    expect(secondaryIdx).toBeGreaterThan(primaryIdx);
    expect(giftingIdx).toBeGreaterThan(secondaryIdx);

    const anchors = extractAnchorTags(resultsSection);
    const browseHref = `https://www.floristone.com/index.cfm?source_id=aff&affiliateid=${AFFILIATE_ID}&sub_id=web_quiz__general__browse`;
    const giftingAnchor = anchors.find((tag) => getAttr(tag, 'id') === 'result-gifting-cta');
    expect(giftingAnchor).toBeDefined();
    expect(getAttr(giftingAnchor!, 'href')).toBe(browseHref);
    expect(getAttr(giftingAnchor!, 'target')).toBe('_blank');
    expect(getAttr(giftingAnchor!, 'rel')).toBe('noopener noreferrer sponsored');
    expect(getAttr(giftingAnchor!, 'data-cta-location')).toBe('quiz_result_browse');

    ['B07', 'B08', 'B11'].forEach((sku, idx) => {
      const expectedHref = `https://www.floristone.com/cart.cfm?dcode=${sku}&source_id=aff&affiliateid=${AFFILIATE_ID}&sub_id=web_quiz__result__slot${idx + 1}`;
      const match = anchors.find((tag) => getAttr(tag, 'href') === expectedHref);
      expect(match).toBeDefined();
      expect(getAttr(match!, 'target')).toBe('_blank');
      expect(getAttr(match!, 'rel')).toBe('noopener noreferrer sponsored');
      expect(getAttr(match!, 'data-cta-location')).toBe(`quiz_result_slot${idx + 1}`);
      expect(getAttr(match!, 'aria-label')).toMatch(
        /^Order on FloristOne: .+ \(opens in a new tab\)$/i
      );
    });

    expect(resultsSection).toContain('id="result-gifting-delivery-note"');
    expect(resultsSection).toMatch(/US\s+(?:and|&amp;)\s+Canada/i);
    expect(resultsSection).toMatch(/non-floral|international/i);
    expect(resultsSection).toMatch(/affiliate link/i);
    expect(resultsSection).toMatch(/FTC 16 CFR Part 255/i);
    expect(resultsSection).toMatch(/commission/i);
  });

  it('links differentiated curated bouquet cards and browse-all CTA on the remaining three SEO intent hubs using verified catalog SKUs', () => {
    const seoHubConfigs = [
      {
        relPath: 'google-calendar-birthday-reminders/index.html',
        prefix: 'web_birthday_reminders',
        browseId: 'birthday-reminders-bouquets-browse-all-cta',
        expectedSkus: ['F1-120', 'B21-4968', 'T106-1A', 'E8-4810'],
      },
      {
        relPath: 'how-to-never-forget-birthdays/index.html',
        prefix: 'web_never_forget',
        browseId: 'never-forget-bouquets-browse-all-cta',
        expectedSkus: ['F1-119', 'B21-4969', 'B20-4970', 'T21-1A'],
      },
      {
        relPath: 'yearly-vs-calendar-reminders-and-florists/index.html',
        prefix: 'web_comparison',
        browseId: 'comparison-bouquets-browse-all-cta',
        expectedSkus: ['F1-120', 'FAA-103', 'FAA-129', 'C13-5166'],
      },
    ];

    const skuLineups = new Set<string>([CALENDAR_FLOWERS_EXPECTED_SKUS.join(',')]);

    for (const cfg of seoHubConfigs) {
      skuLineups.add(cfg.expectedSkus.join(','));
      const html = fs.readFileSync(path.join(DOCS_DIR, cfg.relPath), 'utf8');
      const bouquetsIdx = html.indexOf('id="curated-bouquets"');
      const faqIdx = html.indexOf('id="faq"');
      expect(bouquetsIdx).toBeGreaterThan(-1);
      expect(faqIdx).toBeGreaterThan(bouquetsIdx);

      const sectionMatch = html.match(
        /<section\b[^>]*\bid\s*=\s*["']curated-bouquets["'][^>]*>([\s\S]*?)<\/section>/i
      );
      expect(sectionMatch).not.toBeNull();
      const section = sectionMatch![1];
      const anchors = extractAnchorTags(section);

      cfg.expectedSkus.forEach((sku, idx) => {
        expect(CATALOG_SKU_SET.has(sku)).toBe(true);
        const expectedHref = `https://www.floristone.com/cart.cfm?dcode=${sku}&source_id=aff&affiliateid=${AFFILIATE_ID}&sub_id=${cfg.prefix}__featured__slot${idx + 1}`;
        const match = anchors.find((tag) => getAttr(tag, 'href') === expectedHref);
        expect(match).toBeDefined();
        expect(getAttr(match!, 'target')).toBe('_blank');
        expect(getAttr(match!, 'rel')).toBe('noopener noreferrer sponsored');
        expect(getAttr(match!, 'aria-label')).toMatch(
          /^Order on FloristOne: .+ \(opens in a new tab\)$/i
        );
      });

      const browseHref = `https://www.floristone.com/index.cfm?source_id=aff&affiliateid=${AFFILIATE_ID}&sub_id=${cfg.prefix}__general__browse`;
      const browseAnchor = anchors.find((tag) => getAttr(tag, 'id') === cfg.browseId);
      expect(browseAnchor).toBeDefined();
      expect(getAttr(browseAnchor!, 'href')).toBe(browseHref);
      expect(getAttr(browseAnchor!, 'target')).toBe('_blank');
      expect(getAttr(browseAnchor!, 'rel')).toBe('noopener noreferrer sponsored');
      expect(section).toContain('FTC 16 CFR Part 255');
    }

    // All four SEO intent hubs must present distinct curated SKU lineups
    expect(skuLineups.size).toBe(4);
  });

  it('enforces HTTPS, affiliate attribution, non-empty sub_id, unique data-cta-location, target="_blank", and sponsored rel on every floristone.com anchor across docs/', () => {
    const htmlFiles = collectFilesRecursive(DOCS_DIR, ['.html']);
    expect(htmlFiles.length).toBeGreaterThan(0);

    let totalFloristAnchors = 0;
    const seenCtaLocations = new Set<string>();

    for (const filePath of htmlFiles) {
      const html = fs.readFileSync(filePath, 'utf8');
      expect(html).not.toMatch(/http:\/\/[^"'\s]*floristone\.com/i);

      for (const tag of extractAnchorTags(html)) {
        const href = getAttr(tag, 'href');
        if (!href) continue;

        let urlObj: URL;
        try {
          urlObj = new URL(href, 'https://yearly.click/');
        } catch {
          continue;
        }

        const host = urlObj.hostname.toLowerCase();
        if (host !== 'floristone.com' && !host.endsWith('.floristone.com')) {
          continue;
        }

        totalFloristAnchors += 1;
        expect(urlObj.protocol).toBe('https:');
        expect(urlObj.searchParams.get('source_id')).toBe('aff');
        expect(urlObj.searchParams.get('affiliateid')).toBe(AFFILIATE_ID);
        expect((urlObj.searchParams.get('sub_id') || '').trim().length).toBeGreaterThan(0);
        expect(getAttr(tag, 'target')).toBe('_blank');
        expect(getAttr(tag, 'rel')).toBe('noopener noreferrer sponsored');

        const ctaLocation = getAttr(tag, 'data-cta-location');
        expect(ctaLocation).toBeTruthy();
        expect(ctaLocation).not.toBe('page_body');
        expect(seenCtaLocations.has(ctaLocation!)).toBe(false);
        seenCtaLocations.add(ctaLocation!);

        const dcode = urlObj.searchParams.get('dcode');
        if (dcode) {
          expect(CATALOG_SKU_SET.has(dcode)).toBe(true);
        }
      }
    }

    expect(totalFloristAnchors).toBeGreaterThanOrEqual(29);
    expect(seenCtaLocations.size).toBe(totalFloristAnchors);
  });

  it('has zero legacy subid= occurrences across docs/, CoreEngine bundles, and extension/popup/popup.html', () => {
    const docsFiles = collectFilesRecursive(DOCS_DIR, ['.html', '.js']);
    for (const filePath of docsFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      expect(content).not.toMatch(/\bsubid=/i);
    }

    for (const corePath of CORE_ENGINE_PATHS) {
      const content = fs.readFileSync(corePath, 'utf8');
      expect(content).not.toMatch(/\bsubid=/);
      expect(content).not.toMatch(/floristone\.com[^"'\s]*\bsubid=/i);
    }

    const popupHtml = fs.readFileSync(POPUP_HTML_PATH, 'utf8');
    expect(popupHtml).not.toMatch(/\bsubid=/i);
    expect(popupHtml).toContain('&sub_id=ext_popup__general__browse');
    expect(popupHtml).not.toContain('yearly_chrome_popup_browse');
  });
});

describe('SEO intent hub affiliate disclosures and static Marketplace CTA links', () => {
  const GWM_URL = 'https://workspace.google.com/marketplace/app/yearly/729862306327';
  const INTENT_HUBS = [
    'google-calendar-birthday-reminders/index.html',
    'send-flowers-from-google-calendar/index.html',
    'how-to-never-forget-birthdays/index.html',
    'yearly-vs-calendar-reminders-and-florists/index.html',
  ];

  it('includes visible FTC 16 CFR Part 255 affiliate disclosure text and a footer disclosure link on all four SEO intent hubs', () => {
    for (const relPath of INTENT_HUBS) {
      const html = fs.readFileSync(path.join(ROOT_DIR, 'docs', relPath), 'utf8');
      expect(html).toMatch(/FTC 16 CFR Part 255/i);
      expect(html).toMatch(/affiliate/i);
      expect(html).toMatch(/(?:commission|referral fee)/i);

      const footerMatch = html.match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/i);
      expect(footerMatch).not.toBeNull();
      const footerAnchors = extractAnchorTags(footerMatch![1]);
      const disclosureLink = footerAnchors.find(
        (tag) => getAttr(tag, 'href') === '../terms.html#affiliate-disclosure'
      );
      expect(disclosureLink).toBeDefined();
    }
  });

  it('populates static Google Workspace Marketplace href, target, and rel on all [data-gwm-cta] anchors and unhides static footer containers across all 10 docs/ pages', () => {
    const pages = [
      'index.html',
      'about.html',
      'privacy.html',
      'terms.html',
      'support.html',
      'quiz/index.html',
      ...INTENT_HUBS,
    ];
    let totalGwmAnchors = 0;

    for (const relPath of pages) {
      const html = fs.readFileSync(path.join(ROOT_DIR, 'docs', relPath), 'utf8');
      const gwmAnchors = extractAnchorTags(html).filter(
        (tag) => getAttr(tag, 'data-gwm-cta') !== null
      );
      expect(gwmAnchors.length).toBeGreaterThan(0);
      totalGwmAnchors += gwmAnchors.length;

      for (const anchor of gwmAnchors) {
        expect(getAttr(anchor, 'href')).toBe(GWM_URL);
        expect(getAttr(anchor, 'target')).toBe('_blank');
        expect(getAttr(anchor, 'rel')).toBe('noopener noreferrer');
      }

      const footerContainers = [...html.matchAll(/<[a-z0-9-]+\b[^>]*>/gi)]
        .map((m) => m[0])
        .filter((tag) => getAttr(tag, 'data-gwm-cta-container') === 'footer');
      expect(footerContainers.length).toBeGreaterThan(0);
      for (const container of footerContainers) {
        const classTokens = (getAttr(container, 'class') ?? '').split(/\s+/).filter(Boolean);
        expect(classTokens).not.toContain('hidden');
      }
    }

    expect(totalGwmAnchors).toBeGreaterThanOrEqual(35);
  });
});
