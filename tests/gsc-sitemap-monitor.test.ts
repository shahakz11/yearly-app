import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REPO_ROOT = path.resolve(__dirname, '..');
const GSC_SCRIPT_PATH = path.resolve(REPO_ROOT, 'scripts', 'gsc-sitemap-monitor.mjs');
const GSC_SCRIPT_URL = new URL(`file://${GSC_SCRIPT_PATH}`).href;
const SITEMAP_XML_PATH = path.resolve(REPO_ROOT, 'docs', 'sitemap.xml');
const DEPLOY_YML_PATH = path.resolve(REPO_ROOT, '.github', 'workflows', 'deploy.yml');
const MONITOR_YML_PATH = path.resolve(REPO_ROOT, '.github', 'workflows', 'gsc-index-monitor.yml');
const VERIFY_WEBSITE_YML_PATH = path.resolve(
  REPO_ROOT,
  '.github',
  'workflows',
  'verify-website.yml'
);

function runEsmProbe<T = unknown>(code: string): T {
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  }).trim();
  return JSON.parse(out) as T;
}

describe('scripts/gsc-sitemap-monitor.mjs', () => {
  describe('sitemap URL loading and grace-window evaluation', () => {
    it('loads all 10 canonical URLs from SITEMAP_URL_FILE_MAP with docs/sitemap.xml lastmod dates', () => {
      const result = runEsmProbe<{
        count: number;
        urls: string[];
        allHaveValidLastmod: boolean;
      }>(`
        import { loadCanonicalUrls } from ${JSON.stringify(GSC_SCRIPT_URL)};
        import { SITEMAP_URL_FILE_MAP, isValidIsoDate } from ${JSON.stringify(
          new URL(`file://${path.resolve(REPO_ROOT, 'scripts', 'sync-sitemap.mjs')}`).href
        )};
        const entries = loadCanonicalUrls({ sitemapPath: ${JSON.stringify(SITEMAP_XML_PATH)} });
        console.log(JSON.stringify({
          count: entries.length,
          urls: entries.map((e) => e.url),
          expectedUrls: SITEMAP_URL_FILE_MAP.map((e) => e.url),
          allHaveValidLastmod: entries.every((e) => isValidIsoDate(e.lastmod)),
        }));
      `);

      expect(result.count).toBe(10);
      expect(result.urls).toContain('https://yearly.click/');
      expect(result.urls).toContain('https://yearly.click/about.html');
      expect(result.urls).toContain('https://yearly.click/quiz/');
      expect(result.urls).toContain('https://yearly.click/google-calendar-birthday-reminders/');
      expect(result.urls).toContain('https://yearly.click/send-flowers-from-google-calendar/');
      expect(result.urls).toContain('https://yearly.click/how-to-never-forget-birthdays/');
      expect(result.urls).toContain(
        'https://yearly.click/yearly-vs-calendar-reminders-and-florists/'
      );
      expect(result.allHaveValidLastmod).toBe(true);
    });

    it('evaluates indexed, grace-window boundary, stale unindexed, and missing lastmod states', () => {
      const result = runEsmProbe<{
        indexedSubmitted: any;
        indexedNotInSitemap: any;
        unknownWithinGrace: any;
        boundaryDay14: any;
        staleDay15: any;
        customGrace7: any;
        crawledNotIndexed: any;
        missingLastmod: any;
      }>(`
        import { evaluateGraceWindow } from ${JSON.stringify(GSC_SCRIPT_URL)};
        const now = new Date('2027-01-15T08:00:00Z');
        console.log(JSON.stringify({
          indexedSubmitted: evaluateGraceWindow({
            coverageState: 'Submitted and indexed',
            verdict: 'PASS',
            lastmod: '2026-12-01',
            graceDays: 14,
            now,
          }),
          indexedNotInSitemap: evaluateGraceWindow({
            coverageState: 'Indexed, not submitted in sitemap',
            verdict: 'PASS',
            lastmod: '2026-12-01',
            graceDays: 14,
            now,
          }),
          unknownWithinGrace: evaluateGraceWindow({
            coverageState: 'URL is unknown to Google',
            verdict: 'NEUTRAL',
            lastmod: '2027-01-10',
            graceDays: 14,
            now,
          }),
          boundaryDay14: evaluateGraceWindow({
            coverageState: 'URL is unknown to Google',
            verdict: 'NEUTRAL',
            lastmod: '2027-01-01',
            graceDays: 14,
            now,
          }),
          staleDay15: evaluateGraceWindow({
            coverageState: 'URL is unknown to Google',
            verdict: 'NEUTRAL',
            lastmod: '2026-12-31',
            graceDays: 14,
            now,
          }),
          customGrace7: evaluateGraceWindow({
            coverageState: 'Discovered - currently not indexed',
            verdict: 'NEUTRAL',
            lastmod: '2027-01-07',
            graceDays: 7,
            now,
          }),
          crawledNotIndexed: evaluateGraceWindow({
            coverageState: 'Crawled - currently not indexed',
            verdict: 'NEUTRAL',
            lastmod: '2026-12-20',
            graceDays: 14,
            now,
          }),
          missingLastmod: evaluateGraceWindow({
            coverageState: 'URL is unknown to Google',
            verdict: 'NEUTRAL',
            lastmod: null,
            graceDays: 14,
            now,
          }),
        }));
      `);

      expect(result.indexedSubmitted).toMatchObject({
        indexed: true,
        flagged: false,
        status: 'indexed',
      });
      expect(result.indexedNotInSitemap).toMatchObject({
        indexed: true,
        flagged: false,
        status: 'indexed',
      });
      expect(result.unknownWithinGrace).toMatchObject({
        indexed: false,
        ageDays: 5,
        withinGraceWindow: true,
        flagged: false,
        status: 'unindexed_within_grace',
      });
      expect(result.boundaryDay14).toMatchObject({
        indexed: false,
        ageDays: 14,
        withinGraceWindow: true,
        flagged: false,
        status: 'unindexed_within_grace',
      });
      expect(result.staleDay15).toMatchObject({
        indexed: false,
        ageDays: 15,
        withinGraceWindow: false,
        flagged: true,
        status: 'unindexed_past_grace',
      });
      expect(result.customGrace7).toMatchObject({
        indexed: false,
        ageDays: 8,
        flagged: true,
        status: 'unindexed_past_grace',
      });
      expect(result.crawledNotIndexed).toMatchObject({
        indexed: false,
        flagged: true,
        status: 'unindexed_past_grace',
      });
      expect(result.missingLastmod).toMatchObject({
        indexed: false,
        ageDays: null,
        flagged: true,
        status: 'unindexed_missing_lastmod',
      });
    });

    it('anchors grace-window age to immutable publishedAt even when lastmod is bumped, and falls back to git creation date when publishedAt is absent', () => {
      const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-gsc-grace-'));
      try {
        const docsDir = path.join(tmpRepo, 'docs');
        const guideRel = 'google-calendar-birthday-reminders/index.html';
        const guideAbs = path.join(docsDir, guideRel);
        fs.mkdirSync(path.dirname(guideAbs), { recursive: true });
        fs.writeFileSync(guideAbs, '<html><body>initial launch</body></html>\n', 'utf8');

        execFileSync('git', ['init'], { cwd: tmpRepo, stdio: 'ignore' });
        execFileSync('git', ['config', 'user.email', 'test@yearly.click'], {
          cwd: tmpRepo,
          stdio: 'ignore',
        });
        execFileSync('git', ['config', 'user.name', 'Test'], { cwd: tmpRepo, stdio: 'ignore' });
        execFileSync('git', ['add', '.'], { cwd: tmpRepo, stdio: 'ignore' });
        execFileSync('git', ['commit', '-m', 'initial publish'], {
          cwd: tmpRepo,
          stdio: 'ignore',
          env: {
            ...process.env,
            GIT_AUTHOR_DATE: '2026-12-10T12:00:00Z',
            GIT_COMMITTER_DATE: '2026-12-10T12:00:00Z',
          },
        });

        // Routine edit 3 weeks later bumps <lastmod> without changing publication date
        fs.writeFileSync(guideAbs, '<html><body>updated SEO copy</body></html>\n', 'utf8');
        execFileSync('git', ['add', '.'], { cwd: tmpRepo, stdio: 'ignore' });
        execFileSync('git', ['commit', '-m', 'refresh copy'], {
          cwd: tmpRepo,
          stdio: 'ignore',
          env: {
            ...process.env,
            GIT_AUTHOR_DATE: '2027-01-01T12:00:00Z',
            GIT_COMMITTER_DATE: '2027-01-01T12:00:00Z',
          },
        });

        const result = runEsmProbe<{
          allHaveValidPublishedAt: boolean;
          bumpedLastmodEvaluation: any;
          missingPublishedAtEvaluation: any;
          gitFallbackEntry: any;
          syncedLastmodAfterEdit: string;
          publishedAfterSync: string;
        }>(`
          import {
            evaluateGraceWindow,
            loadCanonicalUrls,
          } from ${JSON.stringify(GSC_SCRIPT_URL)};
          import {
            SITEMAP_URL_FILE_MAP,
            isValidIsoDate,
            syncSitemap,
          } from ${JSON.stringify(
            new URL(`file://${path.resolve(REPO_ROOT, 'scripts', 'sync-sitemap.mjs')}`).href
          )};

          const now = new Date('2027-01-02T08:00:00Z');
          const repoEntries = loadCanonicalUrls({ sitemapPath: ${JSON.stringify(SITEMAP_XML_PATH)} });

          // Editing a page refreshes <lastmod> to 2027-01-01, while publishedAt stays 2026-12-10
          const bumpedLastmodEvaluation = evaluateGraceWindow({
            coverageState: 'URL is unknown to Google',
            verdict: 'NEUTRAL',
            publishedAt: '2026-12-10',
            lastmod: '2027-01-01',
            graceDays: 14,
            now,
          });

          const missingPublishedAtEvaluation = evaluateGraceWindow({
            coverageState: 'URL is unknown to Google',
            verdict: 'NEUTRAL',
            publishedAt: null,
            lastmod: '2027-01-01',
            graceDays: 14,
            now,
          });

          // Sync sitemap in temp repo and verify git creation date fallback when publishedAt is omitted
          const synced = syncSitemap({
            repoRoot: ${JSON.stringify(tmpRepo)},
            docsDir: ${JSON.stringify(docsDir)},
            check: false,
          });
          const fallbackEntries = loadCanonicalUrls({
            repoRoot: ${JSON.stringify(tmpRepo)},
            docsDir: ${JSON.stringify(docsDir)},
            sitemapPath: synced.sitemapPath,
            urlFileMap: [
              {
                url: 'https://yearly.click/google-calendar-birthday-reminders/',
                file: ${JSON.stringify(guideRel)},
              },
            ],
          });
          const canonicalEntries = loadCanonicalUrls({
            repoRoot: ${JSON.stringify(tmpRepo)},
            docsDir: ${JSON.stringify(docsDir)},
            sitemapPath: synced.sitemapPath,
          });
          const guideCanonical = canonicalEntries.find(
            (e) => e.url === 'https://yearly.click/google-calendar-birthday-reminders/'
          );

          console.log(JSON.stringify({
            allHaveValidPublishedAt:
              SITEMAP_URL_FILE_MAP.length === 10 &&
              repoEntries.every((e) => isValidIsoDate(e.publishedAt)),
            bumpedLastmodEvaluation,
            missingPublishedAtEvaluation,
            gitFallbackEntry: fallbackEntries[0],
            syncedLastmodAfterEdit: guideCanonical.lastmod,
            publishedAfterSync: guideCanonical.publishedAt,
          }));
        `);

        expect(result.allHaveValidPublishedAt).toBe(true);
        expect(result.bumpedLastmodEvaluation).toMatchObject({
          indexed: false,
          ageDays: 23,
          withinGraceWindow: false,
          flagged: true,
          status: 'unindexed_past_grace',
        });
        expect(result.missingPublishedAtEvaluation).toMatchObject({
          indexed: false,
          ageDays: null,
          withinGraceWindow: false,
          flagged: true,
          status: 'unindexed_missing_published_at',
        });
        expect(result.gitFallbackEntry).toMatchObject({
          publishedAt: '2026-12-10',
          lastmod: '2027-01-01',
        });
        expect(result.syncedLastmodAfterEdit).toBe('2027-01-01');
        expect(result.publishedAfterSync).toBe('2026-12-27');
      } finally {
        fs.rmSync(tmpRepo, { recursive: true, force: true });
      }
    });
  });

  describe('missing-secret and credential handling', () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-gsc-test-'));
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('skips cleanly on push when GSC secrets are missing and writes an actionable summary', () => {
      const summaryFile = path.join(tmpDir, 'summary.md');
      const res = spawnSync(process.execPath, [GSC_SCRIPT_PATH, 'submit'], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          GITHUB_EVENT_NAME: 'push',
          GITHUB_STEP_SUMMARY: summaryFile,
        },
      });

      expect(res.status).toBe(0);
      expect(res.stderr).toContain('::warning::Skipping Google Search Console Sitemap Submission');
      expect(res.stderr).toContain('GSC_SERVICE_ACCOUNT_JSON');

      const summary = fs.readFileSync(summaryFile, 'utf8');
      expect(summary).toContain('Sitemap Submission Skipped (Missing Credentials)');
      expect(summary).toContain('GSC_SERVICE_ACCOUNT_JSON');
    });

    it('fails explicitly on workflow_dispatch when GSC secrets are missing', () => {
      const summaryFile = path.join(tmpDir, 'summary.md');
      const res = spawnSync(process.execPath, [GSC_SCRIPT_PATH, 'submit'], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          GITHUB_EVENT_NAME: 'workflow_dispatch',
          GITHUB_STEP_SUMMARY: summaryFile,
        },
      });

      expect(res.status).toBe(1);
      expect(res.stderr).toContain('::error::Google Search Console Sitemap Submission failed');

      const summary = fs.readFileSync(summaryFile, 'utf8');
      expect(summary).toContain('Sitemap Submission Failed (Missing or Invalid Credentials)');
    });

    it('fails explicitly on scheduled inspect runs with --fail-on-missing-secrets and writes setup guidance', () => {
      const summaryFile = path.join(tmpDir, 'summary-schedule.md');
      const res = spawnSync(
        process.execPath,
        [GSC_SCRIPT_PATH, 'inspect', '--fail-on-missing-secrets'],
        {
          cwd: REPO_ROOT,
          encoding: 'utf8',
          env: {
            PATH: process.env.PATH,
            GITHUB_EVENT_NAME: 'schedule',
            GITHUB_STEP_SUMMARY: summaryFile,
          },
        }
      );

      expect(res.status).toBe(1);
      expect(res.stderr).toContain('::error::Google Search Console Index Monitoring failed');
      expect(res.stderr).toContain('GSC_SERVICE_ACCOUNT_JSON');

      const summary = fs.readFileSync(summaryFile, 'utf8');
      expect(summary).toContain('Index Monitoring Failed (Missing or Invalid Credentials)');
      expect(summary).toContain('`schedule`');
      expect(summary).toContain('GSC_SERVICE_ACCOUNT_JSON');
    });

    it('reports partial OAuth secrets and rejects malformed service account JSON without leaking secrets', () => {
      const result = runEsmProbe<{
        partialOauth: any;
        malformedSa: any;
        redacted: string;
      }>(`
        import { resolveGscCredentials, redactSensitiveText } from ${JSON.stringify(GSC_SCRIPT_URL)};
        const partialOauth = resolveGscCredentials({ GSC_CLIENT_ID: 'client-123' });
        const malformedSa = resolveGscCredentials({
          GSC_SERVICE_ACCOUNT_JSON: 'not-valid-json-PRIVATE_KEY_DATA',
        });
        const redacted = redactSensitiveText(
          'Auth failed with Bearer ya29.secret_token_123 and -----BEGIN PRIVATE KEY-----\\nabc123\\n-----END PRIVATE KEY-----',
          ['super-secret-value']
        );
        console.log(JSON.stringify({ partialOauth, malformedSa, redacted }));
      `);

      expect(result.partialOauth.configured).toBe(false);
      expect(result.partialOauth.missingSecrets).toEqual([
        'GSC_CLIENT_SECRET',
        'GSC_REFRESH_TOKEN',
      ]);
      expect(result.malformedSa.configured).toBe(false);
      expect(result.malformedSa.error).toContain('not valid JSON');
      expect(result.malformedSa.error).not.toContain('PRIVATE_KEY_DATA');
      expect(result.redacted).not.toContain('ya29.secret_token_123');
      expect(result.redacted).not.toContain('abc123');
      expect(result.redacted).toContain('Bearer [REDACTED]');
      expect(result.redacted).toContain('[REDACTED_PRIVATE_KEY]');
    });
  });

  describe('mocked Google Search Console HTTP API interactions', () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-gsc-api-'));
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('submits sitemap using a service account JWT and writes status to GITHUB_STEP_SUMMARY', () => {
      const summaryFile = path.join(tmpDir, 'summary.md');
      const result = runEsmProbe<{
        outcome: any;
        requests: Array<{ url: string; method: string; authHeader: string | null }>;
        summary: string;
      }>(`
        import crypto from 'node:crypto';
        import fs from 'node:fs';
        import { runGscCommand } from ${JSON.stringify(GSC_SCRIPT_URL)};

        const { privateKey } = crypto.generateKeyPairSync('rsa', {
          modulusLength: 2048,
          privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
          publicKeyEncoding: { type: 'spki', format: 'pem' },
        });
        const saJson = JSON.stringify({
          client_email: 'gsc-bot@yearly-app-prod.iam.gserviceaccount.com',
          private_key: privateKey,
          token_uri: 'https://oauth2.googleapis.com/token',
        });

        const requests = [];
        const fetchImpl = async (url, init = {}) => {
          requests.push({
            url: String(url),
            method: init.method || 'GET',
            authHeader: init.headers?.Authorization || null,
          });
          if (String(url) === 'https://oauth2.googleapis.com/token') {
            return {
              ok: true,
              status: 200,
              text: async () => JSON.stringify({ access_token: 'mock-sa-token-999' }),
            };
          }
          return {
            ok: true,
            status: 204,
            text: async () => '',
          };
        };

        const logs = [];
        const outcome = await runGscCommand({
          command: 'submit',
          env: {
            GITHUB_EVENT_NAME: 'push',
            GITHUB_STEP_SUMMARY: ${JSON.stringify(summaryFile)},
            GSC_SERVICE_ACCOUNT_JSON: saJson,
            GSC_SITE_URL: 'sc-domain:yearly.click',
          },
          fetchImpl,
          logger: { log: (m) => logs.push(m), warn: () => {}, error: () => {} },
        });

        console.log(JSON.stringify({
          outcome,
          requests,
          summary: fs.readFileSync(${JSON.stringify(summaryFile)}, 'utf8'),
        }));
      `);

      expect(result.outcome.exitCode).toBe(0);
      expect(result.outcome.outcome).toBe('submitted');
      expect(result.requests).toHaveLength(2);
      expect(result.requests[0].url).toBe('https://oauth2.googleapis.com/token');
      expect(result.requests[1].method).toBe('PUT');
      expect(result.requests[1].url).toBe(
        'https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Ayearly.click/sitemaps/https%3A%2F%2Fyearly.click%2Fsitemap.xml'
      );
      expect(result.requests[1].authHeader).toBe('Bearer mock-sa-token-999');
      expect(result.summary).toContain('Google Search Console Sitemap Submitted');
      expect(result.summary).toContain('https://yearly.click/sitemap.xml');
      expect(result.summary).toContain('204');
      expect(result.summary).not.toContain('mock-sa-token-999');
      expect(result.summary).not.toContain('PRIVATE KEY');
    });

    it('defaults to sc-domain:yearly.click for both submit and inspect when GSC_SITE_URL is unset', () => {
      const result = runEsmProbe<{
        defaultSiteUrl: string;
        submitUrl: string;
        submitSiteUrl: string;
        inspectSiteUrls: string[];
      }>(`
        import { DEFAULT_SITE_URL, runGscCommand } from ${JSON.stringify(GSC_SCRIPT_URL)};

        let submitUrl = '';
        const inspectSiteUrls = [];
        const fetchImpl = async (url, init = {}) => {
          if (String(url) === 'https://oauth2.googleapis.com/token') {
            return {
              ok: true,
              status: 200,
              text: async () => JSON.stringify({ access_token: 'mock-default-site-token' }),
            };
          }
          if (init.method === 'PUT') {
            submitUrl = String(url);
            return { ok: true, status: 204, text: async () => '' };
          }
          const payload = JSON.parse(init.body);
          inspectSiteUrls.push(payload.siteUrl);
          return {
            ok: true,
            status: 200,
            json: async () => ({
              inspectionResult: {
                indexStatusResult: {
                  verdict: 'PASS',
                  coverageState: 'Submitted and indexed',
                  lastCrawlTime: '2027-01-01T08:00:00Z',
                },
              },
            }),
          };
        };

        const env = {
          GITHUB_EVENT_NAME: 'push',
          GSC_CLIENT_ID: 'cid',
          GSC_CLIENT_SECRET: 'csecret',
          GSC_REFRESH_TOKEN: 'rtoken',
        };
        const logger = { log: () => {}, warn: () => {}, error: () => {} };

        const submitOutcome = await runGscCommand({
          command: 'submit',
          env,
          fetchImpl,
          logger,
        });
        await runGscCommand({
          command: 'inspect',
          sitemapPath: ${JSON.stringify(SITEMAP_XML_PATH)},
          env,
          fetchImpl,
          logger,
        });

        console.log(JSON.stringify({
          defaultSiteUrl: DEFAULT_SITE_URL,
          submitUrl,
          submitSiteUrl: submitOutcome.result.siteUrl,
          inspectSiteUrls,
        }));
      `);

      expect(result.defaultSiteUrl).toBe('sc-domain:yearly.click');
      expect(result.submitSiteUrl).toBe('sc-domain:yearly.click');
      expect(result.submitUrl).toBe(
        'https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Ayearly.click/sitemaps/https%3A%2F%2Fyearly.click%2Fsitemap.xml'
      );
      expect(result.inspectSiteUrls).toHaveLength(10);
      expect(new Set(result.inspectSiteUrls)).toEqual(new Set(['sc-domain:yearly.click']));
    });

    it('inspects all 10 canonical URLs, renders coverage table, and flags stale unindexed pages', () => {
      const summaryFile = path.join(tmpDir, 'summary.md');
      const result = runEsmProbe<{
        outcome: any;
        inspectedUrls: string[];
        summary: string;
        errors: string[];
      }>(`
        import fs from 'node:fs';
        import { runGscCommand } from ${JSON.stringify(GSC_SCRIPT_URL)};

        const inspectedUrls = [];
        const fetchImpl = async (url, init = {}) => {
          if (String(url) === 'https://oauth2.googleapis.com/token') {
            return {
              ok: true,
              status: 200,
              text: async () => JSON.stringify({ access_token: 'mock-oauth-token-123' }),
            };
          }
          const payload = JSON.parse(init.body);
          inspectedUrls.push(payload.inspectionUrl);
          const isHomepage = payload.inspectionUrl === 'https://yearly.click/';
          return {
            ok: true,
            status: 200,
            json: async () => ({
              inspectionResult: {
                indexStatusResult: isHomepage
                  ? {
                      verdict: 'PASS',
                      coverageState: 'Submitted and indexed',
                      lastCrawlTime: '2026-12-22T13:21:55Z',
                    }
                  : {
                      verdict: 'NEUTRAL',
                      coverageState: 'URL is unknown to Google',
                      lastCrawlTime: null,
                    },
              },
            }),
          };
        };

        const errors = [];
        const outcome = await runGscCommand({
          command: 'inspect',
          sitemapPath: ${JSON.stringify(SITEMAP_XML_PATH)},
          now: new Date('2027-01-20T08:00:00Z'),
          env: {
            GITHUB_EVENT_NAME: 'schedule',
            GITHUB_STEP_SUMMARY: ${JSON.stringify(summaryFile)},
            GSC_CLIENT_ID: 'cid',
            GSC_CLIENT_SECRET: 'csecret',
            GSC_REFRESH_TOKEN: 'rtoken',
            GSC_GRACE_DAYS: '14',
          },
          fetchImpl,
          logger: { log: () => {}, warn: () => {}, error: (m) => errors.push(m) },
        });

        console.log(JSON.stringify({
          outcome: {
            exitCode: outcome.exitCode,
            outcome: outcome.outcome,
            total: outcome.report.total,
            indexedCount: outcome.report.indexedCount,
            flaggedCount: outcome.report.flaggedCount,
          },
          inspectedUrls,
          summary: fs.readFileSync(${JSON.stringify(summaryFile)}, 'utf8'),
          errors,
        }));
      `);

      expect(result.inspectedUrls).toHaveLength(10);
      expect(result.outcome.exitCode).toBe(1);
      expect(result.outcome.outcome).toBe('unindexed_past_grace');
      expect(result.outcome.total).toBe(10);
      expect(result.outcome.indexedCount).toBe(1);
      expect(result.outcome.flaggedCount).toBe(9);
      expect(result.errors).toHaveLength(9);
      expect(result.summary).toContain('Google Search Console Weekly Index Coverage Report');
      expect(result.summary).toContain('https://yearly.click/quiz/');
      expect(result.summary).toContain('Submitted and indexed');
      expect(result.summary).toContain('2026-12-22T13:21:55Z');
      expect(result.summary).toContain('URL is unknown to Google');
      expect(result.summary).toContain('| Published | Lastmod | Age (Days) | Status |');
      expect(result.summary).toContain('2026-10-22');
      expect(result.summary).toContain('2026-12-27');
      expect(result.summary).not.toContain('mock-oauth-token-123');
      expect(result.summary).not.toContain('csecret');
      expect(
        result.errors.some(
          (line) =>
            line.includes('https://yearly.click/quiz/') &&
            line.includes('published 2026-10-22') &&
            line.includes('lastmod 2027-01-01')
        )
      ).toBe(true);
    });

    it('reports sanitized API errors for sitemap submission and URL inspection failures', () => {
      const summaryFile = path.join(tmpDir, 'summary.md');
      const result = runEsmProbe<{
        submitError: string;
        inspectOutcome: any;
        summary: string;
      }>(`
        import fs from 'node:fs';
        import { submitSitemap, runGscCommand } from ${JSON.stringify(GSC_SCRIPT_URL)};

        let submitError = '';
        try {
          await submitSitemap({
            accessToken: 'secret-bearer-token-xyz',
            fetchImpl: async () => ({
              ok: false,
              status: 403,
              statusText: 'Forbidden',
              text: async () => JSON.stringify({
                error: { message: 'User does not have sufficient permission for site with Bearer secret-bearer-token-xyz' },
              }),
            }),
          });
        } catch (err) {
          submitError = err.message;
        }

        const inspectOutcome = await runGscCommand({
          command: 'inspect',
          sitemapPath: ${JSON.stringify(SITEMAP_XML_PATH)},
          now: new Date('2027-01-01T08:00:00Z'),
          env: {
            GITHUB_EVENT_NAME: 'workflow_dispatch',
            GITHUB_STEP_SUMMARY: ${JSON.stringify(summaryFile)},
            GSC_CLIENT_ID: 'cid',
            GSC_CLIENT_SECRET: 'csecret',
            GSC_REFRESH_TOKEN: 'rtoken',
          },
          fetchImpl: async (url) => {
            if (String(url) === 'https://oauth2.googleapis.com/token') {
              return {
                ok: true,
                status: 200,
                text: async () => JSON.stringify({ access_token: 'secret-inspect-token-abc' }),
              };
            }
            return {
              ok: false,
              status: 500,
              statusText: 'Internal Server Error',
              text: async () => JSON.stringify({ error: { message: 'Backend temporarily unavailable' } }),
            };
          },
          logger: { log: () => {}, warn: () => {}, error: () => {} },
        });

        console.log(JSON.stringify({
          submitError,
          inspectOutcome: {
            exitCode: inspectOutcome.exitCode,
            outcome: inspectOutcome.outcome,
            errorCount: inspectOutcome.report.errorCount,
            total: inspectOutcome.report.total,
          },
          summary: fs.readFileSync(${JSON.stringify(summaryFile)}, 'utf8'),
        }));
      `);

      expect(result.submitError).toContain('HTTP 403');
      expect(result.submitError).toContain('sufficient permission');
      expect(result.submitError).not.toContain('secret-bearer-token-xyz');

      expect(result.inspectOutcome.exitCode).toBe(1);
      expect(result.inspectOutcome.outcome).toBe('api_errors');
      expect(result.inspectOutcome.total).toBe(10);
      expect(result.inspectOutcome.errorCount).toBe(10);
      expect(result.summary).toContain('Backend temporarily unavailable');
      expect(result.summary).not.toContain('secret-inspect-token-abc');
    });
  });

  describe('GitHub Actions workflow integration guardrails', () => {
    const deployYml = fs.readFileSync(DEPLOY_YML_PATH, 'utf8');
    const monitorYml = fs.readFileSync(MONITOR_YML_PATH, 'utf8');
    const verifyWebsiteYml = fs.readFileSync(VERIFY_WEBSITE_YML_PATH, 'utf8');

    it('adds a non-blocking post-deploy submit-sitemap job after deploy-pages in deploy.yml', () => {
      const deployPagesIdx = deployYml.indexOf('  deploy-pages:');
      const submitIdx = deployYml.indexOf('  submit-sitemap:');
      const deployExtIdx = deployYml.indexOf('  deploy-extension:');

      expect(deployPagesIdx).toBeGreaterThan(-1);
      expect(submitIdx).toBeGreaterThan(deployPagesIdx);
      expect(deployExtIdx).toBeGreaterThan(submitIdx);

      const submitBlock = deployYml.slice(submitIdx, deployExtIdx);
      expect(submitBlock).toContain('needs:\n      - deploy-pages');
      expect(submitBlock).toContain(
        "if: github.event_name != 'pull_request' && needs.deploy-pages.result == 'success'"
      );
      expect(submitBlock).toContain('timeout-minutes: 10');
      expect(submitBlock).toContain('node scripts/gsc-sitemap-monitor.mjs submit');
      expect(submitBlock).not.toContain('--fail-on-missing-secrets');
      expect(submitBlock).not.toContain('continue-on-error: true');
      expect(submitBlock).not.toContain('|| true');
    });

    it('configures weekly scheduled and workflow_dispatch monitoring in gsc-index-monitor.yml without touching verify-website.yml', () => {
      expect(monitorYml).toContain('schedule:');
      expect(monitorYml).toContain("cron: '0 8 * * 1'");
      expect(monitorYml).toContain('workflow_dispatch:');
      expect(monitorYml).toContain('grace_days:');
      expect(monitorYml).toContain('fail_on_unindexed:');
      expect(monitorYml).toContain('timeout-minutes: 10');
      expect(monitorYml).toContain(
        'node scripts/gsc-sitemap-monitor.mjs inspect --fail-on-missing-secrets'
      );
      expect(monitorYml).not.toContain('continue-on-error: true');
      expect(monitorYml).not.toContain('|| true');

      expect(verifyWebsiteYml).not.toContain('gsc-sitemap-monitor');
      expect(verifyWebsiteYml).not.toContain('searchconsole.googleapis.com');
    });
  });
});
