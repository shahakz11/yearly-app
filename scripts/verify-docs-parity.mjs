#!/usr/bin/env node
/**
 * Verifies public documentation parity across docs/ (yearly.click):
 *  1. Verbatim FAQPage JSON-LD parity against visible <details> panels
 *  2. Google Ads gtag.js & gtag_report_conversion disclosure alignment in docs/privacy.html
 *  3. Rejection of banned obsolete terms (CelebrationLog, Google Sheets, Gemini, legacy gift card brands, 15,000 florists, stale daily triggers, Free forever tier)
 *  4. Cross-page reminder cadence alignment (14d, 7d, 3d, 1d defaulting to 7d and 3d; daily 24-hour Chrome sync & 365-day Workspace scan window with opt-in weekly sync) across all 9 public HTML pages, docs/assets/quiz.js, docs/llms.txt, and docs/llms-full.txt
 *  5. Sitemap-to-llms.txt and llms-full.txt canonical URL parity
 *  6. Manifest-to-docs permission & OAuth scope parity (extension/manifest.json & gas/appsscript.json)
 *  7. Cross-page #app JSON-LD entity integrity & Quiz @graph structure
 *  8. Extension version parity across docs/index.html, docs/llms.txt, docs/llms-full.txt, and README.md
 *  9. Visible FTC affiliate disclosures and footer links on all four SEO intent hubs
 * 10. Static Google Workspace Marketplace href/target/rel attributes on all [data-gwm-cta] anchors
 *
 * Zero external dependencies — runs cleanly in Node.js >= 18.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITEMAP_URL_FILE_MAP } from './sync-sitemap.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_DOCS_DIR = path.resolve(DEFAULT_REPO_ROOT, 'docs');
const APP_ENTITY_ID = 'https://yearly.click/#app';
const GWM_MARKETPLACE_URL = 'https://workspace.google.com/marketplace/app/yearly/729862306327';

export const SEO_INTENT_HUB_PAGES = [
  'google-calendar-birthday-reminders/index.html',
  'send-flowers-from-google-calendar/index.html',
  'how-to-never-forget-birthdays/index.html',
  'yearly-vs-calendar-reminders-and-florists/index.html',
];

export const PUBLIC_HTML_PAGES = SITEMAP_URL_FILE_MAP.map((entry) => entry.file);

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
  { name: 'Free forever tier pricing claim', pattern: /\bfree\s+forever\s+tier\b/i },
];

export const STALE_SYNC_PATTERNS = [
  { name: 'weekly 30-day', pattern: /\bweekly\s+30-day\b/i },
  { name: 'next 30 days', pattern: /\bnext\s+30\s+days\b/i },
  { name: '30 calendar days', pattern: /\b30\s+calendar\s+days\b/i },
  { name: '30-day lookahead', pattern: /\b30-day\s+lookahead\b/i },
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

export function extractSitemapUrls(sitemapXml) {
  return [...String(sitemapXml || '').matchAll(/<loc>([^<]+)<\/loc>/gi)]
    .map((m) => m[1].trim())
    .filter(Boolean);
}

export function shortScopeName(scopeUri) {
  return String(scopeUri || '').replace(/^https:\/\/www\.googleapis\.com\/auth\//, '');
}

export function extractReferencedSourcePaths(markdown) {
  const paths = new Set();
  const backtickRe = /`([^`\r\n]+)`/g;
  let match;
  while ((match = backtickRe.exec(String(markdown || ''))) !== null) {
    const raw = match[1].trim();
    if (!raw || /[{}\s*?]/.test(raw)) continue;
    const normalized = raw.replace(/[#:]L?\d+(?:-L?\d+)?$/i, '');
    if (/^(?:gas|shared)\/[A-Za-z0-9._/-]+$/.test(normalized) && !normalized.endsWith('/')) {
      paths.add(normalized);
    }
  }
  return [...paths];
}

export function extractTableFirstColumnByAriaLabel(html, ariaLabel) {
  const escapedLabel = ariaLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regionRe = new RegExp(
    `aria-label\\s*=\\s*["']${escapedLabel}["'][^>]*>[\\s\\S]*?<tbody[^>]*>([\\s\\S]*?)<\\/tbody>`,
    'i'
  );
  const regionMatch = regionRe.exec(String(html || ''));
  if (!regionMatch) return null;

  const tbody = regionMatch[1];
  const values = [];
  const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch;
  while ((rowMatch = rowRe.exec(tbody)) !== null) {
    const tdMatch = /<td\b[^>]*>([\s\S]*?)<\/td>/i.exec(rowMatch[1]);
    if (tdMatch) {
      values.push(normalizeHtmlText(tdMatch[1]));
    }
  }
  return values;
}

export function findJsonLdObjectsById(value, targetId, results = []) {
  if (!value || typeof value !== 'object') return results;
  if (Array.isArray(value)) {
    for (const item of value) {
      findJsonLdObjectsById(item, targetId, results);
    }
    return results;
  }
  if (value['@id'] === targetId) {
    results.push(value);
  }
  for (const child of Object.values(value)) {
    if (child && typeof child === 'object') {
      findJsonLdObjectsById(child, targetId, results);
    }
  }
  return results;
}

export function checkDocsParity(docsDir = DEFAULT_DOCS_DIR, options = {}) {
  const repoRoot = options.repoRoot ? path.resolve(options.repoRoot) : DEFAULT_REPO_ROOT;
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
  const pagesBlockingAnalytics = [];
  const pagesAnalyticsBeforeStylesheet = [];
  const pagesMissingGtmPreconnect = [];
  const pagesMissingConsentBootstrap = [];
  const pagesConsentBootstrapOrderViolations = [];
  const consentBootstrapSnippets = new Map();
  const pagesMissingDeferredCtaScripts = [];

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

    const headMatch = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
    const headHtml = headMatch ? headMatch[1] : '';
    const analyticsTagMatch = html.match(
      /<script\b[^>]*\bsrc\s*=\s*(?:"[^"]*(?:^|\/)analytics\.js(?:[?#][^"]*)?"|'[^']*(?:^|\/)analytics\.js(?:[?#][^']*)?')[^>]*>/i
    );
    if (analyticsTagMatch) {
      if (!/\b(?:defer|async)\b/i.test(analyticsTagMatch[0])) {
        pagesBlockingAnalytics.push(page);
      }
      const headAnalyticsMatch = headHtml.match(
        /<script\b[^>]*\bsrc\s*=\s*(?:"[^"]*(?:^|\/)analytics\.js(?:[?#][^"]*)?"|'[^']*(?:^|\/)analytics\.js(?:[?#][^']*)?')[^>]*>/i
      );
      if (headAnalyticsMatch) {
        const stylesheetMatches = [
          ...headHtml.matchAll(/<link\b[^>]*\brel\s*=\s*["']stylesheet["'][^>]*>/gi),
        ];
        if (stylesheetMatches.length > 0) {
          const lastStylesheet = stylesheetMatches[stylesheetMatches.length - 1];
          const lastStylesheetEnd = (lastStylesheet.index ?? 0) + lastStylesheet[0].length;
          if ((headAnalyticsMatch.index ?? -1) < lastStylesheetEnd) {
            pagesAnalyticsBeforeStylesheet.push(page);
          }
        }
      }
    }
    if (
      !/<link\b[^>]*\brel\s*=\s*["']preconnect["'][^>]*\bhref\s*=\s*["']https:\/\/www\.googletagmanager\.com["'][^>]*>/i.test(
        headHtml
      )
    ) {
      pagesMissingGtmPreconnect.push(page);
    }

    // Inline Consent Mode v2 bootstrap must appear in <head> after stylesheets and immediately before async gtag.js
    const staticGtagRe =
      /<script\b[^>]*\basync\b[^>]*\bsrc\s*=\s*["']https:\/\/www\.googletagmanager\.com\/gtag\/js\?id=G-2KK154DBE3["'][^>]*>\s*<\/script>/i;
    const staticGtagMatch = headHtml.match(staticGtagRe);
    const inlineHeadScripts = [
      ...headHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi),
    ].filter((m) => !/\bsrc\s*=/i.test(m[1]) && !/application\/ld\+json/i.test(m[1]));
    const consentBootstrapMatch = inlineHeadScripts.find(
      (m) =>
        m[2].includes('__yearlyConsentBootstrapped') &&
        m[2].includes('window.dataLayer') &&
        m[2].includes("'consent', 'default'") &&
        m[2].includes('url_passthrough') &&
        m[2].includes('yearly_consent_choice')
    );
    if (!consentBootstrapMatch) {
      pagesMissingConsentBootstrap.push(page);
    } else {
      consentBootstrapSnippets.set(page, consentBootstrapMatch[2].trim());
      const bootstrapStart = consentBootstrapMatch.index ?? -1;
      const bootstrapEnd = bootstrapStart + consentBootstrapMatch[0].length;
      const stylesheetMatches = [
        ...headHtml.matchAll(/<link\b[^>]*\brel\s*=\s*["']stylesheet["'][^>]*>/gi),
      ];
      const lastStylesheetEnd =
        stylesheetMatches.length > 0
          ? (stylesheetMatches[stylesheetMatches.length - 1].index ?? 0) +
            stylesheetMatches[stylesheetMatches.length - 1][0].length
          : -1;
      const gtagStart = staticGtagMatch ? (staticGtagMatch.index ?? -1) : -1;
      const betweenBootstrapAndGtag =
        gtagStart >= bootstrapEnd ? headHtml.slice(bootstrapEnd, gtagStart) : null;
      const hasOnlyWhitespaceOrCommentsBetween =
        betweenBootstrapAndGtag !== null &&
        betweenBootstrapAndGtag.replace(/<!--[\s\S]*?-->/g, '').trim() === '';
      if (
        bootstrapStart <= lastStylesheetEnd ||
        gtagStart < 0 ||
        bootstrapEnd > gtagStart ||
        !hasOnlyWhitespaceOrCommentsBetween
      ) {
        pagesConsentBootstrapOrderViolations.push(page);
      }
    }

    // CTA scripts (gwm-release-flag.js and install-cta.js) must load with defer in order after analytics.js
    const gwmTagMatch = html.match(
      /<script\b[^>]*\bsrc\s*=\s*(?:"[^"]*(?:^|\/)gwm-release-flag\.js(?:[?#][^"]*)?"|'[^']*(?:^|\/)gwm-release-flag\.js(?:[?#][^"]*)?')[^>]*>/i
    );
    const installCtaTagMatch = html.match(
      /<script\b[^>]*\bsrc\s*=\s*(?:"[^"]*(?:^|\/)install-cta\.js(?:[?#][^"]*)?"|'[^']*(?:^|\/)install-cta\.js(?:[?#][^"]*)?')[^>]*>/i
    );
    const analyticsIdx = analyticsTagMatch ? (analyticsTagMatch.index ?? -1) : -1;
    const gwmIdx = gwmTagMatch ? (gwmTagMatch.index ?? -1) : -1;
    const installCtaIdx = installCtaTagMatch ? (installCtaTagMatch.index ?? -1) : -1;
    if (
      !gwmTagMatch ||
      !installCtaTagMatch ||
      !/\bdefer\b/i.test(gwmTagMatch[0]) ||
      !/\bdefer\b/i.test(installCtaTagMatch[0]) ||
      analyticsIdx < 0 ||
      gwmIdx <= analyticsIdx ||
      installCtaIdx <= gwmIdx
    ) {
      pagesMissingDeferredCtaScripts.push(page);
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

  if (pagesBlockingAnalytics.length === 0) {
    pass(
      `all ${pageContents.size} public HTML pages load assets/analytics.js non-blocking (defer/async)`
    );
  } else {
    fail(
      `public HTML page(s) load assets/analytics.js without defer or async: ${pagesBlockingAnalytics.join(', ')}`
    );
  }

  if (pagesAnalyticsBeforeStylesheet.length === 0) {
    pass(
      `all ${pageContents.size} public HTML pages place assets/analytics.js after head stylesheets`
    );
  } else {
    fail(
      `public HTML page(s) place assets/analytics.js before stylesheet links in <head>: ${pagesAnalyticsBeforeStylesheet.join(', ')}`
    );
  }

  if (pagesMissingGtmPreconnect.length === 0) {
    pass(
      `all ${pageContents.size} public HTML pages include <link rel="preconnect" href="https://www.googletagmanager.com">`
    );
  } else {
    fail(
      `public HTML page(s) missing https://www.googletagmanager.com preconnect hint: ${pagesMissingGtmPreconnect.join(', ')}`
    );
  }

  if (pagesMissingConsentBootstrap.length === 0) {
    pass(
      `all ${pageContents.size} public HTML pages include inline Consent Mode v2 bootstrap in <head>`
    );
  } else {
    fail(
      `public HTML page(s) missing inline Consent Mode v2 bootstrap in <head>: ${pagesMissingConsentBootstrap.join(', ')}`
    );
  }

  if (pagesConsentBootstrapOrderViolations.length === 0) {
    pass(
      `all ${pageContents.size} public HTML pages place inline Consent Mode v2 bootstrap after stylesheets and immediately before async gtag.js`
    );
  } else {
    fail(
      `public HTML page(s) have invalid inline Consent Mode v2 bootstrap placement relative to stylesheets or async gtag.js: ${pagesConsentBootstrapOrderViolations.join(', ')}`
    );
  }

  const uniqueBootstrapSnippets = new Set(consentBootstrapSnippets.values());
  if (
    pagesMissingConsentBootstrap.length === 0 &&
    consentBootstrapSnippets.size === pageContents.size &&
    uniqueBootstrapSnippets.size === 1
  ) {
    pass(
      `all ${pageContents.size} public HTML pages share an identical inline Consent Mode v2 bootstrap snippet`
    );
  } else if (pagesMissingConsentBootstrap.length === 0) {
    fail(
      `inline Consent Mode v2 bootstrap snippet drifted across public HTML pages (${uniqueBootstrapSnippets.size} distinct variants found)`
    );
  }

  if (pagesMissingDeferredCtaScripts.length === 0) {
    pass(
      `all ${pageContents.size} public HTML pages load gwm-release-flag.js and install-cta.js with defer after analytics.js`
    );
  } else {
    fail(
      `public HTML page(s) missing defer or valid ordering on gwm-release-flag.js / install-cta.js: ${pagesMissingDeferredCtaScripts.join(', ')}`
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

  // 4. Cross-page reminder cadence & sync consistency across all 9 public HTML pages, docs/assets/quiz.js, docs/llms.txt, and docs/llms-full.txt
  const checkSyncText = (label, visibleText, combinedText = visibleText) => {
    const hasOptions =
      /\b14d\b/i.test(visibleText) &&
      /\b7d\b/i.test(visibleText) &&
      /\b3d\b/i.test(visibleText) &&
      /\b1d\b/i.test(visibleText);
    const hasDefaults = /defaulting\s+to\s+7d\s+and\s+3d/i.test(visibleText);
    const hasAccurateSync =
      /daily\s+24-hour/i.test(visibleText) &&
      /\b365-day\b/i.test(visibleText) &&
      /weekly/i.test(visibleText);
    const staleHits = STALE_SYNC_PATTERNS.filter(({ pattern }) => pattern.test(combinedText)).map(
      ({ name }) => name
    );

    if (hasOptions && hasDefaults && hasAccurateSync && staleHits.length === 0) {
      pass(
        `${label}: reminder cadence aligned (14d/7d/3d/1d, defaulting to 7d and 3d, daily 24-hour Chrome sync & 365-day Workspace window)`
      );
    } else {
      const missing = [];
      if (!hasOptions) missing.push('14d/7d/3d/1d options');
      if (!hasDefaults) missing.push('defaulting to 7d and 3d');
      if (!hasAccurateSync) missing.push('daily 24-hour Chrome sync & 365-day Workspace window');
      if (staleHits.length > 0)
        missing.push(`contains stale sync claim(s): ${staleHits.join(', ')}`);
      fail(`${label}: reminder cadence / sync mismatch (${missing.join(', ')})`);
    }
  };

  for (const [page, html] of pageContents.entries()) {
    const visibleText = normalizeHtmlText(html);
    const jsonLdText = extractJsonLdBlocks(html).join(' ');
    checkSyncText(`docs/${page}`, visibleText, `${visibleText}\n${jsonLdText}`);
  }

  for (const relFile of ['assets/quiz.js', 'llms.txt', 'llms-full.txt']) {
    const fullPath = path.join(docsDir, relFile);
    if (!fs.existsSync(fullPath)) {
      fail(`Missing docs/${relFile} for sync cadence parity check`);
      continue;
    }
    const content = fs.readFileSync(fullPath, 'utf8');
    checkSyncText(`docs/${relFile}`, content, content);
  }

  // 5. Sitemap-to-llms.txt and llms-full.txt canonical URL parity
  const sitemapPath = path.join(docsDir, 'sitemap.xml');
  const llmsPath = path.join(docsDir, 'llms.txt');
  const llmsFullPath = path.join(docsDir, 'llms-full.txt');

  if (!fs.existsSync(sitemapPath)) {
    fail('Missing docs/sitemap.xml for llms URL parity check');
  } else {
    const sitemapUrls = extractSitemapUrls(fs.readFileSync(sitemapPath, 'utf8'));
    if (sitemapUrls.length === 0) {
      fail('docs/sitemap.xml contains zero <loc> URLs');
    } else {
      for (const [label, filePath] of [
        ['llms.txt', llmsPath],
        ['llms-full.txt', llmsFullPath],
      ]) {
        if (!fs.existsSync(filePath)) {
          fail(`Missing docs/${label} for sitemap URL parity check`);
          continue;
        }
        const content = fs.readFileSync(filePath, 'utf8');
        const missingUrls = sitemapUrls.filter((url) => !content.includes(url));
        if (missingUrls.length === 0) {
          pass(
            `docs/${label}: indexes all ${sitemapUrls.length} canonical URLs from docs/sitemap.xml`
          );
        } else {
          fail(`docs/${label}: missing canonical sitemap URL(s): ${missingUrls.join(', ')}`);
        }
      }
    }
  }

  // 6. Manifest-to-docs permission & OAuth scope parity (extension/manifest.json & gas/appsscript.json)
  const extManifestPath = path.join(repoRoot, 'extension', 'manifest.json');
  const gasManifestPath = path.join(repoRoot, 'gas', 'appsscript.json');
  let expectedExtensionVersion = '';

  if (!fs.existsSync(extManifestPath)) {
    fail(`Missing Chrome Extension manifest at ${extManifestPath}`);
  } else if (!fs.existsSync(gasManifestPath)) {
    fail(`Missing Google Apps Script manifest at ${gasManifestPath}`);
  } else {
    const extManifest = JSON.parse(fs.readFileSync(extManifestPath, 'utf8'));
    const gasManifest = JSON.parse(fs.readFileSync(gasManifestPath, 'utf8'));
    expectedExtensionVersion =
      typeof extManifest.version === 'string' ? extManifest.version.trim() : '';

    const extPermissions = Array.isArray(extManifest.permissions) ? extManifest.permissions : [];
    const extOptionalPermissions = Array.isArray(extManifest.optional_permissions)
      ? extManifest.optional_permissions
      : [];
    const extScopes = Array.isArray(extManifest.oauth2?.scopes) ? extManifest.oauth2.scopes : [];
    const extHostPermissions = Array.isArray(extManifest.host_permissions)
      ? extManifest.host_permissions
      : [];
    const gasScopes = Array.isArray(gasManifest.oauthScopes) ? gasManifest.oauthScopes : [];

    // 6a. docs/llms-full.txt permissions & scopes parity
    if (fs.existsSync(llmsFullPath)) {
      const llmsFullContent = fs.readFileSync(llmsFullPath, 'utf8');
      if (/\btabs\b/i.test(llmsFullContent)) {
        fail('docs/llms-full.txt: contains undeclared Chrome Extension "tabs" permission');
      } else {
        pass('docs/llms-full.txt: contains no undeclared "tabs" permission reference');
      }

      const permRowMatch = /^\|\s*\*\*Permissions\s*\/\s*Scopes\*\*\s*\|([^|]+)\|([^|]+)\|/im.exec(
        llmsFullContent
      );
      if (!permRowMatch) {
        fail('docs/llms-full.txt: missing "| **Permissions / Scopes** |" platform comparison row');
      } else {
        const extCol = permRowMatch[1];
        const gasCol = permRowMatch[2];

        const missingExtItems = [
          ...extPermissions.filter(
            (p) => !new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(extCol)
          ),
          ...extOptionalPermissions.filter(
            (p) => !new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(extCol)
          ),
          ...extScopes.map(shortScopeName).filter((s) => !extCol.includes(s)),
        ];
        if (missingExtItems.length === 0) {
          pass(
            `docs/llms-full.txt: Chrome Extension permissions & scopes match extension/manifest.json (${extPermissions.length} permissions, ${extOptionalPermissions.length} optional permissions, ${extScopes.length} scopes)`
          );
        } else {
          fail(
            `docs/llms-full.txt: Chrome Extension row missing item(s) from extension/manifest.json: ${missingExtItems.join(', ')}`
          );
        }

        const missingGasScopes = gasScopes.map(shortScopeName).filter((s) => !gasCol.includes(s));
        if (missingGasScopes.length === 0) {
          pass(
            `docs/llms-full.txt: Google Workspace Add-on row lists all ${gasScopes.length} OAuth scopes from gas/appsscript.json`
          );
        } else {
          fail(
            `docs/llms-full.txt: Google Workspace Add-on row missing scope(s) from gas/appsscript.json: ${missingGasScopes.join(', ')}`
          );
        }
      }
    }

    // 6b. docs/privacy.html Section 3.1 GAS OAuth scopes exact parity
    if (privacyHtml) {
      const documentedGasScopes = extractTableFirstColumnByAriaLabel(
        privacyHtml,
        'Google Workspace Add-on OAuth Scopes'
      );
      if (!documentedGasScopes) {
        fail('docs/privacy.html: missing Google Workspace Add-on OAuth Scopes table');
      } else {
        const gasSet = new Set(gasScopes);
        const docGasSet = new Set(documentedGasScopes);
        const missingGas = gasScopes.filter((s) => !docGasSet.has(s));
        const extraGas = documentedGasScopes.filter((s) => !gasSet.has(s));
        const hasDuplicates = documentedGasScopes.length !== docGasSet.size;

        if (missingGas.length === 0 && extraGas.length === 0 && !hasDuplicates) {
          pass(
            `docs/privacy.html: Section 3.1 matches all ${gasScopes.length} OAuth scopes in gas/appsscript.json exactly`
          );
        } else {
          const details = [];
          if (missingGas.length > 0) details.push(`missing: ${missingGas.join(', ')}`);
          if (extraGas.length > 0) details.push(`extra/stale: ${extraGas.join(', ')}`);
          if (hasDuplicates) details.push('contains duplicate scope rows');
          fail(
            `docs/privacy.html: Section 3.1 GAS OAuth scopes diverge from gas/appsscript.json (${details.join('; ')})`
          );
        }
      }

      const scopeCountMatches = [...privacyText.matchAll(/\b(\d+)\s+OAuth\s+scopes\b/gi)];
      const wrongCounts = scopeCountMatches
        .map((m) => Number(m[1]))
        .filter((n) => n !== gasScopes.length);
      if (scopeCountMatches.length === 0) {
        fail(
          `docs/privacy.html: missing explicit "${gasScopes.length} OAuth scopes" count in Section 3 summary`
        );
      } else if (wrongCounts.length > 0) {
        fail(
          `docs/privacy.html: states stale OAuth scope count (${wrongCounts.join(', ')}) instead of ${gasScopes.length}`
        );
      } else {
        pass(
          `docs/privacy.html: Section 3 summary states exact GAS OAuth scope count (${gasScopes.length})`
        );
      }

      // 6c. docs/privacy.html Section 3.2 Chrome Extension permissions & scopes exact parity
      const documentedExtItems = extractTableFirstColumnByAriaLabel(
        privacyHtml,
        'Google Chrome Extension Manifest V3 Permissions'
      );
      if (!documentedExtItems) {
        fail('docs/privacy.html: missing Google Chrome Extension Manifest V3 Permissions table');
      } else {
        const expectedExtItems = [
          ...extPermissions,
          ...extOptionalPermissions,
          ...extScopes,
          ...extHostPermissions,
        ];
        const expectedExtSet = new Set(expectedExtItems);
        const docExtSet = new Set(documentedExtItems);
        const missingExt = expectedExtItems.filter((item) => !docExtSet.has(item));
        const extraExt = documentedExtItems.filter((item) => !expectedExtSet.has(item));
        const hasDuplicates = documentedExtItems.length !== docExtSet.size;

        if (missingExt.length === 0 && extraExt.length === 0 && !hasDuplicates) {
          pass(
            `docs/privacy.html: Section 3.2 matches all ${expectedExtItems.length} permissions, optional permissions, OAuth scopes, and host permissions in extension/manifest.json`
          );
        } else {
          const details = [];
          if (missingExt.length > 0) details.push(`missing: ${missingExt.join(', ')}`);
          if (extraExt.length > 0) details.push(`extra/stale: ${extraExt.join(', ')}`);
          if (hasDuplicates) details.push('contains duplicate permission rows');
          fail(
            `docs/privacy.html: Section 3.2 Chrome Extension permissions diverge from extension/manifest.json (${details.join('; ')})`
          );
        }
      }
    }

    // 6d. marketing-kit/cws-store-listing.md Section 4 Manifest V3 Permission parity
    const cwsListingPath = path.join(repoRoot, 'marketing-kit', 'cws-store-listing.md');
    if (fs.existsSync(cwsListingPath)) {
      const cwsMarkdown = fs.readFileSync(cwsListingPath, 'utf8');
      const sec4Match = /##\s*4\.\s*Manifest V3 Permission[\s\S]*?(?=\n---|\n##\s*5\.|$)/i.exec(
        cwsMarkdown
      );
      if (!sec4Match) {
        fail('marketing-kit/cws-store-listing.md: missing Section 4 Manifest V3 Permission table');
      } else {
        const expectedExtItems = [
          ...extPermissions,
          ...extOptionalPermissions,
          ...extScopes,
          ...extHostPermissions,
        ];
        const expectedExtSet = new Set(expectedExtItems);
        const cwsEntries = [
          ...new Set(
            sec4Match[0]
              .split(/\r?\n/)
              .map((line) => /^\|\s*`([^`]+)`\s*\|/.exec(line.trim())?.[1]?.trim())
              .filter(Boolean)
          ),
        ];
        const cwsSet = new Set(cwsEntries);
        const missingCws = expectedExtItems.filter((item) => !cwsSet.has(item));
        const extraCws = cwsEntries.filter((item) => !expectedExtSet.has(item));

        if (missingCws.length === 0 && extraCws.length === 0) {
          pass(
            `marketing-kit/cws-store-listing.md Section 4 vs extension/manifest.json: exact 1-to-1 parity (${expectedExtItems.length} entries)`
          );
        } else {
          const details = [];
          if (missingCws.length > 0) details.push(`missing: ${missingCws.join(', ')}`);
          if (extraCws.length > 0) details.push(`unexpected extra: ${extraCws.join(', ')}`);
          fail(
            `marketing-kit/cws-store-listing.md Section 4 vs extension/manifest.json: ${details.join('; ')}`
          );
        }
      }
    }

    // 6e. Marketplace review docs parity (marketing-kit/gwm-store-listing.md & internal-docs/OAUTH_SCOPE_JUSTIFICATION.md)
    const gwmListingPath = path.join(repoRoot, 'marketing-kit', 'gwm-store-listing.md');
    if (fs.existsSync(gwmListingPath)) {
      const gwmMarkdown = fs.readFileSync(gwmListingPath, 'utf8');
      const gasAddOnName =
        typeof gasManifest.addOns?.common?.name === 'string'
          ? gasManifest.addOns.common.name.trim()
          : '';

      const sec1Match = /##\s*1\.\s*Listing Metadata[\s\S]*?(?=\n---|\n##\s*2\.|$)/i.exec(
        gwmMarkdown
      );
      if (!sec1Match) {
        fail('marketing-kit/gwm-store-listing.md: missing Section 1 Listing Metadata');
      } else {
        const appTitleRowMatch = /^\|\s*\*\*App Title\*\*\s*\|([^|]*)\|/im.exec(sec1Match[0]);
        const appTitle = appTitleRowMatch
          ? appTitleRowMatch[1]
              .trim()
              .replace(/^`+|`+$/g, '')
              .trim()
          : '';

        if (!appTitleRowMatch || !appTitle) {
          fail('marketing-kit/gwm-store-listing.md: Section 1 missing App Title value');
        } else {
          const appTitleErrors = [];

          if (appTitle.length > 50) {
            appTitleErrors.push(
              `exceeds 50-character Marketplace limit (${appTitle.length} chars): "${appTitle}"`
            );
          }

          if (/[™®©]|\((?:tm|r|c)\)/i.test(appTitle)) {
            appTitleErrors.push(`contains forbidden trademark symbol in "${appTitle}"`);
          }

          const forbiddenGoogleTerms = [
            'Google',
            'Calendar',
            'Workspace',
            'Gmail',
            'Drive',
            'Docs',
            'Sheets',
            'Meet',
            'Chat',
            'Chrome',
          ];
          const forbiddenGoogleRegex = new RegExp(
            `\\b(${forbiddenGoogleTerms.join('|')})\\b`,
            'gi'
          );
          const matchedGoogleTerms = [
            ...new Set([...appTitle.matchAll(forbiddenGoogleRegex)].map((m) => m[1])),
          ];
          if (matchedGoogleTerms.length > 0) {
            appTitleErrors.push(
              `contains forbidden Google brand/product name(s) (${matchedGoogleTerms.join(', ')}) in "${appTitle}"`
            );
          }

          if (!gasAddOnName) {
            appTitleErrors.push('gas/appsscript.json is missing addOns.common.name');
          } else {
            const escapedAddOnName = gasAddOnName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const matchesManifestName =
              appTitle === gasAddOnName ||
              new RegExp(`^${escapedAddOnName}(?:\\s*[-–—:|]\\s*|\\s+)\\S`).test(appTitle);
            if (!matchesManifestName) {
              appTitleErrors.push(
                `("${appTitle}") does not match gas/appsscript.json addOns.common.name ("${gasAddOnName}")`
              );
            }
          }

          if (appTitleErrors.length > 0) {
            for (const err of appTitleErrors) {
              fail(`marketing-kit/gwm-store-listing.md: Section 1 App Title ${err}`);
            }
          } else {
            pass(
              `marketing-kit/gwm-store-listing.md: Section 1 App Title ("${appTitle}") matches gas/appsscript.json addOns.common.name ("${gasAddOnName}") and complies with Google Workspace Marketplace naming policy`
            );
          }
        }
      }

      const sec4Match =
        /##\s*4\.\s*OAuth Scope Parity Checklist[\s\S]*?(?=\n---|\n##\s*5\.|$)/i.exec(gwmMarkdown);
      if (!sec4Match) {
        fail('marketing-kit/gwm-store-listing.md: missing Section 4 OAuth Scope Parity Checklist');
      } else {
        const gasSet = new Set(gasScopes);
        const gwmEntries = sec4Match[0]
          .split(/\r?\n/)
          .map((line) => {
            const trimmed = line.trim();
            const numberedRow = /^\|\s*\d+\s*\|\s*`([^`]+)`\s*\|/.exec(trimmed);
            if (numberedRow) return numberedRow[1].trim();
            const uriRow = /^\|\s*[^|]+\|\s*`(https:\/\/[^`]+)`\s*\|/.exec(trimmed);
            return uriRow ? uriRow[1].trim() : null;
          })
          .filter(Boolean);
        const gwmSet = new Set(gwmEntries);
        const missingGwm = gasScopes.filter((s) => !gwmSet.has(s));
        const extraGwm = gwmEntries.filter((s) => !gasSet.has(s));
        const hasDuplicates = gwmEntries.length !== gwmSet.size;

        if (missingGwm.length === 0 && extraGwm.length === 0 && !hasDuplicates) {
          pass(
            `marketing-kit/gwm-store-listing.md Section 4 vs gas/appsscript.json: exact 1-to-1 parity (${gasScopes.length} scopes)`
          );
        } else {
          const details = [];
          if (missingGwm.length > 0) details.push(`missing: ${missingGwm.join(', ')}`);
          if (extraGwm.length > 0) details.push(`extra/stale: ${extraGwm.join(', ')}`);
          if (hasDuplicates) details.push('contains duplicate scope rows');
          fail(
            `marketing-kit/gwm-store-listing.md Section 4 vs gas/appsscript.json: ${details.join('; ')}`
          );
        }

        const sec4CountMatches = [
          ...sec4Match[0].matchAll(/\b(\d+)\s+(?:active\s+)?(?:OAuth\s+)?scopes\b/gi),
        ];
        const sec4WrongCounts = sec4CountMatches
          .map((m) => Number(m[1]))
          .filter((n) => n !== gasScopes.length);
        if (sec4CountMatches.length === 0) {
          fail(
            `marketing-kit/gwm-store-listing.md: Section 4 missing explicit declared scope count (${gasScopes.length})`
          );
        } else if (sec4WrongCounts.length > 0) {
          fail(
            `marketing-kit/gwm-store-listing.md: Section 4 states stale OAuth scope count (${sec4WrongCounts.join(', ')}) instead of ${gasScopes.length}`
          );
        } else {
          pass(
            `marketing-kit/gwm-store-listing.md: Section 4 declared scope count matches gas/appsscript.json (${gasScopes.length})`
          );
        }
      }

      const sec5Match =
        /##\s*5\.\s*Store Listing Maintenance Checklist[\s\S]*?(?=\n---|\n##\s*6\.|$)/i.exec(
          gwmMarkdown
        );
      if (!sec5Match) {
        fail(
          'marketing-kit/gwm-store-listing.md: missing Section 5 Store Listing Maintenance Checklist'
        );
      } else {
        const sec5CountMatches = [
          ...sec5Match[0].matchAll(/\b(\d+)\s+(?:active\s+)?(?:OAuth\s+)?scopes\b/gi),
        ];
        const sec5WrongCounts = sec5CountMatches
          .map((m) => Number(m[1]))
          .filter((n) => n !== gasScopes.length);
        if (sec5CountMatches.length === 0) {
          fail(
            `marketing-kit/gwm-store-listing.md: Section 5 missing explicit declared scope count (${gasScopes.length})`
          );
        } else if (sec5WrongCounts.length > 0) {
          fail(
            `marketing-kit/gwm-store-listing.md: Section 5 states stale OAuth scope count (${sec5WrongCounts.join(', ')}) instead of ${gasScopes.length}`
          );
        } else {
          pass(
            `marketing-kit/gwm-store-listing.md: Section 5 declared scope count matches gas/appsscript.json (${gasScopes.length})`
          );
        }
      }
    }

    const marketplaceReviewDocs = [
      'marketing-kit/gwm-store-listing.md',
      'internal-docs/OAUTH_SCOPE_JUSTIFICATION.md',
    ];
    for (const relDocPath of marketplaceReviewDocs) {
      const docPath = path.join(repoRoot, relDocPath);
      if (!fs.existsSync(docPath)) {
        continue;
      }
      const docContent = fs.readFileSync(docPath, 'utf8');
      const staleHits = STALE_SYNC_PATTERNS.filter(({ pattern }) => pattern.test(docContent)).map(
        ({ name }) => name
      );
      if (staleHits.length === 0) {
        pass(`${relDocPath}: contains no stale 30-day sync window claims`);
      } else {
        fail(`${relDocPath}: contains stale sync claim(s): ${staleHits.join(', ')}`);
      }

      const referencedPaths = extractReferencedSourcePaths(docContent);
      const missingPaths = referencedPaths.filter(
        (refPath) => !fs.existsSync(path.join(repoRoot, refPath))
      );
      if (missingPaths.length === 0) {
        pass(
          `${relDocPath}: all ${referencedPaths.length} referenced gas/ and shared/ source path(s) exist`
        );
      } else {
        fail(`${relDocPath}: references missing source file path(s): ${missingPaths.join(', ')}`);
      }
    }
  }

  // 7. Cross-page #app JSON-LD entity integrity & Quiz @graph verification
  const requiredAppFields = [
    'name',
    'softwareVersion',
    'applicationCategory',
    'operatingSystem',
    'publisher',
    'sameAs',
    'areaServed',
    'offers',
    'description',
    'installUrl',
  ];
  const pagesRequiringAppRef = new Set([
    'google-calendar-birthday-reminders/index.html',
    'send-flowers-from-google-calendar/index.html',
    'quiz/index.html',
  ]);

  for (const [page, html] of pageContents.entries()) {
    const blocks = extractJsonLdBlocks(html);
    let parsedBlocks;
    try {
      parsedBlocks = blocks.map((raw) => JSON.parse(raw));
    } catch (err) {
      fail(`docs/${page}: invalid JSON-LD (${err.message})`);
      continue;
    }

    const appNodes = parsedBlocks.flatMap((parsed) => findJsonLdObjectsById(parsed, APP_ENTITY_ID));

    if (page === 'index.html') {
      const fullAppNodes = appNodes.filter((n) => n['@type'] === 'SoftwareApplication');
      if (fullAppNodes.length !== 1) {
        fail(
          `docs/index.html: expected exactly 1 canonical SoftwareApplication node for ${APP_ENTITY_ID}, found ${fullAppNodes.length}`
        );
      } else {
        const missingFields = requiredAppFields.filter((field) => !fullAppNodes[0][field]);
        if (missingFields.length === 0) {
          pass(
            `docs/index.html: defines canonical ${APP_ENTITY_ID} SoftwareApplication with all required fields`
          );
        } else {
          fail(
            `docs/index.html: canonical ${APP_ENTITY_ID} SoftwareApplication missing field(s): ${missingFields.join(', ')}`
          );
        }

        if (expectedExtensionVersion) {
          if (fullAppNodes[0].softwareVersion === expectedExtensionVersion) {
            pass(
              `docs/index.html: JSON-LD softwareVersion matches extension/manifest.json (${expectedExtensionVersion})`
            );
          } else {
            fail(
              `docs/index.html: JSON-LD softwareVersion is "${fullAppNodes[0].softwareVersion}" instead of extension/manifest.json version "${expectedExtensionVersion}"`
            );
          }
        }
      }
    } else {
      const invalidAppNodes = appNodes.filter((n) => {
        const keys = Object.keys(n);
        return keys.length !== 1 || keys[0] !== '@id';
      });
      if (invalidAppNodes.length > 0) {
        const extraKeys = [
          ...new Set(invalidAppNodes.flatMap((n) => Object.keys(n).filter((k) => k !== '@id'))),
        ];
        fail(
          `docs/${page}: re-declares ${APP_ENTITY_ID} with non-@id field(s) (${extraKeys.join(', ')}); subpages must reference ${APP_ENTITY_ID} by @id only`
        );
      } else if (pagesRequiringAppRef.has(page) && appNodes.length === 0) {
        fail(`docs/${page}: missing @id reference to ${APP_ENTITY_ID}`);
      } else {
        pass(`docs/${page}: ${APP_ENTITY_ID} JSON-LD entity integrity verified`);
      }
    }

    if (page === 'quiz/index.html') {
      const graphNodes = parsedBlocks.flatMap((parsed) =>
        Array.isArray(parsed['@graph']) ? parsed['@graph'] : []
      );
      const hasQuizNode = graphNodes.some(
        (n) =>
          n && (n['@type'] === 'Quiz' || (Array.isArray(n['@type']) && n['@type'].includes('Quiz')))
      );
      const webPageNode = graphNodes.find((n) => n && n['@type'] === 'WebPage' && n.url && n.name);
      const webPageRefsAppById = Boolean(
        webPageNode &&
        webPageNode.about &&
        typeof webPageNode.about === 'object' &&
        webPageNode.about['@id'] === APP_ENTITY_ID &&
        Object.keys(webPageNode.about).length === 1
      );
      const hasBreadcrumb = graphNodes.some(
        (n) =>
          n &&
          n['@type'] === 'BreadcrumbList' &&
          Array.isArray(n.itemListElement) &&
          n.itemListElement.length >= 2
      );
      const faqNode = graphNodes.find(
        (n) =>
          n &&
          n['@type'] === 'FAQPage' &&
          n['@id'] === 'https://yearly.click/quiz/#faq' &&
          Array.isArray(n.mainEntity) &&
          n.mainEntity.length >= 3 &&
          n.mainEntity.every(
            (q) =>
              q &&
              q['@type'] === 'Question' &&
              typeof q.name === 'string' &&
              q.name.trim().length > 0 &&
              q.acceptedAnswer &&
              typeof q.acceptedAnswer.text === 'string' &&
              q.acceptedAnswer.text.trim().length > 0
          )
      );

      if (!hasQuizNode && webPageNode && webPageRefsAppById && hasBreadcrumb && faqNode) {
        pass(
          'docs/quiz/index.html: valid @graph with WebPage (referencing #app by @id), BreadcrumbList, and FAQPage without @type "Quiz"'
        );
      } else {
        const issues = [];
        if (hasQuizNode) issues.push('disallowed @type "Quiz"');
        if (!webPageNode) issues.push('WebPage');
        if (webPageNode && !webPageRefsAppById) {
          issues.push('WebPage.about @id-only reference to #app');
        }
        if (!hasBreadcrumb) issues.push('BreadcrumbList');
        if (!faqNode) issues.push('FAQPage (#faq with >=3 Question items)');
        fail(`docs/quiz/index.html: JSON-LD @graph missing or invalid (${issues.join(', ')})`);
      }
    }
  }

  // 8. Extension version parity across docs/llms.txt, docs/llms-full.txt, and README.md
  if (expectedExtensionVersion) {
    const checkVersionPatterns = (filePath, label, patterns) => {
      if (!fs.existsSync(filePath)) {
        fail(`${label}: file missing for version parity check`);
        return;
      }
      const content = fs.readFileSync(filePath, 'utf8');
      const mismatches = [];
      for (const { name, regex } of patterns) {
        const match = regex.exec(content);
        if (!match) {
          mismatches.push(`${name} (pattern not found)`);
        } else if (match[1] !== expectedExtensionVersion) {
          mismatches.push(`${name} (found "${match[1]}", expected "${expectedExtensionVersion}")`);
        }
      }
      if (mismatches.length === 0) {
        pass(
          `${label}: all ${patterns.length} version reference(s) match extension/manifest.json (${expectedExtensionVersion})`
        );
      } else {
        fail(`${label}: version drift vs extension/manifest.json — ${mismatches.join('; ')}`);
      }
    };

    checkVersionPatterns(path.join(docsDir, 'llms.txt'), 'docs/llms.txt', [
      {
        name: 'Chrome Extension Version',
        regex: /\*\*Chrome Extension Version\*\*:\s*([0-9]+\.[0-9]+\.[0-9]+)/,
      },
    ]);

    checkVersionPatterns(llmsFullPath, 'docs/llms-full.txt', [
      {
        name: 'intro summary',
        regex: /Google Chrome Extension \(v([0-9]+\.[0-9]+\.[0-9]+)\)/,
      },
      {
        name: 'Current Chrome Extension Version',
        regex: /\*\*Current Chrome Extension Version\*\*:\s*([0-9]+\.[0-9]+\.[0-9]+)/,
      },
      {
        name: 'Installation Source row',
        regex: /Chrome Web Store \(Live,\s*v([0-9]+\.[0-9]+\.[0-9]+)\)/,
      },
    ]);

    checkVersionPatterns(path.join(repoRoot, 'README.md'), 'README.md', [
      {
        name: 'header Current version',
        regex: /Current version:\s*\*\*([0-9]+\.[0-9]+\.[0-9]+)\*\*/,
      },
      {
        name: 'Surfaces Manifest V3 version',
        regex: /Manifest V3\s*[—-]\s*v([0-9]+\.[0-9]+\.[0-9]+)/,
      },
      {
        name: 'Code Layout extension comment',
        regex: /Chrome Extension Manifest V3 \(v([0-9]+\.[0-9]+\.[0-9]+)\)/,
      },
      {
        name: 'Load Unpacked Extension step',
        regex: /appears in your extension list with version `([0-9]+\.[0-9]+\.[0-9]+)`/,
      },
    ]);
  }

  // 9. Visible FTC affiliate disclosure & footer link on all four SEO intent hubs
  for (const page of SEO_INTENT_HUB_PAGES) {
    const html = pageContents.get(page);
    if (!html) continue;
    const visibleText = normalizeHtmlText(html);
    const hasFtcDisclosure =
      /FTC 16 CFR Part 255/i.test(visibleText) &&
      /affiliate/i.test(visibleText) &&
      /(?:commission|referral fee)/i.test(visibleText);
    const footerMatch = /<footer\b[^>]*>([\s\S]*?)<\/footer>/i.exec(html);
    const hasFooterLink =
      footerMatch !== null &&
      /href\s*=\s*["']\.\.\/terms\.html#affiliate-disclosure["']/i.test(footerMatch[1]);

    if (hasFtcDisclosure && hasFooterLink) {
      pass(
        `docs/${page}: includes visible FTC 16 CFR Part 255 affiliate disclosure and footer link`
      );
    } else {
      const missing = [];
      if (!hasFtcDisclosure) missing.push('visible FTC 16 CFR Part 255 affiliate disclosure text');
      if (!hasFooterLink) missing.push('footer link to ../terms.html#affiliate-disclosure');
      fail(`docs/${page}: missing ${missing.join(' and ')}`);
    }
  }

  // 10. Static Google Workspace Marketplace href/target/rel on all [data-gwm-cta] anchors
  const getTagAttr = (tag, attrName) => {
    const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
    const match = re.exec(tag);
    if (!match) return null;
    return decodeHtmlEntities((match[1] ?? match[2] ?? '').trim());
  };

  for (const page of ['index.html', ...SEO_INTENT_HUB_PAGES]) {
    const html = pageContents.get(page);
    if (!html) continue;
    const gwmAnchors = [...html.matchAll(/<a\b[^>]*>/gi)]
      .map((m) => m[0])
      .filter((tag) => /\bdata-gwm-cta\s*=/i.test(tag));

    if (gwmAnchors.length === 0) {
      fail(`docs/${page}: expected at least one [data-gwm-cta] anchor, found 0`);
      continue;
    }

    const invalid = [];
    for (const tag of gwmAnchors) {
      const ctaId = getTagAttr(tag, 'data-gwm-cta') || 'unknown';
      const href = getTagAttr(tag, 'href');
      const target = getTagAttr(tag, 'target');
      const rel = getTagAttr(tag, 'rel');
      if (href !== GWM_MARKETPLACE_URL || target !== '_blank' || rel !== 'noopener noreferrer') {
        invalid.push(
          `${ctaId} (href=${href || 'missing'}, target=${target || 'missing'}, rel=${rel || 'missing'})`
        );
      }
    }

    if (invalid.length === 0) {
      pass(
        `docs/${page}: all ${gwmAnchors.length} [data-gwm-cta] anchor(s) have static Marketplace href, target="_blank", and rel="noopener noreferrer"`
      );
    } else {
      fail(
        `docs/${page}: [data-gwm-cta] anchor(s) missing static Marketplace attributes: ${invalid.join('; ')}`
      );
    }
  }

  // 11. Reject false Workspace Add-on identity scope claims in docs/support.html and docs/llms-full.txt
  const falseWorkspaceIdentityRe =
    /(?:Calendar,\s*identity,\s*and\s+Apps\s+Script|Google\s+Workspace(?:™|\u2122)?\s+Add-on[^.\n]*requests[^.\n]*\bidentity\b)/i;

  const supportHtml = pageContents.get('support.html') || '';
  if (supportHtml) {
    const supportCombined = `${normalizeHtmlText(supportHtml)}\n${extractJsonLdBlocks(supportHtml).join(' ')}`;
    if (falseWorkspaceIdentityRe.test(supportCombined)) {
      fail('docs/support.html: contains false Google Workspace Add-on identity scope claim');
    } else {
      pass('docs/support.html: contains no false Google Workspace Add-on identity scope claim');
    }
  }

  if (fs.existsSync(llmsFullPath)) {
    const llmsFullContent = fs.readFileSync(llmsFullPath, 'utf8');
    if (falseWorkspaceIdentityRe.test(llmsFullContent)) {
      fail('docs/llms-full.txt: contains false Google Workspace Add-on identity scope claim');
    } else {
      pass('docs/llms-full.txt: contains no false Google Workspace Add-on identity scope claim');
    }
  }

  // 12. Reject raw browser/GAS storage API jargon in docs/index.html comparison table
  const indexHtml = pageContents.get('index.html') || '';
  if (indexHtml) {
    const comparisonTableMatch =
      /aria-label\s*=\s*["']Chrome Extension vs\. Google Workspace Add-on comparison["'][^>]*>[\s\S]*?<\/table>/i.exec(
        indexHtml
      );
    if (!comparisonTableMatch) {
      fail(
        'docs/index.html: missing Chrome Extension vs. Google Workspace Add-on comparison table'
      );
    } else {
      const tableText = normalizeHtmlText(comparisonTableMatch[0]);
      const rawStorageApis = [
        { name: 'localStorage', pattern: /\blocalStorage\b/ },
        { name: 'chrome.storage.sync', pattern: /\bchrome\.storage\.sync\b/ },
        {
          name: 'Google Apps Script Properties',
          pattern: /\bGoogle\s+Apps\s+Script\s+Properties\b/i,
        },
      ];
      const apiHits = rawStorageApis
        .filter(({ pattern }) => pattern.test(tableText))
        .map(({ name }) => name);
      if (apiHits.length === 0) {
        pass(
          'docs/index.html: comparison table uses plain consumer storage language without raw storage API names'
        );
      } else {
        fail(
          `docs/index.html: comparison table exposes raw storage API name(s): ${apiHits.join(', ')}`
        );
      }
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
  let repoRoot = DEFAULT_REPO_ROOT;
  const repoRootFlagIdx = args.indexOf('--repo-root');
  if (repoRootFlagIdx !== -1 && args[repoRootFlagIdx + 1]) {
    repoRoot = path.resolve(args[repoRootFlagIdx + 1]);
  }

  console.log(`=== Verifying docs/ Content & FAQ Schema Parity (${docsDir}) ===`);
  const { passes, failures } = checkDocsParity(docsDir, { repoRoot });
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
