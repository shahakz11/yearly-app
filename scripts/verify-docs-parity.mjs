#!/usr/bin/env node
/**
 * Verifies public documentation parity across docs/ (yearly.click):
 *  1. Verbatim FAQPage JSON-LD parity against visible <details> panels
 *  2. Google Ads gtag.js & gtag_report_conversion disclosure alignment in docs/privacy.html
 *  3. Rejection of banned obsolete terms (CelebrationLog, Google Sheets, Gemini, legacy gift card brands, 15,000 florists, stale daily triggers)
 *  4. Cross-page reminder cadence alignment (14d, 7d, 3d, 1d defaulting to 7d and 3d; weekly 30-day sync)
 *
 * Zero external dependencies — runs cleanly in Node.js >= 18.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DOCS_DIR = path.resolve(__dirname, '..', 'docs');

export const PUBLIC_HTML_PAGES = [
  'index.html',
  'support.html',
  'privacy.html',
  'terms.html',
  'quiz/index.html',
  'google-calendar-birthday-reminders/index.html',
  'send-flowers-from-google-calendar/index.html',
  'how-to-never-forget-birthdays/index.html',
  'yearly-vs-calendar-reminders-and-florists/index.html',
];

export const BANNED_TERMS = [
  { name: 'CelebrationLog', pattern: /\bCelebrationLog\b/i },
  { name: 'Google Sheets', pattern: /\bGoogle\s+Sheets?\b/i },
  { name: 'Gemini API', pattern: /\bGemini\b/i },
  { name: 'generativelanguage endpoint', pattern: /generativelanguage/i },
  { name: 'AI greeting claim', pattern: /\bAI\s+greeting/i },
  { name: 'Amazon gift card brand', pattern: /\bAmazon\b/i },
  { name: 'DoorDash gift card brand', pattern: /\bDoorDash\b/i },
  { name: 'Starbucks gift card brand', pattern: /\bStarbucks\b/i },
  { name: 'Target gift card brand', pattern: /\bTarget\b/i },
  { name: 'Unverified 15,000 florists claim', pattern: /15,000[^.\n]*florist/i },
  {
    name: 'Stale daily background trigger',
    pattern: /\b(?:scheduled\s+)?daily\s+(?:background\s+)?trigger\b/i,
  },
  { name: 'Stale 14-30 day range', pattern: /\b14[–-]30\b/ },
];

export function decodeHtmlEntities(text) {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&ldquo;|&rdquo;|&quot;/gi, '"')
    .replace(/&lsquo;|&rsquo;|&#39;|&apos;/gi, "'")
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2018\u2019]/g, "'");
}

export function normalizePlainText(text) {
  return decodeHtmlEntities(String(text || ''))
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.:;?!])/g, '$1')
    .trim();
}

export function normalizeHtmlText(html) {
  const withoutNonVisible = String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');

  // Remove inline formatting tags without inserting extra spaces around punctuation
  const withoutInlineTags = withoutNonVisible.replace(
    /<\/?(?:a|strong|b|em|i|code|span|small|mark|u|sub|sup)\b[^>]*>/gi,
    ''
  );

  // Replace remaining structural/block tags with spaces
  const stripped = withoutInlineTags.replace(/<[^>]+>/g, ' ');
  return normalizePlainText(stripped);
}

export function extractJsonLdBlocks(html) {
  const blocks = [];
  const re = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = re.exec(html)) !== null) {
    blocks.push(match[1].trim());
  }
  return blocks;
}

export function extractJsonLdFaqEntries(html) {
  const entries = [];
  const blocks = extractJsonLdBlocks(html);
  for (const raw of blocks) {
    const parsed = JSON.parse(raw);
    const nodes = Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed];
    for (const node of nodes) {
      if (node && node['@type'] === 'FAQPage' && Array.isArray(node.mainEntity)) {
        for (const item of node.mainEntity) {
          if (item && item['@type'] === 'Question') {
            entries.push({
              question: normalizePlainText(item.name || ''),
              answer: normalizePlainText(item.acceptedAnswer?.text || ''),
            });
          }
        }
      }
    }
  }
  return entries;
}

export function extractFaqDetails(html) {
  const items = [];
  const detailsRe = /<details\b[^>]*>([\s\S]*?)<\/details>/gi;
  let match;
  while ((match = detailsRe.exec(html)) !== null) {
    const inner = match[1];
    const summaryMatch = /<summary\b[^>]*>([\s\S]*?)<\/summary>/i.exec(inner);
    if (!summaryMatch) continue;

    const rawSummary = normalizeHtmlText(summaryMatch[1])
      .replace(/^\d+\.\s*/, '')
      .replace(/\s*[▼▾▲▴]\s*$/, '')
      .trim();

    const answerHtml = inner.replace(summaryMatch[0], '');
    const answerText = normalizeHtmlText(answerHtml);

    items.push({
      question: rawSummary,
      answer: answerText,
    });
  }
  return items;
}

export function extractGtagIds(content) {
  const ids = new Set();
  const srcRe = /googletagmanager\.com\/gtag\/js\?[^"'<>]*\bid=([A-Z0-9-]+)/gi;
  let m;
  while ((m = srcRe.exec(content)) !== null) {
    ids.add(m[1]);
  }
  const configRe = /gtag\(\s*['"]config['"]\s*,\s*['"]([A-Z0-9-]+)['"]\s*\)/gi;
  while ((m = configRe.exec(content)) !== null) {
    ids.add(m[1]);
  }
  if (/googletagmanager\.com\/gtag\/js/i.test(content) || /\bgtag\s*\(/i.test(content)) {
    const literalIdRe = /['"]((?:AW-\d+|G-[A-Z0-9]{6,}|GT-[A-Z0-9]{6,}))['"]/gi;
    while ((m = literalIdRe.exec(content)) !== null) {
      ids.add(m[1]);
    }
  }
  return [...ids];
}

export function extractLocalScriptSrcs(html) {
  const srcs = [];
  const scriptRe = /<script\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>/gi;
  let m;
  while ((m = scriptRe.exec(html)) !== null) {
    const raw = (m[1] ?? m[2] ?? '').trim();
    if (!raw || /^(?:https?:\/\/|\/\/|data:)/i.test(raw)) {
      continue;
    }
    srcs.push(raw.split(/[?#]/)[0]);
  }
  return srcs;
}

export function checkDocsParity(docsDir = DEFAULT_DOCS_DIR) {
  const passes = [];
  const failures = [];

  const pass = (msg) => passes.push(msg);
  const fail = (msg) => failures.push(msg);

  const pageContents = new Map();
  for (const relPath of PUBLIC_HTML_PAGES) {
    const fullPath = path.join(docsDir, relPath);
    if (!fs.existsSync(fullPath)) {
      fail(`Missing public HTML page: docs/${relPath}`);
      continue;
    }
    pageContents.set(relPath, fs.readFileSync(fullPath, 'utf8'));
  }

  // 1. Verbatim FAQPage JSON-LD parity (support.html = 12, index.html = 4, 4 intent-hub pages = 4 each)
  const faqTargets = [
    { page: 'support.html', expectedCount: 12 },
    { page: 'index.html', expectedCount: 4 },
    { page: 'google-calendar-birthday-reminders/index.html', expectedCount: 4 },
    { page: 'send-flowers-from-google-calendar/index.html', expectedCount: 4 },
    { page: 'how-to-never-forget-birthdays/index.html', expectedCount: 4 },
    { page: 'yearly-vs-calendar-reminders-and-florists/index.html', expectedCount: 4 },
  ];

  for (const { page, expectedCount } of faqTargets) {
    const html = pageContents.get(page);
    if (!html) continue;

    let jsonLdEntries;
    try {
      jsonLdEntries = extractJsonLdFaqEntries(html);
    } catch (err) {
      fail(`docs/${page}: invalid JSON-LD (${err.message})`);
      continue;
    }

    const visibleEntries = extractFaqDetails(html);
    if (jsonLdEntries.length !== expectedCount) {
      fail(
        `docs/${page}: expected ${expectedCount} FAQPage JSON-LD questions, found ${jsonLdEntries.length}`
      );
    }
    if (visibleEntries.length !== expectedCount) {
      fail(
        `docs/${page}: expected ${expectedCount} visible <details> FAQ panels, found ${visibleEntries.length}`
      );
    }

    const pairCount = Math.min(jsonLdEntries.length, visibleEntries.length);
    let mismatches = 0;
    for (let i = 0; i < pairCount; i += 1) {
      const idx = i + 1;
      const schemaItem = jsonLdEntries[i];
      const domItem = visibleEntries[i];

      if (schemaItem.question !== domItem.question) {
        mismatches += 1;
        fail(
          `docs/${page} FAQ Q${idx} question mismatch:\n    JSON-LD: ${schemaItem.question}\n    Visible: ${domItem.question}`
        );
      }
      if (schemaItem.answer !== domItem.answer) {
        mismatches += 1;
        fail(
          `docs/${page} FAQ Q${idx} answer mismatch:\n    JSON-LD: ${schemaItem.answer}\n    Visible: ${domItem.answer}`
        );
      }
    }

    if (
      mismatches === 0 &&
      jsonLdEntries.length === expectedCount &&
      visibleEntries.length === expectedCount
    ) {
      pass(
        `docs/${page}: all ${expectedCount} FAQPage JSON-LD entries match visible <details> verbatim`
      );
    }
  }

  // 1b. Verify WebPage & HowTo JSON-LD on intent-hub pages
  const schemaChecks = [
    { page: 'google-calendar-birthday-reminders/index.html', requireHowTo: true },
    { page: 'send-flowers-from-google-calendar/index.html', requireHowTo: true },
    { page: 'how-to-never-forget-birthdays/index.html', requireHowTo: true },
    { page: 'yearly-vs-calendar-reminders-and-florists/index.html', requireHowTo: false },
  ];

  for (const { page, requireHowTo } of schemaChecks) {
    const html = pageContents.get(page);
    if (!html) continue;
    try {
      const blocks = extractJsonLdBlocks(html);
      const nodes = blocks.flatMap((raw) => {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed];
      });
      const hasWebPage = nodes.some((n) => n && n['@type'] === 'WebPage' && n.url && n.name);
      const howToNode = nodes.find((n) => n && n['@type'] === 'HowTo');
      const hasValidHowTo =
        !requireHowTo ||
        (howToNode &&
          howToNode.name &&
          Array.isArray(howToNode.step) &&
          howToNode.step.length >= 3);

      if (hasWebPage && hasValidHowTo) {
        pass(
          `docs/${page}: valid WebPage${requireHowTo ? ' + HowTo' : ''} JSON-LD schema verified`
        );
      } else {
        if (!hasWebPage) fail(`docs/${page}: missing valid WebPage JSON-LD node`);
        if (!hasValidHowTo) fail(`docs/${page}: missing valid HowTo JSON-LD node with steps`);
      }
    } catch (err) {
      fail(`docs/${page}: JSON-LD parse error (${err.message})`);
    }
  }

  // 2. gtag.js & Consent Mode v2 analytics disclosure alignment
  const resolvedDocsDir = path.resolve(docsDir);
  const localScriptCache = new Map();
  const activeTagMap = new Map();
  let usesConversionHelper = false;
  const pagesMissingAnalytics = [];

  const addTagForPage = (id, page) => {
    if (!activeTagMap.has(id)) activeTagMap.set(id, []);
    const pages = activeTagMap.get(id);
    if (!pages.includes(page)) pages.push(page);
  };

  const analyticsFilePath = path.join(resolvedDocsDir, 'assets', 'analytics.js');
  if (!fs.existsSync(analyticsFilePath) || fs.statSync(analyticsFilePath).size === 0) {
    fail('Missing required shared analytics script: docs/assets/analytics.js');
  } else {
    pass('docs/assets/analytics.js exists and is non-empty');
  }

  for (const [page, html] of pageContents.entries()) {
    for (const id of extractGtagIds(html)) {
      addTagForPage(id, page);
    }
    if (/\bgtag_report_conversion\b/.test(html) && page !== 'privacy.html') {
      usesConversionHelper = true;
    }

    const pageDir = path.dirname(path.join(resolvedDocsDir, page));
    let pageLoadsAnalytics = false;
    for (const scriptSrc of extractLocalScriptSrcs(html)) {
      if (/(?:^|\/)analytics\.js$/i.test(scriptSrc)) {
        pageLoadsAnalytics = true;
      }
      const scriptAbs = scriptSrc.startsWith('/')
        ? path.resolve(resolvedDocsDir, scriptSrc.replace(/^\//, ''))
        : path.resolve(pageDir, scriptSrc);
      if (!scriptAbs.startsWith(`${resolvedDocsDir}${path.sep}`)) {
        continue;
      }
      if (!localScriptCache.has(scriptAbs)) {
        localScriptCache.set(
          scriptAbs,
          fs.existsSync(scriptAbs) && fs.statSync(scriptAbs).isFile()
            ? fs.readFileSync(scriptAbs, 'utf8')
            : null
        );
      }
      const scriptContent = localScriptCache.get(scriptAbs);
      if (!scriptContent) continue;

      for (const id of extractGtagIds(scriptContent)) {
        addTagForPage(id, page);
      }
      if (/\bgtag_report_conversion\b/.test(scriptContent)) {
        usesConversionHelper = true;
      }
    }

    if (!pageLoadsAnalytics) {
      pagesMissingAnalytics.push(page);
    }
  }

  if (pagesMissingAnalytics.length === 0) {
    pass(`all ${pageContents.size} public HTML pages load assets/analytics.js`);
  } else {
    fail(
      `public HTML page(s) missing assets/analytics.js include: ${pagesMissingAnalytics.join(', ')}`
    );
  }

  const privacyHtml = pageContents.get('privacy.html') || '';
  const privacyText = normalizeHtmlText(privacyHtml);

  for (const requiredTagId of ['G-2KK154DBE3', 'AW-18531225974']) {
    if (!activeTagMap.has(requiredTagId)) {
      fail(`expected active gtag.js ID ${requiredTagId} not found in docs/assets/analytics.js`);
    }
  }

  for (const [tagId, pages] of activeTagMap.entries()) {
    if (privacyText.includes(tagId)) {
      pass(`docs/privacy.html discloses active gtag.js ID ${tagId} (used on ${pages.join(', ')})`);
    } else {
      fail(
        `docs/privacy.html does not disclose active gtag.js ID ${tagId} found on ${pages.join(', ')}`
      );
    }
  }

  if (privacyText.includes('gtag.js')) {
    pass('docs/privacy.html explicitly discloses gtag.js');
  } else {
    fail(
      'docs/privacy.html missing explicit gtag.js disclosure while gtag.js is active on public pages'
    );
  }

  if (/consent\s+mode\s+v2/i.test(privacyText)) {
    pass('docs/privacy.html explicitly discloses Google Consent Mode v2');
  } else {
    fail('docs/privacy.html missing explicit Google Consent Mode v2 disclosure');
  }

  if (usesConversionHelper) {
    if (privacyText.includes('gtag_report_conversion')) {
      pass('docs/privacy.html explicitly discloses gtag_report_conversion');
    } else {
      fail('docs/privacy.html missing disclosure for gtag_report_conversion');
    }
  }

  const contradictoryZeroTrackingRe =
    /(?:no\s+[^.]*third-party\s+tracking\s+pixels\s+exist\s+within\s+our\s+client\s+extensions\s+or\s+web\s+pages|zero\s+third-party\s+tracking\s+pixels[^.]*run\s+on\s+our\s+yearly\.click\s+web\s+pages)/i;
  if (contradictoryZeroTrackingRe.test(privacyText)) {
    fail('docs/privacy.html still contains contradictory zero-tracking-pixels-on-web-pages claim');
  } else {
    pass('docs/privacy.html contains no contradictory zero-tracking-pixels claim for web pages');
  }

  // 3. Banned obsolete terms across all 5 public HTML pages (visible text + JSON-LD)
  for (const [page, html] of pageContents.entries()) {
    const visibleText = normalizeHtmlText(html);
    const jsonLdText = extractJsonLdBlocks(html).join(' ');
    const combinedText = `${visibleText}\n${jsonLdText}`;

    let pageHits = 0;
    for (const { name, pattern } of BANNED_TERMS) {
      if (pattern.test(combinedText)) {
        pageHits += 1;
        fail(`docs/${page}: contains banned obsolete term (${name})`);
      }
    }
    if (pageHits === 0) {
      pass(`docs/${page}: zero banned obsolete terms found`);
    }
  }

  // 4. Cross-page reminder cadence consistency (14d, 7d, 3d, 1d; defaulting to 7d and 3d; weekly 30-day sync)
  for (const [page, html] of pageContents.entries()) {
    const text = normalizeHtmlText(html);
    const hasOptions =
      /\b14d\b/i.test(text) && /\b7d\b/i.test(text) && /\b3d\b/i.test(text) && /\b1d\b/i.test(text);
    const hasDefaults = /defaulting\s+to\s+7d\s+and\s+3d/i.test(text);
    const hasWeekly30 =
      /weekly/i.test(text) && /\b30(?:-day|\s+calendar\s+days|\s+days)\b/i.test(text);

    if (hasOptions && hasDefaults && hasWeekly30) {
      pass(
        `docs/${page}: reminder cadence aligned (14d/7d/3d/1d, defaulting to 7d and 3d, weekly 30-day sync)`
      );
    } else {
      const missing = [];
      if (!hasOptions) missing.push('14d/7d/3d/1d options');
      if (!hasDefaults) missing.push('defaulting to 7d and 3d');
      if (!hasWeekly30) missing.push('weekly 30-day sync');
      fail(`docs/${page}: missing standardized reminder cadence details (${missing.join(', ')})`);
    }
  }

  // 5. Manifest-to-privacy and CWS listing OAuth scope/permission parity (when running against repo root)
  const repoRoot = path.resolve(resolvedDocsDir, '..');
  const gasManifestPath = path.join(repoRoot, 'gas', 'appsscript.json');
  const extManifestPath = path.join(repoRoot, 'extension', 'manifest.json');
  const cwsListingPath = path.join(repoRoot, 'marketing-kit', 'cws-store-listing.md');

  if (
    privacyHtml &&
    fs.existsSync(gasManifestPath) &&
    fs.existsSync(extManifestPath) &&
    fs.existsSync(cwsListingPath)
  ) {
    const extractFirstCol = (html, ariaLabel) => {
      const escaped = ariaLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = new RegExp(
        `aria-label=["']${escaped}["'][^>]*>[\\s\\S]*?<tbody[^>]*>([\\s\\S]*?)<\\/tbody>`,
        'i'
      ).exec(html);
      if (!m) return null;
      const items = [];
      const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
      let rm;
      while ((rm = rowRe.exec(m[1])) !== null) {
        const td = /<td\b[^>]*>([\s\S]*?)<\/td>/i.exec(rm[1]);
        if (td) {
          const val = td[1].replace(/<[^>]+>/g, '').trim();
          if (val) items.push(val);
        }
      }
      return [...new Set(items)].sort();
    };

    const compareSets = (label, expected, actual) => {
      const expSet = new Set(expected);
      const actSet = new Set(actual);
      let ok = true;
      for (const item of expected) {
        if (!actSet.has(item)) {
          ok = false;
          fail(`${label}: missing "${item}"`);
        }
      }
      for (const item of actual) {
        if (!expSet.has(item)) {
          ok = false;
          fail(`${label}: unexpected extra "${item}"`);
        }
      }
      if (ok) {
        pass(`${label}: exact 1-to-1 parity (${expected.length} entries)`);
      }
    };

    try {
      const gasManifest = JSON.parse(fs.readFileSync(gasManifestPath, 'utf8'));
      const extManifest = JSON.parse(fs.readFileSync(extManifestPath, 'utf8'));
      const cwsMarkdown = fs.readFileSync(cwsListingPath, 'utf8');

      const gasScopes = [...new Set(gasManifest.oauthScopes || [])].sort();
      const privacyGasScopes = extractFirstCol(privacyHtml, 'Google Workspace Add-on OAuth Scopes');
      if (!privacyGasScopes) {
        fail('docs/privacy.html: missing Google Workspace Add-on OAuth Scopes table');
      } else {
        compareSets(
          'docs/privacy.html Section 3.1 vs gas/appsscript.json',
          gasScopes,
          privacyGasScopes
        );
      }

      const extEntries = [
        ...new Set([
          ...(extManifest.permissions || []),
          ...(extManifest.oauth2?.scopes || []),
          ...(extManifest.host_permissions || []),
        ]),
      ].sort();
      const privacyExtEntries = extractFirstCol(
        privacyHtml,
        'Google Chrome Extension Manifest V3 Permissions'
      );
      if (!privacyExtEntries) {
        fail('docs/privacy.html: missing Google Chrome Extension Manifest V3 Permissions table');
      } else {
        compareSets(
          'docs/privacy.html Section 3.2 vs extension/manifest.json',
          extEntries,
          privacyExtEntries
        );
      }

      const sec4Match = /##\s*4\.\s*Manifest V3 Permission[\s\S]*?(?=\n---|\n##\s*5\.|$)/i.exec(
        cwsMarkdown
      );
      if (!sec4Match) {
        fail('marketing-kit/cws-store-listing.md: missing Section 4 Manifest V3 Permission table');
      } else {
        const cwsEntries = [
          ...new Set(
            sec4Match[0]
              .split(/\r?\n/)
              .map((line) => /^\|\s*`([^`]+)`\s*\|/.exec(line.trim())?.[1]?.trim())
              .filter(Boolean)
          ),
        ].sort();
        compareSets(
          'marketing-kit/cws-store-listing.md Section 4 vs extension/manifest.json',
          extEntries,
          cwsEntries
        );
      }
    } catch (err) {
      fail(`Manifest-to-disclosure parity check error: ${err.message}`);
    }
  }

  return { passes, failures };
}

function runCli() {
  const args = process.argv.slice(2);
  let docsDir = DEFAULT_DOCS_DIR;
  const dirFlagIdx = args.indexOf('--docs-dir');
  if (dirFlagIdx !== -1 && args[dirFlagIdx + 1]) {
    docsDir = path.resolve(args[dirFlagIdx + 1]);
  }

  console.log(`=== Verifying docs/ Content & FAQ Schema Parity (${docsDir}) ===`);
  const { passes, failures } = checkDocsParity(docsDir);
  for (const msg of passes) console.log(`  ✓ ${msg}`);
  for (const msg of failures) console.error(`  ✗ ${msg}`);
  console.log(`\nParity Summary: ${passes.length} passed, ${failures.length} failed.`);
  if (failures.length > 0) {
    process.exit(1);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runCli();
}
