import fs from 'fs';
import path from 'path';

type CsvRecord = Record<string, string>;

const REPO_ROOT = path.resolve(__dirname, '..');
const CSV_PATH = path.join(REPO_ROOT, 'marketing-kit', 'google-ads-import.csv');
const PACK_PATH = path.join(REPO_ROOT, 'marketing-kit', 'google-ads-campaign-pack.md');
const DOCS_DIR = path.join(REPO_ROOT, 'docs');
const ANALYTICS_PATH = path.join(DOCS_DIR, 'assets', 'analytics.js');
const SITEMAP_PATH = path.join(DOCS_DIR, 'sitemap.xml');

const SITE_ORIGIN = 'https://yearly.click';
const CAMPAIGN_NAME = 'Yearly - Search - Desktop US CA';
const EXPECTED_AD_GROUPS = ['Birthday & Anniversary Reminders', 'Gifting From Calendar'];
const EXPECTED_SITELINK_URLS = [
  'https://yearly.click/google-calendar-birthday-reminders/',
  'https://yearly.click/send-flowers-from-google-calendar/',
  'https://yearly.click/how-to-never-forget-birthdays/',
  'https://yearly.click/yearly-vs-calendar-reminders-and-florists/',
  'https://yearly.click/quiz/',
];

/**
 * RFC 4180 compliant CSV parser supporting quoted fields with commas,
 * escaped quotes (""), embedded newlines, and LF/CRLF line endings.
 */
function parseCsv(content: string): { headers: string[]; rows: CsvRecord[] } {
  const matrix: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < content.length; i += 1) {
    const char = content[i];
    const next = content[i + 1];

    if (inQuotes) {
      if (char === '"') {
        if (next === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (char === '\r' && next === '\n') {
      currentRow.push(currentField);
      matrix.push(currentRow);
      currentRow = [];
      currentField = '';
      i += 1;
    } else if (char === '\n') {
      currentRow.push(currentField);
      matrix.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += char;
    }
  }

  if (inQuotes) {
    throw new Error('Unterminated quoted field in CSV');
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    matrix.push(currentRow);
  }

  const nonEmptyRows = matrix.filter((row) => !(row.length === 1 && row[0] === ''));
  if (nonEmptyRows.length === 0) {
    throw new Error('CSV file is empty');
  }

  const headers = nonEmptyRows[0];
  const rows: CsvRecord[] = nonEmptyRows.slice(1).map((values, idx) => {
    if (values.length !== headers.length) {
      throw new Error(
        `CSV row ${idx + 2} has ${values.length} columns; expected ${headers.length}`
      );
    }
    const record: CsvRecord = {};
    headers.forEach((header, colIdx) => {
      record[header] = values[colIdx];
    });
    return record;
  });

  return { headers, rows };
}

function extractHtmlIds(html: string): Set<string> {
  const ids = new Set<string>();
  const regex = /\bid="([^"]+)"/g;
  let match: RegExpExecArray | null = regex.exec(html);
  while (match !== null) {
    ids.add(match[1]);
    match = regex.exec(html);
  }
  return ids;
}

function extractSitemapUrls(sitemapXml: string): Set<string> {
  const urls = new Set<string>();
  const regex = /<loc>([^<]+)<\/loc>/g;
  let match: RegExpExecArray | null = regex.exec(sitemapXml);
  while (match !== null) {
    urls.add(match[1].trim());
    match = regex.exec(sitemapXml);
  }
  return urls;
}

function resolveLocalDocsHtmlPath(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  expect(parsed.origin).toBe(SITE_ORIGIN);

  const relativePath = parsed.pathname.replace(/^\/+/, '');
  if (relativePath === '') {
    return path.join(DOCS_DIR, 'index.html');
  }
  if (relativePath.endsWith('/')) {
    return path.join(DOCS_DIR, relativePath, 'index.html');
  }
  if (relativePath.endsWith('.html')) {
    return path.join(DOCS_DIR, relativePath);
  }

  const directoryIndex = path.join(DOCS_DIR, relativePath, 'index.html');
  if (fs.existsSync(directoryIndex)) {
    return directoryIndex;
  }
  return path.join(DOCS_DIR, `${relativePath}.html`);
}

function assertPublishedDocsUrl(rawUrl: string, sitemapUrls: Set<string>): string {
  const parsed = new URL(rawUrl);
  expect(parsed.origin).toBe(SITE_ORIGIN);

  const localHtmlPath = resolveLocalDocsHtmlPath(rawUrl);
  expect(fs.existsSync(localHtmlPath)).toBe(true);
  expect(fs.statSync(localHtmlPath).isFile()).toBe(true);

  const canonicalUrl = `${parsed.origin}${parsed.pathname}`;
  expect(sitemapUrls.has(canonicalUrl)).toBe(true);

  return localHtmlPath;
}

function extractCampaignPackAdGroupHubs(packContent: string): Record<string, string> {
  const hubs: Record<string, string> = {};
  const sectionRegex =
    /##\s+\d+\.\s+Ad Group\s+\d+:\s+"([^"]+)"[\s\S]*?\*\s+\*\*Landing Page:\*\*\s+`(https:\/\/yearly\.click\/[^`\s]+)`/g;
  let match: RegExpExecArray | null = sectionRegex.exec(packContent);
  while (match !== null) {
    hubs[match[1]] = match[2];
    match = sectionRegex.exec(packContent);
  }
  return hubs;
}

function extractCampaignPackSitelinkUrls(packContent: string): string[] {
  const sectionMatch = packContent.match(/### Sitelink Assets[\s\S]*?(?=\n### Callout Assets)/);
  if (!sectionMatch) {
    return [];
  }
  return Array.from(
    sectionMatch[0].matchAll(/\*\s+\*\*Final URL:\*\*\s+`(https:\/\/yearly\.click[^`\s]*)`/g)
  ).map((match) => match[1]);
}

function extractGoogleAdsConversionSendTo(analyticsSource: string): string {
  const match = analyticsSource.match(
    /\b(?:var|const|let)\s+GOOGLE_ADS_CONVERSION_SEND_TO\s*=\s*['"]([^'"]+)['"]/
  );
  if (!match) {
    throw new Error('Could not find GOOGLE_ADS_CONVERSION_SEND_TO in docs/assets/analytics.js');
  }
  return match[1];
}

function extractMarkdownSection(packContent: string, sectionNumber: number): string {
  const pattern = new RegExp(
    `##\\s+${sectionNumber}\\.\\s+[\\s\\S]*?(?=\\r?\\n##\\s+${sectionNumber + 1}\\.|$)`
  );
  const match = packContent.match(pattern);
  if (!match) {
    throw new Error(`Could not find Section ${sectionNumber} in campaign pack`);
  }
  return match[0];
}

describe('marketing-kit/google-ads-import.csv guardrails and lint checks', () => {
  const rawCsv = fs.readFileSync(CSV_PATH, 'utf8');
  const { headers, rows } = parseCsv(rawCsv);
  const packContent = fs.readFileSync(PACK_PATH, 'utf8');
  const analyticsSource = fs.readFileSync(ANALYTICS_PATH, 'utf8');
  const sitemapUrls = extractSitemapUrls(fs.readFileSync(SITEMAP_PATH, 'utf8'));
  const packAdGroupHubs = extractCampaignPackAdGroupHubs(packContent);

  it('includes all required Google Ads Editor columns and omits legacy or no-op columns', () => {
    const requiredColumns = [
      'Campaign',
      'Campaign Status',
      'Budget',
      'Campaign Type',
      'Networks',
      'Languages',
      'Bid Strategy Type',
      'Location',
      'Location targeting method',
      'Mobile bid adjustment',
      'Tablet bid adjustment',
      'Desktop bid adjustment',
      'Maximum CPC bid limit',
      'Final URL suffix',
      'Ad Group',
      'Keyword',
      'Criterion Type',
      'Ad type',
      ...Array.from({ length: 15 }, (_, i) => `Headline ${i + 1}`),
      ...Array.from({ length: 4 }, (_, i) => `Description ${i + 1}`),
      'Path 1',
      'Path 2',
      'Final URL',
      'Link Text',
      'Description Line 1',
      'Description Line 2',
      'Callout text',
      'Header',
      'Snippet values',
    ];

    for (const column of requiredColumns) {
      expect(headers).toContain(column);
    }

    expect(headers).not.toContain('Campaign Daily Budget');
    expect(headers).not.toContain('Max CPC');
  });

  it('enforces campaign budget, paused status, network, geo presence, device, CPC cap, and UTM guardrails', () => {
    const campaignRows = rows.filter((row) => row['Budget'] !== '' || row['Campaign Type'] !== '');
    expect(campaignRows).toHaveLength(1);

    const campaign = campaignRows[0];
    expect(campaign['Campaign']).toBe(CAMPAIGN_NAME);
    expect(campaign['Campaign Status']).toBe('Paused');
    expect(Number(campaign['Budget'])).toBe(2.15);
    expect(campaign['Campaign Type']).toBe('Search');
    expect(campaign['Networks']).toBe('Google search');
    expect(campaign['Languages']).toBe('en');
    expect(campaign['Bid Strategy Type']).toBe('Maximize Clicks');
    expect(campaign['Location targeting method']).toBe('Location of presence');
    expect(campaign['Mobile bid adjustment']).toBe('-100%');
    expect(campaign['Tablet bid adjustment']).toBe('-100%');
    expect(campaign['Desktop bid adjustment']).toBe('0%');
    expect(Number(campaign['Maximum CPC bid limit'])).toBe(0.85);

    const utmParams = new URLSearchParams(campaign['Final URL suffix']);
    expect(utmParams.get('utm_source')).toBe('google');
    expect(utmParams.get('utm_medium')).toBe('cpc');
    expect(utmParams.get('utm_campaign')).toBe('yearly_search_desktop_us_ca');
    expect(utmParams.get('utm_content')).toBe('{adgroupid}');
    expect(utmParams.get('utm_term')).toBe('{keyword}');

    expect(packContent).toContain('**$0.85**');
    expect(packContent).toContain('**Paused on import**');

    const expectedFinalUrlSuffix = campaign['Final URL suffix'];
    const expectedConversionSendTo = extractGoogleAdsConversionSendTo(analyticsSource);
    expect(expectedConversionSendTo).toMatch(/^AW-\d+\/[A-Za-z0-9_-]+$/);

    const section1 = extractMarkdownSection(packContent, 1);
    expect(section1).toContain(expectedFinalUrlSuffix);
    expect(section1).toContain(expectedConversionSendTo);

    const section6 = extractMarkdownSection(packContent, 6);
    expect(section6).toContain(expectedFinalUrlSuffix);
    expect(section6).toContain(expectedConversionSendTo);
    expect(section6).toContain('Steps 9–13');
  });

  it('targets only United States and Canada with Location of presence', () => {
    const locationRows = rows.filter((row) => row['Location'] !== '');
    expect(locationRows).toHaveLength(2);
    expect(locationRows.every((row) => row['Campaign'] === CAMPAIGN_NAME)).toBe(true);
    expect(locationRows.map((row) => row['Location'])).toEqual(['United States', 'Canada']);
  });

  it('defines explicit Ad Group rows without redundant Max CPC overrides', () => {
    const adGroupRows = rows.filter(
      (row) =>
        row['Ad Group'] !== '' &&
        row['Keyword'] === '' &&
        row['Ad type'] === '' &&
        row['Headline 1'] === ''
    );

    expect(adGroupRows).toHaveLength(2);
    expect(adGroupRows.map((row) => row['Ad Group'])).toEqual(EXPECTED_AD_GROUPS);
    for (const adGroup of adGroupRows) {
      expect(adGroup['Campaign']).toBe(CAMPAIGN_NAME);
      expect(adGroup['Max CPC']).toBeUndefined();
    }
  });

  it('defines two valid Responsive Search Ads within Google Ads character limits', () => {
    const rsaRows = rows.filter((row) => row['Headline 1'] !== '');
    expect(rsaRows).toHaveLength(2);
    expect(rsaRows.map((row) => row['Ad Group'])).toEqual(EXPECTED_AD_GROUPS);

    for (const rsa of rsaRows) {
      expect(rsa['Campaign']).toBe(CAMPAIGN_NAME);
      expect(rsa['Ad type']).toBe('Responsive search ad');

      const headlines = Array.from({ length: 15 }, (_, i) => rsa[`Headline ${i + 1}`]);
      expect(headlines.every((h) => h.length > 0 && h.length <= 30)).toBe(true);
      expect(new Set(headlines).size).toBe(15);

      const descriptions = Array.from({ length: 4 }, (_, i) => rsa[`Description ${i + 1}`]);
      expect(descriptions.every((d) => d.length > 0 && d.length <= 90)).toBe(true);
      expect(new Set(descriptions).size).toBe(4);

      expect(rsa['Path 1'].length).toBeGreaterThan(0);
      expect(rsa['Path 1'].length).toBeLessThanOrEqual(15);
      expect(rsa['Path 2'].length).toBeGreaterThan(0);
      expect(rsa['Path 2'].length).toBeLessThanOrEqual(15);
      expect(rsa['Final URL']).toMatch(/^https:\/\/yearly\.click(\/.*)?$/);
      expect(packAdGroupHubs[rsa['Ad Group']]).toBeDefined();
      expect(rsa['Final URL']).toBe(packAdGroupHubs[rsa['Ad Group']]);
      assertPublishedDocsUrl(rsa['Final URL'], sitemapUrls);
    }
  });

  it('enforces deduplicated positive keywords (32) and 166 conflict-free Campaign Negative Phrase keywords', () => {
    const positiveKeywords = rows.filter(
      (row) => row['Keyword'] !== '' && row['Criterion Type'] !== 'Campaign Negative Phrase'
    );
    const negativeKeywords = rows.filter(
      (row) => row['Keyword'] !== '' && row['Criterion Type'] === 'Campaign Negative Phrase'
    );

    expect(positiveKeywords).toHaveLength(32);
    expect(negativeKeywords).toHaveLength(166);

    const seenByAdGroup = new Map<string, Set<string>>();
    const prunedLeakQueries = new Set([
      'i always forget birthdays',
      'how to remember birthdays',
      'how to never forget birthdays',
      'forgot anniversary help',
      'i forgot my anniversary',
      'how to remember anniversaries',
      'best way to remember birthdays',
    ]);

    for (const kw of positiveKeywords) {
      expect(kw['Campaign']).toBe(CAMPAIGN_NAME);
      expect(EXPECTED_AD_GROUPS).toContain(kw['Ad Group']);
      expect(['Exact', 'Phrase']).toContain(kw['Criterion Type']);

      const normalized = kw['Keyword'].trim().toLowerCase();
      expect(prunedLeakQueries.has(normalized)).toBe(false);

      const adGroupSet = seenByAdGroup.get(kw['Ad Group']) ?? new Set<string>();
      expect(adGroupSet.has(normalized)).toBe(false);
      adGroupSet.add(normalized);
      seenByAdGroup.set(kw['Ad Group'], adGroupSet);
    }

    const negativeTerms = negativeKeywords.map((neg) => neg['Keyword'].trim().toLowerCase());
    expect(new Set(negativeTerms).size).toBe(166);

    for (const neg of negativeKeywords) {
      expect(neg['Campaign']).toBe(CAMPAIGN_NAME);
      expect(neg['Ad Group']).toBe('');
    }

    // Verify all 43 added leak-category negatives are present
    const requiredNewNegatives = [
      // Non-Google calendars (8)
      'apple calendar',
      'icloud',
      'mac calendar',
      'outlook',
      'microsoft calendar',
      'notion',
      'samsung calendar',
      'teams',
      // Unsupported browsers and mobile terms (3)
      'safari',
      'firefox',
      'mobile',
      // Non-US and non-Canada regions (8)
      'uk',
      'london',
      'australia',
      'india',
      'europe',
      'germany',
      'france',
      'israel',
      // Competing florists and retailers (10)
      '1800flowers',
      'ftd',
      'teleflora',
      'proflowers',
      'bouqs',
      'costco',
      'trader joes',
      'walmart',
      'etsy',
      'amazon',
      // Informational, template, and code terms (14)
      'python',
      'github',
      'api',
      'script',
      'apps script',
      'spreadsheet',
      'google sheets',
      'csv',
      'ics',
      'ical',
      'tutorial',
      'youtube',
      'reddit',
      'how to add birthday in google calendar',
    ];
    const negativeSet = new Set(negativeTerms);
    for (const term of requiredNewNegatives) {
      expect(negativeSet.has(term)).toBe(true);
    }

    // Desktop Chromium browsers are supported via the Chrome Web Store and must not be excluded
    for (const chromiumBrowser of ['edge', 'opera', 'brave']) {
      expect(negativeSet.has(chromiumBrowser)).toBe(false);
    }

    // Ensure zero phrase-match conflicts between campaign negatives and active positive keywords
    for (const pos of positiveKeywords) {
      const posNormalized = ` ${pos['Keyword'].trim().toLowerCase()} `;
      for (const negTerm of negativeTerms) {
        expect(posNormalized.includes(` ${negTerm} `)).toBe(false);
      }
    }

    // Ensure the campaign pack copy-paste negative block matches all 166 CSV negatives
    const packNegativesMatch = packContent.match(
      /### Copy-Paste Negative Keywords Block[\s\S]*?```text\r?\n([\s\S]*?)\r?\n```/
    );
    expect(packNegativesMatch).not.toBeNull();
    const packNegatives = (packNegativesMatch?.[1] ?? '')
      .split(/\r?\n/)
      .map((line) => line.trim().toLowerCase())
      .filter(Boolean);
    expect(packNegatives).toEqual(negativeTerms);
    expect(packContent).toContain('166-term negative keywords list');
  });

  it('contains zero unverified or stale claims (5-star ratings, 10-second/zero-form checkout, omitted 3-day alert, Desktop & Laptop Only, Weekly 30-Day sync, or WhatsApp denial)', () => {
    const prohibitedPatterns: RegExp[] = [
      /\b5[\s-]*stars?\b/i,
      /\b10[\s-]*seconds?\b/i,
      /\bin\s+seconds\b/i,
      /no tedious forms/i,
      /zero checkout stress/i,
      /online florist forms/i,
      /lengthy shipping forms/i,
      /14,\s*7\s*&\s*1-day/i,
      /desktop\s*&\s*laptop\s*only/i,
      /weekly\s+30-day/i,
      /does\s+not\s+do\s+whatsapp/i,
    ];

    for (const pattern of prohibitedPatterns) {
      expect(rawCsv).not.toMatch(pattern);
      expect(packContent).not.toMatch(pattern);
    }
  });

  it('includes all 19 ad assets (5 sitelinks, 8 callouts, 6 structured snippets) within character limits', () => {
    const sitelinks = rows.filter((row) => row['Link Text'] !== '');
    const callouts = rows.filter((row) => row['Callout text'] !== '');
    const snippets = rows.filter((row) => row['Header'] !== '' || row['Snippet values'] !== '');

    expect(sitelinks).toHaveLength(5);
    for (const sitelink of sitelinks) {
      expect(sitelink['Campaign']).toBe(CAMPAIGN_NAME);
      expect(sitelink['Link Text'].length).toBeLessThanOrEqual(25);
      expect(sitelink['Description Line 1'].length).toBeGreaterThan(0);
      expect(sitelink['Description Line 1'].length).toBeLessThanOrEqual(35);
      expect(sitelink['Description Line 2'].length).toBeGreaterThan(0);
      expect(sitelink['Description Line 2'].length).toBeLessThanOrEqual(35);
      expect(sitelink['Final URL']).toMatch(/^https:\/\/yearly\.click(\/.*)?$/);
    }

    expect(callouts).toHaveLength(8);
    for (const callout of callouts) {
      expect(callout['Campaign']).toBe(CAMPAIGN_NAME);
      expect(callout['Callout text'].length).toBeGreaterThan(0);
      expect(callout['Callout text'].length).toBeLessThanOrEqual(25);
    }
    expect(callouts.map((callout) => callout['Callout text'])).toContain('Daily 24h Calendar Sync');
    expect(packContent).toContain('`Daily 24h Calendar Sync` (23 / 25 chars)');

    expect(snippets).toHaveLength(1);
    const snippet = snippets[0];
    expect(snippet['Campaign']).toBe(CAMPAIGN_NAME);
    expect(snippet['Header']).toBe('Services');
    const values = snippet['Snippet values']
      .split(/\r?\n/)
      .map((value) => value.trim())
      .filter(Boolean);
    expect(values).toHaveLength(6);
    for (const value of values) {
      expect(value.length).toBeLessThanOrEqual(25);
    }

    expect(sitelinks.length + callouts.length + values.length).toBe(19);
  });

  it('routes all CSV Final URLs and campaign pack sitelinks to published intent hubs and validates any #anchor IDs', () => {
    const csvUrls = rows.map((row) => row['Final URL']).filter(Boolean);
    expect(csvUrls.length).toBeGreaterThanOrEqual(7);

    const htmlIdsCache = new Map<string, Set<string>>();
    const validateAnchorIfPresent = (rawUrl: string, localHtmlPath: string): void => {
      const parsed = new URL(rawUrl);
      if (!parsed.hash) {
        return;
      }
      const anchorId = parsed.hash.replace(/^#/, '');
      let ids = htmlIdsCache.get(localHtmlPath);
      if (!ids) {
        ids = extractHtmlIds(fs.readFileSync(localHtmlPath, 'utf8'));
        htmlIdsCache.set(localHtmlPath, ids);
      }
      expect(ids.has(anchorId)).toBe(true);
    };

    for (const rawUrl of csvUrls) {
      const localHtmlPath = assertPublishedDocsUrl(rawUrl, sitemapUrls);
      validateAnchorIfPresent(rawUrl, localHtmlPath);
    }

    const sitelinkUrls = rows
      .filter((row) => row['Link Text'] !== '')
      .map((row) => row['Final URL']);
    expect(sitelinkUrls).toEqual(EXPECTED_SITELINK_URLS);

    const packSitelinkUrls = extractCampaignPackSitelinkUrls(packContent);
    expect(packSitelinkUrls).toEqual(EXPECTED_SITELINK_URLS);
    expect(packContent).toContain('### Sitelink Assets (5 Complete Sitelinks)');
    expect(packContent).toContain('* 5 Sitelinks (from Section 5)');

    const packAnchorUrls = Array.from(
      packContent.matchAll(/https:\/\/yearly\.click(?:\/[^\s`)]*)?#[a-zA-Z0-9_-]+/g)
    ).map((match) => match[0]);
    expect(packAnchorUrls).toEqual([]);
    for (const rawUrl of packAnchorUrls) {
      const localHtmlPath = assertPublishedDocsUrl(rawUrl, sitemapUrls);
      validateAnchorIfPresent(rawUrl, localHtmlPath);
    }
  });
});
