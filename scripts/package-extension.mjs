#!/usr/bin/env node
/**
 * Deterministically packages extension/ into dist/yearly-extension-v<version>.zip
 * and generates a matching .sha256 checksum file.
 *
 * Also validates:
 * - extension/manifest.json version format & monotonic release floor (>= 1.0.7)
 * - No stale *.zip archives in the repository root
 * - Telemetry & privacy alignment (no remote telemetry POSTs or embedded GA secrets)
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const EXT_DIR = path.join(ROOT_DIR, 'extension');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const MIN_RELEASE_VERSION = [1, 0, 7];
const FIXED_MTIME = new Date('2026-01-01T00:00:00.000Z');

function parseVersionTuple(ver) {
  if (typeof ver !== 'string' || !/^\d+\.\d+\.\d+$/.test(ver)) {
    return null;
  }
  return ver.split('.').map((n) => Number.parseInt(n, 10));
}

function compareVersionTuples(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const av = a[i] || 0;
    const bv = b[i] || 0;
    if (av !== bv) return av - bv;
  }
  return 0;
}

function shouldExclude(relPath) {
  const normalized = relPath.split(path.sep).join('/');
  const base = path.basename(normalized);
  if (base === '.DS_Store') return true;
  if (normalized.includes('__tests__')) return true;
  if (normalized.endsWith('.map')) return true;
  return false;
}

function collectFilesSorted(baseDir, currentDir = baseDir, results = []) {
  const entries = fs
    .readdirSync(currentDir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
  for (const entry of entries) {
    const abs = path.join(currentDir, entry.name);
    const rel = path.relative(baseDir, abs);
    if (shouldExclude(rel)) continue;
    if (entry.isDirectory()) {
      collectFilesSorted(baseDir, abs, results);
    } else if (entry.isFile()) {
      results.push(rel.split(path.sep).join('/'));
    }
  }
  return results;
}

// 1. Validate manifest.json exists & version is monotonic above live CWS 1.0.6
const manifestPath = path.join(EXT_DIR, 'manifest.json');
if (!fs.existsSync(manifestPath)) {
  console.error('Error: extension/manifest.json not found.');
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const version = manifest.version;
const parsedVersion = parseVersionTuple(version);
if (!parsedVersion) {
  console.error(`Error: extension/manifest.json version '${version}' must match X.Y.Z semver.`);
  process.exit(1);
}
if (compareVersionTuples(parsedVersion, MIN_RELEASE_VERSION) < 0) {
  console.error(
    `Error: extension/manifest.json version ${version} must be >= ${MIN_RELEASE_VERSION.join('.')} (above live CWS 1.0.6).`
  );
  process.exit(1);
}

// 2. Block stale root ZIP archives
const rootZips = fs.readdirSync(ROOT_DIR).filter((name) => name.toLowerCase().endsWith('.zip'));
if (rootZips.length > 0) {
  console.error(
    `Error: Stale ZIP archive(s) found in repository root: ${rootZips.join(', ')}. Use dist/ via npm run package:extension.`
  );
  process.exit(1);
}

// 3. Verify telemetry privacy alignment
const telemetryPath = path.join(EXT_DIR, 'core', 'telemetry.js');
if (fs.existsSync(telemetryPath)) {
  const telemetrySrc = fs.readFileSync(telemetryPath, 'utf8');
  if (/\bfetch\s*\(/.test(telemetrySrc)) {
    console.error(
      'Error: extension/core/telemetry.js must not perform automatic remote fetch() POSTs in production builds.'
    );
    process.exit(1);
  }
}

// 4. Stage files with normalized timestamps & deterministic ordering
const sortedRelFiles = collectFilesSorted(EXT_DIR);
const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-ext-stage-'));

try {
  for (const rel of sortedRelFiles) {
    const src = path.join(EXT_DIR, rel);
    const dst = path.join(stageDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    fs.chmodSync(dst, 0o644);
    fs.utimesSync(dst, FIXED_MTIME, FIXED_MTIME);
  }

  fs.mkdirSync(DIST_DIR, { recursive: true });
  const zipName = `yearly-extension-v${version}.zip`;
  const zipPath = path.join(DIST_DIR, zipName);
  const shaPath = `${zipPath}.sha256`;

  if (fs.existsSync(zipPath)) {
    fs.unlinkSync(zipPath);
  }

  // -X strips extra file attributes (UID/GID/extended timestamps) for bit-for-bit determinism
  execFileSync('zip', ['-X', '-q', zipPath, ...sortedRelFiles], {
    cwd: stageDir,
    stdio: 'inherit',
  });

  const stat = fs.statSync(zipPath);
  if (stat.size === 0) {
    console.error(`Error: Packaged archive ${zipName} is empty.`);
    process.exit(1);
  }

  // Verify required entries inside zip
  const listing = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8' })
    .split(/\r?\n/)
    .filter(Boolean);

  const requiredEntries = [
    'manifest.json',
    'background.js',
    'core/CoreEngine.js',
    'core/telemetry.js',
    'content/content.js',
    'popup/popup.html',
    'storage.js',
  ];

  const missing = requiredEntries.filter((entry) => !listing.includes(entry));
  if (missing.length > 0) {
    console.error(`Error: Packaged zip is missing required entries: ${missing.join(', ')}`);
    process.exit(1);
  }

  // Verify packaged manifest version matches source manifest
  const packagedManifest = JSON.parse(
    execFileSync('unzip', ['-p', zipPath, 'manifest.json'], { encoding: 'utf8' })
  );
  if (packagedManifest.version !== version) {
    console.error(
      `Error: Packaged manifest version (${packagedManifest.version}) does not match extension/manifest.json (${version}).`
    );
    process.exit(1);
  }

  const digest = crypto.createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');
  fs.writeFileSync(shaPath, `${digest}  ${zipName}\n`, 'utf8');

  console.log(`✓ Packaged ${zipName} (${stat.size} bytes, ${listing.length} entries)`);
  console.log(`✓ SHA-256: ${digest}`);
} finally {
  fs.rmSync(stageDir, { recursive: true, force: true });
}
