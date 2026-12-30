#!/usr/bin/env node
'use strict';

/**
 * Maintenance script to archive/undeploy stale Google Apps Script deployments
 * while strictly protecting the active Add-on and HEAD deployments.
 */
const { execFileSync } = require('node:child_process');
const { ADDON_DEPLOYMENT_ID, buildClaspBaseArgs, parseClaspConfigArgs } = require('./deploy-gas');

const PROTECTED_DEPLOYMENT_IDS = new Set([ADDON_DEPLOYMENT_ID]);

/**
 * Parses `clasp --json deployments` output (with fallback for plain-text output).
 *
 * @param {string} output
 * @return {Array<{ deploymentId: string, versionNumber: number | null, description: string | null }>}
 */
function parseDeploymentsOutput(output) {
  const raw = String(output || '').trim();
  if (!raw) return [];

  const jsonStart = raw.indexOf('[');
  const jsonEnd = raw.lastIndexOf(']');
  if (jsonStart !== -1 && jsonEnd > jsonStart) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart, jsonEnd + 1));
      if (Array.isArray(parsed)) {
        return parsed
          .filter((d) => d && typeof d.deploymentId === 'string' && d.deploymentId.length > 0)
          .map((d) => ({
            deploymentId: d.deploymentId,
            versionNumber:
              d.versionNumber === null || d.versionNumber === undefined
                ? null
                : Number(d.versionNumber),
            description: d.description ? String(d.description) : null,
          }));
      }
    } catch (_) {
      // Fall through to plain-text parsing
    }
  }

  const results = [];
  const lineRe = /^-\s+(\S+)\s+@(HEAD|\d+)(?:\s+-\s+(.*))?$/gm;
  let match;
  while ((match = lineRe.exec(raw)) !== null) {
    results.push({
      deploymentId: match[1],
      versionNumber: match[2] === 'HEAD' ? null : Number.parseInt(match[2], 10),
      description: match[3] ? match[3].trim() : null,
    });
  }
  return results;
}

/**
 * Filters a deployment list down to stale non-HEAD, non-production deployments.
 *
 * @param {Array<{ deploymentId: string, versionNumber: number | null, description: string | null }>} deployments
 * @param {Set<string>} [protectedIds]
 */
function findStaleDeployments(deployments, protectedIds = PROTECTED_DEPLOYMENT_IDS) {
  return (deployments || []).filter((d) => {
    if (!d || !d.deploymentId) return false;
    // Never archive HEAD deployments (versionNumber === null)
    if (d.versionNumber === null || d.versionNumber === undefined) return false;
    // Never archive configured production Add-on deployment
    if (protectedIds.has(d.deploymentId)) return false;
    return true;
  });
}

function defaultExec(cmd, args) {
  return execFileSync(cmd, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/**
 * Lists live deployments and archives/undeploys stale non-production deployments.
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
function archiveStaleDeployments(options = {}) {
  const dryRun = Boolean(options.dryRun);
  const exec = options.exec || defaultExec;
  const log = options.log || console.log;
  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const claspBaseArgs = buildClaspBaseArgs({
    authPath: options.authPath || null,
    projectPath: options.projectPath || null,
    ignorePath: options.ignorePath || null,
  });

  const listOutput = exec(npxCmd, [...claspBaseArgs, '--json', 'deployments']);
  const allDeployments = parseDeploymentsOutput(listOutput);
  const stale = findStaleDeployments(allDeployments);

  if (stale.length === 0) {
    log('No stale Apps Script deployments found. Only active Add-on and HEAD remain.');
    return { dryRun, total: allDeployments.length, archived: [] };
  }

  const archived = [];
  for (const dep of stale) {
    const label = `${dep.deploymentId} (v${dep.versionNumber}${dep.description ? ` - ${dep.description}` : ''})`;
    if (dryRun) {
      log(`[dry-run] Would archive stale deployment: ${label}`);
      archived.push(dep);
      continue;
    }

    log(`Archiving stale deployment: ${label}...`);
    exec(npxCmd, [...claspBaseArgs, 'undeploy', dep.deploymentId]);
    archived.push(dep);
  }

  log(
    dryRun
      ? `[dry-run] Identified ${archived.length} stale deployment(s) for archival.`
      : `Archived ${archived.length} stale deployment(s).`
  );
  return { dryRun, total: allDeployments.length, archived };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const dryRun = argv.includes('--dry-run');
  const claspConfig = parseClaspConfigArgs(argv, process.env);
  try {
    archiveStaleDeployments({ dryRun, ...claspConfig });
  } catch (err) {
    console.error(
      `Archiving stale GAS deployments failed: ${err && err.message ? err.message : String(err)}`
    );
    process.exit(1);
  }
}

module.exports = {
  PROTECTED_DEPLOYMENT_IDS,
  parseDeploymentsOutput,
  findStaleDeployments,
  archiveStaleDeployments,
};
