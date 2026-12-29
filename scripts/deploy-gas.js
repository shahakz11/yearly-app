#!/usr/bin/env node
'use strict';

/**
 * Single-version Google Apps Script deployment script.
 *
 * Creates ONE immutable Apps Script version via `clasp version` and deploys
 * both the Web App and Add-on production deployments to that exact version
 * number so each GAS release consumes 1 version instead of 2.
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');

const WEBAPP_DEPLOYMENT_ID =
  'AKfycbxj8A8nR6GWPae55H78tCM9g5d_pwzA7zMsdlcGAl6C8zdyjBBLVsV3Cwvy0vhwmtcI';
const ADDON_DEPLOYMENT_ID =
  'AKfycbz6HLaUuVMPfzcdryqjXcYRmtgCCifgWsFuq9HT8JRu5ghBB3q9UwLN2EFBHqKC9cRc';

const VERSION_WARN_THRESHOLD = 170;
const VERSION_QUOTA_LIMIT = 200;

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
 * Builds the exact clasp deploy argument lists for both configured production deployments.
 *
 * @param {number} versionNumber
 * @return {Array<{ label: string, deploymentId: string, args: string[] }>}
 */
function buildDeployPlan(versionNumber) {
  if (!Number.isInteger(versionNumber) || versionNumber <= 0) {
    throw new Error(`Invalid version number: ${versionNumber}`);
  }
  return [
    {
      label: 'Web App',
      deploymentId: WEBAPP_DEPLOYMENT_ID,
      args: [
        '@google/clasp',
        'deploy',
        '-i',
        WEBAPP_DEPLOYMENT_ID,
        '-V',
        String(versionNumber),
        '-d',
        `Auto-deploy Web App (v${versionNumber})`,
      ],
    },
    {
      label: 'AddOn',
      deploymentId: ADDON_DEPLOYMENT_ID,
      args: [
        '@google/clasp',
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

/**
 * Mints one immutable Apps Script version and updates both Web App and Add-on deployments to it.
 *
 * @param {{
 *   description?: string,
 *   dryRun?: boolean,
 *   exec?: (cmd: string, args: string[]) => string,
 *   log?: (msg: string) => void,
 *   warn?: (msg: string) => void,
 *   githubOutputPath?: string
 * }} [options]
 */
function runGasDeploy(options = {}) {
  const description = options.description || 'Auto-deploy Web App & AddOn';
  const dryRun = Boolean(options.dryRun);
  const exec = options.exec || defaultExec;
  const log = options.log || console.log;
  const warn = options.warn || console.warn;
  const githubOutputPath =
    options.githubOutputPath !== undefined ? options.githubOutputPath : process.env.GITHUB_OUTPUT;

  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const versionArgs = ['@google/clasp', '--json', 'version', description];

  if (dryRun) {
    log(`[dry-run] Would run: ${npxCmd} ${versionArgs.join(' ')}`);
    const previewPlan = buildDeployPlan(1);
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

  const deployPlan = buildDeployPlan(versionNumber);
  for (const target of deployPlan) {
    log(`Deploying ${target.label} (${target.deploymentId}) to version ${versionNumber}...`);
    const out = exec(npxCmd, target.args);
    if (out && out.trim()) {
      log(out.trim());
    }
  }

  log(
    `Successfully updated both Web App and Add-on deployments to version ${versionNumber} (1 version consumed).`
  );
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
  const descIndex = argv.indexOf('--description');
  const description =
    descIndex !== -1 && argv[descIndex + 1] ? argv[descIndex + 1] : 'Auto-deploy Web App & AddOn';
  try {
    runGasDeploy({ description, dryRun });
  } catch (err) {
    console.error(`GAS deploy failed: ${err && err.message ? err.message : String(err)}`);
    process.exit(1);
  }
}

module.exports = {
  WEBAPP_DEPLOYMENT_ID,
  ADDON_DEPLOYMENT_ID,
  VERSION_WARN_THRESHOLD,
  VERSION_QUOTA_LIMIT,
  parseClaspVersionOutput,
  checkVersionQuota,
  buildDeployPlan,
  runGasDeploy,
};
