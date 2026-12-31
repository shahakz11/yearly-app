#!/usr/bin/env node
'use strict';

/**
 * Single-version Google Apps Script deployment script.
 *
 * Creates ONE immutable Apps Script version via `clasp version` and deploys
 * the active Google Calendar Add-on production deployment to that exact version.
 */
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  DEFAULT_LOCK_PATH: DEFAULT_MANIFEST_LOCK_PATH,
  canonicalizeJson,
  verifyManifestLock,
} = require('./verify-gas-manifest-lock');

const ADDON_DEPLOYMENT_ID =
  'AKfycbz6HLaUuVMPfzcdryqjXcYRmtgCCifgWsFuq9HT8JRu5ghBB3q9UwLN2EFBHqKC9cRc';

const VERSION_WARN_THRESHOLD = 170;
const VERSION_QUOTA_LIMIT = 200;
const SENSITIVE_MANIFEST_FIELDS = Object.freeze([
  'oauthScopes',
  'webapp',
  'urlFetchWhitelist',
  'dependencies',
]);
const DEFAULT_LOCAL_MANIFEST_PATH = path.resolve(__dirname, '..', 'gas', 'appsscript.json');

/**
 * Parses explicit clasp config file paths from CLI arguments with environment variable fallbacks.
 *
 * @param {string[]} [argv]
 * @param {NodeJS.ProcessEnv} [env]
 * @return {{ authPath: string | null, projectPath: string | null, ignorePath: string | null }}
 */
function parseClaspConfigArgs(argv = [], env = process.env) {
  const readFlag = (flag) => {
    const idx = argv.indexOf(flag);
    return idx !== -1 && argv[idx + 1] ? argv[idx + 1] : null;
  };
  return {
    authPath: readFlag('--auth') || (env && env.CLASP_AUTH_FILE) || null,
    projectPath: readFlag('--project') || (env && env.CLASP_PROJECT_FILE) || null,
    ignorePath: readFlag('--ignore') || (env && env.CLASP_IGNORE_FILE) || null,
  };
}

/**
 * Builds the leading `@google/clasp` arguments including optional explicit config paths.
 *
 * @param {{ authPath?: string | null, projectPath?: string | null, ignorePath?: string | null }} [claspConfig]
 * @return {string[]}
 */
function buildClaspBaseArgs(claspConfig = {}) {
  const args = ['@google/clasp'];
  if (claspConfig && claspConfig.authPath) {
    args.push('--auth', claspConfig.authPath);
  }
  if (claspConfig && claspConfig.projectPath) {
    args.push('--project', claspConfig.projectPath);
  }
  if (claspConfig && claspConfig.ignorePath) {
    args.push('--ignore', claspConfig.ignorePath);
  }
  return args;
}

/**
 * Parses a positive integer Apps Script version number from `clasp version` output
 * (supports both `--json` JSON output and plain-text `Created version N` output).
 *
 * @param {string} output
 * @return {number}
 */
function parseClaspVersionOutput(output) {
  const raw = String(output || '').trim();
  if (!raw) {
    throw new Error('clasp version produced empty output; cannot determine version number.');
  }

  // Try JSON output first (clasp --json version)
  const jsonStart = raw.indexOf('{');
  const jsonEnd = raw.lastIndexOf('}');
  if (jsonStart !== -1 && jsonEnd > jsonStart) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart, jsonEnd + 1));
      const candidate = Number(parsed.versionNumber);
      if (Number.isInteger(candidate) && candidate > 0) {
        return candidate;
      }
    } catch (_) {
      // Fall through to regex parsing
    }
  }

  // Fallback to plain-text clasp output: "Created version 138"
  const match = raw.match(/Created\s+version\s+(\d+)/i) || raw.match(/\bversion\s+(\d+)\b/i);
  if (match) {
    const candidate = Number.parseInt(match[1], 10);
    if (Number.isInteger(candidate) && candidate > 0) {
      return candidate;
    }
  }

  throw new Error(`Unable to parse Apps Script version number from clasp output: ${raw}`);
}

/**
 * Evaluates whether the newly minted Apps Script version exceeds the warning threshold.
 *
 * @param {number} versionNumber
 * @return {{ shouldWarn: boolean, message: string | null }}
 */
function checkVersionQuota(versionNumber) {
  if (versionNumber > VERSION_WARN_THRESHOLD) {
    const remaining = Math.max(0, VERSION_QUOTA_LIMIT - versionNumber);
    return {
      shouldWarn: true,
      message: `Google Apps Script version ${versionNumber} exceeds ${VERSION_WARN_THRESHOLD} of ${VERSION_QUOTA_LIMIT} immutable versions (${remaining} remaining before quota limit).`,
    };
  }
  return { shouldWarn: false, message: null };
}

/**
 * Builds the exact clasp deploy argument list for the active Add-on production deployment.
 *
 * @param {number} versionNumber
 * @param {{ authPath?: string | null, projectPath?: string | null, ignorePath?: string | null }} [claspConfig]
 * @return {Array<{ label: string, deploymentId: string, args: string[] }>}
 */
function buildDeployPlan(versionNumber, claspConfig = {}) {
  if (!Number.isInteger(versionNumber) || versionNumber <= 0) {
    throw new Error(`Invalid version number: ${versionNumber}`);
  }
  return [
    {
      label: 'AddOn',
      deploymentId: ADDON_DEPLOYMENT_ID,
      args: [
        ...buildClaspBaseArgs(claspConfig),
        'deploy',
        '-i',
        ADDON_DEPLOYMENT_ID,
        '-V',
        String(versionNumber),
        '-d',
        `Auto-deploy AddOn (v${versionNumber})`,
      ],
    },
  ];
}

function defaultExec(cmd, args) {
  return execFileSync(cmd, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function defaultExecCombined(cmd, args) {
  const res = spawnSync(cmd, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (res.error) {
    throw res.error;
  }
  const combined = [res.stdout || '', res.stderr || ''].filter(Boolean).join('\n').trim();
  if (res.status !== 0) {
    throw new Error(combined || `${cmd} ${args.join(' ')} exited with status ${res.status}`);
  }
  return combined;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Checks whether a dot-delimited manifest field path belongs to a security-sensitive top-level key.
 *
 * @param {string} fieldPath
 * @return {boolean}
 */
function isSensitiveManifestField(fieldPath) {
  const topLevelKey = String(fieldPath || '').split('.')[0];
  return SENSITIVE_MANIFEST_FIELDS.includes(topLevelKey);
}

/**
 * Computes a sorted, field-level structural JSON diff between a remote manifest and a local manifest.
 *
 * @param {Record<string, unknown>} remoteManifest
 * @param {Record<string, unknown>} localManifest
 * @param {string} [prefix]
 * @return {Array<{ path: string, changeType: 'added' | 'removed' | 'changed', remote: unknown, local: unknown, sensitive: boolean }>}
 */
function diffManifestObjects(remoteManifest, localManifest, prefix = '') {
  const remoteObj = isPlainObject(remoteManifest) ? remoteManifest : {};
  const localObj = isPlainObject(localManifest) ? localManifest : {};
  const keys = Array.from(new Set([...Object.keys(remoteObj), ...Object.keys(localObj)])).sort();
  const diffs = [];

  for (const key of keys) {
    const fieldPath = prefix ? `${prefix}.${key}` : key;
    const inRemote = Object.prototype.hasOwnProperty.call(remoteObj, key);
    const inLocal = Object.prototype.hasOwnProperty.call(localObj, key);

    if (!inRemote && inLocal) {
      diffs.push({
        path: fieldPath,
        changeType: 'added',
        remote: undefined,
        local: canonicalizeJson(localObj[key]),
        sensitive: isSensitiveManifestField(fieldPath),
      });
      continue;
    }

    if (inRemote && !inLocal) {
      diffs.push({
        path: fieldPath,
        changeType: 'removed',
        remote: canonicalizeJson(remoteObj[key]),
        local: undefined,
        sensitive: isSensitiveManifestField(fieldPath),
      });
      continue;
    }

    const remoteVal = remoteObj[key];
    const localVal = localObj[key];

    if (isPlainObject(remoteVal) && isPlainObject(localVal)) {
      diffs.push(...diffManifestObjects(remoteVal, localVal, fieldPath));
      continue;
    }

    const canonicalRemote = canonicalizeJson(remoteVal);
    const canonicalLocal = canonicalizeJson(localVal);
    if (JSON.stringify(canonicalRemote) !== JSON.stringify(canonicalLocal)) {
      diffs.push({
        path: fieldPath,
        changeType: 'changed',
        remote: canonicalRemote,
        local: canonicalLocal,
        sensitive: isSensitiveManifestField(fieldPath),
      });
    }
  }

  return diffs;
}

/**
 * Formats a structural manifest diff into both plain text (stdout) and Markdown ($GITHUB_STEP_SUMMARY).
 *
 * @param {Array<{ path: string, changeType: string, remote: unknown, local: unknown, sensitive: boolean }>} diffs
 * @param {{ mode?: 'blocked' | 'force-push' | 'inspect', localManifestPath?: string }} [context]
 * @return {{ text: string, markdown: string, sensitivePaths: string[] }}
 */
function formatManifestDiffReport(diffs, context = {}) {
  const entries = Array.isArray(diffs) ? diffs : [];
  const mode = context.mode || 'inspect';
  const sensitiveEntries = entries.filter((entry) => entry.sensitive);
  const sensitivePaths = sensitiveEntries.map((entry) => entry.path);

  const headingByMode = {
    blocked: 'Google Apps Script Manifest Drift Detected (Non-Force Push Blocked)',
    'force-push': 'Google Apps Script Manifest Diff (Applying via workflow_dispatch --force)',
    'approved-lock-push': 'Google Apps Script Manifest Diff (Applying via lock-verified --force)',
    inspect: 'Google Apps Script Manifest Diff (Remote vs gas/appsscript.json)',
  };
  const heading = headingByMode[mode] || headingByMode.inspect;

  const textLines = [`=== ${heading} ===`];
  const mdLines = [`### ${heading}`, ''];

  if (entries.length === 0) {
    textLines.push(
      'No structural differences detected between live appsscript.json and gas/appsscript.json.'
    );
    mdLines.push(
      'No structural differences detected between live `appsscript.json` and `gas/appsscript.json`.'
    );
  } else {
    textLines.push(
      `Changed fields: ${entries.length} (${sensitiveEntries.length} sensitive: ${sensitivePaths.length ? sensitivePaths.join(', ') : 'none'})`
    );
    mdLines.push(
      `- **Changed fields**: \`${entries.length}\``,
      `- **Sensitive fields affected** (\`${SENSITIVE_MANIFEST_FIELDS.join('`, `')}\`): ${
        sensitivePaths.length ? sensitivePaths.map((p) => `\`${p}\``).join(', ') : 'None'
      }`,
      ''
    );

    if (sensitivePaths.length > 0) {
      textLines.push(
        `WARNING: Sensitive manifest field(s) differ (${sensitivePaths.join(', ')}). Review carefully before overwriting production.`
      );
      mdLines.push(
        `> **Sensitive manifest fields changed**: ${sensitivePaths.map((p) => `\`${p}\``).join(', ')}. Review OAuth scopes, webapp settings, URL fetch allowlists, and advanced service dependencies carefully before approving an overwrite.`,
        ''
      );
    }

    mdLines.push('| Field | Change | Sensitive |', '| --- | --- | --- |');
    for (const entry of entries) {
      const sensitiveTag = entry.sensitive ? '[SENSITIVE] ' : '';
      textLines.push(`- ${sensitiveTag}${entry.path} (${entry.changeType})`);
      textLines.push(
        `    remote: ${entry.remote === undefined ? '<missing>' : JSON.stringify(entry.remote)}`
      );
      textLines.push(
        `    local:  ${entry.local === undefined ? '<missing>' : JSON.stringify(entry.local)}`
      );
      mdLines.push(
        `| \`${entry.path}\` | \`${entry.changeType}\` | ${entry.sensitive ? '**YES**' : 'no'} |`
      );
    }

    mdLines.push('', '```json');
    mdLines.push(
      JSON.stringify(
        entries.map((entry) => ({
          path: entry.path,
          changeType: entry.changeType,
          sensitive: entry.sensitive,
          remote: entry.remote === undefined ? null : entry.remote,
          local: entry.local === undefined ? null : entry.local,
        })),
        null,
        2
      )
    );
    mdLines.push('```');
  }

  if (mode === 'blocked') {
    textLines.push(
      'Next steps: Inspect the diff above. If the git changes in gas/appsscript.json are intentional, trigger the Deploy workflow manually (workflow_dispatch) with allow_manifest_overwrite=true.'
    );
    mdLines.push(
      '',
      '**Next steps**: Review the field-level diff above. If the changes in `gas/appsscript.json` are intentional, trigger the **Deploy** workflow manually (`workflow_dispatch`) with `allow_manifest_overwrite` set to `true`.'
    );
  }

  return {
    text: textLines.join('\n'),
    markdown: mdLines.join('\n'),
    sensitivePaths,
  };
}

/**
 * Appends Markdown content to `$GITHUB_STEP_SUMMARY` when configured.
 *
 * @param {string | undefined | null} summaryPath
 * @param {string} markdown
 */
function appendStepSummary(summaryPath, markdown) {
  if (!summaryPath || !markdown) {
    return;
  }
  fs.appendFileSync(summaryPath, `${markdown}\n\n`, 'utf8');
}

/**
 * Resolves the Apps Script project ID from the clasp project config file or environment fallback.
 *
 * @param {string | null | undefined} projectPath
 * @param {NodeJS.ProcessEnv} [env]
 * @return {string}
 */
function resolveScriptId(projectPath, env = process.env) {
  const candidates = [];
  if (projectPath) {
    candidates.push(projectPath);
  } else {
    candidates.push(path.resolve(process.cwd(), '.clasp.json'));
  }

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'));
      if (parsed && typeof parsed.scriptId === 'string' && parsed.scriptId.trim()) {
        return parsed.scriptId.trim();
      }
    }
  }

  if (env && typeof env.GAS_SCRIPT_ID === 'string' && env.GAS_SCRIPT_ID.trim()) {
    return env.GAS_SCRIPT_ID.trim();
  }

  throw new Error(
    'Unable to determine Apps Script scriptId for remote manifest inspection (provide --project or GAS_SCRIPT_ID).'
  );
}

/**
 * Pulls live remote `appsscript.json` into an ephemeral directory under `${RUNNER_TEMP}` via `clasp pull`
 * and computes a sorted, structural JSON diff against `gas/appsscript.json`.
 *
 * @param {{
 *   authPath?: string | null,
 *   projectPath?: string | null,
 *   ignorePath?: string | null,
 *   localManifestPath?: string,
 *   tempDir?: string,
 *   mode?: 'blocked' | 'force-push' | 'inspect',
 *   env?: NodeJS.ProcessEnv,
 *   exec?: (cmd: string, args: string[]) => string
 * }} [options]
 */
function inspectRemoteManifestDiff(options = {}) {
  const env = options.env || process.env;
  const exec = options.exec || defaultExecCombined;
  const localManifestPath = options.localManifestPath || DEFAULT_LOCAL_MANIFEST_PATH;
  const tempBase = options.tempDir || (env && env.RUNNER_TEMP) || os.tmpdir();
  const scriptId = resolveScriptId(options.projectPath, env);

  const ephemeralDir = fs.mkdtempSync(path.join(tempBase, 'gas-remote-manifest-'));
  try {
    fs.chmodSync(ephemeralDir, 0o700);
    const pullDir = path.join(ephemeralDir, 'pull');
    fs.mkdirSync(pullDir, { mode: 0o700 });

    const remoteProjectPath = path.join(ephemeralDir, 'clasp-project.json');
    fs.writeFileSync(remoteProjectPath, JSON.stringify({ scriptId, rootDir: pullDir }), {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.chmodSync(remoteProjectPath, 0o600);

    const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    const pullArgs = [
      ...buildClaspBaseArgs({
        authPath: options.authPath || null,
        projectPath: remoteProjectPath,
        ignorePath: options.ignorePath || null,
      }),
      'pull',
    ];
    exec(npxCmd, pullArgs);

    const remoteManifestPath = path.join(pullDir, 'appsscript.json');
    if (!fs.existsSync(remoteManifestPath)) {
      throw new Error(`clasp pull completed without writing ${remoteManifestPath}.`);
    }

    const remoteManifest = JSON.parse(fs.readFileSync(remoteManifestPath, 'utf8'));
    const localManifest = JSON.parse(fs.readFileSync(localManifestPath, 'utf8'));
    const diffs = diffManifestObjects(remoteManifest, localManifest);
    const report = formatManifestDiffReport(diffs, {
      mode: options.mode || 'inspect',
      localManifestPath,
    });

    return {
      diffs,
      report,
      remoteManifest: canonicalizeJson(remoteManifest),
      localManifest: canonicalizeJson(localManifest),
      pullArgs,
    };
  } finally {
    fs.rmSync(ephemeralDir, { recursive: true, force: true });
  }
}

/**
 * Determines whether `--force-manifest` is permitted in the current execution context.
 * Allows local runs and `workflow_dispatch` unconditionally, and allows `schedule` or `push`
 * CI events ONLY when `options.manifestLockVerified` is true (verified canonical SHA-256 match
 * against `gas/appsscript.approved.json`). Rejects `pull_request` and unset CI events.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @param {{ manifestLockVerified?: boolean }} [options]
 * @return {boolean}
 */
function isForceManifestAllowed(env = process.env, options = {}) {
  const sourceEnv = env || {};
  const eventName = sourceEnv.GITHUB_EVENT_NAME || '';
  const isAutomatedContext =
    sourceEnv.GITHUB_ACTIONS === 'true' || sourceEnv.CI === 'true' || Boolean(eventName);

  if (!isAutomatedContext) {
    return true;
  }

  if (eventName === 'workflow_dispatch') {
    return true;
  }

  if (
    options &&
    options.manifestLockVerified === true &&
    (eventName === 'schedule' || eventName === 'push')
  ) {
    return true;
  }

  return false;
}

/**
 * Pushes local GAS runtime files without `--force` by default, inspects and reports remote
 * manifest drift on `Skipping push`, and permits `--force` in CI either via manual
 * `workflow_dispatch` (`--force-manifest`) or on `schedule`/`push` when `gas/appsscript.json`
 * matches the PR-approved SHA-256 lock file (`--approved-manifest-lock`).
 *
 * @param {{
 *   dryRun?: boolean,
 *   forceManifest?: boolean,
 *   approvedManifestLock?: boolean,
 *   manifestLockPath?: string,
 *   authPath?: string | null,
 *   projectPath?: string | null,
 *   ignorePath?: string | null,
 *   localManifestPath?: string,
 *   tempDir?: string,
 *   env?: NodeJS.ProcessEnv,
 *   githubStepSummaryPath?: string | null,
 *   exec?: (cmd: string, args: string[]) => string,
 *   log?: (msg: string) => void,
 *   warn?: (msg: string) => void
 * }} [options]
 */
function runGasPush(options = {}) {
  const dryRun = Boolean(options.dryRun);
  const forceManifest = Boolean(options.forceManifest);
  const approvedManifestLock = Boolean(options.approvedManifestLock);
  const localManifestPath = options.localManifestPath || DEFAULT_LOCAL_MANIFEST_PATH;
  const manifestLockPath = options.manifestLockPath || DEFAULT_MANIFEST_LOCK_PATH;
  const env = options.env || process.env;
  const exec = options.exec || defaultExecCombined;
  const log = options.log || console.log;
  const warn = options.warn || console.warn;
  const githubStepSummaryPath =
    options.githubStepSummaryPath !== undefined
      ? options.githubStepSummaryPath
      : env && env.GITHUB_STEP_SUMMARY;
  const claspConfig = {
    authPath: options.authPath || null,
    projectPath: options.projectPath || null,
    ignorePath: options.ignorePath || null,
  };

  let manifestLockVerified = false;
  let manifestLockResult = null;
  if (approvedManifestLock) {
    manifestLockResult = verifyManifestLock({
      manifestPath: localManifestPath,
      lockPath: manifestLockPath,
      checkGwmListing: false,
    });
    if (!manifestLockResult.valid) {
      const reason = manifestLockResult.errors.join(' ');
      const summaryLines = [
        '### Google Apps Script Manifest Lock Verification Failed (Push Blocked)',
        '',
        `- **Local manifest SHA-256**: \`${manifestLockResult.actualSha256 || 'unavailable'}\``,
        `- **Approved lock SHA-256**: \`${manifestLockResult.expectedSha256 || 'missing'}\``,
        '',
        ...manifestLockResult.errors.map((err) => `- ${err}`),
      ];
      appendStepSummary(githubStepSummaryPath, summaryLines.join('\n'));
      if (!dryRun) {
        try {
          const blockedDiff = inspectRemoteManifestDiff({
            ...claspConfig,
            localManifestPath,
            tempDir: options.tempDir,
            mode: 'blocked',
            env,
            exec,
          });
          log(blockedDiff.report.text);
          appendStepSummary(githubStepSummaryPath, blockedDiff.report.markdown);
        } catch (_) {
          // Best-effort diff inspection; preserve lock verification error as primary failure.
        }
      }
      throw new Error(`Refusing --approved-manifest-lock push: ${reason}`);
    }
    manifestLockVerified = true;
  }

  const effectiveForceManifest = forceManifest || manifestLockVerified;

  if (effectiveForceManifest && !isForceManifestAllowed(env, { manifestLockVerified })) {
    const eventLabel = (env && env.GITHUB_EVENT_NAME) || 'unset';
    throw new Error(
      `Refusing --force-manifest in automated non-dispatch context (GITHUB_EVENT_NAME=${eventLabel}). Manifest overwrite requires manual workflow_dispatch or a lock-verified schedule/push run.`
    );
  }

  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const pushArgs = [...buildClaspBaseArgs(claspConfig), 'push'];
  if (effectiveForceManifest) {
    pushArgs.push('--force');
  }

  if (dryRun) {
    if (manifestLockVerified) {
      log(
        `[dry-run] Verified gas/appsscript.json against approved manifest lock (sha256: ${manifestLockResult.actualSha256}).`
      );
    }
    if (effectiveForceManifest) {
      log(
        '[dry-run] Would inspect remote appsscript.json diff against gas/appsscript.json before force push.'
      );
    }
    log(`[dry-run] Would run: ${npxCmd} ${pushArgs.join(' ')}`);
    return {
      dryRun: true,
      forceManifest: effectiveForceManifest,
      approvedManifestLock,
      manifestLockVerified,
      args: pushArgs,
      output: '',
      manifestDiff: null,
    };
  }

  let manifestDiff = null;
  if (effectiveForceManifest) {
    const diffMode = manifestLockVerified ? 'approved-lock-push' : 'force-push';
    if (manifestLockVerified) {
      log(
        `Verified gas/appsscript.json against approved manifest lock (sha256: ${manifestLockResult.actualSha256}).`
      );
    }
    log('Inspecting remote appsscript.json diff before applying force push...');
    manifestDiff = inspectRemoteManifestDiff({
      ...claspConfig,
      localManifestPath,
      tempDir: options.tempDir,
      mode: diffMode,
      env,
      exec,
    });
    log(manifestDiff.report.text);
    appendStepSummary(githubStepSummaryPath, manifestDiff.report.markdown);
    log(
      manifestLockVerified
        ? 'Pushing Google Apps Script bundle via lock-verified clasp push --force...'
        : 'Pushing Google Apps Script bundle via dispatch-approved clasp push --force...'
    );
  } else {
    log('Pushing Google Apps Script bundle via non-force clasp push...');
  }

  const output = String(exec(npxCmd, pushArgs) || '');
  if (output.trim()) {
    log(output.trim());
  }
  if (!effectiveForceManifest && /Skipping push/i.test(output)) {
    let diffSummary = '';
    try {
      manifestDiff = inspectRemoteManifestDiff({
        ...claspConfig,
        localManifestPath,
        tempDir: options.tempDir,
        mode: 'blocked',
        env,
        exec,
      });
      log(manifestDiff.report.text);
      appendStepSummary(githubStepSummaryPath, manifestDiff.report.markdown);
      if (manifestDiff.diffs.length > 0) {
        diffSummary = ` Changed fields: ${manifestDiff.diffs.map((d) => d.path).join(', ')}.`;
      }
    } catch (inspectErr) {
      const reason = inspectErr && inspectErr.message ? inspectErr.message : String(inspectErr);
      warn(`Unable to inspect remote appsscript.json diff: ${reason}`);
      appendStepSummary(
        githubStepSummaryPath,
        [
          '### Google Apps Script Manifest Drift Detected (Non-Force Push Blocked)',
          '',
          `Remote manifest inspection failed: \`${reason}\``,
          '',
          'Review `gas/appsscript.json` against the live Apps Script project before triggering `workflow_dispatch` with `allow_manifest_overwrite=true`.',
        ].join('\n')
      );
    }
    throw new Error(
      `clasp push skipped because remote appsscript.json differs from gas/appsscript.json.${diffSummary} Review the manifest diff and trigger the Deploy workflow via workflow_dispatch with allow_manifest_overwrite=true if the git manifest changes are intentional.`
    );
  }
  return {
    dryRun: false,
    forceManifest: effectiveForceManifest,
    approvedManifestLock,
    manifestLockVerified,
    args: pushArgs,
    output,
    manifestDiff,
  };
}

/**
 * Mints one immutable Apps Script version and updates the active Add-on deployment to it.
 *
 * @param {{
 *   description?: string,
 *   dryRun?: boolean,
 *   authPath?: string | null,
 *   projectPath?: string | null,
 *   ignorePath?: string | null,
 *   exec?: (cmd: string, args: string[]) => string,
 *   log?: (msg: string) => void,
 *   warn?: (msg: string) => void,
 *   githubOutputPath?: string
 * }} [options]
 */
function runGasDeploy(options = {}) {
  const description = options.description || 'Auto-deploy AddOn';
  const dryRun = Boolean(options.dryRun);
  const exec = options.exec || defaultExec;
  const log = options.log || console.log;
  const warn = options.warn || console.warn;
  const githubOutputPath =
    options.githubOutputPath !== undefined ? options.githubOutputPath : process.env.GITHUB_OUTPUT;
  const claspConfig = {
    authPath: options.authPath || null,
    projectPath: options.projectPath || null,
    ignorePath: options.ignorePath || null,
  };

  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const versionArgs = [...buildClaspBaseArgs(claspConfig), '--json', 'version', description];

  if (dryRun) {
    log(`[dry-run] Would run: ${npxCmd} ${versionArgs.join(' ')}`);
    const previewPlan = buildDeployPlan(1, claspConfig);
    for (const target of previewPlan) {
      log(
        `[dry-run] Would deploy ${target.label} (${target.deploymentId}): ${npxCmd} ${target.args.join(' ')}`
      );
    }
    return { dryRun: true, versionNumber: null, deployments: previewPlan };
  }

  log(`Creating single immutable Apps Script version ("${description}")...`);
  const versionOutput = exec(npxCmd, versionArgs);
  const versionNumber = parseClaspVersionOutput(versionOutput);
  log(`Created Apps Script version ${versionNumber} of ${VERSION_QUOTA_LIMIT}.`);

  const quotaStatus = checkVersionQuota(versionNumber);
  if (quotaStatus.shouldWarn && quotaStatus.message) {
    warn(`::warning::${quotaStatus.message}`);
  }

  if (githubOutputPath) {
    fs.appendFileSync(githubOutputPath, `version_number=${versionNumber}\n`, 'utf8');
  }

  const deployPlan = buildDeployPlan(versionNumber, claspConfig);
  for (const target of deployPlan) {
    log(`Deploying ${target.label} (${target.deploymentId}) to version ${versionNumber}...`);
    const out = exec(npxCmd, target.args);
    if (out && out.trim()) {
      log(out.trim());
    }
  }

  log(`Successfully updated Add-on deployment to version ${versionNumber} (1 version consumed).`);
  return {
    dryRun: false,
    versionNumber,
    quotaWarning: quotaStatus.shouldWarn ? quotaStatus.message : null,
    deployments: deployPlan,
  };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const dryRun = argv.includes('--dry-run');
  const pushOnly = argv.includes('--push-only');
  const forceManifest = argv.includes('--force-manifest');
  const approvedManifestLock = argv.includes('--approved-manifest-lock');
  const diffManifest = argv.includes('--diff-manifest');
  const descIndex = argv.indexOf('--description');
  const description =
    descIndex !== -1 && argv[descIndex + 1] ? argv[descIndex + 1] : 'Auto-deploy AddOn';
  const claspConfig = parseClaspConfigArgs(argv, process.env);
  try {
    if (diffManifest) {
      const result = inspectRemoteManifestDiff({ ...claspConfig, mode: 'inspect' });
      console.log(result.report.text);
      appendStepSummary(process.env.GITHUB_STEP_SUMMARY, result.report.markdown);
    } else if (pushOnly) {
      runGasPush({ dryRun, forceManifest, approvedManifestLock, ...claspConfig });
    } else {
      if (forceManifest || approvedManifestLock) {
        throw new Error(
          '--force-manifest and --approved-manifest-lock can only be used together with --push-only.'
        );
      }
      runGasDeploy({ description, dryRun, ...claspConfig });
    }
  } catch (err) {
    console.error(`GAS deploy failed: ${err && err.message ? err.message : String(err)}`);
    process.exit(1);
  }
}

module.exports = {
  ADDON_DEPLOYMENT_ID,
  VERSION_WARN_THRESHOLD,
  VERSION_QUOTA_LIMIT,
  SENSITIVE_MANIFEST_FIELDS,
  DEFAULT_LOCAL_MANIFEST_PATH,
  DEFAULT_MANIFEST_LOCK_PATH,
  parseClaspConfigArgs,
  buildClaspBaseArgs,
  parseClaspVersionOutput,
  checkVersionQuota,
  buildDeployPlan,
  canonicalizeJson,
  isSensitiveManifestField,
  diffManifestObjects,
  formatManifestDiffReport,
  appendStepSummary,
  resolveScriptId,
  inspectRemoteManifestDiff,
  isForceManifestAllowed,
  runGasPush,
  runGasDeploy,
};
