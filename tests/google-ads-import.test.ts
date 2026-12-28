import fs from 'fs';
import path from 'path';

type CsvRecord = Record<string, string>;

const REPO_ROOT = path.resolve(__dirname, '..');
const CSV_PATH = path.join(REPO_ROOT, 'marketing-kit', 'google-ads-import.csv');
const PACK_PATH = path.join(REPO_ROOT, 'marketing-kit', 'google-ads-campaign-pack.md');
const LANDING_HTML_PATH = path.join(REPO_ROOT, 'docs', 'index.html');

const CAMPAIGN_NAME = 'Yearly - Search - Desktop US CA';
const EXPECTED_AD_GROUPS = ['Birthday & Anniversary Reminders', 'Gifting From Calendar'];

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

describe('marketing-kit/google-ads-import.csv guardrails and lint checks', () => {
  const rawCsv = fs.readFileSync(CSV_PATH, 'utf8');
  const { headers, rows } = parseCsv(rawCsv);
  const landingHtml = fs.readFileSync(LANDING_HTML_PATH, 'utf8');
  const validHtmlIds = extractHtmlIds(landingHtml);

  it('includes all required Google Ads Editor columns', () => {
    const requiredColumns = [
      'Campaign',
      'Campaign Daily Budget',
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
      'Max CPC',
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
  });

  it('enforces campaign budget, network, geo presence, device, CPC cap, and UTM guardrails', () => {
    const campaignRows = rows.filter(
      (row) => row['Campaign Daily Budget'] !== '' || row['Campaign Type'] !== ''
    );
    expect(campaignRows).toHaveLength(1);

    const campaign = campaignRows[0];
    expect(campaign['Campaign']).toBe(CAMPAIGN_NAME);
    expect(Number(campaign['Campaign Daily Budget'])).toBe(2.15);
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
  });

  it('targets only United States and Canada with Location of presence', () => {
    const locationRows = rows.filter((row) => row['Location'] !== '');
    expect(locationRows).toHaveLength(2);
    expect(locationRows.every((row) => row['Campaign'] === CAMPAIGN_NAME)).toBe(true);
    expect(locationRows.map((row) => row['Location'])).toEqual(['United States', 'Canada']);
  });

  it('defines explicit Ad Group rows with Max CPC caps', () => {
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
      expect(Number(adGroup['Max CPC'])).toBe(0.85);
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
    }
  });

  it('preserves all 54 Exact/Phrase positive keywords and 123 Campaign Negative Phrase keywords', () => {
    const positiveKeywords = rows.filter(
      (row) => row['Keyword'] !== '' && row['Criterion Type'] !== 'Campaign Negative Phrase'
    );
    const negativeKeywords = rows.filter(
      (row) => row['Keyword'] !== '' && row['Criterion Type'] === 'Campaign Negative Phrase'
    );

    expect(positiveKeywords).toHaveLength(54);
    expect(negativeKeywords).toHaveLength(123);

    for (const kw of positiveKeywords) {
      expect(kw['Campaign']).toBe(CAMPAIGN_NAME);
      expect(EXPECTED_AD_GROUPS).toContain(kw['Ad Group']);
      expect(['Exact', 'Phrase']).toContain(kw['Criterion Type']);
    }

    for (const neg of negativeKeywords) {
      expect(neg['Campaign']).toBe(CAMPAIGN_NAME);
      expect(neg['Ad Group']).toBe('');
    }
  });

  it('includes all 18 ad assets (4 sitelinks, 8 callouts, 6 structured snippets) within character limits', () => {
    const sitelinks = rows.filter((row) => row['Link Text'] !== '');
    const callouts = rows.filter((row) => row['Callout text'] !== '');
    const snippets = rows.filter((row) => row['Header'] !== '' || row['Snippet values'] !== '');

    expect(sitelinks).toHaveLength(4);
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

    expect(sitelinks.length + callouts.length + values.length).toBe(18);
  });

  it('uses only valid #anchor IDs from docs/index.html across CSV and campaign pack sitelinks', () => {
    const csvUrls = rows.map((row) => row['Final URL']).filter(Boolean);
    const anchoredCsvUrls = csvUrls.filter((rawUrl) => rawUrl.includes('#'));
    expect(anchoredCsvUrls.length).toBeGreaterThanOrEqual(3);

    for (const rawUrl of anchoredCsvUrls) {
      const parsed = new URL(rawUrl);
      const anchorId = parsed.hash.replace(/^#/, '');
      expect(validHtmlIds.has(anchorId)).toBe(true);
    }

    const sitelinkUrls = rows
      .filter((row) => row['Link Text'] !== '')
      .map((row) => row['Final URL']);
    expect(sitelinkUrls).toEqual([
      'https://yearly.click',
      'https://yearly.click/#bouquets',
      'https://yearly.click/#how-it-works',
      'https://yearly.click/#integrations',
    ]);

    const packContent = fs.readFileSync(PACK_PATH, 'utf8');
    const packAnchorMatches = Array.from(
      packContent.matchAll(/https:\/\/yearly\.click\/#([a-zA-Z0-9_-]+)/g)
    ).map((match) => match[1]);

    expect(packAnchorMatches.length).toBeGreaterThanOrEqual(3);
    for (const anchorId of packAnchorMatches) {
      expect(validHtmlIds.has(anchorId)).toBe(true);
    }
    expect(packAnchorMatches).not.toContain('reminders');
    expect(packAnchorMatches).not.toContain('workspace');
  });
});
