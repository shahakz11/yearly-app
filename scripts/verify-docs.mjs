#!/usr/bin/env node
/**
 * Validates the static GitHub Pages website in docs/ (yearly.click).
 * Zero external dependencies — runs cleanly in Node.js >= 18.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncDocsChrome } from './sync-docs-chrome.mjs';
import {
  SITEMAP_URL_FILE_MAP,
  isValidIsoDate,
  parseSitemapEntries,
  syncSitemap,
} from './sync-sitemap.mjs';
import { checkDocsParity, decodeHtmlEntities, extractJsonLdBlocks } from './verify-docs-parity.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');

const HTML_PAGES = SITEMAP_URL_FILE_MAP.map((entry) => entry.file);

const REQUIRED_FILES = [
  ...HTML_PAGES,
  'assets/styles.css',
  'assets/analytics.js',
  'assets/gwm-release-flag.js',
  'CNAME',
  'site.webmanifest',
  'robots.txt',
  'sitemap.xml',
  'llms.txt',
  'llms-full.txt',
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

const REQUIRED_SITEMAP_URLS = SITEMAP_URL_FILE_MAP.map((entry) => entry.url);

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

function stripNonVisibleMarkup(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
}

function stripTagsAndNormalize(html) {
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(stripped)
    .replace(/\u00a0/g, ' ')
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

  // 5a-6. Enforce exactly one <h1> per page (ignoring scripts, styles, and HTML comments)
  const visibleHtml = stripNonVisibleMarkup(data.html);
  const h1Matches = visibleHtml.match(/<h1\b/gi) || [];
  if (h1Matches.length === 1) {
    pass(`docs/${page}: declares exactly 1 <h1> element`);
  } else {
    fail(`docs/${page}: expected exactly 1 <h1> element, found ${h1Matches.length}`);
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
  const indexVisibleHtml = stripNonVisibleMarkup(indexHtml);
  const firstH1Idx = indexVisibleHtml.search(/<h1\b/i);
  const firstH2Idx = indexVisibleHtml.search(/<h2\b/i);
  if (firstH1Idx !== -1 && (firstH2Idx === -1 || firstH1Idx < firstH2Idx)) {
    pass('docs/index.html: <h1> precedes any <h2> in document order');
  } else {
    fail('docs/index.html: <h1> must appear before any <h2> in document order');
  }

  // 5b-3b. Verify required SoftwareApplication JSON-LD fields on docs/index.html
  try {
    const indexJsonLdNodes = extractJsonLdBlocks(indexHtml).flatMap((raw) => {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed];
    });
    const appNode = indexJsonLdNodes.find((n) => n && n['@type'] === 'SoftwareApplication');
    if (!appNode) {
      fail('docs/index.html: missing SoftwareApplication JSON-LD node');
    } else {
      const requiredSeoAppFields = ['url', 'downloadUrl', 'screenshot', 'softwareHelp'];
      const missingSeoAppFields = requiredSeoAppFields.filter(
        (field) => typeof appNode[field] !== 'string' || appNode[field].trim().length === 0
      );
      if (missingSeoAppFields.length === 0) {
        pass(
          'docs/index.html: SoftwareApplication JSON-LD declares url, downloadUrl, screenshot, and softwareHelp'
        );
      } else {
        fail(
          `docs/index.html: SoftwareApplication JSON-LD missing required field(s): ${missingSeoAppFields.join(', ')}`
        );
      }

      const supportedAppCategories = new Set([
        'GameApplication',
        'SocialNetworkingApplication',
        'TravelApplication',
        'ShoppingApplication',
        'SportsApplication',
        'LifestyleApplication',
        'BusinessApplication',
        'DesignApplication',
        'DeveloperApplication',
        'DriverApplication',
        'EducationalApplication',
        'HealthApplication',
        'FinanceApplication',
        'SecurityApplication',
        'BrowserApplication',
        'CommunicationApplication',
        'DesktopEnhancementApplication',
        'EntertainmentApplication',
        'MultimediaApplication',
        'HomeApplication',
        'UtilitiesApplication',
        'ReferenceApplication',
      ]);
      if (
        typeof appNode.applicationCategory === 'string' &&
        supportedAppCategories.has(appNode.applicationCategory)
      ) {
        pass(
          `docs/index.html: SoftwareApplication applicationCategory "${appNode.applicationCategory}" is supported by Google Search`
        );
      } else {
        fail(
          `docs/index.html: SoftwareApplication applicationCategory "${String(appNode.applicationCategory)}" is not in Google Search's supported category allowlist`
        );
      }

      if (
        appNode.offers &&
        typeof appNode.offers === 'object' &&
        typeof appNode.offers.price === 'number' &&
        appNode.offers.price === 0
      ) {
        pass('docs/index.html: SoftwareApplication offers.price is numeric 0');
      } else {
        fail(
          `docs/index.html: SoftwareApplication offers.price must be numeric 0, found ${JSON.stringify(appNode.offers?.price)}`
        );
      }

      const webSiteNode = indexJsonLdNodes.find((n) => n && n['@type'] === 'WebSite');
      if (webSiteNode && webSiteNode.name === 'Yearly' && appNode.name === webSiteNode.name) {
        pass(
          `docs/index.html: SoftwareApplication.name matches WebSite.name ("${webSiteNode.name}")`
        );
      } else {
        fail(
          `docs/index.html: SoftwareApplication.name (${JSON.stringify(appNode.name)}) must match WebSite.name (${JSON.stringify(webSiteNode?.name)}) and equal "Yearly"`
        );
      }

      const sitemapPathForDateCheck = path.join(DOCS_DIR, 'sitemap.xml');
      const homepageSitemapLastmod = fs.existsSync(sitemapPathForDateCheck)
        ? parseSitemapEntries(fs.readFileSync(sitemapPathForDateCheck, 'utf8')).find(
            (e) => e.loc === 'https://yearly.click/'
          )?.lastmod || ''
        : '';
      if (
        isValidIsoDate(appNode.dateModified) &&
        homepageSitemapLastmod &&
        appNode.dateModified === homepageSitemapLastmod
      ) {
        pass(
          `docs/index.html: SoftwareApplication.dateModified (${appNode.dateModified}) matches docs/sitemap.xml homepage <lastmod>`
        );
      } else {
        fail(
          `docs/index.html: SoftwareApplication.dateModified (${JSON.stringify(appNode.dateModified)}) must be a valid ISO date matching docs/sitemap.xml homepage <lastmod> (${JSON.stringify(homepageSitemapLastmod)})`
        );
      }

      if (Object.prototype.hasOwnProperty.call(appNode, 'aggregateRating')) {
        const rating = appNode.aggregateRating;
        const hasPositiveCount =
          Boolean(rating && typeof rating === 'object') &&
          ((typeof rating.ratingCount === 'number' && rating.ratingCount > 0) ||
            (typeof rating.reviewCount === 'number' && rating.reviewCount > 0));
        if (hasPositiveCount) {
          pass(
            'docs/index.html: SoftwareApplication.aggregateRating declares a positive numeric ratingCount or reviewCount'
          );
        } else {
          fail(
            'docs/index.html: SoftwareApplication.aggregateRating must declare a positive numeric ratingCount or reviewCount'
          );
        }
      } else {
        pass(
          'docs/index.html: SoftwareApplication omits fabricated aggregateRating until authentic store reviews exist'
        );
      }
    }

    const indexLinksToAbout = extractHrefs(indexHtml).some(
      (href) =>
        href === 'about.html' ||
        href === '/about.html' ||
        href === 'https://yearly.click/about.html'
    );
    if (indexLinksToAbout) {
      pass('docs/index.html: includes link to about.html');
    } else {
      fail('docs/index.html: missing link to about.html');
    }
  } catch (err) {
    fail(`docs/index.html: failed parsing JSON-LD (${err.message})`);
  }
}

// 5b-3c. Verify docs/quiz/index.html omits @type "Quiz" and declares WebPage, BreadcrumbList, and FAQPage matching visible #quiz-overview HTML
const quizData = pageCache.get('quiz/index.html');
if (quizData) {
  try {
    const quizJsonLdNodes = extractJsonLdBlocks(quizData.html).flatMap((raw) => {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed];
    });
    const nodeHasType = (node, targetType) =>
      Boolean(
        node &&
        (node['@type'] === targetType ||
          (Array.isArray(node['@type']) && node['@type'].includes(targetType)))
      );

    const forbiddenQuizNode = quizJsonLdNodes.find((n) => nodeHasType(n, 'Quiz'));
    if (forbiddenQuizNode) {
      fail(
        'docs/quiz/index.html: JSON-LD must not declare @type "Quiz" (Google Search restricts Quiz rich results to educational flashcards)'
      );
    } else {
      pass('docs/quiz/index.html: JSON-LD omits unsupported @type "Quiz"');
    }

    const webPageNode = quizJsonLdNodes.find(
      (n) => nodeHasType(n, 'WebPage') && typeof n.url === 'string' && typeof n.name === 'string'
    );
    const webPageRefsAppById = Boolean(
      webPageNode &&
      webPageNode.about &&
      typeof webPageNode.about === 'object' &&
      webPageNode.about['@id'] === 'https://yearly.click/#app' &&
      Object.keys(webPageNode.about).length === 1
    );
    const breadcrumbNode = quizJsonLdNodes.find(
      (n) =>
        nodeHasType(n, 'BreadcrumbList') &&
        Array.isArray(n.itemListElement) &&
        n.itemListElement.length >= 2
    );
    const faqNode = quizJsonLdNodes.find(
      (n) => nodeHasType(n, 'FAQPage') && n['@id'] === 'https://yearly.click/quiz/#faq'
    );

    if (webPageNode && webPageRefsAppById && breadcrumbNode && faqNode) {
      pass(
        'docs/quiz/index.html: JSON-LD declares WebPage (about #app by @id), BreadcrumbList, and FAQPage (#faq)'
      );
    } else {
      const missing = [];
      if (!webPageNode) missing.push('WebPage');
      if (webPageNode && !webPageRefsAppById) missing.push('WebPage.about @id-only #app');
      if (!breadcrumbNode) missing.push('BreadcrumbList');
      if (!faqNode) missing.push('FAQPage (#faq)');
      fail(`docs/quiz/index.html: JSON-LD missing required node(s): ${missing.join(', ')}`);
    }

    const faqQuestions = Array.isArray(faqNode?.mainEntity) ? faqNode.mainEntity : [];
    const validFaqQuestions = faqQuestions.filter(
      (q) =>
        q &&
        q['@type'] === 'Question' &&
        typeof q.name === 'string' &&
        q.name.trim().length > 0 &&
        q.acceptedAnswer &&
        q.acceptedAnswer['@type'] === 'Answer' &&
        typeof q.acceptedAnswer.text === 'string' &&
        q.acceptedAnswer.text.trim().length > 0
    );
    if (faqQuestions.length === 3 && validFaqQuestions.length === 3) {
      pass('docs/quiz/index.html: FAQPage JSON-LD declares 3 valid Question/Answer items');
    } else {
      fail(
        `docs/quiz/index.html: FAQPage JSON-LD expected 3 valid Question/Answer items, found ${validFaqQuestions.length}/${faqQuestions.length}`
      );
    }

    const overviewMatch = quizData.html.match(
      /<section\b([^>]*\bid="quiz-overview"[^>]*)>([\s\S]*?)<\/section>/i
    );
    if (!overviewMatch) {
      fail('docs/quiz/index.html: missing static #quiz-overview section');
    } else {
      const overviewAttrs = overviewMatch[1] || '';
      const overviewNormalized = stripTagsAndNormalize(overviewMatch[2] || '');
      if (/\b(?:hidden|sr-only)\b/i.test(overviewAttrs)) {
        fail('docs/quiz/index.html: #quiz-overview must remain visible in static HTML');
      } else {
        const missingEntries = [];
        for (const q of validFaqQuestions) {
          for (const expected of [q.name, q.acceptedAnswer.text]) {
            if (!overviewNormalized.includes(stripTagsAndNormalize(expected))) {
              missingEntries.push(expected);
            }
          }
        }
        if (missingEntries.length === 0 && validFaqQuestions.length === 3) {
          pass(
            'docs/quiz/index.html: #quiz-overview is visible in static HTML and contains all 3 FAQPage questions and answers'
          );
        } else {
          fail(
            `docs/quiz/index.html: #quiz-overview missing ${missingEntries.length} FAQPage JSON-LD string(s): ${missingEntries.slice(0, 3).join(' | ')}`
          );
        }
      }
    }
  } catch (err) {
    fail(`docs/quiz/index.html: failed parsing JSON-LD (${err.message})`);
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

  const sfHeroPreviewMatch = sfHtml.match(
    /<img\b[^>]*\bsrc\s*=\s*["']https:\/\/cdn\.floristone\.com\/small\/B07_t1\.jpg["'][^>]*>/i
  );
  if (!sfHeroPreviewMatch) {
    fail(
      'docs/send-flowers-from-google-calendar/index.html: missing above-the-fold hero FloristOne preview <img>'
    );
  } else {
    const sfHeroTag = sfHeroPreviewMatch[0];
    const sfHeroOk =
      /\bwidth\s*=\s*["']\d+["']/i.test(sfHeroTag) &&
      /\bheight\s*=\s*["']\d+["']/i.test(sfHeroTag) &&
      /\bdecoding\s*=\s*["']async["']/i.test(sfHeroTag) &&
      !/\bloading\s*=\s*["']lazy["']/i.test(sfHeroTag);
    if (sfHeroOk) {
      pass(
        'docs/send-flowers-from-google-calendar/index.html: above-the-fold hero preview <img> is eager with explicit width, height, and decoding="async"'
      );
    } else {
      fail(
        'docs/send-flowers-from-google-calendar/index.html: hero preview <img> must be eager with explicit width, height, and decoding="async"'
      );
    }
  }

  const sfBouquetsSectionMatch = sfHtml.match(
    /<section\b[^>]*\bid\s*=\s*["']curated-bouquets["'][^>]*>([\s\S]*?)<\/section>/i
  );
  const sfBouquetImgs = sfBouquetsSectionMatch
    ? [...sfBouquetsSectionMatch[1].matchAll(/<img\b[^>]*cdn\.floristone\.com[^>]*>/gi)].map(
        (m) => m[0]
      )
    : [];
  if (sfBouquetImgs.length !== 4) {
    fail(
      `docs/send-flowers-from-google-calendar/index.html: expected 4 FloristOne bouquet <img> elements in #curated-bouquets, found ${sfBouquetImgs.length}`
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
        'docs/send-flowers-from-google-calendar/index.html: all 4 FloristOne #curated-bouquets <img> elements have loading="lazy", decoding="async", width, and height'
      );
    } else {
      fail(
        `docs/send-flowers-from-google-calendar/index.html: ${invalidSfImgs.length} bouquet <img> element(s) missing loading="lazy", decoding="async", width, or height`
      );
    }
  }
}

// 5c. Verify sitemap.xml lists all 9 canonical URLs, valid ISO <lastmod> dates, and freshness
const sitemapPath = path.join(DOCS_DIR, 'sitemap.xml');
if (fs.existsSync(sitemapPath)) {
  const sitemapXml = fs.readFileSync(sitemapPath, 'utf8');
  const sitemapEntries = parseSitemapEntries(sitemapXml);
  const locs = sitemapEntries.map((e) => e.loc).filter(Boolean);
  const missingUrls = REQUIRED_SITEMAP_URLS.filter((u) => !locs.includes(u));
  if (missingUrls.length === 0 && locs.length === REQUIRED_SITEMAP_URLS.length) {
    pass(`docs/sitemap.xml: all ${REQUIRED_SITEMAP_URLS.length} canonical URLs verified`);
  } else {
    fail(
      `docs/sitemap.xml: expected ${REQUIRED_SITEMAP_URLS.length} canonical URLs (found ${locs.length}, missing: ${missingUrls.join(', ') || 'none'})`
    );
  }

  const invalidLastmods = sitemapEntries.filter((e) => !isValidIsoDate(e.lastmod));
  if (invalidLastmods.length === 0 && sitemapEntries.length === REQUIRED_SITEMAP_URLS.length) {
    pass(
      `docs/sitemap.xml: all ${sitemapEntries.length} <lastmod> entries use valid YYYY-MM-DD ISO dates`
    );
  } else {
    const details = invalidLastmods
      .map((e) => `${e.loc || '(missing loc)'} -> "${e.lastmod || '(missing)'}"`)
      .join('; ');
    fail(`docs/sitemap.xml: invalid or missing <lastmod> ISO date(s): ${details}`);
  }

  const sitemapOutcome = syncSitemap({ repoRoot: ROOT_DIR, docsDir: DOCS_DIR, check: true });
  if (sitemapOutcome.isShallow) {
    pass(
      'docs/sitemap.xml: shallow git clone detected — <lastmod> ISO dates verified (git-history drift check skipped)'
    );
  } else if (sitemapOutcome.drifted.length === 0) {
    pass(
      `docs/sitemap.xml: all ${sitemapOutcome.entries.length} <lastmod> dates match git history`
    );
  } else {
    const driftDetails = sitemapOutcome.drifted
      .map((d) => `${d.url} (sitemap: ${d.current}, expected: ${d.expected})`)
      .join('; ');
    fail(
      `docs/sitemap.xml: <lastmod> drift detected in ${sitemapOutcome.drifted.length} URL(s): ${driftDetails} (run npm run sync:sitemap)`
    );
  }
}

// 5d. Verify docs/robots.txt uses current Anthropic crawler tokens and omits deprecated ones
const robotsPath = path.join(DOCS_DIR, 'robots.txt');
if (fs.existsSync(robotsPath)) {
  const robotsTxt = fs.readFileSync(robotsPath, 'utf8');
  const requiredAnthropicTokens = ['ClaudeBot', 'Claude-SearchBot', 'Claude-User'];
  const deprecatedAnthropicTokens = ['Claude-Web', 'anthropic-ai'];

  const missingTokens = requiredAnthropicTokens.filter(
    (token) => !new RegExp(`^User-agent:\\s*${token}\\s*$`, 'im').test(robotsTxt)
  );
  const presentDeprecated = deprecatedAnthropicTokens.filter((token) =>
    new RegExp(`^User-agent:\\s*${token}\\s*$`, 'im').test(robotsTxt)
  );

  if (missingTokens.length === 0 && presentDeprecated.length === 0) {
    pass(
      'docs/robots.txt: declares ClaudeBot, Claude-SearchBot, and Claude-User with zero deprecated Anthropic tokens'
    );
  } else {
    if (missingTokens.length > 0) {
      fail(
        `docs/robots.txt: missing required Anthropic user-agent token(s): ${missingTokens.join(', ')}`
      );
    }
    if (presentDeprecated.length > 0) {
      fail(
        `docs/robots.txt: contains deprecated Anthropic user-agent token(s): ${presentDeprecated.join(', ')}`
      );
    }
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
const extraStylesheetLinks = [];
for (const htmlFile of findHtmlFiles(DOCS_DIR).sort()) {
  const relPath = path.relative(DOCS_DIR, htmlFile).split(path.sep).join('/');
  const html = fs.readFileSync(htmlFile, 'utf8');
  if (/cdn\.tailwindcss\.com|tailwind\.config/i.test(html)) {
    cdnViolations.push(relPath);
  }
  const expectedHref = relPath.includes('/') ? '../assets/styles.css' : 'assets/styles.css';
  const stylesheetTags = [
    ...html.matchAll(/<link\b[^>]*\brel\s*=\s*["']stylesheet["'][^>]*>/gi),
  ].map((m) => m[0]);
  const hrefs = stylesheetTags
    .map((tag) => {
      const m = tag.match(/\bhref\s*=\s*["']([^"']+)["']/i);
      return m ? m[1].trim() : '';
    })
    .filter(Boolean);
  if (!hrefs.includes(expectedHref)) {
    missingStylesheetLinks.push(`${relPath} (expected ${expectedHref})`);
  }
  if (stylesheetTags.length !== 1 || hrefs.length !== 1 || hrefs[0] !== expectedHref) {
    extraStylesheetLinks.push(
      `${relPath} (found ${stylesheetTags.length} stylesheet link(s): ${hrefs.join(', ') || 'none'})`
    );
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
} else if (extraStylesheetLinks.length > 0) {
  fail(
    `docs/ HTML page(s) must contain exactly 1 stylesheet link to assets/styles.css: ${extraStylesheetLinks.join('; ')}`
  );
} else {
  pass('docs/ HTML pages each link to exactly 1 compiled stylesheet (assets/styles.css)');
}

const compiledStylesPath = path.join(DOCS_DIR, 'assets', 'styles.css');
if (fs.existsSync(compiledStylesPath)) {
  const compiledCss = fs.readFileSync(compiledStylesPath, 'utf8');
  const nonLicenseComments = [...compiledCss.matchAll(/\/\*[\s\S]*?\*\//g)].filter(
    (m) => !/^\/\*\s*!/.test(m[0])
  );
  const requiredBundleMarkers = [
    '.table-container',
    '--sticky-header-offset',
    '.skip-link',
    ':focus-visible',
    '--yearly-text-muted',
  ];
  const missingMarkers = requiredBundleMarkers.filter((marker) => !compiledCss.includes(marker));
  const lineCount = compiledCss.split('\n').length;
  if (nonLicenseComments.length > 0 || lineCount > 20) {
    fail(
      `docs/assets/styles.css appears unminified (${nonLicenseComments.length} non-license comment(s), ${lineCount} lines)`
    );
  } else if (missingMarkers.length > 0) {
    fail(`docs/assets/styles.css missing bundled shared rules: ${missingMarkers.join(', ')}`);
  } else {
    pass(
      `docs/assets/styles.css is minified (${compiledCss.length} bytes) and contains all bundled shared rules`
    );
  }
}

// 6c. Verify shared Google Workspace Marketplace release flag & desktop/hub quiz bands
const LANDING_PAGES = [
  { page: 'index.html', expectedScript: 'assets/gwm-release-flag.js', expectedCtaCount: 6 },
  {
    page: 'google-calendar-birthday-reminders/index.html',
    expectedScript: '../assets/gwm-release-flag.js',
    expectedCtaCount: 5,
  },
  {
    page: 'how-to-never-forget-birthdays/index.html',
    expectedScript: '../assets/gwm-release-flag.js',
    expectedCtaCount: 4,
  },
  {
    page: 'send-flowers-from-google-calendar/index.html',
    expectedScript: '../assets/gwm-release-flag.js',
    expectedCtaCount: 5,
  },
  {
    page: 'yearly-vs-calendar-reminders-and-florists/index.html',
    expectedScript: '../assets/gwm-release-flag.js',
    expectedCtaCount: 4,
  },
];
const GWM_LISTING_URL = 'https://workspace.google.com/marketplace/app/yearly/729862306327';
const gwmFlagPath = path.join(DOCS_DIR, 'assets', 'gwm-release-flag.js');
if (fs.existsSync(gwmFlagPath)) {
  const flagJs = fs.readFileSync(gwmFlagPath, 'utf8');
  if (
    /window\.YEARLY_GWM_MARKETPLACE_APPROVED\s*=\s*true\b/.test(flagJs) &&
    !/window\.YEARLY_GWM_MARKETPLACE_APPROVED\s*=\s*false\b/.test(flagJs) &&
    flagJs.includes(GWM_LISTING_URL)
  ) {
    pass(
      'docs/assets/gwm-release-flag.js defaults YEARLY_GWM_MARKETPLACE_APPROVED = true for listing 729862306327'
    );
  } else {
    fail(
      'docs/assets/gwm-release-flag.js must default YEARLY_GWM_MARKETPLACE_APPROVED = true and target listing 729862306327'
    );
  }
  if (/analytics\.js|gtag|googletagmanager|YearlyAnalytics/i.test(flagJs)) {
    fail('docs/assets/gwm-release-flag.js must remain zero-tracking with no analytics/gtag hooks');
  } else {
    pass('docs/assets/gwm-release-flag.js contains zero analytics or gtag tracking hooks');
  }
}

let totalGwmCtas = 0;
for (const { page, expectedScript, expectedCtaCount } of LANDING_PAGES) {
  const data = pageCache.get(page);
  if (!data) continue;
  const scriptRe = new RegExp(
    `<script\\b[^>]*\\bsrc\\s*=\\s*["']${expectedScript.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>`,
    'i'
  );
  if (scriptRe.test(data.html)) {
    pass(`docs/${page}: loads shared ${expectedScript}`);
  } else {
    fail(`docs/${page}: missing shared <script src="${expectedScript}">`);
  }
  if (/YEARLY_GWM_MARKETPLACE_APPROVED\s*=\s*false\b/.test(data.html)) {
    fail(`docs/${page}: contains stale YEARLY_GWM_MARKETPLACE_APPROVED = false`);
  }
  const ctaMatches = data.html.match(/\bdata-gwm-cta\s*=\s*["'][^"']+["']/gi) || [];
  totalGwmCtas += ctaMatches.length;
  if (ctaMatches.length === expectedCtaCount) {
    pass(`docs/${page}: declares ${ctaMatches.length} data-gwm-cta element(s)`);
  } else {
    fail(
      `docs/${page}: expected ${expectedCtaCount} data-gwm-cta element(s), found ${ctaMatches.length}`
    );
  }
}
if (totalGwmCtas === 24) {
  pass('all 5 landing pages declare 24 data-gwm-cta elements total');
} else {
  fail(`expected 24 total data-gwm-cta elements across 5 landing pages, found ${totalGwmCtas}`);
}

function getTagAttr(tag, attrName) {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = re.exec(tag);
  if (!match) return null;
  return decodeHtmlEntities((match[1] ?? match[2] ?? '').trim());
}

for (const page of HTML_PAGES) {
  const data = pageCache.get(page);
  if (!data) continue;

  const gwmAnchors = [...data.html.matchAll(/<a\b[^>]*>/gi)]
    .map((m) => m[0])
    .filter((tag) => /\bdata-gwm-cta\s*=/i.test(tag));

  if (gwmAnchors.length === 0) {
    fail(`docs/${page}: expected at least one [data-gwm-cta] anchor, found 0`);
  } else {
    const invalidAnchors = [];
    for (const tag of gwmAnchors) {
      const ctaId = getTagAttr(tag, 'data-gwm-cta') || 'unknown';
      const href = getTagAttr(tag, 'href');
      const target = getTagAttr(tag, 'target');
      const rel = getTagAttr(tag, 'rel');
      if (href !== GWM_LISTING_URL || target !== '_blank' || rel !== 'noopener noreferrer') {
        invalidAnchors.push(
          `${ctaId} (href=${href || 'missing'}, target=${target || 'missing'}, rel=${rel || 'missing'})`
        );
      }
    }
    if (invalidAnchors.length === 0) {
      pass(
        `docs/${page}: all ${gwmAnchors.length} [data-gwm-cta] anchor(s) declare static Marketplace href, target="_blank", and rel="noopener noreferrer"`
      );
    } else {
      fail(
        `docs/${page}: [data-gwm-cta] anchor(s) missing static Marketplace attributes: ${invalidAnchors.join('; ')}`
      );
    }
  }

  const footerContainers = [...data.html.matchAll(/<[a-z0-9-]+\b[^>]*>/gi)]
    .map((m) => m[0])
    .filter((tag) => getTagAttr(tag, 'data-gwm-cta-container') === 'footer');

  if (footerContainers.length === 0) {
    fail(`docs/${page}: missing [data-gwm-cta-container="footer"] element`);
  } else {
    const hiddenContainers = footerContainers.filter((tag) => {
      const classAttr = getTagAttr(tag, 'class') || '';
      return classAttr.split(/\s+/).includes('hidden');
    });
    if (hiddenContainers.length === 0) {
      pass(`docs/${page}: static [data-gwm-cta-container="footer"] is not hidden`);
    } else {
      fail(
        `docs/${page}: static [data-gwm-cta-container="footer"] must not include class="hidden"`
      );
    }
  }
}

for (const llmsFile of ['llms.txt', 'llms-full.txt']) {
  const llmsFullPath = path.join(DOCS_DIR, llmsFile);
  if (fs.existsSync(llmsFullPath)) {
    const llmsText = fs.readFileSync(llmsFullPath, 'utf8');
    if (/(?:coming\s+soon|under\s+review)/i.test(llmsText)) {
      fail(`docs/${llmsFile}: contains stale Coming Soon or Under Review Marketplace status`);
    } else {
      pass(`docs/${llmsFile}: zero stale Coming Soon or Under Review Marketplace labels`);
    }
  }
}

if (indexData) {
  const hasMobileBand =
    /<aside\b[^>]*\bid=["']mobile-quiz-handoff["'][^>]*\bclass=["'][^"']*\bsm:hidden\b/i.test(
      indexData.html
    );
  const hasDesktopBand =
    /<aside\b[^>]*\bid=["']desktop-quiz-band["'][^>]*\bclass=["'][^"']*\bhidden\s+sm:block\b/i.test(
      indexData.html
    );
  if (hasMobileBand && hasDesktopBand) {
    pass(
      'docs/index.html: renders sm:hidden mobile quiz handoff and hidden sm:block desktop quiz band'
    );
  } else {
    if (!hasMobileBand) fail('docs/index.html: missing sm:hidden aside#mobile-quiz-handoff');
    if (!hasDesktopBand) fail('docs/index.html: missing hidden sm:block aside#desktop-quiz-band');
  }
}

for (const hubPage of [
  'google-calendar-birthday-reminders/index.html',
  'send-flowers-from-google-calendar/index.html',
  'yearly-vs-calendar-reminders-and-florists/index.html',
]) {
  const hubData = pageCache.get(hubPage);
  if (!hubData) continue;
  const hasCallout =
    /<aside\b[^>]*\bid=["']hub-quiz-callout["'][\s\S]*?<a\b[^>]*\bhref=["']\.\.\/quiz\/["']/i.test(
      hubData.html
    );
  if (hasCallout) {
    pass(`docs/${hubPage}: includes in-page Birthday Memory Quiz callout linking to ../quiz/`);
  } else {
    fail(`docs/${hubPage}: missing in-page aside#hub-quiz-callout linking to ../quiz/`);
  }
}

// 7. Shared header & footer chrome parity across all 9 HTML pages
const chromeOutcome = syncDocsChrome({ docsDir: DOCS_DIR, check: true });
if (chromeOutcome.errors.length > 0) {
  for (const err of chromeOutcome.errors) {
    fail(err);
  }
} else if (chromeOutcome.drifted.length > 0) {
  fail(
    `shared header/footer drift in ${chromeOutcome.drifted.length} page(s): ${chromeOutcome.drifted.join(', ')} (run npm run sync:docs:chrome)`
  );
} else {
  pass(
    `all ${chromeOutcome.results.length} docs/ HTML pages match canonical synced header & footer`
  );
}

// 8. Content, FAQ JSON-LD & tracking disclosure parity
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
