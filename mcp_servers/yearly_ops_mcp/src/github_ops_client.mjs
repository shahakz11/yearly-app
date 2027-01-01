import { mapWithConcurrency } from './concurrency.mjs';
import { getGitHubToken, getYearlyConstants } from './google_auth.mjs';
import { safeFetch, UrlValidationError } from './url_guard.mjs';

const CHECK_EXTERNAL_URLS_CONCURRENCY = 5;
const DEFAULT_CHECK_EXTERNAL_URLS_TIMEOUT_MS = 10_000;
const HEAD_FALLBACK_STATUSES = new Set([405, 501]);

function requireGitHubHeaders() {
  const token = getGitHubToken();
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'YearlyOpsMCP/1.0',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function githubFetch(path, options = {}, { requireAuth = false } = {}) {
  const token = getGitHubToken();
  if (requireAuth && !token) {
    throw new Error(
      'GITHUB_TOKEN is not configured on yearly-ops-mcp. Run scripts/setup_yearly_mcp_from_local.py to sync your GitHub token.',
    );
  }
  const { githubRepo } = getYearlyConstants();
  const url = path.startsWith('http')
    ? path
    : `https://api.github.com/repos/${githubRepo}${path.startsWith('/') ? '' : '/'}${path}`;

  const resp = await fetch(url, {
    ...options,
    headers: {
      ...requireGitHubHeaders(),
      ...(options.headers || {}),
    },
  });
  const text = await resp.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  if (!resp.ok) {
    const msg = json?.message || text.slice(0, 400);
    throw new Error(`GitHub API error (HTTP ${resp.status}): ${msg}`);
  }
  return json;
}

export async function githubListWorkflowRuns({
  workflow = 'deploy.yml',
  limit = 10,
  status,
  branch,
  event,
} = {}) {
  const clamped = Math.min(Math.max(1, Number(limit) || 10), 30);
  const params = new URLSearchParams({ per_page: String(clamped) });
  if (status) params.set('status', status);
  if (branch) params.set('branch', branch);
  if (event) params.set('event', event);
  const endpoint =
    workflow && workflow !== 'all'
      ? `/actions/workflows/${encodeURIComponent(workflow)}/runs?${params}`
      : `/actions/runs?${params}`;

  const data = await githubFetch(endpoint);
  return {
    repo: getYearlyConstants().githubRepo,
    workflow,
    runs: (data.workflow_runs || []).map((r) => ({
      id: r.id,
      name: r.name,
      event: r.event,
      branch: r.head_branch,
      sha: r.head_sha?.slice(0, 8),
      status: r.status,
      conclusion: r.conclusion,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      htmlUrl: r.html_url,
    })),
  };
}

export async function githubGetWorkflowRun(runId) {
  const r = await githubFetch(`/actions/runs/${encodeURIComponent(String(runId))}`);
  return {
    id: r.id,
    name: r.name,
    event: r.event,
    branch: r.head_branch,
    sha: r.head_sha?.slice(0, 8),
    status: r.status,
    conclusion: r.conclusion,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    htmlUrl: r.html_url,
  };
}

export async function githubGetRunJobs(runId) {
  const data = await githubFetch(`/actions/runs/${encodeURIComponent(String(runId))}/jobs`);
  return {
    runId,
    jobs: (data.jobs || []).map((j) => ({
      id: j.id,
      name: j.name,
      status: j.status,
      conclusion: j.conclusion,
      startedAt: j.started_at,
      completedAt: j.completed_at,
      htmlUrl: j.html_url,
      failedSteps: (j.steps || [])
        .filter((s) => s.conclusion && s.conclusion !== 'success' && s.conclusion !== 'skipped')
        .map((s) => ({ number: s.number, name: s.name, conclusion: s.conclusion })),
    })),
  };
}

export async function githubCheckDeploySecrets() {
  const data = await githubFetch('/actions/secrets', {}, { requireAuth: true });
  const configuredNames = new Set((data.secrets || []).map((s) => s.name));
  const required = {
    gasDeploy: ['CLASPRC_JSON'],
    cwsDeploy: ['CWS_CLIENT_ID', 'CWS_CLIENT_SECRET', 'CWS_REFRESH_TOKEN', 'CWS_EXTENSION_ID'],
  };
  return {
    repo: getYearlyConstants().githubRepo,
    configuredSecretNames: [...configuredNames].sort(),
    gasAutoDeployReady: required.gasDeploy.every((k) => configuredNames.has(k)),
    cwsAutoDeployReady: required.cwsDeploy.every((k) => configuredNames.has(k)),
    missingForGas: required.gasDeploy.filter((k) => !configuredNames.has(k)),
    missingForCws: required.cwsDeploy.filter((k) => !configuredNames.has(k)),
  };
}

export async function githubTriggerDeployWorkflow({
  ref = 'main',
  dryRun = true,
  confirm = false,
} = {}) {
  const { githubRepo } = getYearlyConstants();
  if (dryRun || !confirm) {
    const secretsStatus = await githubCheckDeploySecrets().catch((err) => ({
      error: err.message,
    }));
    return {
      dryRun: true,
      dispatched: false,
      repo: githubRepo,
      workflow: '.github/workflows/deploy.yml',
      ref,
      note: 'Dry-run preview only. Pass dry_run=false and confirm=true to dispatch deploy.yml (which runs CI + Lint + GitHub Pages + Chrome Extension + GAS deploy gates).',
      secretsStatus,
    };
  }

  await githubFetch(
    '/actions/workflows/deploy.yml/dispatches',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref }),
    },
    { requireAuth: true },
  );

  return {
    dryRun: false,
    dispatched: true,
    repo: githubRepo,
    workflow: '.github/workflows/deploy.yml',
    ref,
    actionsUrl: `https://github.com/${githubRepo}/actions/workflows/deploy.yml`,
  };
}

export async function githubReadRepoFile(filePath, ref = 'main') {
  const data = await githubFetch(
    `/contents/${filePath.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`,
  );
  const content = data.content ? Buffer.from(data.content, 'base64').toString('utf8') : '';
  return {
    path: data.path,
    sha: data.sha,
    size: data.size,
    content,
  };
}

export async function githubDownloadArtifactZip(artifactId) {
  const token = getGitHubToken();
  if (!token) {
    throw new Error('GITHUB_TOKEN is required to download GitHub Actions artifacts.');
  }
  const { githubRepo } = getYearlyConstants();
  const resp = await fetch(
    `https://api.github.com/repos/${githubRepo}/actions/artifacts/${encodeURIComponent(String(artifactId))}/zip`,
    {
      headers: requireGitHubHeaders(),
      redirect: 'follow',
    },
  );
  if (!resp.ok) {
    throw new Error(`Failed to download GitHub artifact ${artifactId} (HTTP ${resp.status})`);
  }
  return Buffer.from(await resp.arrayBuffer());
}

export async function githubListArtifactsForRun(runId) {
  const data = await githubFetch(
    `/actions/runs/${encodeURIComponent(String(runId))}/artifacts`,
    {},
    { requireAuth: true },
  );
  return data.artifacts || [];
}

export async function checkExternalUrls(urls, fetchOptions = {}) {
  const options = fetchOptions || {};
  const { method: callerMethod, ...restFetchOptions } = options;
  const hasExplicitMethod =
    callerMethod !== undefined && callerMethod !== null && String(callerMethod).trim() !== '';
  const initialMethod = hasExplicitMethod ? callerMethod : 'HEAD';
  const totalTimeoutMs =
    typeof restFetchOptions.timeoutMs === 'number' &&
    Number.isFinite(restFetchOptions.timeoutMs) &&
    restFetchOptions.timeoutMs > 0
      ? restFetchOptions.timeoutMs
      : DEFAULT_CHECK_EXTERNAL_URLS_TIMEOUT_MS;

  const results = await mapWithConcurrency(
    urls.slice(0, 20),
    CHECK_EXTERNAL_URLS_CONCURRENCY,
    async (url) => {
      const start = Date.now();
      try {
        let { response: resp, finalUrl } = await safeFetch(url, {
          headers: { 'User-Agent': 'YearlyOpsMCP/1.0' },
          ...restFetchOptions,
          method: initialMethod,
        });
        await resp.body?.cancel?.().catch(() => {});

        if (!hasExplicitMethod && HEAD_FALLBACK_STATUSES.has(resp.status)) {
          const remainingTimeoutMs = totalTimeoutMs - (Date.now() - start);
          if (remainingTimeoutMs <= 0) {
            throw new Error(`Request timed out after ${totalTimeoutMs}ms.`);
          }
          ({ response: resp, finalUrl } = await safeFetch(url, {
            headers: { 'User-Agent': 'YearlyOpsMCP/1.0' },
            ...restFetchOptions,
            method: 'GET',
            timeoutMs: remainingTimeoutMs,
          }));
          await resp.body?.cancel?.().catch(() => {});
        }

        return {
          url,
          finalUrl,
          status: resp.status,
          ok: resp.ok,
          latencyMs: Date.now() - start,
        };
      } catch (err) {
        const blocked = err instanceof UrlValidationError;
        return {
          url,
          ok: false,
          blocked,
          latencyMs: Date.now() - start,
          error: err?.message || 'Outbound URL check failed.',
        };
      }
    },
  );
  return { checkedAtUtc: new Date().toISOString(), results };
}
