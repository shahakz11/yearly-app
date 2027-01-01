#!/usr/bin/env node
/**
 * Google Search Console (GSC) sitemap submission and weekly URL index monitoring.
 * Zero external dependencies — runs cleanly in Node.js >= 20.
 *
 * Subcommands:
 *   submit   Submit https://yearly.click/sitemap.xml via the GSC Sitemaps API.
 *   inspect  Inspect all canonical URLs from scripts/sync-sitemap.mjs via the
 *            GSC URL Inspection API and flag URLs unindexed past the grace window.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SITEMAP_URL_FILE_MAP,
  getGitCreatedDate,
  isValidIsoDate,
  parseSitemapEntries,
} from './sync-sitemap.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_SITEMAP_PATH = path.join(DEFAULT_REPO_ROOT, 'docs', 'sitemap.xml');

export const DEFAULT_SITE_URL = 'sc-domain:yearly.click';
export const DEFAULT_SITEMAP_URL = 'https://yearly.click/sitemap.xml';
export const DEFAULT_GRACE_DAYS = 14;
export const GSC_SUBMIT_SCOPE = 'https://www.googleapis.com/auth/webmasters';
export const GSC_INSPECT_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
export const GOOGLE_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const GSC_URL_INSPECTION_ENDPOINT =
  'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect';

const MS_PER_DAY = 86_400_000;
const PEM_BLOCK_RE = /-----BEGIN [^-]+-----[\s\S]*?-----END [^-]+-----/g;
const BEARER_TOKEN_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function redactSensitiveText(text, secrets = []) {
  let sanitized = String(text ?? '');
  sanitized = sanitized.replace(PEM_BLOCK_RE, '[REDACTED_PRIVATE_KEY]');
  sanitized = sanitized.replace(BEARER_TOKEN_RE, 'Bearer [REDACTED]');
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 6) {
      sanitized = sanitized.split(secret).join('[REDACTED]');
    }
  }
  return sanitized;
}

export function parseGraceDays(value, fallback = DEFAULT_GRACE_DAYS) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return fallback;
  }
  const parsed = Number(String(value).trim());
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`Invalid grace window '${value}'. Expected a non-negative integer.`);
  }
  return parsed;
}

export function loadCanonicalUrls(options = {}) {
  const repoRoot = options.repoRoot ? path.resolve(options.repoRoot) : DEFAULT_REPO_ROOT;
  const docsDir = options.docsDir ? path.resolve(options.docsDir) : path.join(repoRoot, 'docs');
  const sitemapPath = options.sitemapPath
    ? path.resolve(options.sitemapPath)
    : DEFAULT_SITEMAP_PATH;
  const sitemapXml =
    typeof options.sitemapXml === 'string'
      ? options.sitemapXml
      : fs.existsSync(sitemapPath)
        ? fs.readFileSync(sitemapPath, 'utf8')
        : '';

  const parsedEntries = parseSitemapEntries(sitemapXml);
  const lastmodByUrl = new Map(parsedEntries.map((entry) => [entry.loc, entry.lastmod]));
  const entriesSource = Array.isArray(options.urlFileMap)
    ? options.urlFileMap
    : SITEMAP_URL_FILE_MAP;

  return entriesSource.map(({ url, file, publishedAt }) => {
    const rawLastmod = lastmodByUrl.get(url) || '';
    const lastmod = isValidIsoDate(rawLastmod) ? rawLastmod : null;
    let resolvedPublishedAt = isValidIsoDate(publishedAt) ? publishedAt : null;
    if (!resolvedPublishedAt && file) {
      const absFile = path.join(docsDir, file);
      const relFromRepo = path.relative(repoRoot, absFile).split(path.sep).join('/');
      resolvedPublishedAt = getGitCreatedDate(repoRoot, relFromRepo);
    }
    return { url, file, publishedAt: resolvedPublishedAt, lastmod };
  });
}

export function isCoverageIndexed(coverageState, verdict) {
  const normalized = String(coverageState || '')
    .trim()
    .toLowerCase();
  if (normalized) {
    if (normalized.includes('not indexed')) {
      return false;
    }
    if (normalized.includes('indexed')) {
      return true;
    }
    return false;
  }
  return (
    String(verdict || '')
      .trim()
      .toUpperCase() === 'PASS'
  );
}

export function evaluateGraceWindow({
  coverageState,
  verdict,
  publishedAt,
  lastmod,
  graceDays = DEFAULT_GRACE_DAYS,
  now = new Date(),
}) {
  const indexed = isCoverageIndexed(coverageState, verdict);
  const nowDate = now instanceof Date ? now : new Date(now);
  const usesPublishedAnchor = publishedAt !== undefined;
  const anchorDate = usesPublishedAnchor ? publishedAt : lastmod;
  let ageDays = null;

  if (anchorDate && isValidIsoDate(anchorDate)) {
    const [year, month, day] = anchorDate.split('-').map(Number);
    const anchorMs = Date.UTC(year, month - 1, day);
    ageDays = Math.floor((nowDate.getTime() - anchorMs) / MS_PER_DAY);
  }

  if (indexed) {
    return {
      indexed: true,
      ageDays,
      withinGraceWindow: false,
      flagged: false,
      status: 'indexed',
    };
  }

  if (ageDays === null) {
    return {
      indexed: false,
      ageDays: null,
      withinGraceWindow: false,
      flagged: true,
      status: usesPublishedAnchor ? 'unindexed_missing_published_at' : 'unindexed_missing_lastmod',
    };
  }

  if (ageDays > graceDays) {
    return {
      indexed: false,
      ageDays,
      withinGraceWindow: false,
      flagged: true,
      status: 'unindexed_past_grace',
    };
  }

  return {
    indexed: false,
    ageDays,
    withinGraceWindow: true,
    flagged: false,
    status: 'unindexed_within_grace',
  };
}

export function resolveGscCredentials(env = process.env) {
  const rawServiceAccount = String(env.GSC_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawServiceAccount) {
    let parsed;
    try {
      parsed = JSON.parse(rawServiceAccount);
    } catch {
      return {
        configured: false,
        authType: null,
        error: 'GSC_SERVICE_ACCOUNT_JSON is not valid JSON.',
        missingSecrets: [],
      };
    }

    const clientEmail = String(parsed?.client_email || '').trim();
    const privateKey = String(parsed?.private_key || '')
      .replace(/\\n/g, '\n')
      .trim();
    const tokenUri = String(parsed?.token_uri || GOOGLE_OAUTH_TOKEN_URL).trim();

    if (!clientEmail || !privateKey) {
      return {
        configured: false,
        authType: null,
        error: 'GSC_SERVICE_ACCOUNT_JSON must contain client_email and private_key fields.',
        missingSecrets: [],
      };
    }

    return {
      configured: true,
      authType: 'service_account',
      clientEmail,
      privateKey,
      tokenUri,
      missingSecrets: [],
      error: null,
    };
  }

  const clientId = String(env.GSC_CLIENT_ID || '').trim();
  const clientSecret = String(env.GSC_CLIENT_SECRET || '').trim();
  const refreshToken = String(env.GSC_REFRESH_TOKEN || '').trim();

  if (clientId || clientSecret || refreshToken) {
    const missingSecrets = [];
    if (!clientId) missingSecrets.push('GSC_CLIENT_ID');
    if (!clientSecret) missingSecrets.push('GSC_CLIENT_SECRET');
    if (!refreshToken) missingSecrets.push('GSC_REFRESH_TOKEN');

    if (missingSecrets.length > 0) {
      return {
        configured: false,
        authType: null,
        missingSecrets,
        error: null,
      };
    }

    return {
      configured: true,
      authType: 'oauth_refresh_token',
      clientId,
      clientSecret,
      refreshToken,
      tokenUri: GOOGLE_OAUTH_TOKEN_URL,
      missingSecrets: [],
      error: null,
    };
  }

  return {
    configured: false,
    authType: null,
    missingSecrets: ['GSC_SERVICE_ACCOUNT_JSON'],
    error: null,
  };
}

export function createServiceAccountJwtAssertion({
  clientEmail,
  privateKey,
  scope,
  tokenUri = GOOGLE_OAUTH_TOKEN_URL,
  nowSec = Math.floor(Date.now() / 1000),
}) {
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: clientEmail,
      scope,
      aud: tokenUri,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const signingInput = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(privateKey));
  return `${signingInput}.${signature}`;
}

export async function getGscAccessToken({
  credentials,
  scope,
  fetchImpl = globalThis.fetch,
  nowSec = Math.floor(Date.now() / 1000),
}) {
  if (!credentials?.configured) {
    throw new Error('Google Search Console credentials are not configured.');
  }

  const secretValues = [
    credentials.privateKey,
    credentials.clientSecret,
    credentials.refreshToken,
  ].filter(Boolean);

  let body;
  const tokenUri = credentials.tokenUri || GOOGLE_OAUTH_TOKEN_URL;

  if (credentials.authType === 'service_account') {
    const assertion = createServiceAccountJwtAssertion({
      clientEmail: credentials.clientEmail,
      privateKey: credentials.privateKey,
      scope,
      tokenUri,
      nowSec,
    });
    body = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    });
  } else {
    body = new URLSearchParams({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      refresh_token: credentials.refreshToken,
      grant_type: 'refresh_token',
    });
  }

  const response = await fetchImpl(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  const rawText = await response.text();
  let parsed = {};
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = {};
    }
  }

  if (!response.ok || !parsed.access_token) {
    const detail = parsed.error_description || parsed.error || rawText || 'unknown error';
    throw new Error(
      redactSensitiveText(
        `Failed to obtain Google Search Console access token (HTTP ${response.status}): ${detail}`,
        secretValues
      )
    );
  }

  return String(parsed.access_token);
}

async function parseErrorResponse(response, secretValues = []) {
  const rawText = await response.text().catch(() => '');
  let detail = rawText.trim();
  if (rawText) {
    try {
      const parsed = JSON.parse(rawText);
      detail = parsed?.error?.message || parsed?.error_description || parsed?.error || detail;
    } catch {
      // Keep trimmed plain-text response
    }
  }
  return redactSensitiveText(detail || response.statusText || 'Unknown API error', secretValues);
}

export async function submitSitemap({
  accessToken,
  siteUrl = DEFAULT_SITE_URL,
  sitemapUrl = DEFAULT_SITEMAP_URL,
  fetchImpl = globalThis.fetch,
}) {
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(
    siteUrl
  )}/sitemaps/${encodeURIComponent(sitemapUrl)}`;

  const response = await fetchImpl(endpoint, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (response.status === 200 || response.status === 204) {
    return {
      ok: true,
      status: response.status,
      siteUrl,
      sitemapUrl,
      submittedAt: new Date().toISOString(),
    };
  }

  const errorDetail = await parseErrorResponse(response, [accessToken]);
  throw new Error(
    `Google Search Console sitemap submission failed (HTTP ${response.status}): ${errorDetail}`
  );
}

export async function inspectUrl({
  accessToken,
  inspectionUrl,
  siteUrl = DEFAULT_SITE_URL,
  fetchImpl = globalThis.fetch,
}) {
  const response = await fetchImpl(GSC_URL_INSPECTION_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      inspectionUrl,
      siteUrl,
    }),
  });

  if (!response.ok) {
    const errorDetail = await parseErrorResponse(response, [accessToken]);
    throw new Error(
      `URL inspection failed for ${inspectionUrl} (HTTP ${response.status}): ${errorDetail}`
    );
  }

  const data = await response.json();
  const indexStatus = data?.inspectionResult?.indexStatusResult || {};

  return {
    inspectionUrl,
    siteUrl,
    verdict: indexStatus.verdict || 'UNKNOWN',
    coverageState: indexStatus.coverageState || 'Unknown',
    indexingState: indexStatus.indexingState || null,
    lastCrawlTime: indexStatus.lastCrawlTime || null,
    googleCanonical: indexStatus.googleCanonical || null,
    robotsTxtState: indexStatus.robotsTxtState || null,
  };
}

export async function inspectCanonicalUrls({
  accessToken,
  siteUrl = DEFAULT_SITE_URL,
  canonicalUrls,
  graceDays = DEFAULT_GRACE_DAYS,
  now = new Date(),
  fetchImpl = globalThis.fetch,
}) {
  const urls = canonicalUrls || loadCanonicalUrls();
  const results = [];

  for (const entry of urls) {
    try {
      const inspected = await inspectUrl({
        accessToken,
        inspectionUrl: entry.url,
        siteUrl,
        fetchImpl,
      });
      const evaluation = evaluateGraceWindow({
        coverageState: inspected.coverageState,
        verdict: inspected.verdict,
        publishedAt: entry.publishedAt ?? null,
        lastmod: entry.lastmod,
        graceDays,
        now,
      });
      results.push({
        url: entry.url,
        file: entry.file,
        publishedAt: entry.publishedAt ?? null,
        lastmod: entry.lastmod,
        verdict: inspected.verdict,
        coverageState: inspected.coverageState,
        lastCrawlTime: inspected.lastCrawlTime,
        ...evaluation,
        error: null,
      });
    } catch (err) {
      results.push({
        url: entry.url,
        file: entry.file,
        publishedAt: entry.publishedAt ?? null,
        lastmod: entry.lastmod,
        verdict: 'ERROR',
        coverageState: 'API Error',
        lastCrawlTime: null,
        indexed: false,
        ageDays: null,
        withinGraceWindow: false,
        flagged: true,
        status: 'api_error',
        error: redactSensitiveText(err?.message || String(err), [accessToken]),
      });
    }
  }

  const indexedCount = results.filter((r) => r.indexed).length;
  const withinGraceCount = results.filter((r) => r.withinGraceWindow).length;
  const errorCount = results.filter((r) => r.status === 'api_error').length;
  const flaggedResults = results.filter((r) => r.flagged && r.status !== 'api_error');

  return {
    siteUrl,
    graceDays,
    checkedAt: (now instanceof Date ? now : new Date(now)).toISOString(),
    total: results.length,
    indexedCount,
    withinGraceCount,
    flaggedCount: flaggedResults.length,
    errorCount,
    results,
  };
}

function escapeMarkdownCell(value) {
  return String(value ?? '—')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ');
}

function formatStatusLabel(row) {
  switch (row.status) {
    case 'indexed':
      return 'Indexed';
    case 'unindexed_within_grace':
      return 'Pending (Grace Window)';
    case 'unindexed_past_grace':
      return 'Unindexed (Past Grace Window)';
    case 'unindexed_missing_published_at':
      return 'Unindexed (Missing Published Date)';
    case 'unindexed_missing_lastmod':
      return 'Unindexed (Missing Lastmod)';
    case 'api_error':
      return 'Error';
    default:
      return row.status || 'Unknown';
  }
}

export function renderMissingSecretsSummary({ action, eventName, missingSecrets, error, failed }) {
  const heading = failed
    ? `### Google Search Console ${action} Failed (Missing or Invalid Credentials)`
    : `### Google Search Console ${action} Skipped (Missing Credentials)`;
  const lines = [heading, ''];
  lines.push(`- **Event**: \`${eventName || 'local'}\``);
  if (missingSecrets?.length > 0) {
    lines.push(`- **Missing Secrets**: \`${missingSecrets.join(', ')}\``);
  }
  if (error) {
    lines.push(`- **Validation Error**: ${error}`);
  }
  lines.push(
    '- **Next Steps**: Configure `GSC_SERVICE_ACCOUNT_JSON` (a least-privilege Google service account granted access to the `yearly.click` Search Console property) or the OAuth trio (`GSC_CLIENT_ID`, `GSC_CLIENT_SECRET`, `GSC_REFRESH_TOKEN`) in repository secrets.'
  );
  return `${lines.join('\n')}\n`;
}

export function renderSubmissionSummary(result) {
  const lines = [
    '### Google Search Console Sitemap Submitted',
    '',
    `- **Property**: \`${result.siteUrl}\``,
    `- **Sitemap**: \`${result.sitemapUrl}\``,
    `- **HTTP Status**: \`${result.status}\``,
    `- **Submitted At**: \`${result.submittedAt}\``,
  ];
  return `${lines.join('\n')}\n`;
}

export function renderInspectionSummary(report) {
  const lines = [
    '### Google Search Console Weekly Index Coverage Report',
    '',
    `- **Property**: \`${report.siteUrl}\``,
    `- **Checked At**: \`${report.checkedAt}\``,
    `- **Grace Window**: \`${report.graceDays}\` days`,
    `- **Summary**: \`${report.indexedCount}/${report.total}\` indexed, \`${report.withinGraceCount}\` within grace window, \`${report.flaggedCount}\` unindexed past grace window, \`${report.errorCount}\` API errors`,
    '',
    '| URL | Verdict | Coverage State | Last Crawl Time | Published | Lastmod | Age (Days) | Status |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ];

  for (const row of report.results) {
    const crawl = row.lastCrawlTime || 'Never';
    const publishedAt = row.publishedAt || 'Missing';
    const lastmod = row.lastmod || 'Missing';
    const age = row.ageDays === null ? '—' : String(row.ageDays);
    const coverage = row.error ? `${row.coverageState}: ${row.error}` : row.coverageState;
    lines.push(
      `| ${escapeMarkdownCell(row.url)} | ${escapeMarkdownCell(row.verdict)} | ${escapeMarkdownCell(
        coverage
      )} | ${escapeMarkdownCell(crawl)} | ${escapeMarkdownCell(publishedAt)} | ${escapeMarkdownCell(
        lastmod
      )} | ${escapeMarkdownCell(age)} | ${escapeMarkdownCell(formatStatusLabel(row))} |`
    );
  }

  return `${lines.join('\n')}\n`;
}

export function appendStepSummary(markdown, summaryPath = process.env.GITHUB_STEP_SUMMARY) {
  if (!summaryPath) return false;
  fs.appendFileSync(summaryPath, `\n${markdown}`, 'utf8');
  return true;
}

export function parseCliArgs(argv) {
  const args = [...argv];
  const command = args.shift() || '';
  const options = {
    command,
    siteUrl: null,
    sitemapUrl: null,
    sitemapPath: null,
    graceDays: null,
    failOnMissingSecrets: null,
    failOnUnindexed: null,
  };

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--site-url' && args[i + 1]) {
      options.siteUrl = args[++i];
    } else if (arg === '--sitemap-url' && args[i + 1]) {
      options.sitemapUrl = args[++i];
    } else if (arg === '--sitemap-path' && args[i + 1]) {
      options.sitemapPath = args[++i];
    } else if (arg === '--grace-days' && args[i + 1]) {
      options.graceDays = args[++i];
    } else if (arg === '--fail-on-missing-secrets') {
      options.failOnMissingSecrets = true;
    } else if (arg === '--skip-on-missing-secrets') {
      options.failOnMissingSecrets = false;
    } else if (arg === '--warn-only') {
      options.failOnUnindexed = false;
    } else if (arg === '--fail-on-unindexed') {
      options.failOnUnindexed = true;
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  return options;
}

export async function runGscCommand({
  command,
  env = process.env,
  fetchImpl = globalThis.fetch,
  sitemapPath = DEFAULT_SITEMAP_PATH,
  siteUrl,
  sitemapUrl,
  graceDays,
  failOnMissingSecrets,
  failOnUnindexed,
  now = new Date(),
  logger = console,
}) {
  if (command !== 'submit' && command !== 'inspect') {
    throw new Error(`Unsupported command '${command}'. Expected 'submit' or 'inspect'.`);
  }

  const eventName = String(env.GITHUB_EVENT_NAME || '').trim();
  const strictMissingSecrets =
    typeof failOnMissingSecrets === 'boolean'
      ? failOnMissingSecrets
      : eventName === 'workflow_dispatch';
  const resolvedSiteUrl = String(siteUrl || env.GSC_SITE_URL || DEFAULT_SITE_URL).trim();
  const resolvedSitemapUrl = String(
    sitemapUrl || env.GSC_SITEMAP_URL || DEFAULT_SITEMAP_URL
  ).trim();
  const resolvedGraceDays = parseGraceDays(graceDays ?? env.GSC_GRACE_DAYS, DEFAULT_GRACE_DAYS);
  const shouldFailOnUnindexed =
    typeof failOnUnindexed === 'boolean'
      ? failOnUnindexed
      : String(env.GSC_FAIL_ON_UNINDEXED ?? 'true')
          .trim()
          .toLowerCase() !== 'false';
  const summaryPath = env.GITHUB_STEP_SUMMARY;
  const actionLabel = command === 'submit' ? 'Sitemap Submission' : 'Index Monitoring';

  const credentials = resolveGscCredentials(env);
  if (!credentials.configured) {
    const hasValidationError = Boolean(credentials.error);
    const shouldFail = hasValidationError || strictMissingSecrets;
    const summaryMd = renderMissingSecretsSummary({
      action: actionLabel,
      eventName,
      missingSecrets: credentials.missingSecrets,
      error: credentials.error,
      failed: shouldFail,
    });
    appendStepSummary(summaryMd, summaryPath);

    const detail = credentials.error
      ? credentials.error
      : `missing required repository secret(s): ${credentials.missingSecrets.join(', ')}`;

    if (shouldFail) {
      logger.error(
        `::error::Google Search Console ${actionLabel} failed: ${detail}. Configure GSC_SERVICE_ACCOUNT_JSON (or GSC_CLIENT_ID, GSC_CLIENT_SECRET, GSC_REFRESH_TOKEN) in repository secrets.`
      );
      return { exitCode: 1, outcome: 'missing_credentials_error' };
    }

    logger.warn(
      `::warning::Skipping Google Search Console ${actionLabel} on ${eventName || 'run'}: ${detail}. Configure GSC_SERVICE_ACCOUNT_JSON (or GSC_CLIENT_ID, GSC_CLIENT_SECRET, GSC_REFRESH_TOKEN) in repository secrets to enable automated Search Console checks.`
    );
    return { exitCode: 0, outcome: 'skipped_missing_secrets' };
  }

  const scope = command === 'submit' ? GSC_SUBMIT_SCOPE : GSC_INSPECT_SCOPE;
  const accessToken = await getGscAccessToken({
    credentials,
    scope,
    fetchImpl,
    nowSec: Math.floor((now instanceof Date ? now : new Date(now)).getTime() / 1000),
  });

  if (command === 'submit') {
    const result = await submitSitemap({
      accessToken,
      siteUrl: resolvedSiteUrl,
      sitemapUrl: resolvedSitemapUrl,
      fetchImpl,
    });
    appendStepSummary(renderSubmissionSummary(result), summaryPath);
    logger.log(
      `Submitted sitemap ${result.sitemapUrl} for property ${result.siteUrl} (HTTP ${result.status}).`
    );
    return { exitCode: 0, outcome: 'submitted', result };
  }

  const canonicalUrls = loadCanonicalUrls({ sitemapPath });
  const report = await inspectCanonicalUrls({
    accessToken,
    siteUrl: resolvedSiteUrl,
    canonicalUrls,
    graceDays: resolvedGraceDays,
    now,
    fetchImpl,
  });

  appendStepSummary(renderInspectionSummary(report), summaryPath);
  logger.log(
    `Inspected ${report.total} canonical URLs for ${report.siteUrl}: ${report.indexedCount} indexed, ${report.withinGraceCount} within grace window (${report.graceDays}d), ${report.flaggedCount} flagged, ${report.errorCount} API errors.`
  );

  for (const row of report.results) {
    if (row.status === 'api_error') {
      logger.error(`::error::Search Console API error for ${row.url}: ${row.error}`);
    } else if (row.flagged) {
      const level = shouldFailOnUnindexed ? 'error' : 'warning';
      const publishedLabel = row.publishedAt || 'missing';
      const lastmodLabel = row.lastmod || 'missing';
      const ageLabel =
        row.ageDays === null
          ? `missing publication date (published ${publishedLabel}; lastmod ${lastmodLabel})`
          : `published ${publishedLabel}, lastmod ${lastmodLabel} (${row.ageDays}d old > ${report.graceDays}d grace window)`;
      const msg = `::${level}::Canonical URL ${row.url} is not indexed (${row.coverageState}; ${ageLabel}).`;
      if (shouldFailOnUnindexed) {
        logger.error(msg);
      } else {
        logger.warn(msg);
      }
    }
  }

  if (report.errorCount > 0) {
    return { exitCode: 1, outcome: 'api_errors', report };
  }
  if (report.flaggedCount > 0 && shouldFailOnUnindexed) {
    return { exitCode: 1, outcome: 'unindexed_past_grace', report };
  }
  return { exitCode: 0, outcome: report.flaggedCount > 0 ? 'warn_unindexed' : 'ok', report };
}

async function runCli() {
  try {
    const cli = parseCliArgs(process.argv.slice(2));
    const outcome = await runGscCommand({
      command: cli.command,
      siteUrl: cli.siteUrl,
      sitemapUrl: cli.sitemapUrl,
      sitemapPath: cli.sitemapPath || DEFAULT_SITEMAP_PATH,
      graceDays: cli.graceDays,
      failOnMissingSecrets: cli.failOnMissingSecrets,
      failOnUnindexed: cli.failOnUnindexed,
    });
    process.exit(outcome.exitCode);
  } catch (err) {
    const safeMsg = redactSensitiveText(err?.message || String(err));
    console.error(`::error::${safeMsg}`);
    process.exit(1);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runCli();
}
