import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const ROOT_DIR = path.resolve(__dirname, '..');
const SCRIPT_PATH = path.join(ROOT_DIR, 'scripts', 'sync-repo-metadata.mjs');
const REPO_METADATA_PATH = path.join(ROOT_DIR, '.github', 'repository-metadata.json');

interface RecordedRequest {
  method: string;
  url: string;
  authorization: string | undefined;
  body: unknown;
}

interface SyncResult {
  ok: boolean;
  mode: 'audit' | 'apply';
  dryRun: boolean;
  repo: string;
  hasDrift: boolean;
  applied: boolean;
  permissionError: boolean;
  status?: number | null;
  errors?: string[];
  message?: string;
  drift?: {
    hasDrift: boolean;
    homepageChanged: boolean;
    topicsChanged: boolean;
    desired: { homepage: string; topics: string[] };
    live: { homepage: string | null; topics: string[] };
  };
  requests: Array<{
    method: string;
    endpoint: string;
    body: unknown;
  }>;
}

interface MockServerOptions {
  liveHomepage: string | null;
  liveTopics: string[];
  patchStatus?: number;
  topicsStatus?: number;
  getStatus?: number;
}

async function startMockGitHubServer(options: MockServerOptions): Promise<{
  baseUrl: string;
  requests: RecordedRequest[];
  close: () => Promise<void>;
}> {
  const requests: RecordedRequest[] = [];

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      let parsedBody: unknown = null;
      if (rawBody) {
        try {
          parsedBody = JSON.parse(rawBody);
        } catch {
          parsedBody = rawBody;
        }
      }

      requests.push({
        method: req.method || 'GET',
        url: req.url || '',
        authorization: req.headers.authorization,
        body: parsedBody,
      });

      res.setHeader('Content-Type', 'application/json');

      if (req.method === 'GET' && req.url === '/repos/shahakz11/yearly-app') {
        const status = options.getStatus ?? 200;
        res.statusCode = status;
        if (status >= 400) {
          res.end(JSON.stringify({ message: 'Forbidden' }));
          return;
        }
        res.end(
          JSON.stringify({
            homepage: options.liveHomepage,
            topics: options.liveTopics,
          })
        );
        return;
      }

      if (req.method === 'PATCH' && req.url === '/repos/shahakz11/yearly-app') {
        const status = options.patchStatus ?? 200;
        res.statusCode = status;
        if (status >= 400) {
          res.end(JSON.stringify({ message: 'Resource not accessible by personal access token' }));
          return;
        }
        res.end(JSON.stringify({ homepage: (parsedBody as { homepage?: string })?.homepage }));
        return;
      }

      if (req.method === 'PUT' && req.url === '/repos/shahakz11/yearly-app/topics') {
        const status = options.topicsStatus ?? 200;
        res.statusCode = status;
        if (status >= 400) {
          res.end(JSON.stringify({ message: 'Resource not accessible by personal access token' }));
          return;
        }
        res.end(JSON.stringify({ names: (parsedBody as { names?: string[] })?.names ?? [] }));
        return;
      }

      res.statusCode = 404;
      res.end(JSON.stringify({ message: 'Not Found' }));
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind mock GitHub API server');
  }

  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

function runSyncCli(
  args: string[],
  envOverrides: Record<string, string> = {}
): Promise<{ status: number | null; stdout: string; stderr: string; json: SyncResult | null }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT_PATH, ...args], {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        GITHUB_TOKEN: '',
        GITHUB_STEP_SUMMARY: '',
        ...envOverrides,
      },
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (status) => {
      let json: SyncResult | null = null;
      if (args.includes('--json') && stdout.trim()) {
        json = JSON.parse(stdout) as SyncResult;
      }
      resolve({ status, stdout, stderr, json });
    });
  });
}

describe('scripts/sync-repo-metadata.mjs', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-repo-metadata-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function writeConfig(filename: string, payload: unknown): string {
    const configPath = path.join(tmpDir, filename);
    fs.writeFileSync(configPath, JSON.stringify(payload, null, 2), 'utf8');
    return configPath;
  }

  it('validates the committed .github/repository-metadata.json and detects in-sync state regardless of topic order or casing', async () => {
    const committed = JSON.parse(fs.readFileSync(REPO_METADATA_PATH, 'utf8')) as {
      homepage: string;
      topics: string[];
    };
    expect(committed.homepage).toBe('https://yearly.click');
    expect(committed.topics).toEqual([
      'google-calendar',
      'chrome-extension',
      'google-workspace-addon',
      'birthday-reminders',
      'apps-script',
      'floristone',
      'gifting',
    ]);

    const mock = await startMockGitHubServer({
      liveHomepage: 'https://yearly.click',
      liveTopics: [
        'Gifting',
        'FLORISTONE',
        'apps-script',
        'birthday-reminders',
        'google-workspace-addon',
        'chrome-extension',
        'google-calendar',
      ],
    });

    try {
      const res = await runSyncCli([
        '--config',
        REPO_METADATA_PATH,
        '--mode',
        'audit',
        '--api-base',
        mock.baseUrl,
        '--json',
      ]);

      expect(res.status).toBe(0);
      expect(res.json?.ok).toBe(true);
      expect(res.json?.hasDrift).toBe(false);
      expect(res.json?.drift?.homepageChanged).toBe(false);
      expect(res.json?.drift?.topicsChanged).toBe(false);
      expect(mock.requests).toHaveLength(1);
      expect(mock.requests[0].method).toBe('GET');
    } finally {
      await mock.close();
    }
  });

  it('rejects non-HTTPS homepage and invalid GitHub topics', async () => {
    const badConfig = writeConfig('invalid.json', {
      homepage: 'http://yearly.click',
      topics: [
        'Valid-Topic',
        '-leading-hyphen',
        'has_underscore',
        'a'.repeat(51),
        'google-calendar',
        'google-calendar',
      ],
    });

    const mock = await startMockGitHubServer({ liveHomepage: null, liveTopics: [] });
    try {
      const res = await runSyncCli([
        '--config',
        badConfig,
        '--mode',
        'audit',
        '--api-base',
        mock.baseUrl,
        '--json',
      ]);

      expect(res.status).toBe(1);
      expect(res.json?.ok).toBe(false);
      expect(res.json?.errors).toEqual(
        expect.arrayContaining([
          expect.stringContaining('must use HTTPS'),
          expect.stringContaining('Invalid topic "Valid-Topic"'),
          expect.stringContaining('Invalid topic "-leading-hyphen"'),
          expect.stringContaining('Invalid topic "has_underscore"'),
          expect.stringContaining(`Invalid topic "${'a'.repeat(51)}"`),
          expect.stringContaining('Duplicate topic "google-calendar"'),
        ])
      );
      expect(mock.requests).toHaveLength(0);
    } finally {
      await mock.close();
    }
  });

  it('rejects configs exceeding GitHub 20-topic limit', async () => {
    const tooManyTopics = Array.from({ length: 21 }, (_, idx) => `topic-${idx + 1}`);
    const badConfig = writeConfig('too-many.json', {
      homepage: 'https://yearly.click',
      topics: tooManyTopics,
    });

    const res = await runSyncCli(['--config', badConfig, '--mode', 'audit', '--json']);

    expect(res.status).toBe(1);
    expect(res.json?.ok).toBe(false);
    expect(res.json?.errors?.some((err) => err.includes('maximum of 20'))).toBe(true);
  });

  it('reports drift in audit mode without sending mutating requests', async () => {
    const mock = await startMockGitHubServer({
      liveHomepage: null,
      liveTopics: [],
    });

    try {
      const res = await runSyncCli([
        '--config',
        REPO_METADATA_PATH,
        '--mode',
        'audit',
        '--api-base',
        mock.baseUrl,
        '--json',
      ]);

      expect(res.status).toBe(1);
      expect(res.json?.ok).toBe(false);
      expect(res.json?.hasDrift).toBe(true);
      expect(res.json?.drift?.homepageChanged).toBe(true);
      expect(res.json?.drift?.topicsChanged).toBe(true);
      expect(res.json?.applied).toBe(false);
      expect(mock.requests).toHaveLength(1);
      expect(mock.requests[0].method).toBe('GET');
    } finally {
      await mock.close();
    }
  });

  it('previews planned PATCH and PUT requests in apply --dry-run mode without mutating', async () => {
    const mock = await startMockGitHubServer({
      liveHomepage: null,
      liveTopics: ['google-calendar'],
    });

    try {
      const res = await runSyncCli([
        '--config',
        REPO_METADATA_PATH,
        '--mode',
        'apply',
        '--dry-run',
        '--api-base',
        mock.baseUrl,
        '--json',
      ]);

      expect(res.status).toBe(0);
      expect(res.json?.ok).toBe(true);
      expect(res.json?.dryRun).toBe(true);
      expect(res.json?.hasDrift).toBe(true);
      expect(res.json?.applied).toBe(false);
      expect(res.json?.requests).toEqual([
        {
          method: 'PATCH',
          endpoint: '/repos/shahakz11/yearly-app',
          body: { homepage: 'https://yearly.click' },
        },
        {
          method: 'PUT',
          endpoint: '/repos/shahakz11/yearly-app/topics',
          body: {
            names: [
              'apps-script',
              'birthday-reminders',
              'chrome-extension',
              'floristone',
              'gifting',
              'google-calendar',
              'google-workspace-addon',
            ],
          },
        },
      ]);
      expect(mock.requests).toHaveLength(1);
      expect(mock.requests[0].method).toBe('GET');
    } finally {
      await mock.close();
    }
  });

  it('applies PATCH homepage and PUT topics payloads in apply mode', async () => {
    const mock = await startMockGitHubServer({
      liveHomepage: null,
      liveTopics: [],
    });

    try {
      const res = await runSyncCli(
        ['--config', REPO_METADATA_PATH, '--mode', 'apply', '--api-base', mock.baseUrl, '--json'],
        { GITHUB_TOKEN: 'test-pat-token' }
      );

      expect(res.status).toBe(0);
      expect(res.json?.ok).toBe(true);
      expect(res.json?.applied).toBe(true);
      expect(mock.requests).toHaveLength(3);

      expect(mock.requests[0]).toMatchObject({
        method: 'GET',
        url: '/repos/shahakz11/yearly-app',
        authorization: 'Bearer test-pat-token',
      });
      expect(mock.requests[1]).toMatchObject({
        method: 'PATCH',
        url: '/repos/shahakz11/yearly-app',
        authorization: 'Bearer test-pat-token',
        body: { homepage: 'https://yearly.click' },
      });
      expect(mock.requests[2]).toMatchObject({
        method: 'PUT',
        url: '/repos/shahakz11/yearly-app/topics',
        authorization: 'Bearer test-pat-token',
        body: {
          names: [
            'apps-script',
            'birthday-reminders',
            'chrome-extension',
            'floristone',
            'gifting',
            'google-calendar',
            'google-workspace-addon',
          ],
        },
      });
    } finally {
      await mock.close();
    }
  });

  it('only sends PUT topics when homepage is already in sync', async () => {
    const mock = await startMockGitHubServer({
      liveHomepage: 'https://yearly.click',
      liveTopics: ['google-calendar'],
    });

    try {
      const res = await runSyncCli(
        ['--config', REPO_METADATA_PATH, '--mode', 'apply', '--api-base', mock.baseUrl, '--json'],
        { GITHUB_TOKEN: 'test-pat-token' }
      );

      expect(res.status).toBe(0);
      expect(res.json?.ok).toBe(true);
      expect(res.json?.applied).toBe(true);
      expect(mock.requests.map((r) => `${r.method} ${r.url}`)).toEqual([
        'GET /repos/shahakz11/yearly-app',
        'PUT /repos/shahakz11/yearly-app/topics',
      ]);
    } finally {
      await mock.close();
    }
  });

  it('emits a warning and exits 0 on 403 permission error when --warn-on-permission-error is enabled', async () => {
    const mock = await startMockGitHubServer({
      liveHomepage: null,
      liveTopics: [],
      patchStatus: 403,
    });

    try {
      const strictRes = await runSyncCli(
        ['--config', REPO_METADATA_PATH, '--mode', 'apply', '--api-base', mock.baseUrl, '--json'],
        { GITHUB_TOKEN: 'readonly-pat' }
      );
      expect(strictRes.status).toBe(1);
      expect(strictRes.json?.permissionError).toBe(true);
      expect(strictRes.json?.errors?.[0]).toContain('STORE_RELEASE_RUNBOOK.md');

      const warnRes = await runSyncCli(
        [
          '--config',
          REPO_METADATA_PATH,
          '--mode',
          'apply',
          '--api-base',
          mock.baseUrl,
          '--warn-on-permission-error',
        ],
        { GITHUB_TOKEN: 'readonly-pat' }
      );
      expect(warnRes.status).toBe(0);
      expect(warnRes.stdout).toContain('::warning::');
      expect(warnRes.stdout).toContain('gh repo edit');
    } finally {
      await mock.close();
    }
  });

  it('references GITHUB_TOKEN and Governance GitHub App (not ADMIN_RULESET_TOKEN) on missing token or 403 GET error', async () => {
    const missingTokenMock = await startMockGitHubServer({
      liveHomepage: null,
      liveTopics: [],
    });

    try {
      const missingRes = await runSyncCli([
        '--config',
        REPO_METADATA_PATH,
        '--mode',
        'apply',
        '--api-base',
        missingTokenMock.baseUrl,
        '--json',
      ]);
      expect(missingRes.status).toBe(1);
      expect(missingRes.json?.permissionError).toBe(true);
      expect(missingRes.json?.errors?.[0]).toContain('GITHUB_TOKEN');
      expect(missingRes.json?.errors?.[0]).toContain('Governance GitHub App');
      expect(missingRes.json?.errors?.[0]).not.toContain('ADMIN_RULESET_TOKEN');
    } finally {
      await missingTokenMock.close();
    }

    const forbiddenGetMock = await startMockGitHubServer({
      liveHomepage: null,
      liveTopics: [],
      getStatus: 403,
    });

    try {
      const forbiddenRes = await runSyncCli(
        [
          '--config',
          REPO_METADATA_PATH,
          '--mode',
          'audit',
          '--api-base',
          forbiddenGetMock.baseUrl,
          '--json',
        ],
        { GITHUB_TOKEN: 'invalid-app-token' }
      );
      expect(forbiddenRes.status).toBe(1);
      expect(forbiddenRes.json?.permissionError).toBe(true);
      expect(forbiddenRes.json?.errors?.[0]).toContain('GITHUB_TOKEN');
      expect(forbiddenRes.json?.errors?.[0]).toContain('Governance GitHub App');
      expect(forbiddenRes.json?.errors?.[0]).not.toContain('ADMIN_RULESET_TOKEN');
    } finally {
      await forbiddenGetMock.close();
    }
  });

  it('enforces Governance GitHub App auth, least-privilege permissions, and read-only github.token fallback in sync-repo-metadata.yml', () => {
    const workflowPath = path.join(ROOT_DIR, '.github', 'workflows', 'sync-repo-metadata.yml');
    const workflowSrc = fs.readFileSync(workflowPath, 'utf8');

    expect(workflowSrc).toContain('vars.GOVERNANCE_APP_ID');
    expect(workflowSrc).toContain('secrets.GOVERNANCE_APP_PRIVATE_KEY');
    expect(workflowSrc).toContain(
      'actions/create-github-app-token@acaece7d8da19e4b5d04e168913c70a76932682e'
    );
    expect(workflowSrc).toContain(
      'permission-administration: ${{ steps.config.outputs.administration_permission }}'
    );
    expect(workflowSrc).toContain('administration_permission="write"');
    expect(workflowSrc).toContain('administration_permission="read"');
    expect(workflowSrc).toContain('GITHUB_TOKEN: ${{ steps.app-token.outputs.token }}');
    expect(workflowSrc).toContain('GITHUB_TOKEN: ${{ github.token }}');
    expect(workflowSrc).toContain('SYNC_MODE: ${{ steps.config.outputs.mode }}');
    expect(workflowSrc).toContain(
      '::warning::Governance GitHub App credentials are not configured (event=${EVENT_NAME}, requested mode=${SYNC_MODE})'
    );
    expect(workflowSrc).toContain('args=(--mode audit)');
    expect(workflowSrc).toContain('args+=(--warn-on-drift)');
    expect(workflowSrc).not.toContain('ADMIN_RULESET_TOKEN');
    expect(workflowSrc).not.toContain('--warn-on-permission-error');
  });

  it('writes the exact gh repo edit command to console logs and GITHUB_STEP_SUMMARY on drift and supports --warn-on-drift', async () => {
    const mock = await startMockGitHubServer({
      liveHomepage: null,
      liveTopics: [],
    });

    const auditSummaryFile = path.join(tmpDir, 'audit-summary.md');
    const warnSummaryFile = path.join(tmpDir, 'warn-summary.md');

    try {
      const auditRes = await runSyncCli(
        [
          '--config',
          REPO_METADATA_PATH,
          '--mode',
          'audit',
          '--api-base',
          mock.baseUrl,
          '--summary-file',
          auditSummaryFile,
        ],
        {}
      );
      expect(auditRes.status).toBe(1);
      expect(auditRes.stderr).toContain('Changed fields:');
      expect(auditRes.stderr).toContain('homepage: live=null -> desired=https://yearly.click');
      expect(auditRes.stderr).toContain(
        'topics: live=[(none)] -> desired=[apps-script, birthday-reminders, chrome-extension, floristone, gifting, google-calendar, google-workspace-addon]'
      );
      expect(auditRes.stderr).toContain('Manual CLI fallback:');
      expect(auditRes.stderr).toContain('gh repo edit shahakz11/yearly-app \\');
      expect(auditRes.stderr).toContain('--homepage https://yearly.click');

      const auditSummary = fs.readFileSync(auditSummaryFile, 'utf8');
      expect(auditSummary).toContain('### Manual CLI Fallback');
      expect(auditSummary).toContain('gh repo edit shahakz11/yearly-app \\');
      expect(auditSummary).toContain('--homepage https://yearly.click');
      for (const topic of [
        'apps-script',
        'birthday-reminders',
        'chrome-extension',
        'floristone',
        'gifting',
        'google-calendar',
        'google-workspace-addon',
      ]) {
        expect(auditRes.stderr).toContain(`--add-topic ${topic}`);
        expect(auditSummary).toContain(`--add-topic ${topic}`);
      }

      const warnRes = await runSyncCli(
        [
          '--config',
          REPO_METADATA_PATH,
          '--mode',
          'audit',
          '--warn-on-drift',
          '--api-base',
          mock.baseUrl,
          '--summary-file',
          warnSummaryFile,
        ],
        {}
      );
      expect(warnRes.status).toBe(0);
      expect(warnRes.stderr).toBe('');
      expect(warnRes.stdout).toContain('::warning::Metadata drift detected');
      expect(warnRes.stdout).toContain('Changed fields:');
      expect(warnRes.stdout).toContain('homepage: live=null -> desired=https://yearly.click');
      expect(warnRes.stdout).toContain('Manual CLI fallback:');
      expect(warnRes.stdout).toContain('gh repo edit shahakz11/yearly-app \\');
      expect(warnRes.stdout).toContain('--homepage https://yearly.click');
      const warnSummary = fs.readFileSync(warnSummaryFile, 'utf8');
      expect(warnSummary).toContain('gh repo edit shahakz11/yearly-app \\');
      expect(warnSummary).toContain('--homepage https://yearly.click');
    } finally {
      await mock.close();
    }
  });

  it('logs only changed fields in console output for partial drift (homepage-only and topics-only)', async () => {
    const homepageOnlyMock = await startMockGitHubServer({
      liveHomepage: null,
      liveTopics: [
        'GIFTING',
        'floristone',
        'apps-script',
        'birthday-reminders',
        'google-workspace-addon',
        'chrome-extension',
        'google-calendar',
      ],
    });

    try {
      const res = await runSyncCli([
        '--config',
        REPO_METADATA_PATH,
        '--mode',
        'audit',
        '--warn-on-drift',
        '--api-base',
        homepageOnlyMock.baseUrl,
      ]);
      expect(res.status).toBe(0);
      expect(res.stdout).toContain('Changed fields:');
      expect(res.stdout).toContain('  - homepage: live=null -> desired=https://yearly.click');
      expect(res.stdout).not.toContain('  - topics:');
      expect(res.stdout).toContain('gh repo edit shahakz11/yearly-app \\');
    } finally {
      await homepageOnlyMock.close();
    }

    const topicsOnlyMock = await startMockGitHubServer({
      liveHomepage: 'https://yearly.click',
      liveTopics: ['google-calendar'],
    });

    try {
      const res = await runSyncCli([
        '--config',
        REPO_METADATA_PATH,
        '--mode',
        'audit',
        '--api-base',
        topicsOnlyMock.baseUrl,
      ]);
      expect(res.status).toBe(1);
      expect(res.stderr).toContain('Changed fields:');
      expect(res.stderr).not.toContain('  - homepage:');
      expect(res.stderr).toContain(
        '  - topics: live=[google-calendar] -> desired=[apps-script, birthday-reminders, chrome-extension, floristone, gifting, google-calendar, google-workspace-addon]'
      );
      expect(res.stderr).toContain('gh repo edit shahakz11/yearly-app \\');
    } finally {
      await topicsOnlyMock.close();
    }
  });

  it('prints gh repo edit fallback on 401 and 403 permission errors without exposing token secrets', async () => {
    const secretToken = 'ghs_super_secret_token_do_not_leak';
    const unauthorizedMock = await startMockGitHubServer({
      liveHomepage: null,
      liveTopics: [],
      getStatus: 401,
    });
    const summaryFile = path.join(tmpDir, 'get-401-summary.md');

    try {
      const res = await runSyncCli(
        [
          '--config',
          REPO_METADATA_PATH,
          '--mode',
          'audit',
          '--api-base',
          unauthorizedMock.baseUrl,
          '--summary-file',
          summaryFile,
        ],
        { GITHUB_TOKEN: secretToken }
      );
      expect(res.status).toBe(1);
      expect(res.stderr).toContain('Manual CLI fallback:');
      expect(res.stderr).toContain('gh repo edit shahakz11/yearly-app \\');
      expect(res.stderr).toContain('--homepage https://yearly.click');
      expect(res.stderr).not.toContain(secretToken);
      expect(res.stdout).not.toContain(secretToken);

      const summary = fs.readFileSync(summaryFile, 'utf8');
      expect(summary).toContain('gh repo edit shahakz11/yearly-app \\');
      expect(summary).not.toContain(secretToken);
    } finally {
      await unauthorizedMock.close();
    }

    const forbiddenPatchMock = await startMockGitHubServer({
      liveHomepage: null,
      liveTopics: [],
      patchStatus: 403,
    });

    try {
      const res = await runSyncCli(
        [
          '--config',
          REPO_METADATA_PATH,
          '--mode',
          'apply',
          '--api-base',
          forbiddenPatchMock.baseUrl,
        ],
        { GITHUB_TOKEN: secretToken }
      );
      expect(res.status).toBe(1);
      expect(res.stderr).toContain('Changed fields:');
      expect(res.stderr).toContain('Manual CLI fallback:');
      expect(res.stderr).toContain('gh repo edit shahakz11/yearly-app \\');
      expect(res.stderr).not.toContain(secretToken);
      expect(res.stdout).not.toContain(secretToken);
    } finally {
      await forbiddenPatchMock.close();
    }
  });

  it('writes the exact gh repo edit command to GITHUB_STEP_SUMMARY on PATCH and GET permission errors', async () => {
    const patchMock = await startMockGitHubServer({
      liveHomepage: null,
      liveTopics: [],
      patchStatus: 403,
    });
    const patchSummaryFile = path.join(tmpDir, 'patch-403-summary.md');

    try {
      const patchRes = await runSyncCli(
        [
          '--config',
          REPO_METADATA_PATH,
          '--mode',
          'apply',
          '--api-base',
          patchMock.baseUrl,
          '--summary-file',
          patchSummaryFile,
        ],
        { GITHUB_TOKEN: 'readonly-token' }
      );
      expect(patchRes.status).toBe(1);
      const patchSummary = fs.readFileSync(patchSummaryFile, 'utf8');
      expect(patchSummary).toContain('### Manual CLI Fallback');
      expect(patchSummary).toContain('gh repo edit shahakz11/yearly-app \\');
      expect(patchSummary).toContain('--homepage https://yearly.click');
      expect(patchSummary).toContain('--add-topic google-calendar');
    } finally {
      await patchMock.close();
    }

    const getMock = await startMockGitHubServer({
      liveHomepage: null,
      liveTopics: [],
      getStatus: 403,
    });
    const getSummaryFile = path.join(tmpDir, 'get-403-summary.md');

    try {
      const getRes = await runSyncCli(
        [
          '--config',
          REPO_METADATA_PATH,
          '--mode',
          'audit',
          '--api-base',
          getMock.baseUrl,
          '--summary-file',
          getSummaryFile,
        ],
        { GITHUB_TOKEN: 'invalid-token' }
      );
      expect(getRes.status).toBe(1);
      const getSummary = fs.readFileSync(getSummaryFile, 'utf8');
      expect(getSummary).toContain('### Manual CLI Fallback');
      expect(getSummary).toContain('gh repo edit shahakz11/yearly-app \\');
      expect(getSummary).toContain('--homepage https://yearly.click');
      expect(getSummary).toContain('--add-topic gifting');
    } finally {
      await getMock.close();
    }
  });

  it('omits the Manual CLI Fallback block from GITHUB_STEP_SUMMARY when metadata is already in sync', async () => {
    const mock = await startMockGitHubServer({
      liveHomepage: 'https://yearly.click',
      liveTopics: [
        'google-calendar',
        'chrome-extension',
        'google-workspace-addon',
        'birthday-reminders',
        'apps-script',
        'floristone',
        'gifting',
      ],
    });
    const summaryFile = path.join(tmpDir, 'in-sync-summary.md');

    try {
      const res = await runSyncCli([
        '--config',
        REPO_METADATA_PATH,
        '--mode',
        'audit',
        '--api-base',
        mock.baseUrl,
        '--summary-file',
        summaryFile,
      ]);
      expect(res.status).toBe(0);
      expect(res.stdout).toContain('No drift detected');
      expect(res.stdout).not.toContain('Changed fields:');
      expect(res.stdout).not.toContain('gh repo edit');
      const summary = fs.readFileSync(summaryFile, 'utf8');
      expect(summary).toContain('In sync');
      expect(summary).not.toContain('gh repo edit');
    } finally {
      await mock.close();
    }
  });
});
