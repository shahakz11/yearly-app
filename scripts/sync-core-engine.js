#!/usr/bin/env node
'use strict';

/**
 * Copies canonical shared bundles (shared/CoreEngine.js and shared/piiRedactor.js)
 * to gas/ and extension/core/ and verifies identical SHA-256 digests.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const BUNDLES = [
  {
    sourceRel: 'shared/CoreEngine.js',
    targetRels: ['gas/CoreEngine.js', 'extension/core/CoreEngine.js'],
  },
  {
    sourceRel: 'shared/piiRedactor.js',
    targetRels: ['gas/PiiRedactor.js', 'extension/core/piiRedactor.js'],
  },
];

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function main() {
  for (const { sourceRel, targetRels } of BUNDLES) {
    const sourcePath = path.join(ROOT_DIR, sourceRel);
    if (!fs.existsSync(sourcePath)) {
      console.error(`Error: Canonical source not found: ${sourceRel}`);
      process.exit(1);
    }

    const sourceHash = sha256(sourcePath);

    for (const targetRel of targetRels) {
      const targetPath = path.join(ROOT_DIR, targetRel);
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.copyFileSync(sourcePath, targetPath);

      const targetHash = sha256(targetPath);
      if (targetHash !== sourceHash) {
        console.error(
          `Error: SHA-256 mismatch after copying ${sourceRel} -> ${targetRel} (${sourceHash} !== ${targetHash})`
        );
        process.exit(1);
      }
    }

    console.log(
      `Synced ${sourceRel} -> ${targetRels.join(', ')} (sha256:${sourceHash.slice(0, 12)})`
    );
  }
}

main();
