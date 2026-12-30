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

const ADDON_DEPLOYMENT_ID =
  'AKfycbz6HLaUuVMPfzcdryqjXcYRmtgCCifgWsFuq9HT8JRu5ghBB3q9UwLN2EFBHqKC9cRc';

const VERSION_WARN_THRESHOLD = 170;
const VERSION_QUOTA_LIMIT = 200;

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

/**
 * Pushes local GAS runtime files without `--force` and fails loudly if clasp reports
 * `Skipping push` (indicating unexpected remote `appsscript.json` drift).
 *
 * @param {{
 *   dryRun?: boolean,
 *   authPath?: string | null,
 *   projectPath?: string | null,
 *   ignorePath?: string | null,
 *   exec?: (cmd: string, args: string[]) => string,
 *   log?: (msg: string) => void
 * }} [options]
 */
function runGasPush(options = {}) {
  const dryRun = Boolean(options.dryRun);
  const exec = options.exec || defaultExecCombined;
  const log = options.log || console.log;
  const claspConfig = {
    authPath: options.authPath || null,
    projectPath: options.projectPath || null,
    ignorePath: options.ignorePath || null,
  };

  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const pushArgs = [...buildClaspBaseArgs(claspConfig), 'push'];

  if (dryRun) {
    log(`[dry-run] Would run: ${npxCmd} ${pushArgs.join(' ')}`);
    return { dryRun: true, args: pushArgs, output: '' };
  }

  log('Pushing Google Apps Script bundle via non-force clasp push...');
  const output = String(exec(npxCmd, pushArgs) || '');
  if (output.trim()) {
    log(output.trim());
  }
  if (/Skipping push/i.test(output)) {
    throw new Error(
      'clasp push skipped because remote appsscript.json differs from gas/appsscript.json. Review manifest changes explicitly before deploying.'
    );
  }
  return { dryRun: false, args: pushArgs, output };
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
  const descIndex = argv.indexOf('--description');
  const description =
    descIndex !== -1 && argv[descIndex + 1] ? argv[descIndex + 1] : 'Auto-deploy AddOn';
  const claspConfig = parseClaspConfigArgs(argv, process.env);
  try {
    if (pushOnly) {
      runGasPush({ dryRun, ...claspConfig });
    } else {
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
  parseClaspConfigArgs,
  buildClaspBaseArgs,
  parseClaspVersionOutput,
  checkVersionQuota,
  buildDeployPlan,
  runGasPush,
  runGasDeploy,
};
