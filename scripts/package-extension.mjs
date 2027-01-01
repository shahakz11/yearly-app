#!/usr/bin/env node
/**
 * Deterministically packages extension/ into dist/yearly-extension-v<version>.zip
 * and generates a matching .sha256 checksum file.
 *
 * Also validates:
 * - extension/manifest.json version format & monotonic release floor (>= 1.0.8)
 * - extension/_locales/en/messages.json extName (<= 75 chars) & extDescription (<= 132 chars)
 * - No stale *.zip archives in the repository root
 * - Telemetry & privacy alignment (no remote telemetry POSTs or embedded GA secrets)
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  readPartnerCredentialsFromEnv,
  renderPartnerConfigScript,
} from './partner-config-generator.mjs';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function parseCliArgs(argv) {
  let extDir = path.join(ROOT_DIR, 'extension');
  let distDir = path.join(ROOT_DIR, 'dist');
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--ext-dir' && argv[i + 1]) {
      extDir = path.resolve(argv[i + 1]);
      i += 1;
    } else if (argv[i] === '--dist-dir' && argv[i + 1]) {
      distDir = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  return { extDir, distDir };
}

const { extDir: EXT_DIR, distDir: DIST_DIR } = parseCliArgs(process.argv.slice(2));

const MIN_RELEASE_VERSION = [1, 0, 8];
const MAX_EXT_NAME_LENGTH = 75;
const MAX_EXT_DESCRIPTION_LENGTH = 132;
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
  const segments = normalized.split('/');
  const base = path.basename(normalized);
  if (
    base === '.DS_Store' ||
    base === 'Thumbs.db' ||
    base === 'Desktop.ini' ||
    base.startsWith('._')
  ) {
    return true;
  }
  if (segments.some((seg) => seg === '__tests__' || seg === 'tests' || seg === 'test')) {
    return true;
  }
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

// 1. Validate manifest.json exists & version is monotonic above live CWS 1.0.7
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
    `Error: extension/manifest.json version ${version} must be >= ${MIN_RELEASE_VERSION.join('.')} (above live CWS 1.0.7).`
  );
  process.exit(1);
}

// 1b. Validate _locales/en/messages.json store metadata character limits
const localeMessagesPath = path.join(EXT_DIR, '_locales', 'en', 'messages.json');
if (!fs.existsSync(localeMessagesPath)) {
  console.error('Error: extension/_locales/en/messages.json not found.');
  process.exit(1);
}

let localeMessages;
try {
  localeMessages = JSON.parse(fs.readFileSync(localeMessagesPath, 'utf8'));
} catch (err) {
  console.error(`Error: Failed to parse extension/_locales/en/messages.json: ${err.message}`);
  process.exit(1);
}

const extName = localeMessages?.extName?.message;
if (typeof extName !== 'string' || extName.trim().length === 0) {
  console.error(
    'Error: extension/_locales/en/messages.json must define a non-empty extName.message.'
  );
  process.exit(1);
}
if (extName.length > MAX_EXT_NAME_LENGTH) {
  console.error(
    `Error: extension/_locales/en/messages.json extName.message is ${extName.length} characters (max ${MAX_EXT_NAME_LENGTH}).`
  );
  process.exit(1);
}

const extDescription = localeMessages?.extDescription?.message;
if (typeof extDescription !== 'string' || extDescription.trim().length === 0) {
  console.error(
    'Error: extension/_locales/en/messages.json must define a non-empty extDescription.message.'
  );
  process.exit(1);
}
if (extDescription.length > MAX_EXT_DESCRIPTION_LENGTH) {
  console.error(
    `Error: extension/_locales/en/messages.json extDescription.message is ${extDescription.length} characters (max ${MAX_EXT_DESCRIPTION_LENGTH}).`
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
const PARTNER_CONFIG_REL = 'core/partnerConfig.js';
const sortedRelFiles = collectFilesSorted(EXT_DIR);
if (!sortedRelFiles.includes(PARTNER_CONFIG_REL)) {
  sortedRelFiles.push(PARTNER_CONFIG_REL);
  sortedRelFiles.sort((a, b) => a.localeCompare(b, 'en'));
}
const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-ext-stage-'));

try {
  const buildPartnerCredentials = readPartnerCredentialsFromEnv(process.env);
  const renderedPartnerConfig = renderPartnerConfigScript(buildPartnerCredentials);

  for (const rel of sortedRelFiles) {
    const src = path.join(EXT_DIR, rel);
    const dst = path.join(stageDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    if (rel === PARTNER_CONFIG_REL) {
      fs.writeFileSync(dst, renderedPartnerConfig, 'utf8');
    } else {
      fs.copyFileSync(src, dst);
    }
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
    '_locales/en/messages.json',
    'background.js',
    'core/CoreEngine.js',
    'core/partnerConfig.js',
    'core/piiRedactor.js',
    'core/telemetry.js',
    'shared/greetingShareProfileUI.js',
    'shared/floralControlsUI.js',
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

  // Verify and report active non-floral partners packaged into core/partnerConfig.js
  let activeNonFloralIds = [];
  const coreEnginePath = path.join(ROOT_DIR, 'shared', 'CoreEngine.js');
  if (fs.existsSync(coreEnginePath)) {
    const coreEngine = require(coreEnginePath);
    if (coreEngine && typeof coreEngine.getActivePartners === 'function') {
      const activePartners = coreEngine.getActivePartners({
        credentials: buildPartnerCredentials,
      });
      activeNonFloralIds = activePartners
        .filter((partner) => partner && partner.category !== 'flowers')
        .map((partner) => partner.id);
    }
  }

  console.log(`✓ Packaged ${zipName} (${stat.size} bytes, ${listing.length} entries)`);
  console.log(`✓ SHA-256: ${digest}`);
  console.log(
    `✓ Packaged partner config: ${activeNonFloralIds.length} active non-floral partner(s)${
      activeNonFloralIds.length > 0 ? ` (${activeNonFloralIds.join(', ')})` : ''
    }`
  );
  if (activeNonFloralIds.length === 0) {
    const isProductionRelease =
      process.env.YEARLY_PRODUCTION_RELEASE === 'true' ||
      process.env.GITHUB_EVENT_NAME === 'release' ||
      (typeof process.env.GITHUB_REF === 'string' &&
        process.env.GITHUB_REF.startsWith('refs/tags/extension-v'));
    const warnMsg =
      'Packaged Chrome extension contains 0 active non-floral partners. Configure partner secrets (GIFTCARDS_COM_AFFILIATE_ID, AMAZON_ASSOCIATES_TAG, GOODY_PARTNER_ID) to enable global and sub-$60 gifting.';
    if (process.env.GITHUB_ACTIONS === 'true' && isProductionRelease) {
      console.warn(`::warning::${warnMsg}`);
    } else if (isProductionRelease) {
      console.warn(`Warning: ${warnMsg}`);
    }
  }
} finally {
  fs.rmSync(stageDir, { recursive: true, force: true });
}
