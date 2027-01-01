#!/usr/bin/env node
/**
 * Declarative GitHub repository metadata auditor & sync tool.
 *
 * Compares `.github/repository-metadata.json` (`homepage` and `topics`) against
 * the live GitHub repository API and supports `--mode audit`, `--mode apply`,
 * and `--dry-run`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_CONFIG_PATH = path.join(DEFAULT_ROOT_DIR, '.github', 'repository-metadata.json');
const DEFAULT_REPO = 'shahakz11/yearly-app';
const DEFAULT_API_BASE = 'https://api.github.com';
const RUNBOOK_FALLBACK_HINT =
  "See internal-docs/STORE_RELEASE_RUNBOOK.md for the manual 'gh repo edit' fallback.";

export const MAX_GITHUB_TOPICS = 20;
export const TOPIC_PATTERN = /^[a-z0-9][a-z0-9-]{0,49}$/;

/**
 * Normalize an array of topic names for order- and case-insensitive comparison.
 */
export function normalizeTopics(topics) {
  if (!Array.isArray(topics)) {
    return [];
  }
  const unique = new Set();
  for (const raw of topics) {
    if (typeof raw !== 'string') continue;
    const normalized = raw.trim().toLowerCase();
    if (normalized) {
      unique.add(normalized);
    }
  }
  return [...unique].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Validate declarative repository metadata against GitHub requirements.
 */
export function validateMetadata(metadata) {
  const errors = [];

  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return {
      valid: false,
      errors: ['Repository metadata must be a JSON object with "homepage" and "topics".'],
      normalized: null,
    };
  }

  let normalizedHomepage = '';
  if (typeof metadata.homepage !== 'string' || metadata.homepage.trim().length === 0) {
    errors.push('Field "homepage" must be a non-empty HTTPS URL string.');
  } else {
    const trimmed = metadata.homepage.trim();
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:') {
        errors.push(`Field "homepage" must use HTTPS (received "${parsed.protocol}").`);
      } else if (!parsed.hostname) {
        errors.push('Field "homepage" must include a valid hostname.');
      } else {
        normalizedHomepage = trimmed;
      }
    } catch {
      errors.push(`Field "homepage" is not a valid URL: "${metadata.homepage}".`);
    }
  }

  if (!Array.isArray(metadata.topics)) {
    errors.push('Field "topics" must be an array of GitHub topic strings.');
  } else {
    if (metadata.topics.length > MAX_GITHUB_TOPICS) {
      errors.push(
        `Field "topics" contains ${metadata.topics.length} items, exceeding GitHub's maximum of ${MAX_GITHUB_TOPICS}.`
      );
    }
    const seen = new Set();
    for (let i = 0; i < metadata.topics.length; i += 1) {
      const topic = metadata.topics[i];
      if (typeof topic !== 'string') {
        errors.push(`Topic at index ${i} must be a string.`);
        continue;
      }
      if (!TOPIC_PATTERN.test(topic)) {
        errors.push(
          `Invalid topic "${topic}": topics must be 1–50 characters of lowercase alphanumeric characters and hyphens, starting with an alphanumeric character.`
        );
        continue;
      }
      if (seen.has(topic)) {
        errors.push(`Duplicate topic "${topic}" found in metadata configuration.`);
        continue;
      }
      seen.add(topic);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    normalized:
      errors.length === 0
        ? {
            homepage: normalizedHomepage,
            topics: normalizeTopics(metadata.topics),
          }
        : null,
  };
}

/**
 * Compute drift between desired declarative metadata and live GitHub API data.
 */
export function computeMetadataDrift(desired, live) {
  const desiredHomepage = String(desired.homepage).trim();
  const liveHomepage = typeof live?.homepage === 'string' ? live.homepage.trim() : '';
  const homepageChanged = desiredHomepage !== liveHomepage;

  const desiredTopics = normalizeTopics(desired.topics);
  const liveTopics = normalizeTopics(Array.isArray(live?.topics) ? live.topics : []);
  const topicsChanged =
    desiredTopics.length !== liveTopics.length ||
    desiredTopics.some((topic, idx) => topic !== liveTopics[idx]);

  return {
    hasDrift: homepageChanged || topicsChanged,
    homepageChanged,
    topicsChanged,
    desired: {
      homepage: desiredHomepage,
      topics: desiredTopics,
    },
    live: {
      homepage: liveHomepage || null,
      topics: liveTopics,
    },
  };
}

/**
 * Parse CLI arguments.
 */
export function parseArgs(argv) {
  const options = {
    mode: 'audit',
    dryRun: false,
    configPath: DEFAULT_CONFIG_PATH,
    repo: process.env.GITHUB_REPOSITORY || DEFAULT_REPO,
    apiBase: process.env.GITHUB_API_URL || DEFAULT_API_BASE,
    warnOnPermissionError: false,
    warnOnDrift: false,
    json: false,
    summaryFile: process.env.GITHUB_STEP_SUMMARY || '',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--mode' && argv[i + 1]) {
      options.mode = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--mode=')) {
      options.mode = arg.slice('--mode='.length);
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg.startsWith('--dry-run=')) {
      options.dryRun = arg.slice('--dry-run='.length) === 'true';
    } else if (arg === '--config' && argv[i + 1]) {
      options.configPath = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--config=')) {
      options.configPath = path.resolve(arg.slice('--config='.length));
    } else if (arg === '--repo' && argv[i + 1]) {
      options.repo = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--repo=')) {
      options.repo = arg.slice('--repo='.length);
    } else if (arg === '--api-base' && argv[i + 1]) {
      options.apiBase = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--api-base=')) {
      options.apiBase = arg.slice('--api-base='.length);
    } else if (arg === '--warn-on-permission-error') {
      options.warnOnPermissionError = true;
    } else if (arg === '--warn-on-drift') {
      options.warnOnDrift = true;
    } else if (arg === '--json') {
      options.json = true;
    } else if (arg === '--summary-file' && argv[i + 1]) {
      options.summaryFile = path.resolve(argv[i + 1]);
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (options.mode !== 'audit' && options.mode !== 'apply') {
    throw new Error(`Invalid --mode "${options.mode}". Expected "audit" or "apply".`);
  }

  return options;
}

function parseRepoSlug(repoSlug) {
  const parts = String(repoSlug || '').split('/');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error(`Invalid --repo "${repoSlug}". Expected "owner/repo" format.`);
  }
  return { owner: parts[0], repo: parts[1] };
}

async function githubApiRequest({ apiBase, method, endpoint, token, body, fetchImpl = fetch }) {
  const base = apiBase.replace(/\/+$/, '');
  const url = `${base}${endpoint}`;
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'yearly-repo-metadata-sync',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const init = { method, headers };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  const response = await fetchImpl(url, init);
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!response.ok) {
    const apiMessage =
      data && typeof data === 'object' && 'message' in data ? data.message : response.statusText;
    const err = new Error(
      `GitHub API ${method} ${endpoint} failed (${response.status}): ${apiMessage}`
    );
    err.status = response.status;
    err.apiMessage = apiMessage;
    throw err;
  }

  return data;
}

/**
 * Audit or apply declarative GitHub repository metadata.
 */
export async function syncRepoMetadata({
  mode = 'audit',
  dryRun = false,
  configPath = DEFAULT_CONFIG_PATH,
  repo = DEFAULT_REPO,
  apiBase = DEFAULT_API_BASE,
  token = process.env.GITHUB_TOKEN || '',
  fetchImpl = fetch,
} = {}) {
  const { owner, repo: repoName } = parseRepoSlug(repo);

  let rawConfig;
  try {
    rawConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (err) {
    return {
      ok: false,
      mode,
      dryRun,
      repo,
      hasDrift: false,
      applied: false,
      permissionError: false,
      errors: [`Failed to read metadata config at ${configPath}: ${err.message}`],
      requests: [],
    };
  }

  const validation = validateMetadata(rawConfig);
  if (!validation.valid) {
    return {
      ok: false,
      mode,
      dryRun,
      repo,
      hasDrift: false,
      applied: false,
      permissionError: false,
      errors: validation.errors,
      requests: [],
    };
  }

  const desired = validation.normalized;
  let liveRepo;
  try {
    liveRepo = await githubApiRequest({
      apiBase,
      method: 'GET',
      endpoint: `/repos/${owner}/${repoName}`,
      token,
      fetchImpl,
    });
  } catch (err) {
    const isPermissionError = err.status === 401 || err.status === 403;
    return {
      ok: false,
      mode,
      dryRun,
      repo,
      hasDrift: false,
      applied: false,
      permissionError: isPermissionError,
      status: err.status || null,
      errors: [
        isPermissionError
          ? `${err.message}. Ensure GITHUB_TOKEN (minted by the Governance GitHub App) has Repository Administration (Read and write) permission. ${RUNBOOK_FALLBACK_HINT}`
          : err.message,
      ],
      requests: [],
    };
  }

  const drift = computeMetadataDrift(desired, liveRepo);

  if (!drift.hasDrift) {
    return {
      ok: true,
      mode,
      dryRun,
      repo,
      hasDrift: false,
      applied: false,
      permissionError: false,
      drift,
      requests: [],
      message: `No drift detected: live metadata for ${repo} matches ${path.basename(configPath)}.`,
    };
  }

  const plannedRequests = [];
  if (drift.homepageChanged) {
    plannedRequests.push({
      method: 'PATCH',
      endpoint: `/repos/${owner}/${repoName}`,
      body: { homepage: drift.desired.homepage },
    });
  }
  if (drift.topicsChanged) {
    plannedRequests.push({
      method: 'PUT',
      endpoint: `/repos/${owner}/${repoName}/topics`,
      body: { names: drift.desired.topics },
    });
  }

  if (mode === 'audit') {
    return {
      ok: false,
      mode,
      dryRun,
      repo,
      hasDrift: true,
      applied: false,
      permissionError: false,
      drift,
      requests: plannedRequests,
      message: `Metadata drift detected for ${repo}. Run with --mode apply (or use 'gh repo edit') to reconcile.`,
    };
  }

  if (dryRun) {
    return {
      ok: true,
      mode,
      dryRun: true,
      repo,
      hasDrift: true,
      applied: false,
      permissionError: false,
      drift,
      requests: plannedRequests,
      message: `[dry-run] Would apply ${plannedRequests.length} metadata update(s) to ${repo}.`,
    };
  }

  if (!token) {
    return {
      ok: false,
      mode,
      dryRun: false,
      repo,
      hasDrift: true,
      applied: false,
      permissionError: true,
      drift,
      requests: plannedRequests,
      errors: [
        `Missing GitHub token (GITHUB_TOKEN, minted by the Governance GitHub App) required for --mode apply. ${RUNBOOK_FALLBACK_HINT}`,
      ],
    };
  }

  const appliedRequests = [];
  try {
    for (const req of plannedRequests) {
      await githubApiRequest({
        apiBase,
        method: req.method,
        endpoint: req.endpoint,
        token,
        body: req.body,
        fetchImpl,
      });
      appliedRequests.push(req);
    }
  } catch (err) {
    const isPermissionError = err.status === 401 || err.status === 403;
    return {
      ok: false,
      mode,
      dryRun: false,
      repo,
      hasDrift: true,
      applied: false,
      permissionError: isPermissionError,
      status: err.status || null,
      drift,
      requests: appliedRequests,
      errors: [
        isPermissionError
          ? `${err.message}. Token lacks Repository Administration (Read and write) permission. ${RUNBOOK_FALLBACK_HINT}`
          : err.message,
      ],
    };
  }

  return {
    ok: true,
    mode,
    dryRun: false,
    repo,
    hasDrift: true,
    applied: true,
    permissionError: false,
    drift,
    requests: appliedRequests,
    message: `Successfully synced repository metadata for ${repo} (${appliedRequests.length} API request(s)).`,
  };
}

/**
 * Format the concrete `gh repo edit` fallback command from declarative metadata.
 */
export function formatGhRepoEditCommand(repo, desired) {
  if (!repo || !desired?.homepage) {
    return '';
  }
  const topics = normalizeTopics(desired.topics);
  const parts = [`gh repo edit ${repo}`, `  --homepage ${desired.homepage}`];
  for (const topic of topics) {
    parts.push(`  --add-topic ${topic}`);
  }
  return parts.join(' \\\n');
}

function resolveDesiredMetadata(result, configPath = DEFAULT_CONFIG_PATH) {
  if (result.drift?.desired) {
    return result.drift.desired;
  }
  if (configPath && fs.existsSync(configPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      const validated = validateMetadata(raw);
      if (validated.valid) {
        return validated.normalized;
      }
    } catch {
      // Ignore config read errors here; already reported in result.errors.
    }
  }
  return null;
}

/**
 * Format actionable changed-field details and manual `gh repo edit` fallback
 * instructions for console logs.
 */
export function formatDriftConsoleDetails(result, configPath = DEFAULT_CONFIG_PATH) {
  const lines = [];

  if (result.drift?.hasDrift && !result.applied) {
    lines.push('Changed fields:');
    if (result.drift.homepageChanged) {
      lines.push(
        `  - homepage: live=${result.drift.live.homepage ?? 'null'} -> desired=${result.drift.desired.homepage}`
      );
    }
    if (result.drift.topicsChanged) {
      lines.push(
        `  - topics: live=[${result.drift.live.topics.join(', ') || '(none)'}] -> desired=[${result.drift.desired.topics.join(', ')}]`
      );
    }
  }

  if (result.permissionError || (result.hasDrift && !result.applied)) {
    const desired = resolveDesiredMetadata(result, configPath);
    const ghCommand = formatGhRepoEditCommand(result.repo, desired);
    if (ghCommand) {
      lines.push('Manual CLI fallback:');
      lines.push(ghCommand);
    }
  }

  return lines.join('\n');
}

export function writeStepSummary(summaryFile, result, configPath = DEFAULT_CONFIG_PATH) {
  if (!summaryFile) return;
  const lines = ['## GitHub Repository Metadata Sync', ''];
  lines.push(`- **Repository:** \`${result.repo}\``);
  lines.push(`- **Mode:** \`${result.mode}\` (dry-run: \`${result.dryRun}\`)`);
  if (result.permissionError) {
    lines.push(`- **Status:** Warning (insufficient token permissions)`);
    lines.push('');
    lines.push(`> ${result.errors?.[0] || RUNBOOK_FALLBACK_HINT}`);
  } else if (!result.hasDrift && result.ok) {
    lines.push('- **Status:** In sync');
  } else if (result.applied) {
    lines.push('- **Status:** Synced');
  } else if (result.dryRun && result.hasDrift) {
    lines.push('- **Status:** Drift detected (dry-run preview)');
  } else if (result.hasDrift) {
    lines.push('- **Status:** Drift detected');
  } else {
    lines.push('- **Status:** Failed');
  }

  if (result.drift) {
    lines.push('');
    lines.push('| Field | Live | Desired | Changed |');
    lines.push('|---|---|---|---|');
    lines.push(
      `| \`homepage\` | \`${result.drift.live.homepage ?? 'null'}\` | \`${result.drift.desired.homepage}\` | ${result.drift.homepageChanged ? 'Yes' : 'No'} |`
    );
    lines.push(
      `| \`topics\` | \`${result.drift.live.topics.join(', ') || '(none)'}\` | \`${result.drift.desired.topics.join(', ')}\` | ${result.drift.topicsChanged ? 'Yes' : 'No'} |`
    );
  }

  if (result.permissionError || (result.hasDrift && !result.applied)) {
    const desired = resolveDesiredMetadata(result, configPath);
    const ghCommand = formatGhRepoEditCommand(result.repo, desired);
    if (ghCommand) {
      lines.push('');
      lines.push('### Manual CLI Fallback');
      lines.push('');
      lines.push('```bash');
      lines.push(ghCommand);
      lines.push('```');
    }
  }

  lines.push('');
  fs.appendFileSync(summaryFile, `${lines.join('\n')}\n`, 'utf8');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }

  const result = await syncRepoMetadata(options);
  writeStepSummary(options.summaryFile, result, options.configPath);

  const isNonBlockingDriftWarning =
    options.warnOnDrift &&
    options.mode === 'audit' &&
    result.hasDrift &&
    !result.permissionError &&
    !(result.errors && result.errors.length > 0);
  const driftConsoleDetails = formatDriftConsoleDetails(result, options.configPath);

  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.permissionError && options.warnOnPermissionError) {
    console.log(`::warning::${result.errors[0]}`);
    if (driftConsoleDetails) {
      console.log(driftConsoleDetails);
    }
  } else if (isNonBlockingDriftWarning) {
    console.log(`::warning::${result.message}`);
    if (driftConsoleDetails) {
      console.log(driftConsoleDetails);
    }
  } else if (!result.ok) {
    const details = result.errors?.length ? result.errors.join('\n') : result.message;
    console.error(`✗ ${details}`);
    if (driftConsoleDetails) {
      console.error(driftConsoleDetails);
    }
  } else {
    console.log(`✓ ${result.message}`);
    if (driftConsoleDetails) {
      console.log(driftConsoleDetails);
    }
  }

  if ((result.permissionError && options.warnOnPermissionError) || isNonBlockingDriftWarning) {
    process.exit(0);
  }
  process.exit(result.ok ? 0 : 1);
}
