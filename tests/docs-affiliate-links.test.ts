import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = path.resolve(__dirname, '..');
const INDEX_HTML_PATH = path.join(ROOT_DIR, 'docs', 'index.html');
const QUIZ_HTML_PATH = path.join(ROOT_DIR, 'docs', 'quiz', 'index.html');

const EXPECTED_SKUS = ['B07', 'B08', 'B11', 'B19-4387'];
const AFFILIATE_ID = '2026097209';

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

describe('Homepage and Quiz FloristOne affiliate checkout links', () => {
  const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const quizHtml = fs.readFileSync(QUIZ_HTML_PATH, 'utf8');

  it('links all four featured bouquet cards in docs/index.html #bouquets to attributed HTTPS FloristOne cart URLs', () => {
    const bouquetsMatch = indexHtml.match(
      /<section\b[^>]*\bid\s*=\s*["']bouquets["'][^>]*>([\s\S]*?)<\/section>/i
    );
    expect(bouquetsMatch).not.toBeNull();
    const bouquetsSection = bouquetsMatch![1];
    const anchors = extractAnchorTags(bouquetsSection);

    for (const sku of EXPECTED_SKUS) {
      const expectedHref = `https://www.floristone.com/cart.cfm?dcode=${sku}&source_id=aff&affiliateid=${AFFILIATE_ID}`;
      const match = anchors.find((tag) => getAttr(tag, 'href') === expectedHref);
      expect(match).toBeDefined();
      expect(getAttr(match!, 'target')).toBe('_blank');
      expect(getAttr(match!, 'rel')).toBe('noopener noreferrer sponsored');
    }
  });

  it('includes a centered browse-all FloristOne HTTPS link and visible affiliate disclosure in docs/index.html #bouquets', () => {
    const bouquetsMatch = indexHtml.match(
      /<section\b[^>]*\bid\s*=\s*["']bouquets["'][^>]*>([\s\S]*?)<\/section>/i
    );
    expect(bouquetsMatch).not.toBeNull();
    const bouquetsSection = bouquetsMatch![1];
    const anchors = extractAnchorTags(bouquetsSection);

    const browseHref = `https://www.floristone.com/index.cfm?source_id=aff&affiliateid=${AFFILIATE_ID}`;
    const browseAnchor = anchors.find((tag) => getAttr(tag, 'href') === browseHref);
    expect(browseAnchor).toBeDefined();
    expect(getAttr(browseAnchor!, 'target')).toBe('_blank');
    expect(getAttr(browseAnchor!, 'rel')).toBe('noopener noreferrer sponsored');

    expect(bouquetsSection).toMatch(/affiliate disclosure/i);
    expect(bouquetsSection).toMatch(/commission/i);
  });

  it('includes a secondary attributed HTTPS FloristOne gifting CTA and affiliate note in docs/quiz/index.html without displacing primary install CTAs', () => {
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
    const browseHref = `https://www.floristone.com/index.cfm?source_id=aff&affiliateid=${AFFILIATE_ID}`;
    const giftingAnchor = anchors.find((tag) => getAttr(tag, 'id') === 'result-gifting-cta');
    expect(giftingAnchor).toBeDefined();
    expect(getAttr(giftingAnchor!, 'href')).toBe(browseHref);
    expect(getAttr(giftingAnchor!, 'target')).toBe('_blank');
    expect(getAttr(giftingAnchor!, 'rel')).toBe('noopener noreferrer sponsored');

    expect(resultsSection).toMatch(/affiliate link/i);
    expect(resultsSection).toMatch(/commission/i);
  });

  it('uses HTTPS exclusively for all FloristOne URLs across docs/index.html and docs/quiz/index.html', () => {
    expect(indexHtml).not.toMatch(/http:\/\/[^"'\s]*floristone\.com/i);
    expect(quizHtml).not.toMatch(/http:\/\/[^"'\s]*floristone\.com/i);
  });
});
