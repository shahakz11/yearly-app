#!/usr/bin/env node
/**
 * CI version guard for Chrome extension pull requests.
 *
 * Fails if any file under `extension/` changed relative to the base branch
 * (default: `origin/main`) unless `extension/manifest.json` has a semver
 * version strictly higher than the base branch version.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..');

export function parseVersionTuple(ver) {
  if (typeof ver !== 'string' || !/^\d+\.\d+\.\d+$/.test(ver)) {
    return null;
  }
  return ver.split('.').map((n) => Number.parseInt(n, 10));
}

export function compareVersionTuples(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const av = a[i] || 0;
    const bv = b[i] || 0;
    if (av !== bv) return av - bv;
  }
  return 0;
}

function parseArgs(argv) {
  let baseRef = process.env.BASE_REF || 'origin/main';
  let cwd = DEFAULT_ROOT_DIR;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--base' && argv[i + 1]) {
      baseRef = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--cwd' && argv[i + 1]) {
      cwd = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  return { baseRef, cwd };
}

function runGit(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

export function checkExtensionVersionBump({
  baseRef = 'origin/main',
  cwd = DEFAULT_ROOT_DIR,
} = {}) {
  try {
    runGit(['rev-parse', '--verify', `${baseRef}^{commit}`], cwd);
  } catch (err) {
    const detail = err.stderr ? err.stderr.toString().trim() : err.message;
    return {
      ok: false,
      message: `Unable to resolve base git ref '${baseRef}'. Ensure checkout uses fetch-depth: 0. (${detail})`,
    };
  }

  const diffOutput = runGit(['diff', '--name-only', `${baseRef}...HEAD`, '--', 'extension/'], cwd);
  const changedFiles = diffOutput ? diffOutput.split(/\r?\n/).filter(Boolean) : [];

  if (changedFiles.length === 0) {
    return {
      ok: true,
      changedFiles: [],
      message: `No files changed under extension/ compared to ${baseRef} — version bump not required.`,
    };
  }

  let baseManifestRaw;
  try {
    baseManifestRaw = runGit(['show', `${baseRef}:extension/manifest.json`], cwd);
  } catch (err) {
    const detail = err.stderr ? err.stderr.toString().trim() : err.message;
    return {
      ok: false,
      changedFiles,
      message: `Failed to read extension/manifest.json from base ref '${baseRef}': ${detail}`,
    };
  }

  const headManifestPath = path.join(cwd, 'extension', 'manifest.json');
  if (!fs.existsSync(headManifestPath)) {
    return {
      ok: false,
      changedFiles,
      message: 'extension/manifest.json not found in working tree.',
    };
  }

  const baseManifest = JSON.parse(baseManifestRaw);
  const headManifest = JSON.parse(fs.readFileSync(headManifestPath, 'utf8'));

  const baseVersion = baseManifest.version;
  const headVersion = headManifest.version;

  const baseTuple = parseVersionTuple(baseVersion);
  if (!baseTuple) {
    return {
      ok: false,
      changedFiles,
      baseVersion,
      headVersion,
      message: `Base extension/manifest.json version '${baseVersion}' in '${baseRef}' is not valid X.Y.Z semver.`,
    };
  }

  const headTuple = parseVersionTuple(headVersion);
  if (!headTuple) {
    return {
      ok: false,
      changedFiles,
      baseVersion,
      headVersion,
      message: `Current extension/manifest.json version '${headVersion}' must match X.Y.Z semver.`,
    };
  }

  if (compareVersionTuples(headTuple, baseTuple) <= 0) {
    return {
      ok: false,
      changedFiles,
      baseVersion,
      headVersion,
      message:
        `Files under extension/ were modified (${changedFiles.join(', ')}), ` +
        `but extension/manifest.json version (${headVersion}) is not strictly higher than ${baseRef} (${baseVersion}). ` +
        'Increment extension/manifest.json version so Chrome Web Store releases succeed.',
    };
  }

  return {
    ok: true,
    changedFiles,
    baseVersion,
    headVersion,
    message: `Extension version bumped: ${baseVersion} -> ${headVersion} (${changedFiles.length} extension/ file(s) changed).`,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { baseRef, cwd } = parseArgs(process.argv.slice(2));
  const result = checkExtensionVersionBump({ baseRef, cwd });
  if (!result.ok) {
    console.error(`Error: ${result.message}`);
    process.exit(1);
  }
  console.log(`✓ ${result.message}`);
}
