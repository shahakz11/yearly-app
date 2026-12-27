#!/usr/bin/env node
/**
 * Packages extension/ into dist/yearly-extension-v<version>.zip
 * and generates a matching .sha256 checksum file.
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const EXT_DIR = path.join(ROOT_DIR, 'extension');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const manifestPath = path.join(EXT_DIR, 'manifest.json');
if (!fs.existsSync(manifestPath)) {
  console.error('Error: extension/manifest.json not found.');
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const version = manifest.version;
if (!version || typeof version !== 'string') {
  console.error('Error: extension/manifest.json is missing a valid version string.');
  process.exit(1);
}

fs.mkdirSync(DIST_DIR, { recursive: true });
const zipName = `yearly-extension-v${version}.zip`;
const zipPath = path.join(DIST_DIR, zipName);
const shaPath = `${zipPath}.sha256`;

if (fs.existsSync(zipPath)) {
  fs.unlinkSync(zipPath);
}

execFileSync(
  'zip',
  ['-r', '-q', zipPath, '.', '-x', '*.DS_Store', '*__tests__*', '*.map'],
  { cwd: EXT_DIR, stdio: 'inherit' },
);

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
  'content/content.js',
  'popup/popup.html',
];

const missing = requiredEntries.filter((entry) => !listing.includes(entry));
if (missing.length > 0) {
  console.error(`Error: Packaged zip is missing required entries: ${missing.join(', ')}`);
  process.exit(1);
}

const digest = crypto.createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');
fs.writeFileSync(shaPath, `${digest}  ${zipName}\n`, 'utf8');

console.log(`✓ Packaged ${zipName} (${stat.size} bytes, ${listing.length} entries)`);
console.log(`✓ SHA-256: ${digest}`);
