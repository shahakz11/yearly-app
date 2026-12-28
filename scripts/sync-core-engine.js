#!/usr/bin/env node
'use strict';

/**
 * Copies the canonical shared/CoreEngine.js bundle to gas/CoreEngine.js and
 * extension/core/CoreEngine.js and verifies identical SHA-256 digests.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const SOURCE_REL = 'shared/CoreEngine.js';
const TARGET_RELS = [
  'gas/CoreEngine.js',
  'extension/core/CoreEngine.js',
];

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function main() {
  const sourcePath = path.join(ROOT_DIR, SOURCE_REL);
  if (!fs.existsSync(sourcePath)) {
    console.error(`Error: Canonical source not found: ${SOURCE_REL}`);
    process.exit(1);
  }

  const sourceHash = sha256(sourcePath);

  for (const targetRel of TARGET_RELS) {
    const targetPath = path.join(ROOT_DIR, targetRel);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.copyFileSync(sourcePath, targetPath);

    const targetHash = sha256(targetPath);
    if (targetHash !== sourceHash) {
      console.error(
        `Error: SHA-256 mismatch after copying ${SOURCE_REL} -> ${targetRel} (${sourceHash} !== ${targetHash})`,
      );
      process.exit(1);
    }
  }

  console.log(
    `Synced ${SOURCE_REL} -> ${TARGET_RELS.join(', ')} (sha256:${sourceHash.slice(0, 12)})`,
  );
}

main();
