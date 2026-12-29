#!/usr/bin/env node
/**
 * Validates that a release git tag matches ^extension-v[0-9]+\.[0-9]+\.[0-9]+$
 * and matches the version declared in extension/manifest.json.
 *
 * Usage:
 *   node scripts/verify-extension-tag.mjs --tag extension-v1.0.11
 *   TAG_NAME=extension-v1.0.11 node scripts/verify-extension-tag.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const TAG_PATTERN = /^extension-v([0-9]+\.[0-9]+\.[0-9]+)$/;

function parseArgs(argv) {
  let tag = process.env.TAG_NAME || '';
  let manifestPath = path.join(ROOT_DIR, 'extension', 'manifest.json');

  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--tag' && argv[i + 1] !== undefined) {
      tag = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--manifest' && argv[i + 1] !== undefined) {
      manifestPath = path.resolve(argv[i + 1]);
      i += 1;
    }
  }

  return { tag, manifestPath };
}

const { tag, manifestPath } = parseArgs(process.argv.slice(2));

if (!tag) {
  console.error('Error: Release tag is required via --tag or TAG_NAME environment variable.');
  process.exit(1);
}

const match = TAG_PATTERN.exec(tag);
if (!match) {
  console.error(
    `Error: Release tag '${tag}' does not match required format '^extension-v[0-9]+\\.[0-9]+\\.[0-9]+$'.`
  );
  process.exit(1);
}

const tagVersion = match[1];

if (!fs.existsSync(manifestPath)) {
  console.error(`Error: Manifest file not found at ${manifestPath}.`);
  process.exit(1);
}

let manifest;
try {
  manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
} catch (err) {
  console.error(`Error: Failed to parse manifest at ${manifestPath}: ${err.message}`);
  process.exit(1);
}

const manifestVersion = manifest?.version;
if (typeof manifestVersion !== 'string' || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(manifestVersion)) {
  console.error(
    `Error: extension/manifest.json version '${manifestVersion}' must match X.Y.Z semver.`
  );
  process.exit(1);
}

if (tagVersion !== manifestVersion) {
  console.error(
    `Error: Release tag '${tag}' (version ${tagVersion}) does not match extension/manifest.json version (${manifestVersion}).`
  );
  process.exit(1);
}

console.log(`✓ Release tag '${tag}' matches extension/manifest.json version ${manifestVersion}.`);
