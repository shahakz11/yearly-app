#!/usr/bin/env node
/**
 * Validates the static GitHub Pages website in docs/ (yearly.click).
 * Zero external dependencies — runs cleanly in Node.js >= 18.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDocsParity, decodeHtmlEntities } from './verify-docs-parity.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');

const REQUIRED_FILES = [
  'index.html',
  'privacy.html',
  'terms.html',
  'support.html',
  'quiz/index.html',
  'google-calendar-birthday-reminders/index.html',
  'send-flowers-from-google-calendar/index.html',
  'how-to-never-forget-birthdays/index.html',
  'yearly-vs-calendar-reminders-and-florists/index.html',
  'assets/styles.css',
  'assets/analytics.js',
  'CNAME',
  'site.webmanifest',
  'robots.txt',
  'sitemap.xml',
  'llms.txt',
  'llms-full.txt',
];

const HTML_PAGES = [
  'index.html',
  'privacy.html',
  'terms.html',
  'support.html',
  'quiz/index.html',
  'google-calendar-birthday-reminders/index.html',
  'send-flowers-from-google-calendar/index.html',
  'how-to-never-forget-birthdays/index.html',
  'yearly-vs-calendar-reminders-and-florists/index.html',
];

const SITE_ORIGIN = 'https://yearly.click/';
const MAX_TITLE_LENGTH = 60;
const MAX_DESCRIPTION_LENGTH = 160;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const REQUIRED_HOMEPAGE_ANCHORS = [
  'how-it-works',
  'bouquets',
  'gifting',
  'integrations',
  'chrome-extension',
  'reminders',
  'workspace',
  'faq',
  'install',
];

const REQUIRED_SITEMAP_URLS = [
  'https://yearly.click/',
  'https://yearly.click/google-calendar-birthday-reminders/',
  'https://yearly.click/send-flowers-from-google-calendar/',
  'https://yearly.click/how-to-never-forget-birthdays/',
  'https://yearly.click/yearly-vs-calendar-reminders-and-florists/',
  'https://yearly.click/quiz/',
  'https://yearly.click/support.html',
  'https://yearly.click/privacy.html',
  'https://yearly.click/terms.html',
];

const GOOGLE_LIMITED_USE_URL = 'https://developers.google.com/terms/api-services-user-data-policy';
const GOOGLE_POLICY_PHRASE = 'api services user data policy';
const GOOGLE_LIMITED_USE_PHRASE = 'limited use requirements';
const FTC_CITATION = 'ftc 16 cfr part 255';
const FTC_TRIGGER = 'affiliate commission or referral fee at no extra cost to you';

let passed = 0;
const failures = [];

function pass(msg) {
  passed += 1;
  console.log(`  ✓ ${msg}`);
}

function fail(msg) {
  failures.push(msg);
  console.error(`  ✗ ${msg}`);
}

function stripTagsAndNormalize(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&rsquo;|&#39;|&apos;/gi, "'")
    .replace(/&ldquo;|&rdquo;|&quot;/gi, '"')
    .replace(/[\u00a0\u201c\u201d]/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.:;?!])/g, '$1')
    .trim()
    .toLowerCase();
}

function extractIds(html) {
  const ids = new Set();
  const attrRe = /\b(?:id|name)\s*=\s*(?:"([^"]+)"|'([^']+)')/gi;
  let m;
  while ((m = attrRe.exec(html)) !== null) {
    const val = (m[1] || m[2] || '').trim();
    if (val) ids.add(val);
  }
  return ids;
}

function extractHrefs(html) {
  const hrefs = [];
  const aRe = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  let m;
  while ((m = aRe.exec(html)) !== null) {
    hrefs.push((m[1] ?? m[2] ?? '').trim());
  }
  return hrefs;
}

function extractMetaTags(html) {
  const tags = [];
  const metaRe = /<meta\b[^>]*>/gi;
  let m;
  while ((m = metaRe.exec(html)) !== null) {
    const tag = m[0];
    const nameMatch = tag.match(/\bname\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const propMatch = tag.match(/\bproperty\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const contentMatch = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    tags.push({
      name: (nameMatch?.[1] ?? nameMatch?.[2] ?? '').trim().toLowerCase(),
      property: (propMatch?.[1] ?? propMatch?.[2] ?? '').trim().toLowerCase(),
      content: decodeHtmlEntities((contentMatch?.[1] ?? contentMatch?.[2] ?? '').trim()).replace(
        /\s+/g,
        ' '
      ),
    });
  }
  return tags;
}

function getMetaContent(metaTags, key) {
  const target = key.toLowerCase();
  const found = metaTags.find((t) => t.property === target || t.name === target);
  return found ? found.content : '';
}

function extractDecodedTitle(html) {
  const m = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (!m) return '';
  return decodeHtmlEntities(m[1]).replace(/\s+/g, ' ').trim();
}

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('not a valid PNG file (invalid signature)');
  }
  const chunkType = buf.subarray(12, 16).toString('ascii');
  if (chunkType !== 'IHDR') {
    throw new Error(`expected IHDR chunk at byte 12, found '${chunkType}'`);
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

console.log('=== Verifying docs/ Static Website (yearly.click) ===');

// 1. Required files
for (const file of REQUIRED_FILES) {
  const fullPath = path.join(DOCS_DIR, file);
  if (!fs.existsSync(fullPath)) {
    fail(`Missing required file: docs/${file}`);
  } else if (fs.statSync(fullPath).size === 0) {
    fail(`Required file is empty: docs/${file}`);
  } else {
    pass(`docs/${file} exists (${fs.statSync(fullPath).size} bytes)`);
  }
}

// 2. CNAME exact fidelity
const cnamePath = path.join(DOCS_DIR, 'CNAME');
if (fs.existsSync(cnamePath)) {
  const cname = fs.readFileSync(cnamePath, 'utf8').trim();
  if (cname === 'yearly.click') {
    pass("docs/CNAME matches 'yearly.click'");
  } else {
    fail(`docs/CNAME expected 'yearly.click', got '${cname}'`);
  }
}

// 3. site.webmanifest valid JSON
const manifestPath = path.join(DOCS_DIR, 'site.webmanifest');
if (fs.existsSync(manifestPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (parsed && typeof parsed === 'object') {
      pass('docs/site.webmanifest is valid JSON');
    } else {
      fail('docs/site.webmanifest did not parse to a JSON object');
    }
  } catch (err) {
    fail(`docs/site.webmanifest JSON parse error: ${err.message}`);
  }
}

// 4. Legal & regulatory disclosures
const privacyPath = path.join(DOCS_DIR, 'privacy.html');
if (fs.existsSync(privacyPath)) {
  const raw = fs.readFileSync(privacyPath, 'utf8');
  const norm = stripTagsAndNormalize(raw);
  const hrefs = extractHrefs(raw);

  if (norm.includes(GOOGLE_POLICY_PHRASE) && norm.includes(GOOGLE_LIMITED_USE_PHRASE)) {
    pass(
      'docs/privacy.html contains Google API Services User Data Policy & Limited Use disclosure'
    );
  } else {
    fail('docs/privacy.html missing Google API Services User Data Policy & Limited Use disclosure');
  }

  if (hrefs.some((h) => h.replace(/\/+$/, '') === GOOGLE_LIMITED_USE_URL)) {
    pass('docs/privacy.html links to Google API Services User Data Policy');
  } else {
    fail(`docs/privacy.html missing link to ${GOOGLE_LIMITED_USE_URL}`);
  }

  if (norm.includes(FTC_CITATION) && norm.includes(FTC_TRIGGER)) {
    pass('docs/privacy.html contains FTC 16 CFR Part 255 disclosure');
  } else {
    fail('docs/privacy.html missing FTC 16 CFR Part 255 disclosure');
  }
}

const termsPath = path.join(DOCS_DIR, 'terms.html');
if (fs.existsSync(termsPath)) {
  const norm = stripTagsAndNormalize(fs.readFileSync(termsPath, 'utf8'));
  if (norm.includes(FTC_CITATION) && norm.includes(FTC_TRIGGER)) {
    pass('docs/terms.html contains FTC 16 CFR Part 255 disclosure');
  } else {
    fail('docs/terms.html missing FTC 16 CFR Part 255 disclosure');
  }
}

// 5. Internal links & anchor integrity
const pageCache = new Map();
for (const page of HTML_PAGES) {
  const fullPath = path.join(DOCS_DIR, page);
  if (fs.existsSync(fullPath)) {
    const html = fs.readFileSync(fullPath, 'utf8');
    pageCache.set(page, { html, ids: extractIds(html), hrefs: extractHrefs(html) });
  }
}

for (const [page, data] of pageCache.entries()) {
  let brokenOnPage = 0;
  for (const href of data.hrefs) {
    if (!href || href === '#' || /^(mailto:|tel:|sms:|javascript:|https?:\/\/|\/\/)/i.test(href)) {
      continue;
    }

    if (href.startsWith('#')) {
      const anchor = href.slice(1);
      if (anchor && anchor.toLowerCase() !== 'top' && !data.ids.has(anchor)) {
        brokenOnPage += 1;
        fail(`${page}: broken same-page anchor '${href}'`);
      }
      continue;
    }

    const [rawPath, fragment = ''] = href.split('#');
    const cleanQueryFree = rawPath.split('?')[0];
    let targetAbs;
    if (cleanQueryFree.startsWith('/')) {
      const cleanPath = cleanQueryFree.replace(/^\//, '');
      const targetRel = cleanPath === '' ? 'index.html' : cleanPath;
      targetAbs = path.resolve(DOCS_DIR, targetRel);
    } else {
      const pageDir = path.dirname(path.join(DOCS_DIR, page));
      targetAbs = path.resolve(pageDir, cleanQueryFree || 'index.html');
    }

    if (fs.existsSync(targetAbs) && fs.statSync(targetAbs).isDirectory()) {
      targetAbs = path.join(targetAbs, 'index.html');
    }

    if (!targetAbs.startsWith(DOCS_DIR) || !fs.existsSync(targetAbs)) {
      brokenOnPage += 1;
      fail(
        `${page}: broken relative link '${href}' (missing ${path.relative(DOCS_DIR, targetAbs)})`
      );
      continue;
    }

    if (fragment && fragment.toLowerCase() !== 'top' && targetAbs.endsWith('.html')) {
      const targetHtml = fs.readFileSync(targetAbs, 'utf8');
      const targetIds = extractIds(targetHtml);
      if (!targetIds.has(fragment)) {
        brokenOnPage += 1;
        fail(`${page}: broken cross-page anchor '${href}'`);
      }
    }
  }

  if (brokenOnPage === 0) {
    pass(`docs/${page}: all ${data.hrefs.length} links & anchors verified`);
  }

  // 5a-2. Reject non-canonical index.html in internal hrefs
  const nonCanonicalIndexHrefs = data.hrefs.filter(
    (href) =>
      href &&
      !/^(mailto:|tel:|sms:|javascript:|https?:\/\/|\/\/)/i.test(href) &&
      /(?:^|\/)index\.html(?:[?#]|$)/i.test(href)
  );
  if (nonCanonicalIndexHrefs.length === 0) {
    pass(`docs/${page}: zero non-canonical index.html internal links`);
  } else {
    fail(
      `docs/${page}: contains ${nonCanonicalIndexHrefs.length} non-canonical index.html link(s): ${nonCanonicalIndexHrefs.join(', ')}`
    );
  }

  // 5a-3. Verify SEO title & meta description decoded lengths
  const title = extractDecodedTitle(data.html);
  if (!title) {
    fail(`docs/${page}: missing <title>`);
  } else if (title.length > MAX_TITLE_LENGTH) {
    fail(
      `docs/${page}: decoded <title> is ${title.length} chars (max ${MAX_TITLE_LENGTH}): "${title}"`
    );
  } else {
    pass(`docs/${page}: decoded <title> length OK (${title.length}/${MAX_TITLE_LENGTH} chars)`);
  }

  const metaTags = extractMetaTags(data.html);
  const description = getMetaContent(metaTags, 'description');
  if (!description) {
    fail(`docs/${page}: missing <meta name="description">`);
  } else if (description.length > MAX_DESCRIPTION_LENGTH) {
    fail(
      `docs/${page}: decoded <meta name="description"> is ${description.length} chars (max ${MAX_DESCRIPTION_LENGTH})`
    );
  } else {
    pass(
      `docs/${page}: decoded meta description length OK (${description.length}/${MAX_DESCRIPTION_LENGTH} chars)`
    );
  }

  // 5a-4. Verify OG & Twitter image existence, PNG IHDR dimensions, and alt text
  const ogImage = getMetaContent(metaTags, 'og:image');
  const ogWidth = Number.parseInt(getMetaContent(metaTags, 'og:image:width'), 10);
  const ogHeight = Number.parseInt(getMetaContent(metaTags, 'og:image:height'), 10);
  const ogAlt = getMetaContent(metaTags, 'og:image:alt');
  const twitterImage = getMetaContent(metaTags, 'twitter:image');
  const twitterAlt = getMetaContent(metaTags, 'twitter:image:alt');

  if (!ogImage || !ogImage.startsWith(SITE_ORIGIN)) {
    fail(`docs/${page}: missing or non-canonical og:image ('${ogImage}')`);
  } else {
    const relImgPath = ogImage.slice(SITE_ORIGIN.length);
    const absImgPath = path.resolve(DOCS_DIR, relImgPath);
    if (!absImgPath.startsWith(`${DOCS_DIR}${path.sep}`) || !fs.existsSync(absImgPath)) {
      fail(`docs/${page}: og:image file does not exist at docs/${relImgPath}`);
    } else {
      try {
        const dims = readPngDimensions(absImgPath);
        if (dims.width === ogWidth && dims.height === ogHeight) {
          pass(
            `docs/${page}: og:image docs/${relImgPath} PNG dimensions verified (${dims.width}x${dims.height})`
          );
        } else {
          fail(
            `docs/${page}: og:image docs/${relImgPath} actual PNG is ${dims.width}x${dims.height} but declared ${ogWidth}x${ogHeight}`
          );
        }
      } catch (err) {
        fail(`docs/${page}: failed reading og:image PNG header (${err.message})`);
      }
    }
  }

  if (!twitterImage || !twitterImage.startsWith(SITE_ORIGIN)) {
    fail(`docs/${page}: missing or non-canonical twitter:image ('${twitterImage}')`);
  } else {
    const relTwPath = twitterImage.slice(SITE_ORIGIN.length);
    const absTwPath = path.resolve(DOCS_DIR, relTwPath);
    if (!absTwPath.startsWith(`${DOCS_DIR}${path.sep}`) || !fs.existsSync(absTwPath)) {
      fail(`docs/${page}: twitter:image file does not exist at docs/${relTwPath}`);
    }
  }

  if (ogAlt && twitterAlt) {
    pass(`docs/${page}: og:image:alt and twitter:image:alt present`);
  } else {
    if (!ogAlt) fail(`docs/${page}: missing non-empty og:image:alt`);
    if (!twitterAlt) fail(`docs/${page}: missing non-empty twitter:image:alt`);
  }

  // 5a-5. Verify all <img> tags declare explicit width and height
  const imgTags = [...data.html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  const unsizedImgs = imgTags.filter(
    (tag) => !/\bwidth\s*=\s*["']\d+["']/i.test(tag) || !/\bheight\s*=\s*["']\d+["']/i.test(tag)
  );
  if (unsizedImgs.length === 0) {
    pass(`docs/${page}: all ${imgTags.length} <img> element(s) declare explicit width and height`);
  } else {
    fail(`docs/${page}: ${unsizedImgs.length} <img> element(s) missing explicit width or height`);
  }
}

// 5b. Verify required homepage section & sitelink anchors
const indexData = pageCache.get('index.html');
if (indexData) {
  const missingAnchors = REQUIRED_HOMEPAGE_ANCHORS.filter((id) => !indexData.ids.has(id));
  if (missingAnchors.length === 0) {
    pass(
      `docs/index.html: all ${REQUIRED_HOMEPAGE_ANCHORS.length} required section & sitelink anchors present`
    );
  } else {
    fail(`docs/index.html: missing required anchor IDs: ${missingAnchors.join(', ')}`);
  }

  // 5b-2. Verify FloristOne CDN preconnect and image loading attributes on docs/index.html
  const indexHtml = indexData.html;
  const headMatch = indexHtml.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
  const headHtml = headMatch ? headMatch[1] : '';
  if (
    /<link\b[^>]*\brel\s*=\s*["']preconnect["'][^>]*\bhref\s*=\s*["']https:\/\/cdn\.floristone\.com["'][^>]*>/i.test(
      headHtml
    )
  ) {
    pass('docs/index.html: <head> contains preconnect to https://cdn.floristone.com');
  } else {
    fail(
      'docs/index.html: missing <link rel="preconnect" href="https://cdn.floristone.com" crossorigin> in <head>'
    );
  }

  const heroImgMatch = indexHtml.match(
    /<img\b[^>]*\bsrc\s*=\s*["']https:\/\/cdn\.floristone\.com\/small\/B07_t1\.jpg["'][^>]*>/i
  );
  if (!heroImgMatch) {
    fail('docs/index.html: missing above-the-fold hero FloristOne preview <img>');
  } else {
    const heroImgTag = heroImgMatch[0];
    const heroOk =
      /\bwidth\s*=\s*["']64["']/i.test(heroImgTag) &&
      /\bheight\s*=\s*["']64["']/i.test(heroImgTag) &&
      /\bdecoding\s*=\s*["']async["']/i.test(heroImgTag) &&
      !/\bloading\s*=\s*["']lazy["']/i.test(heroImgTag);
    if (heroOk) {
      pass(
        'docs/index.html: above-the-fold hero preview <img> is eager with width="64", height="64", decoding="async"'
      );
    } else {
      fail(
        'docs/index.html: hero preview <img> must be eager with width="64", height="64", and decoding="async"'
      );
    }
  }

  const bouquetsMatch = indexHtml.match(
    /<section\b[^>]*\bid\s*=\s*["']bouquets["'][^>]*>([\s\S]*?)<\/section>/i
  );
  if (!bouquetsMatch) {
    fail('docs/index.html: missing #bouquets section');
  } else {
    const bouquetImgs = [...bouquetsMatch[1].matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
    if (bouquetImgs.length !== 4) {
      fail(`docs/index.html: expected 4 #bouquets <img> elements, found ${bouquetImgs.length}`);
    } else {
      const invalidImgs = bouquetImgs.filter(
        (tag) =>
          !/\bloading\s*=\s*["']lazy["']/i.test(tag) ||
          !/\bdecoding\s*=\s*["']async["']/i.test(tag) ||
          !/\bwidth\s*=\s*["']\d+["']/i.test(tag) ||
          !/\bheight\s*=\s*["']\d+["']/i.test(tag)
      );
      if (invalidImgs.length === 0) {
        pass(
          'docs/index.html: all 4 #bouquets <img> elements have loading="lazy", decoding="async", width, and height'
        );
      } else {
        fail(
          `docs/index.html: ${invalidImgs.length} #bouquets <img> element(s) missing loading="lazy", decoding="async", width, or height`
        );
      }
    }
  }

  // 5b-3. Verify <h1> precedes any <h2> on docs/index.html
  const indexVisibleHtml = indexHtml
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const firstH1Idx = indexVisibleHtml.search(/<h1\b/i);
  const firstH2Idx = indexVisibleHtml.search(/<h2\b/i);
  if (firstH1Idx !== -1 && (firstH2Idx === -1 || firstH1Idx < firstH2Idx)) {
    pass('docs/index.html: <h1> precedes any <h2> in document order');
  } else {
    fail('docs/index.html: <h1> must appear before any <h2> in document order');
  }
}

// 5b-4. Verify FloristOne CDN preconnect and lazy bouquet images on send-flowers-from-google-calendar/index.html
const sendFlowersData = pageCache.get('send-flowers-from-google-calendar/index.html');
if (sendFlowersData) {
  const sfHtml = sendFlowersData.html;
  const sfHeadMatch = sfHtml.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
  const sfHeadHtml = sfHeadMatch ? sfHeadMatch[1] : '';
  if (
    /<link\b[^>]*\brel\s*=\s*["']preconnect["'][^>]*\bhref\s*=\s*["']https:\/\/cdn\.floristone\.com["'][^>]*>/i.test(
      sfHeadHtml
    )
  ) {
    pass(
      'docs/send-flowers-from-google-calendar/index.html: <head> contains preconnect to https://cdn.floristone.com'
    );
  } else {
    fail(
      'docs/send-flowers-from-google-calendar/index.html: missing <link rel="preconnect" href="https://cdn.floristone.com" crossorigin> in <head>'
    );
  }

  const sfBouquetImgs = [...sfHtml.matchAll(/<img\b[^>]*cdn\.floristone\.com[^>]*>/gi)].map(
    (m) => m[0]
  );
  if (sfBouquetImgs.length !== 4) {
    fail(
      `docs/send-flowers-from-google-calendar/index.html: expected 4 FloristOne bouquet <img> elements, found ${sfBouquetImgs.length}`
    );
  } else {
    const invalidSfImgs = sfBouquetImgs.filter(
      (tag) =>
        !/\bloading\s*=\s*["']lazy["']/i.test(tag) ||
        !/\bdecoding\s*=\s*["']async["']/i.test(tag) ||
        !/\bwidth\s*=\s*["']\d+["']/i.test(tag) ||
        !/\bheight\s*=\s*["']\d+["']/i.test(tag)
    );
    if (invalidSfImgs.length === 0) {
      pass(
        'docs/send-flowers-from-google-calendar/index.html: all 4 FloristOne bouquet <img> elements have loading="lazy", decoding="async", width, and height'
      );
    } else {
      fail(
        `docs/send-flowers-from-google-calendar/index.html: ${invalidSfImgs.length} bouquet <img> element(s) missing loading="lazy", decoding="async", width, or height`
      );
    }
  }
}

// 5c. Verify sitemap.xml lists all 9 canonical URLs
const sitemapPath = path.join(DOCS_DIR, 'sitemap.xml');
if (fs.existsSync(sitemapPath)) {
  const sitemapXml = fs.readFileSync(sitemapPath, 'utf8');
  const locs = [...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
  const missingUrls = REQUIRED_SITEMAP_URLS.filter((u) => !locs.includes(u));
  if (missingUrls.length === 0 && locs.length === REQUIRED_SITEMAP_URLS.length) {
    pass(`docs/sitemap.xml: all ${REQUIRED_SITEMAP_URLS.length} canonical URLs verified`);
  } else {
    fail(
      `docs/sitemap.xml: expected ${REQUIRED_SITEMAP_URLS.length} canonical URLs (found ${locs.length}, missing: ${missingUrls.join(', ') || 'none'})`
    );
  }
}

// 6. Ensure no internal Markdown (.md) files exist under docs/
function findMarkdownFiles(dir, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      findMarkdownFiles(fullPath, results);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      results.push(path.relative(DOCS_DIR, fullPath).split(path.sep).join('/'));
    }
  }
  return results;
}

const markdownFiles = findMarkdownFiles(DOCS_DIR).sort();
if (markdownFiles.length > 0) {
  fail(
    `docs/ contains ${markdownFiles.length} Markdown file(s) that must live outside the GitHub Pages root: ${markdownFiles.join(', ')}`
  );
} else {
  pass('docs/ contains zero Markdown (.md) files');
}

// 6b. Ensure zero Tailwind Play CDN or inline tailwind.config references exist under docs/
function findHtmlFiles(dir, results = []) {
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

const cdnViolations = [];
const missingStylesheetLinks = [];
for (const htmlFile of findHtmlFiles(DOCS_DIR).sort()) {
  const relPath = path.relative(DOCS_DIR, htmlFile).split(path.sep).join('/');
  const html = fs.readFileSync(htmlFile, 'utf8');
  if (/cdn\.tailwindcss\.com|tailwind\.config/i.test(html)) {
    cdnViolations.push(relPath);
  }
  const expectedHref = relPath.includes('/') ? '../assets/styles.css' : 'assets/styles.css';
  const linkRe = new RegExp(
    `<link\\b[^>]*\\brel\\s*=\\s*["']stylesheet["'][^>]*\\bhref\\s*=\\s*["']${expectedHref.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>`,
    'i'
  );
  if (!linkRe.test(html)) {
    missingStylesheetLinks.push(`${relPath} (expected ${expectedHref})`);
  }
}
if (cdnViolations.length > 0) {
  fail(
    `docs/ contains Tailwind Play CDN or inline tailwind.config in: ${cdnViolations.join(', ')}`
  );
} else {
  pass('docs/ contains zero cdn.tailwindcss.com or inline tailwind.config references');
}
if (missingStylesheetLinks.length > 0) {
  fail(
    `docs/ HTML page(s) missing compiled Tailwind stylesheet link: ${missingStylesheetLinks.join(', ')}`
  );
} else {
  pass('docs/ HTML pages all link to compiled assets/styles.css');
}

// 7. Content, FAQ JSON-LD & tracking disclosure parity
const parityResult = checkDocsParity(DOCS_DIR);
for (const msg of parityResult.passes) {
  pass(msg);
}
for (const msg of parityResult.failures) {
  fail(msg);
}

console.log(`\nSummary: ${passed} passed, ${failures.length} failed.`);
if (failures.length > 0) {
  process.exit(1);
}
