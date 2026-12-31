#!/usr/bin/env node
/**
 * Idempotent local bootstrap script for repository governance on GitHub.
 *
 * Uses the authenticated local `gh` CLI to:
 *   1. Validate and apply `.github/rulesets/main-branch-protection.json` (POST or PUT)
 *   2. Warn if overlapping classic branch protection is active on `main`
 *   3. Validate and apply `.github/repository-metadata.json` (`homepage` and `topics`)
 *   4. Store `vars.GOVERNANCE_APP_ID` and `secrets.GOVERNANCE_APP_PRIVATE_KEY`
 *      (PEM key is piped via stdin and is NEVER logged, printed, or passed as a CLI arg)
 *   5. Dispatch dry-run verification workflows for all three governance workflows:
 *      - sync_branch_protection.yml (mode=audit, dry_run=true)
 *      - sync-repo-metadata.yml (mode=audit, dry_run=true)
 *      - auto-update-prs.yml (dry_run=true)
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateMetadata } from './sync-repo-metadata.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_RULESET_PATH = path.join(
  DEFAULT_ROOT_DIR,
  '.github',
  'rulesets',
  'main-branch-protection.json'
);
const DEFAULT_METADATA_PATH = path.join(DEFAULT_ROOT_DIR, '.github', 'repository-metadata.json');
const DEFAULT_REPO = 'shahakz11/yearly-app';

export const GOVERNANCE_WORKFLOW_DISPATCHES = [
  {
    workflow: 'sync_branch_protection.yml',
    inputs: { mode: 'audit', dry_run: 'true' },
  },
  {
    workflow: 'sync-repo-metadata.yml',
    inputs: { mode: 'audit', dry_run: 'true' },
  },
  {
    workflow: 'auto-update-prs.yml',
    inputs: { dry_run: 'true' },
  },
];

const USAGE_TEXT = `Usage: node scripts/bootstrap-governance.mjs [options]

Options:
  --app-id <id>                GitHub App ID for vars.GOVERNANCE_APP_ID
                               (or env GOVERNANCE_APP_ID)
  --private-key-file <path>    Path to GitHub App PEM private key file for
                               secrets.GOVERNANCE_APP_PRIVATE_KEY
                               (or env GOVERNANCE_APP_PRIVATE_KEY_FILE)
  --repo <owner/repo>          Target GitHub repository (default: ${DEFAULT_REPO})
  --ruleset <path>             Path to ruleset JSON
                               (default: .github/rulesets/main-branch-protection.json)
  --metadata <path>            Path to repository metadata JSON
                               (default: .github/repository-metadata.json)
  --dry-run                    Validate ruleset, metadata & inputs and preview actions without mutating GitHub
  --skip-workflows             Skip dispatching dry-run verification workflows
  --gh-bin <path>              Override gh CLI executable path (default: gh)
  --json                       Output structured JSON summary
  --help, -h                   Show this help message
`;

/**
 * Parse CLI arguments for the governance bootstrap script.
 */
export function parseArgs(argv) {
  const options = {
    repo: process.env.GITHUB_REPOSITORY || DEFAULT_REPO,
    rulesetPath: DEFAULT_RULESET_PATH,
    metadataPath: DEFAULT_METADATA_PATH,
    appId: process.env.GOVERNANCE_APP_ID || '',
    privateKeyFile: process.env.GOVERNANCE_APP_PRIVATE_KEY_FILE || '',
    dryRun: false,
    skipWorkflows: false,
    ghBin: process.env.GH_BIN || 'gh',
    json: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg.startsWith('--dry-run=')) {
      options.dryRun = arg.slice('--dry-run='.length) === 'true';
    } else if (arg === '--skip-workflows') {
      options.skipWorkflows = true;
    } else if (arg === '--json') {
      options.json = true;
    } else if (arg === '--repo' && argv[i + 1]) {
      options.repo = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--repo=')) {
      options.repo = arg.slice('--repo='.length);
    } else if (arg === '--ruleset' && argv[i + 1]) {
      options.rulesetPath = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--ruleset=')) {
      options.rulesetPath = path.resolve(arg.slice('--ruleset='.length));
    } else if (arg === '--metadata' && argv[i + 1]) {
      options.metadataPath = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--metadata=')) {
      options.metadataPath = path.resolve(arg.slice('--metadata='.length));
    } else if (arg === '--app-id' && argv[i + 1]) {
      options.appId = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--app-id=')) {
      options.appId = arg.slice('--app-id='.length);
    } else if (arg === '--private-key-file' && argv[i + 1]) {
      options.privateKeyFile = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--private-key-file=')) {
      options.privateKeyFile = path.resolve(arg.slice('--private-key-file='.length));
    } else if (arg === '--gh-bin' && argv[i + 1]) {
      options.ghBin = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--gh-bin=')) {
      options.ghBin = arg.slice('--gh-bin='.length);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

export function parseRepoSlug(repoSlug) {
  const parts = String(repoSlug || '').split('/');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error(`Invalid --repo "${repoSlug}". Expected "owner/repo" format.`);
  }
  return { owner: parts[0], repo: parts[1] };
}

/**
 * Validate a GitHub repository ruleset JSON payload.
 */
export function validateRuleset(ruleset) {
  const errors = [];

  if (!ruleset || typeof ruleset !== 'object' || Array.isArray(ruleset)) {
    return {
      valid: false,
      errors: ['Ruleset configuration must be a JSON object.'],
    };
  }

  if (typeof ruleset.name !== 'string' || ruleset.name.trim().length === 0) {
    errors.push('Ruleset field "name" must be a non-empty string.');
  }

  if (ruleset.target !== 'branch' && ruleset.target !== 'tag') {
    errors.push(`Ruleset field "target" must be "branch" or "tag" (received "${ruleset.target}").`);
  }

  if (!['active', 'disabled', 'evaluate'].includes(ruleset.enforcement)) {
    errors.push(
      `Ruleset field "enforcement" must be "active", "disabled", or "evaluate" (received "${ruleset.enforcement}").`
    );
  }

  const includes = ruleset.conditions?.ref_name?.include;
  if (!Array.isArray(includes) || includes.length === 0) {
    errors.push('Ruleset field "conditions.ref_name.include" must be a non-empty array of refs.');
  }

  if (!Array.isArray(ruleset.rules) || ruleset.rules.length === 0) {
    errors.push('Ruleset field "rules" must be a non-empty array of rule definitions.');
  } else {
    for (let i = 0; i < ruleset.rules.length; i += 1) {
      const rule = ruleset.rules[i];
      if (!rule || typeof rule !== 'object' || typeof rule.type !== 'string' || !rule.type.trim()) {
        errors.push(`Ruleset rule at index ${i} must be an object with a non-empty "type".`);
      }
    }
    const statusChecksRule = ruleset.rules.find((r) => r?.type === 'required_status_checks');
    if (statusChecksRule) {
      const checks = statusChecksRule.parameters?.required_status_checks;
      if (!Array.isArray(checks) || checks.length === 0) {
        errors.push(
          'Ruleset "required_status_checks" rule must specify a non-empty "parameters.required_status_checks" array.'
        );
      } else {
        for (let i = 0; i < checks.length; i += 1) {
          if (typeof checks[i]?.context !== 'string' || !checks[i].context.trim()) {
            errors.push(
              `Ruleset required_status_checks[${i}] must define a non-empty "context" string.`
            );
          }
          if (!Number.isInteger(checks[i]?.integration_id) || checks[i].integration_id <= 0) {
            errors.push(
              `Ruleset required_status_checks[${i}] must define a positive integer "integration_id" (e.g., 15368 for GitHub Actions).`
            );
          }
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Validate a GitHub App numeric ID.
 */
export function validateAppId(appId) {
  const trimmed = String(appId || '').trim();
  if (!/^\d+$/.test(trimmed) || trimmed === '0') {
    return {
      valid: false,
      error: 'Invalid --app-id: expected a positive numeric GitHub App ID.',
    };
  }
  return { valid: true, value: trimmed };
}

/**
 * Validate a PEM private key string without echoing its contents.
 */
export function validatePrivateKeyPem(pemText) {
  if (typeof pemText !== 'string' || pemText.trim().length === 0) {
    return {
      valid: false,
      error: 'Private key file is empty.',
    };
  }
  const hasHeader = /-----BEGIN (?:RSA |EC |PKCS8 )?PRIVATE KEY-----/.test(pemText);
  const hasFooter = /-----END (?:RSA |EC |PKCS8 )?PRIVATE KEY-----/.test(pemText);
  if (!hasHeader || !hasFooter) {
    return {
      valid: false,
      error:
        'Private key file does not appear to be a valid PEM private key (missing BEGIN/END PRIVATE KEY markers).',
    };
  }
  return { valid: true };
}

/**
 * Detect whether a `gh` CLI error indicates missing authentication or insufficient admin scope.
 */
export function isAdminScopeError(errorMessage) {
  const text = String(errorMessage || '');
  return /(?:HTTP\s+(?:401|403)|status\s+(?:401|403)|403\s+Forbidden|401\s+Unauthorized|Resource not accessible|Must have admin rights|not logged into|requires?\s+admin|insufficient\s+scopes?|missing\s+required\s+scopes?|admin:org|administration)/i.test(
    text
  );
}

/**
 * Format actionable remediation instructions when `gh` is unauthenticated or lacks admin scope.
 */
export function formatRemediationSteps(repo) {
  return [
    'Remediation steps for GitHub CLI authentication / admin permissions:',
    '  1. Confirm you are logged in with a GitHub account that has Admin access to ' + repo + ':',
    '       gh auth status',
    '  2. Refresh your GitHub CLI token with required repository & workflow scopes:',
    '       gh auth refresh -h github.com -s repo,workflow',
    '     (Or re-authenticate interactively: gh auth login --web --scopes repo,workflow)',
    '  3. If you authenticate via GH_TOKEN with a fine-grained PAT, ensure it grants',
    '     Repository permissions on ' + repo + ':',
    '       - Administration: Read and write (for repository rulesets)',
    '       - Actions: Read and write (for dispatching workflows)',
    '       - Secrets: Read and write (for GOVERNANCE_APP_PRIVATE_KEY)',
    '       - Variables: Read and write (for GOVERNANCE_APP_ID)',
    '  4. Re-run: npm run bootstrap:governance -- --app-id <APP_ID> --private-key-file <PATH_TO_PEM>',
  ].join('\n');
}

function defaultExecGh(ghBin, args, { input } = {}) {
  try {
    const stdout = execFileSync(ghBin, args, {
      encoding: 'utf8',
      input,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return { ok: true, stdout: stdout || '', stderr: '' };
  } catch (err) {
    if (err.code === 'ENOENT') {
      return {
        ok: false,
        notFound: true,
        status: null,
        stdout: '',
        stderr: `GitHub CLI executable "${ghBin}" not found on PATH. Install it from https://cli.github.com/.`,
      };
    }
    return {
      ok: false,
      notFound: false,
      status: typeof err.status === 'number' ? err.status : 1,
      stdout: typeof err.stdout === 'string' ? err.stdout : '',
      stderr: typeof err.stderr === 'string' ? err.stderr : err.message,
    };
  }
}

function redactSecret(text, secret) {
  if (!text || !secret) return text || '';
  return String(text).split(secret).join('[REDACTED]');
}

function isNotFoundError(errorMessage) {
  const text = String(errorMessage || '');
  return /(?:HTTP\s+404|status\s+404|404\s+Not\s+Found|Branch not protected)/i.test(text);
}

/**
 * Execute the idempotent governance bootstrap workflow.
 */
export function bootstrapGovernance({
  repo = DEFAULT_REPO,
  rulesetPath = DEFAULT_RULESET_PATH,
  metadataPath = DEFAULT_METADATA_PATH,
  appId = '',
  privateKeyFile = '',
  dryRun = false,
  skipWorkflows = false,
  ghBin = 'gh',
  execGh = defaultExecGh,
} = {}) {
  const { owner, repo: repoName } = parseRepoSlug(repo);
  const steps = [];
  const warnings = [];
  const errors = [];

  // 1. Read and validate ruleset JSON
  let ruleset;
  try {
    ruleset = JSON.parse(fs.readFileSync(rulesetPath, 'utf8'));
  } catch (err) {
    return {
      ok: false,
      dryRun,
      repo,
      rulesetName: null,
      steps,
      warnings,
      adminScopeError: false,
      errors: [`Failed to read ruleset JSON at ${rulesetPath}: ${err.message}`],
    };
  }

  const rulesetValidation = validateRuleset(ruleset);
  if (!rulesetValidation.valid) {
    return {
      ok: false,
      dryRun,
      repo,
      rulesetName: ruleset?.name || null,
      steps,
      warnings,
      adminScopeError: false,
      errors: rulesetValidation.errors,
    };
  }

  steps.push({
    step: 'validate-ruleset',
    status: 'ok',
    detail: `Validated ruleset "${ruleset.name}" (${ruleset.rules.length} rules) from ${path.basename(rulesetPath)}.`,
  });

  // 2. Read and validate repository metadata JSON
  let rawMetadata;
  try {
    rawMetadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  } catch (err) {
    return {
      ok: false,
      dryRun,
      repo,
      rulesetName: ruleset.name,
      steps,
      warnings,
      adminScopeError: false,
      errors: [`Failed to read repository metadata JSON at ${metadataPath}: ${err.message}`],
    };
  }

  const metadataValidation = validateMetadata(rawMetadata);
  if (!metadataValidation.valid) {
    return {
      ok: false,
      dryRun,
      repo,
      rulesetName: ruleset.name,
      steps,
      warnings,
      adminScopeError: false,
      errors: metadataValidation.errors,
    };
  }

  const metadata = metadataValidation.normalized;
  steps.push({
    step: 'validate-metadata',
    status: 'ok',
    detail: `Validated repository metadata (homepage: ${metadata.homepage}, ${metadata.topics.length} topics) from ${path.basename(metadataPath)}.`,
  });

  // 3. Validate credentials (strict in live mode; validated if provided in dry-run)
  let validatedAppId = '';
  if (appId) {
    const appIdCheck = validateAppId(appId);
    if (!appIdCheck.valid) {
      errors.push(appIdCheck.error);
    } else {
      validatedAppId = appIdCheck.value;
    }
  } else if (!dryRun) {
    errors.push(
      'Missing --app-id (or GOVERNANCE_APP_ID env var). Provide the numeric GitHub App ID.'
    );
  }

  let privateKeyPem = '';
  if (privateKeyFile) {
    if (!fs.existsSync(privateKeyFile)) {
      errors.push(`Private key file not found: ${privateKeyFile}`);
    } else {
      try {
        privateKeyPem = fs.readFileSync(privateKeyFile, 'utf8');
      } catch (err) {
        errors.push(`Failed to read private key file "${privateKeyFile}": ${err.message}`);
      }
      if (privateKeyPem) {
        const pemCheck = validatePrivateKeyPem(privateKeyPem);
        if (!pemCheck.valid) {
          errors.push(pemCheck.error);
          privateKeyPem = '';
        }
      }
    }
  } else if (!dryRun) {
    errors.push(
      'Missing --private-key-file (or GOVERNANCE_APP_PRIVATE_KEY_FILE env var). Provide the path to the GitHub App PEM private key.'
    );
  }

  if (errors.length > 0) {
    return {
      ok: false,
      dryRun,
      repo,
      rulesetName: ruleset.name,
      steps,
      warnings,
      adminScopeError: false,
      errors,
    };
  }

  // 4. Dry-run preview (zero mutating gh calls)
  if (dryRun) {
    steps.push({
      step: 'apply-ruleset',
      status: 'dry-run',
      detail: `Would upsert ruleset "${ruleset.name}" on ${repo} via gh api repos/${owner}/${repoName}/rulesets`,
    });
    steps.push({
      step: 'check-classic-branch-protection',
      status: 'dry-run',
      detail: `Would inspect classic branch protection on ${repo} (branch: main) for overlapping rules`,
    });
    steps.push({
      step: 'apply-metadata',
      status: 'dry-run',
      detail: `Would apply repository metadata (homepage: ${metadata.homepage}, ${metadata.topics.length} topics) on ${repo} via gh api`,
    });
    steps.push({
      step: 'set-variable',
      status: 'dry-run',
      detail: validatedAppId
        ? `Would set repository variable GOVERNANCE_APP_ID=${validatedAppId} on ${repo}`
        : `Would set repository variable GOVERNANCE_APP_ID on ${repo} (provide --app-id for live run)`,
    });
    steps.push({
      step: 'set-secret',
      status: 'dry-run',
      detail: privateKeyFile
        ? `Would set repository secret GOVERNANCE_APP_PRIVATE_KEY on ${repo} via stdin from ${path.basename(privateKeyFile)} (content redacted)`
        : `Would set repository secret GOVERNANCE_APP_PRIVATE_KEY on ${repo} via stdin (provide --private-key-file for live run)`,
    });
    if (!skipWorkflows) {
      for (const dispatch of GOVERNANCE_WORKFLOW_DISPATCHES) {
        const flags = Object.entries(dispatch.inputs)
          .map(([k, v]) => `-f ${k}=${v}`)
          .join(' ');
        steps.push({
          step: `dispatch-${dispatch.workflow}`,
          status: 'dry-run',
          detail: `Would dispatch ${dispatch.workflow} on ${repo} (${flags})`,
        });
      }
    }

    return {
      ok: true,
      dryRun: true,
      repo,
      rulesetName: ruleset.name,
      steps,
      warnings,
      adminScopeError: false,
      errors: [],
    };
  }

  // Helper to run gh and classify scope errors while never leaking privateKeyPem
  function runGhChecked(args, opts = {}) {
    const res = execGh(ghBin, args, opts);
    if (!res.ok) {
      const safeStderr = redactSecret(
        res.stderr || res.stdout || 'Unknown gh error',
        privateKeyPem
      );
      const adminErr = !res.notFound && isAdminScopeError(safeStderr);
      return {
        ok: false,
        adminScopeError: adminErr,
        message: safeStderr.trim(),
      };
    }
    return {
      ok: true,
      stdout: res.stdout || '',
    };
  }

  // 4. Verify gh CLI authentication
  const authRes = runGhChecked(['auth', 'status']);
  if (!authRes.ok) {
    return {
      ok: false,
      dryRun: false,
      repo,
      rulesetName: ruleset.name,
      steps,
      adminScopeError: authRes.adminScopeError || true,
      remediation: formatRemediationSteps(repo),
      errors: [`GitHub CLI authentication check failed: ${authRes.message}`],
    };
  }
  steps.push({
    step: 'gh-auth',
    status: 'ok',
    detail: 'Verified authenticated gh CLI session.',
  });

  // 5. Idempotently upsert main-branch-protection ruleset
  const listRes = runGhChecked([
    'api',
    `repos/${owner}/${repoName}/rulesets?includes_parents=false`,
  ]);
  if (!listRes.ok) {
    return {
      ok: false,
      dryRun: false,
      repo,
      rulesetName: ruleset.name,
      steps,
      adminScopeError: listRes.adminScopeError,
      remediation: listRes.adminScopeError ? formatRemediationSteps(repo) : undefined,
      errors: [`Failed to list repository rulesets: ${listRes.message}`],
    };
  }

  let existingRulesets;
  try {
    existingRulesets = JSON.parse(listRes.stdout || '[]');
    if (!Array.isArray(existingRulesets)) {
      throw new Error('Expected JSON array from rulesets endpoint');
    }
  } catch (err) {
    return {
      ok: false,
      dryRun: false,
      repo,
      rulesetName: ruleset.name,
      steps,
      adminScopeError: false,
      errors: [`Failed to parse rulesets API response: ${err.message}`],
    };
  }

  const existing = existingRulesets.find((r) => r && r.name === ruleset.name);
  if (existing && existing.id) {
    const updateRes = runGhChecked([
      'api',
      '--method',
      'PUT',
      `repos/${owner}/${repoName}/rulesets/${existing.id}`,
      '--input',
      rulesetPath,
    ]);
    if (!updateRes.ok) {
      return {
        ok: false,
        dryRun: false,
        repo,
        rulesetName: ruleset.name,
        steps,
        adminScopeError: updateRes.adminScopeError,
        remediation: updateRes.adminScopeError ? formatRemediationSteps(repo) : undefined,
        errors: [
          `Failed to update ruleset "${ruleset.name}" (id ${existing.id}): ${updateRes.message}`,
        ],
      };
    }
    steps.push({
      step: 'apply-ruleset',
      status: 'updated',
      detail: `Updated existing ruleset "${ruleset.name}" (id: ${existing.id}) on ${repo}.`,
    });
  } else {
    const createRes = runGhChecked([
      'api',
      '--method',
      'POST',
      `repos/${owner}/${repoName}/rulesets`,
      '--input',
      rulesetPath,
    ]);
    if (!createRes.ok) {
      return {
        ok: false,
        dryRun: false,
        repo,
        rulesetName: ruleset.name,
        steps,
        adminScopeError: createRes.adminScopeError,
        remediation: createRes.adminScopeError ? formatRemediationSteps(repo) : undefined,
        errors: [`Failed to create ruleset "${ruleset.name}": ${createRes.message}`],
      };
    }
    steps.push({
      step: 'apply-ruleset',
      status: 'created',
      detail: `Created ruleset "${ruleset.name}" on ${repo}.`,
    });
  }

  // 6. Inspect classic branch protection on main and warn if both classic protection and rulesets exist
  const classicRes = runGhChecked(['api', `repos/${owner}/${repoName}/branches/main/protection`]);
  if (classicRes.ok) {
    const warningMsg = `Classic branch protection is active on "main" alongside ruleset "${ruleset.name}". Review or remove classic protection in Settings -> Branches to avoid duplicate or conflicting rules.`;
    warnings.push(warningMsg);
    steps.push({
      step: 'check-classic-branch-protection',
      status: 'warning',
      detail: warningMsg,
    });
  } else if (isNotFoundError(classicRes.message)) {
    steps.push({
      step: 'check-classic-branch-protection',
      status: 'ok',
      detail: 'No classic branch protection detected on "main".',
    });
  } else {
    return {
      ok: false,
      dryRun: false,
      repo,
      rulesetName: ruleset.name,
      steps,
      warnings,
      adminScopeError: classicRes.adminScopeError,
      remediation: classicRes.adminScopeError ? formatRemediationSteps(repo) : undefined,
      errors: [`Failed to inspect classic branch protection on "main": ${classicRes.message}`],
    };
  }

  // 7. Apply repository metadata (homepage and topics) before dispatching audit workflows
  const homepageRes = runGhChecked(
    ['api', '--method', 'PATCH', `repos/${owner}/${repoName}`, '--input', '-'],
    { input: JSON.stringify({ homepage: metadata.homepage }) }
  );
  if (!homepageRes.ok) {
    return {
      ok: false,
      dryRun: false,
      repo,
      rulesetName: ruleset.name,
      steps,
      warnings,
      adminScopeError: homepageRes.adminScopeError,
      remediation: homepageRes.adminScopeError ? formatRemediationSteps(repo) : undefined,
      errors: [`Failed to update repository homepage: ${homepageRes.message}`],
    };
  }

  const topicsRes = runGhChecked(
    ['api', '--method', 'PUT', `repos/${owner}/${repoName}/topics`, '--input', '-'],
    { input: JSON.stringify({ names: metadata.topics }) }
  );
  if (!topicsRes.ok) {
    return {
      ok: false,
      dryRun: false,
      repo,
      rulesetName: ruleset.name,
      steps,
      warnings,
      adminScopeError: topicsRes.adminScopeError,
      remediation: topicsRes.adminScopeError ? formatRemediationSteps(repo) : undefined,
      errors: [`Failed to update repository topics: ${topicsRes.message}`],
    };
  }

  steps.push({
    step: 'apply-metadata',
    status: 'ok',
    detail: `Applied repository metadata (homepage: ${metadata.homepage}, ${metadata.topics.length} topics) on ${repo}.`,
  });

  // 8. Set repository variable GOVERNANCE_APP_ID
  const varRes = runGhChecked([
    'variable',
    'set',
    'GOVERNANCE_APP_ID',
    '--repo',
    repo,
    '--body',
    validatedAppId,
  ]);
  if (!varRes.ok) {
    return {
      ok: false,
      dryRun: false,
      repo,
      rulesetName: ruleset.name,
      steps,
      adminScopeError: varRes.adminScopeError,
      remediation: varRes.adminScopeError ? formatRemediationSteps(repo) : undefined,
      errors: [`Failed to set repository variable GOVERNANCE_APP_ID: ${varRes.message}`],
    };
  }
  steps.push({
    step: 'set-variable',
    status: 'ok',
    detail: `Configured repository variable GOVERNANCE_APP_ID on ${repo}.`,
  });

  // 7. Set repository secret GOVERNANCE_APP_PRIVATE_KEY via stdin (never logged or passed as arg)
  const secretRes = runGhChecked(['secret', 'set', 'GOVERNANCE_APP_PRIVATE_KEY', '--repo', repo], {
    input: privateKeyPem,
  });
  if (!secretRes.ok) {
    return {
      ok: false,
      dryRun: false,
      repo,
      rulesetName: ruleset.name,
      steps,
      adminScopeError: secretRes.adminScopeError,
      remediation: secretRes.adminScopeError ? formatRemediationSteps(repo) : undefined,
      errors: [`Failed to set repository secret GOVERNANCE_APP_PRIVATE_KEY: ${secretRes.message}`],
    };
  }
  steps.push({
    step: 'set-secret',
    status: 'ok',
    detail: `Configured repository secret GOVERNANCE_APP_PRIVATE_KEY on ${repo} via stdin (content redacted).`,
  });

  // 8. Dispatch dry-run verification workflows
  if (!skipWorkflows) {
    for (const dispatch of GOVERNANCE_WORKFLOW_DISPATCHES) {
      const dispatchArgs = ['workflow', 'run', dispatch.workflow, '--repo', repo];
      for (const [key, val] of Object.entries(dispatch.inputs)) {
        dispatchArgs.push('-f', `${key}=${val}`);
      }
      const dispatchRes = runGhChecked(dispatchArgs);
      if (!dispatchRes.ok) {
        return {
          ok: false,
          dryRun: false,
          repo,
          rulesetName: ruleset.name,
          steps,
          adminScopeError: dispatchRes.adminScopeError,
          remediation: dispatchRes.adminScopeError ? formatRemediationSteps(repo) : undefined,
          errors: [
            `Failed to dispatch dry-run workflow ${dispatch.workflow}: ${dispatchRes.message}`,
          ],
        };
      }
      steps.push({
        step: `dispatch-${dispatch.workflow}`,
        status: 'dispatched',
        detail: `Dispatched dry-run check for ${dispatch.workflow} on ${repo}.`,
      });
    }
  }

  return {
    ok: true,
    dryRun: false,
    repo,
    rulesetName: ruleset.name,
    steps,
    warnings,
    adminScopeError: false,
    errors: [],
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err.message}\n`);
    console.error(USAGE_TEXT);
    process.exit(1);
  }

  if (options.help) {
    console.log(USAGE_TEXT);
    process.exit(0);
  }

  const result = bootstrapGovernance(options);

  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    for (const step of result.steps) {
      const prefix =
        step.status === 'dry-run' ? '[dry-run]' : step.status === 'warning' ? '⚠' : '✓';
      console.log(`${prefix} ${step.detail}`);
    }
    if (!result.ok) {
      for (const err of result.errors) {
        console.error(`✗ ${err}`);
      }
      if (result.remediation) {
        console.error(`\n${result.remediation}`);
      }
    } else if (result.dryRun) {
      console.log('\nDry-run complete. No changes were applied to GitHub.');
    } else {
      console.log('\nGovernance bootstrap complete.');
    }
  }

  process.exit(result.ok ? 0 : 1);
}
