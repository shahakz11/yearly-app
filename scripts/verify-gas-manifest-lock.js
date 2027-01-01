#!/usr/bin/env node
'use strict';

/**
 * Verifies (and locally refreshes) the PR-approved Google Apps Script manifest lock
 * (`gas/appsscript.approved.json`) against `gas/appsscript.json` and the OAuth scope
 * parity table in `marketing-kit/gwm-store-listing.md`.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_MANIFEST_PATH = path.join(REPO_ROOT, 'gas', 'appsscript.json');
const DEFAULT_LOCK_PATH = path.join(REPO_ROOT, 'gas', 'appsscript.approved.json');
const DEFAULT_GWM_LISTING_PATH = path.join(REPO_ROOT, 'marketing-kit', 'gwm-store-listing.md');

const FORBIDDEN_LEGACY_SCOPES = Object.freeze([
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/script.external_request',
]);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Recursively sorts plain-object keys lexicographically for deterministic hashing and comparison.
 *
 * @param {unknown} value
 * @return {unknown}
 */
function canonicalizeJson(value) {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeJson(item));
  }
  if (isPlainObject(value)) {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = canonicalizeJson(value[key]);
    }
    return sorted;
  }
  return value;
}

/**
 * Computes the canonical lowercase hex SHA-256 digest of a parsed GAS manifest object.
 *
 * @param {Record<string, unknown>} manifestObject
 * @return {string}
 */
function computeManifestSha256(manifestObject) {
  const canonicalJson = JSON.stringify(canonicalizeJson(manifestObject));
  return crypto.createHash('sha256').update(canonicalJson, 'utf8').digest('hex');
}

/**
 * Extracts active OAuth scope URIs from Section 4 of `marketing-kit/gwm-store-listing.md`.
 *
 * @param {string} markdown
 * @return {string[]}
 */
function extractGwmListingScopes(markdown) {
  const text = String(markdown || '');
  const sectionMatch = text.match(/##\s*4\.\s*OAuth Scope Parity Checklist[\s\S]*?(?=\n##\s|$)/i);
  if (!sectionMatch) {
    return [];
  }

  const scopes = [];
  const rowRegex = /^\|\s*\d+\s*\|\s*`(https:\/\/www\.googleapis\.com\/auth\/[^`]+)`\s*\|/gm;
  let match;
  while ((match = rowRegex.exec(sectionMatch[0])) !== null) {
    scopes.push(match[1].trim());
  }
  return scopes;
}

/**
 * Validates that a scope array contains unique non-empty strings and no forbidden legacy scopes.
 *
 * @param {unknown} scopes
 * @param {string} label
 * @param {string[]} errors
 * @return {string[]}
 */
function validateScopeList(scopes, label, errors) {
  if (!Array.isArray(scopes) || scopes.length === 0) {
    errors.push(`${label} must declare a non-empty oauthScopes array.`);
    return [];
  }

  const normalized = [];
  const seen = new Set();
  for (const scope of scopes) {
    if (typeof scope !== 'string' || !scope.trim()) {
      errors.push(`${label} contains an invalid non-string or empty OAuth scope entry.`);
      continue;
    }
    const trimmed = scope.trim();
    if (seen.has(trimmed)) {
      errors.push(`${label} contains duplicate OAuth scope '${trimmed}'.`);
    }
    seen.add(trimmed);
    normalized.push(trimmed);

    if (FORBIDDEN_LEGACY_SCOPES.includes(trimmed) || /script\.external_request$/i.test(trimmed)) {
      errors.push(`${label} includes forbidden legacy OAuth scope '${trimmed}'.`);
    }
  }
  return normalized;
}

/**
 * Verifies `gas/appsscript.json` against `gas/appsscript.approved.json` and optionally
 * `marketing-kit/gwm-store-listing.md`.
 *
 * @param {{
 *   manifestPath?: string,
 *   lockPath?: string,
 *   gwmListingPath?: string,
 *   checkGwmListing?: boolean
 * }} [options]
 * @return {{
 *   valid: boolean,
 *   actualSha256: string | null,
 *   expectedSha256: string | null,
 *   manifestScopes: string[],
 *   lockScopes: string[],
 *   gwmScopes: string[],
 *   errors: string[]
 * }}
 */
function verifyManifestLock(options = {}) {
  const manifestPath = options.manifestPath || DEFAULT_MANIFEST_PATH;
  const lockPath = options.lockPath || DEFAULT_LOCK_PATH;
  const gwmListingPath = options.gwmListingPath || DEFAULT_GWM_LISTING_PATH;
  const checkGwmListing = options.checkGwmListing !== false;

  const errors = [];
  let actualSha256 = null;
  let expectedSha256 = null;
  let manifestScopes = [];
  let lockScopes = [];
  let gwmScopes = [];

  // 1. Read & parse gas/appsscript.json
  let manifest = null;
  if (!fs.existsSync(manifestPath)) {
    errors.push(`Missing GAS manifest file: ${manifestPath}`);
  } else {
    try {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (!isPlainObject(parsed)) {
        errors.push(`GAS manifest must be a JSON object: ${manifestPath}`);
      } else {
        manifest = parsed;
        actualSha256 = computeManifestSha256(manifest);
        manifestScopes = validateScopeList(manifest.oauthScopes, 'gas/appsscript.json', errors);
      }
    } catch (err) {
      errors.push(`Invalid JSON in ${manifestPath}: ${err.message}`);
    }
  }

  // 2. Read & parse gas/appsscript.approved.json
  let lock = null;
  if (!fs.existsSync(lockPath)) {
    errors.push(
      `Missing approved GAS manifest lock file: ${lockPath}. Run 'npm run gas:manifest:lock' locally and commit the updated lock file via PR review.`
    );
  } else {
    try {
      const parsed = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
      if (!isPlainObject(parsed)) {
        errors.push(`Approved GAS manifest lock must be a JSON object: ${lockPath}`);
      } else {
        lock = parsed;
        if (typeof lock.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(lock.sha256)) {
          errors.push(
            `Approved GAS manifest lock '${lockPath}' must declare a 64-character lowercase hex sha256 digest.`
          );
        } else {
          expectedSha256 = lock.sha256;
        }
        lockScopes = validateScopeList(lock.oauthScopes, 'gas/appsscript.approved.json', errors);
      }
    } catch (err) {
      errors.push(`Invalid JSON in ${lockPath}: ${err.message}`);
    }
  }

  // 3. Compare canonical SHA-256 digest and locked oauthScopes
  if (actualSha256 && expectedSha256 && actualSha256 !== expectedSha256) {
    errors.push(
      `GAS manifest SHA-256 mismatch: gas/appsscript.json canonical sha256 (${actualSha256}) does not match gas/appsscript.approved.json (${expectedSha256}). Run 'npm run gas:manifest:lock' locally after reviewing manifest changes and commit the updated lock file in your PR.`
    );
  }

  if (manifest && lock && manifestScopes.length > 0 && lockScopes.length > 0) {
    if (JSON.stringify(manifestScopes) !== JSON.stringify(lockScopes)) {
      errors.push(
        `OAuth scopes in gas/appsscript.json do not match gas/appsscript.approved.json. Run 'npm run gas:manifest:lock' locally and review scope changes in your PR.`
      );
    }
  }

  // 4. Verify 1-to-1 OAuth scope parity against marketing-kit/gwm-store-listing.md
  if (checkGwmListing) {
    if (!fs.existsSync(gwmListingPath)) {
      errors.push(`Missing Marketplace listing specification: ${gwmListingPath}`);
    } else {
      const listingMarkdown = fs.readFileSync(gwmListingPath, 'utf8');
      gwmScopes = extractGwmListingScopes(listingMarkdown);
      if (gwmScopes.length === 0) {
        errors.push(
          `Unable to extract OAuth Scope Parity Checklist scopes from ${gwmListingPath}.`
        );
      } else if (manifestScopes.length > 0) {
        const manifestSet = new Set(manifestScopes);
        const gwmSet = new Set(gwmScopes);
        const missingFromManifest = gwmScopes.filter((s) => !manifestSet.has(s));
        const extraInManifest = manifestScopes.filter((s) => !gwmSet.has(s));
        if (missingFromManifest.length > 0) {
          errors.push(
            `gas/appsscript.json is missing OAuth scope(s) declared in marketing-kit/gwm-store-listing.md: ${missingFromManifest.join(', ')}`
          );
        }
        if (extraInManifest.length > 0) {
          errors.push(
            `gas/appsscript.json declares OAuth scope(s) not listed in marketing-kit/gwm-store-listing.md: ${extraInManifest.join(', ')}`
          );
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    actualSha256,
    expectedSha256,
    manifestScopes,
    lockScopes,
    gwmScopes,
    errors,
  };
}

/**
 * Generates and writes `gas/appsscript.approved.json` from `gas/appsscript.json`.
 * Refuses to run in automated CI environments so human PR review approves every lock update.
 *
 * @param {{
 *   manifestPath?: string,
 *   lockPath?: string,
 *   env?: NodeJS.ProcessEnv
 * }} [options]
 * @return {{ lockPath: string, lockData: { schemaVersion: number, manifestPath: string, sha256: string, oauthScopes: string[] } }}
 */
function writeManifestLock(options = {}) {
  const env = options.env || process.env;
  if (env && (env.CI === 'true' || env.GITHUB_ACTIONS === 'true')) {
    throw new Error(
      'Refusing to rewrite gas/appsscript.approved.json inside CI. Refresh the manifest lock locally via `npm run gas:manifest:lock` and submit it for PR review.'
    );
  }

  const manifestPath = options.manifestPath || DEFAULT_MANIFEST_PATH;
  const lockPath = options.lockPath || DEFAULT_LOCK_PATH;
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const scopeErrors = [];
  const oauthScopes = validateScopeList(manifest.oauthScopes, 'gas/appsscript.json', scopeErrors);
  if (scopeErrors.length > 0) {
    throw new Error(scopeErrors.join(' '));
  }

  const lockData = {
    schemaVersion: 1,
    manifestPath: 'gas/appsscript.json',
    sha256: computeManifestSha256(manifest),
    oauthScopes,
  };

  fs.writeFileSync(lockPath, `${JSON.stringify(lockData, null, 2)}\n`, 'utf8');
  return { lockPath, lockData };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const writeMode = argv.includes('--write');

  try {
    if (writeMode) {
      const { lockPath, lockData } = writeManifestLock();
      console.log(`Updated ${path.relative(REPO_ROOT, lockPath)} (sha256: ${lockData.sha256}).`);
    }

    const result = verifyManifestLock();
    if (!result.valid) {
      console.error('GAS manifest lock verification failed:');
      for (const err of result.errors) {
        console.error(`  ✗ ${err}`);
      }
      process.exit(1);
    }

    console.log(
      `✓ gas/appsscript.json matches gas/appsscript.approved.json (sha256: ${result.actualSha256}) and all ${result.gwmScopes.length} OAuth scopes match marketing-kit/gwm-store-listing.md.`
    );
  } catch (err) {
    console.error(`GAS manifest lock error: ${err && err.message ? err.message : String(err)}`);
    process.exit(1);
  }
}

module.exports = {
  DEFAULT_MANIFEST_PATH,
  DEFAULT_LOCK_PATH,
  DEFAULT_GWM_LISTING_PATH,
  FORBIDDEN_LEGACY_SCOPES,
  isPlainObject,
  canonicalizeJson,
  computeManifestSha256,
  extractGwmListingScopes,
  verifyManifestLock,
  writeManifestLock,
};
