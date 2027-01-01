#!/usr/bin/env node
/**
 * Repository hygiene, manifest/JSON validation, JS syntax check,
 * and CoreEngine.js cross-surface parity verification.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderTokensCss } from './sync-design-tokens.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..');

function parseRootArg(argv) {
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--root' && argv[i + 1]) {
      return path.resolve(argv[i + 1]);
    }
  }
  return DEFAULT_ROOT_DIR;
}

const ROOT_DIR = parseRootArg(process.argv.slice(2));

const failures = [];
let passed = 0;

function pass(msg) {
  passed += 1;
  console.log(`  ✓ ${msg}`);
}

function fail(msg) {
  failures.push(msg);
  console.error(`  ✗ ${msg}`);
}

function walkFiles(dir, predicate, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, predicate, results);
    } else if (predicate(full, entry.name)) {
      results.push(full);
    }
  }
  return results;
}

export function verifyDesignTokensAndBrandHygiene(rootDir = DEFAULT_ROOT_DIR) {
  const localFailures = [];
  const localPasses = [];
  const recordPass = (msg) => localPasses.push(msg);
  const recordFail = (msg) => localFailures.push(msg);

  const tokensJsonPath = path.join(rootDir, 'shared', 'tokens.json');
  const tokensCssPath = path.join(rootDir, 'extension', 'shared', 'tokens.css');

  if (!fs.existsSync(tokensJsonPath)) {
    recordFail('Missing canonical design tokens file: shared/tokens.json');
    return { passed: localPasses, failures: localFailures };
  }

  let tokens;
  try {
    tokens = JSON.parse(fs.readFileSync(tokensJsonPath, 'utf8'));
  } catch (err) {
    recordFail(`Invalid JSON in shared/tokens.json: ${err.message}`);
    return { passed: localPasses, failures: localFailures };
  }

  // 7a. Verify extension/shared/tokens.css matches deterministic generator output
  const expectedTokensCss = renderTokensCss(tokens);
  if (!fs.existsSync(tokensCssPath)) {
    recordFail(
      'Missing generated token stylesheet: extension/shared/tokens.css — run npm run build:tokens'
    );
  } else {
    const actualTokensCss = fs.readFileSync(tokensCssPath, 'utf8');
    if (actualTokensCss !== expectedTokensCss) {
      recordFail(
        'extension/shared/tokens.css does not match shared/tokens.json — run npm run build:tokens'
      );
    } else {
      recordPass('extension/shared/tokens.css matches shared/tokens.json');
    }
  }

  // 7a-2. Verify extension/core/contrast-tokens.css matches shared/tokens/contrast-tokens.css byte-for-byte
  const contrastSourcePath = path.join(rootDir, 'shared', 'tokens', 'contrast-tokens.css');
  const contrastTargetPath = path.join(rootDir, 'extension', 'core', 'contrast-tokens.css');
  if (!fs.existsSync(contrastSourcePath)) {
    recordFail('Missing canonical contrast tokens file: shared/tokens/contrast-tokens.css');
  } else if (!fs.existsSync(contrastTargetPath)) {
    recordFail(
      'Missing synced contrast token stylesheet: extension/core/contrast-tokens.css — run npm run build:tokens'
    );
  } else {
    const canonicalContrastBuf = fs.readFileSync(contrastSourcePath);
    const extensionContrastBuf = fs.readFileSync(contrastTargetPath);
    if (!extensionContrastBuf.equals(canonicalContrastBuf)) {
      recordFail(
        'extension/core/contrast-tokens.css does not match shared/tokens/contrast-tokens.css — edit shared/tokens/contrast-tokens.css and run npm run build:tokens'
      );
    } else {
      recordPass('extension/core/contrast-tokens.css matches shared/tokens/contrast-tokens.css');
    }
  }

  // 7b. Verify token stylesheet load order in popup.html and manifest.json
  const popupHtmlPath = path.join(rootDir, 'extension', 'popup', 'popup.html');
  if (fs.existsSync(popupHtmlPath)) {
    const popupHtml = fs.readFileSync(popupHtmlPath, 'utf8');
    const tokensIdx = popupHtml.indexOf('../shared/tokens.css');
    const popupCssIdx = popupHtml.indexOf('popup.css');
    if (tokensIdx === -1 || popupCssIdx === -1 || tokensIdx > popupCssIdx) {
      recordFail('extension/popup/popup.html must load ../shared/tokens.css before popup.css');
    } else {
      recordPass('extension/popup/popup.html loads ../shared/tokens.css before popup.css');
    }
  }

  const extManifestPath = path.join(rootDir, 'extension', 'manifest.json');
  if (fs.existsSync(extManifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(extManifestPath, 'utf8'));
    const cssList = manifest.content_scripts?.[0]?.css || [];
    const tokensIdx = cssList.indexOf('shared/tokens.css');
    const contentIdx = cssList.indexOf('content/content.css');
    if (tokensIdx === -1 || contentIdx === -1 || tokensIdx > contentIdx) {
      recordFail(
        'extension/manifest.json content_scripts[0].css must load shared/tokens.css before content/content.css'
      );
    } else {
      recordPass('extension/manifest.json loads shared/tokens.css before content/content.css');
    }
  }

  // 7c. Verify gas/appsscript.json layoutProperties colors match shared/tokens.json
  const gasManifestPath = path.join(rootDir, 'gas', 'appsscript.json');
  if (fs.existsSync(gasManifestPath)) {
    const gasManifest = JSON.parse(fs.readFileSync(gasManifestPath, 'utf8'));
    const layout = gasManifest.addOns?.common?.layoutProperties || {};
    const expectedPrimary = String(tokens.gas?.layoutProperties?.primaryColor || '').toUpperCase();
    const expectedSecondary = String(
      tokens.gas?.layoutProperties?.secondaryColor || ''
    ).toUpperCase();
    const actualPrimary = String(layout.primaryColor || '').toUpperCase();
    const actualSecondary = String(layout.secondaryColor || '').toUpperCase();

    if (actualPrimary !== expectedPrimary || actualSecondary !== expectedSecondary) {
      recordFail(
        `gas/appsscript.json layoutProperties mismatch: expected primaryColor=${expectedPrimary}, secondaryColor=${expectedSecondary}; found primaryColor=${actualPrimary || 'unset'}, secondaryColor=${actualSecondary || 'unset'}`
      );
    } else {
      recordPass(
        `gas/appsscript.json layoutProperties match Yearly tokens (${actualPrimary} / ${actualSecondary})`
      );
    }
  }

  // 7d. Block disallowed legacy hex colors in extension CSS and gas/appsscript.json
  const disallowedHexes = (tokens.disallowed?.hexColors || []).map((h) => String(h).toUpperCase());
  const colorCheckTargets = [
    'extension/popup/popup.css',
    'extension/content/content.css',
    'gas/appsscript.json',
  ];
  const colorHits = [];
  for (const rel of colorCheckTargets) {
    const abs = path.join(rootDir, rel);
    if (!fs.existsSync(abs)) continue;
    const content = fs.readFileSync(abs, 'utf8').toUpperCase();
    for (const hex of disallowedHexes) {
      if (content.includes(hex)) {
        colorHits.push(`${rel} contains disallowed hex ${hex}`);
      }
    }
  }
  if (colorHits.length > 0) {
    for (const hit of colorHits) recordFail(hit);
  } else {
    recordPass(
      `Zero disallowed legacy brand hex colors across ${colorCheckTargets.length} surface styling/manifest files`
    );
  }

  // 7e. Block disallowed user-facing legacy brand strings in extension/ and gas/ runtime files
  const disallowedStrings = tokens.disallowed?.brandStrings || [];
  const brandScanDirs = ['extension', 'gas'];
  const brandScanFiles = brandScanDirs.flatMap((dirName) =>
    walkFiles(path.join(rootDir, dirName), (full, name) => {
      if (full.includes(`${path.sep}__tests__${path.sep}`)) return false;
      return name.endsWith('.js') || name.endsWith('.html') || name.endsWith('.json');
    })
  );
  const brandHits = [];
  for (const file of brandScanFiles) {
    const rel = path.relative(rootDir, file);
    const content = fs.readFileSync(file, 'utf8');
    for (const banned of disallowedStrings) {
      if (content.includes(banned)) {
        brandHits.push(`${rel} contains disallowed legacy brand string '${banned}'`);
      }
    }
  }
  if (brandHits.length > 0) {
    for (const hit of brandHits) recordFail(hit);
  } else {
    recordPass(
      `Zero disallowed legacy user-facing brand strings across ${brandScanFiles.length} extension/GAS files`
    );
  }

  // 7f. Verify modal gift card tab pricing copy matches $15-$100 tiers
  const contentJsPath = path.join(rootDir, 'extension', 'content', 'content.js');
  if (fs.existsSync(contentJsPath)) {
    const contentJs = fs.readFileSync(contentJsPath, 'utf8');
    if (/Gift Cards\s*\(\$15[\u2013-]\$50\)/i.test(contentJs)) {
      recordFail(
        'extension/content/content.js contains stale Gift Cards ($15–$50) label; expected ($15–$100)'
      );
    } else {
      recordPass('extension/content/content.js gift card pricing label matches $15–$100 tiers');
    }
  }

  return { passed: localPasses, failures: localFailures };
}

const COMMIT_SHA_PIN_RE = /@[0-9a-f]{40}$/i;
const USES_LINE_RE = /^\s*(?:-\s*)?uses:\s*(.+)$/;
const CURL_PIPE_SHELL_RE =
  /\bcurl\b[^\n]*\|\s*(?:sudo\s+)?(?:(?:\/usr)?\/bin\/)?(?:env\s+)?(?:ba|da|z|k|a)?sh\b/i;

export function verifyWorkflowSupplyChainHygiene(rootDir = DEFAULT_ROOT_DIR) {
  const localFailures = [];
  const localPasses = [];
  const recordPass = (msg) => localPasses.push(msg);
  const recordFail = (msg) => localFailures.push(msg);

  const workflowsDir = path.join(rootDir, '.github', 'workflows');
  if (!fs.existsSync(workflowsDir)) {
    return { passed: localPasses, failures: localFailures };
  }

  const workflowFiles = fs
    .readdirSync(workflowsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(?:ya?ml)$/i.test(entry.name))
    .map((entry) => path.join(workflowsDir, entry.name))
    .sort();

  let checkedUsesCount = 0;
  let unpinnedHits = 0;
  let curlPipeHits = 0;

  for (const file of workflowFiles) {
    const rel = path.relative(rootDir, file).split(path.sep).join('/');
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);

    // Check non-local uses: lines for 40-char commit SHA pinning
    for (let i = 0; i < lines.length; i += 1) {
      const trimmed = lines[i].trim();
      if (!trimmed || trimmed.startsWith('#')) continue;

      const usesMatch = USES_LINE_RE.exec(lines[i]);
      if (!usesMatch) continue;

      const rawValue = usesMatch[1].replace(/\s+#.*$/, '').trim();
      const cleanedRef = rawValue.replace(/^['"]|['"]$/g, '').trim();
      if (!cleanedRef || cleanedRef.startsWith('./')) continue;

      checkedUsesCount += 1;
      if (!COMMIT_SHA_PIN_RE.test(cleanedRef)) {
        unpinnedHits += 1;
        recordFail(
          `${rel}:${i + 1} uses unpinned action reference '${cleanedRef}' — pin to a 40-character commit SHA`
        );
      }
    }

    // Check logical shell lines (joining backslash continuations) for curl pipe-to-shell patterns
    let i = 0;
    while (i < lines.length) {
      const startLine = i + 1;
      const trimmed = lines[i].trim();
      if (!trimmed || trimmed.startsWith('#')) {
        i += 1;
        continue;
      }

      let logicalLine = trimmed;
      while (logicalLine.endsWith('\\') && i + 1 < lines.length) {
        i += 1;
        logicalLine = `${logicalLine.slice(0, -1).trimEnd()} ${lines[i].trim()}`;
      }

      if (CURL_PIPE_SHELL_RE.test(logicalLine)) {
        curlPipeHits += 1;
        recordFail(
          `${rel}:${startLine} pipes curl output directly to a shell — download a pinned release archive and verify its SHA-256 checksum instead`
        );
      }

      i += 1;
    }
  }

  if (unpinnedHits === 0) {
    recordPass(
      `All ${checkedUsesCount} external GitHub Actions uses: references across ${workflowFiles.length} workflow files are pinned to 40-char commit SHAs`
    );
  }
  if (curlPipeHits === 0) {
    recordPass(
      `Zero curl pipe-to-shell patterns detected across ${workflowFiles.length} workflow files`
    );
  }

  return { passed: localPasses, failures: localFailures };
}

const MIN_WORKFLOW_JOB_TIMEOUT_MINUTES = 1;
const MAX_WORKFLOW_JOB_TIMEOUT_MINUTES = 60;
const POSITIVE_INT_RE = /^\d+$/;

function parseWorkflowJobs(lines) {
  const jobs = [];
  let inJobsBlock = false;
  let jobIndent = null;
  let currentJob = null;
  let propIndent = null;

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const indent = rawLine.length - rawLine.trimStart().length;

    if (!inJobsBlock) {
      if (indent === 0 && /^jobs:\s*(?:#.*)?$/.test(trimmed)) {
        inJobsBlock = true;
      }
      continue;
    }

    if (indent === 0) {
      inJobsBlock = false;
      currentJob = null;
      propIndent = null;
      continue;
    }

    if (jobIndent === null) {
      jobIndent = indent;
    }

    if (indent === jobIndent) {
      const jobMatch = /^([a-zA-Z0-9_-]+):\s*(?:#.*)?$/.exec(trimmed);
      if (jobMatch) {
        currentJob = {
          id: jobMatch[1],
          line: i + 1,
          hasRunsOn: false,
          hasUses: false,
          hasTimeoutMinutes: false,
          rawTimeout: '',
          timeoutLine: null,
        };
        jobs.push(currentJob);
        propIndent = null;
      } else {
        currentJob = null;
        propIndent = null;
      }
      continue;
    }

    if (!currentJob || indent < jobIndent) continue;

    if (propIndent === null) {
      propIndent = indent;
    }

    if (indent !== propIndent) continue;

    if (/^runs-on:\s*(?:#.*|.+)?$/.test(trimmed)) {
      currentJob.hasRunsOn = true;
    } else if (/^uses:\s*.+$/.test(trimmed)) {
      currentJob.hasUses = true;
    } else if (/^timeout-minutes:/.test(trimmed)) {
      currentJob.hasTimeoutMinutes = true;
      currentJob.timeoutLine = i + 1;
      const afterColon = trimmed.slice('timeout-minutes:'.length);
      currentJob.rawTimeout = afterColon.replace(/\s+#.*$/, '').trim();
    }
  }

  return jobs;
}

export function verifyWorkflowJobTimeouts(rootDir = DEFAULT_ROOT_DIR) {
  const localFailures = [];
  const localPasses = [];
  const recordPass = (msg) => localPasses.push(msg);
  const recordFail = (msg) => localFailures.push(msg);

  const workflowsDir = path.join(rootDir, '.github', 'workflows');
  if (!fs.existsSync(workflowsDir)) {
    return { passed: localPasses, failures: localFailures };
  }

  const workflowFiles = fs
    .readdirSync(workflowsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(?:ya?ml)$/i.test(entry.name))
    .map((entry) => path.join(workflowsDir, entry.name))
    .sort();

  let checkedJobsCount = 0;
  let reusableCallerCount = 0;

  for (const file of workflowFiles) {
    const rel = path.relative(rootDir, file).split(path.sep).join('/');
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    const jobs = parseWorkflowJobs(lines);

    for (const job of jobs) {
      if (job.hasUses && !job.hasRunsOn) {
        reusableCallerCount += 1;
        continue;
      }

      if (!job.hasRunsOn) continue;

      checkedJobsCount += 1;
      if (!job.hasTimeoutMinutes) {
        recordFail(
          `${rel}:${job.line} job '${job.id}' is missing explicit timeout-minutes (expected integer ${MIN_WORKFLOW_JOB_TIMEOUT_MINUTES}-${MAX_WORKFLOW_JOB_TIMEOUT_MINUTES})`
        );
        continue;
      }

      const parsed = POSITIVE_INT_RE.test(job.rawTimeout)
        ? Number.parseInt(job.rawTimeout, 10)
        : NaN;
      if (
        !Number.isInteger(parsed) ||
        parsed < MIN_WORKFLOW_JOB_TIMEOUT_MINUTES ||
        parsed > MAX_WORKFLOW_JOB_TIMEOUT_MINUTES
      ) {
        recordFail(
          `${rel}:${job.timeoutLine} job '${job.id}' has invalid timeout-minutes '${job.rawTimeout}' (expected integer ${MIN_WORKFLOW_JOB_TIMEOUT_MINUTES}-${MAX_WORKFLOW_JOB_TIMEOUT_MINUTES})`
        );
      }
    }
  }

  if (localFailures.length === 0) {
    recordPass(
      `All ${checkedJobsCount} standard workflow jobs across ${workflowFiles.length} workflow files define explicit timeout-minutes (${MIN_WORKFLOW_JOB_TIMEOUT_MINUTES}-${MAX_WORKFLOW_JOB_TIMEOUT_MINUTES} min; ${reusableCallerCount} reusable workflow caller jobs skipped)`
    );
  }

  return { passed: localPasses, failures: localFailures };
}

const README_EXTENSION_TAG_RE = /\b(?:yearly-)?extension-v(\d+\.\d+\.\d+)\b/g;

export function verifyReadmeVersionParity(rootDir = DEFAULT_ROOT_DIR) {
  const localFailures = [];
  const localPasses = [];
  const recordPass = (msg) => localPasses.push(msg);
  const recordFail = (msg) => localFailures.push(msg);

  const extManifestPath = path.join(rootDir, 'extension', 'manifest.json');
  const readmePath = path.join(rootDir, 'README.md');

  if (!fs.existsSync(extManifestPath)) {
    recordFail('Missing extension/manifest.json for README version parity check');
    return { passed: localPasses, failures: localFailures };
  }
  if (!fs.existsSync(readmePath)) {
    recordFail('Missing README.md for README version parity check');
    return { passed: localPasses, failures: localFailures };
  }

  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(extManifestPath, 'utf8'));
  } catch (err) {
    recordFail(`Invalid JSON in extension/manifest.json: ${err.message}`);
    return { passed: localPasses, failures: localFailures };
  }

  const expectedVersion = typeof manifest.version === 'string' ? manifest.version.trim() : '';
  const versionParts = /^(\d+)\.(\d+)\.(\d+)$/.exec(expectedVersion);
  if (!versionParts) {
    recordFail(
      `extension/manifest.json version '${manifest.version}' must be X.Y.Z semver for README version parity check`
    );
    return { passed: localPasses, failures: localFailures };
  }

  const manifestMajor = versionParts[1];
  const majorPattern = manifestMajor === '1' ? '1' : `(?:1|${manifestMajor})`;
  const extensionSemverRe = new RegExp(
    `(?<![\\w.-])v?(${majorPattern}\\.\\d+\\.\\d+)(?!(?:\\.\\d|[0-9a-zA-Z_-]))`,
    'g'
  );

  const lines = fs.readFileSync(readmePath, 'utf8').split(/\r?\n/);
  let checkedCount = 0;
  let mismatchCount = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNum = i + 1;

    for (const match of line.matchAll(README_EXTENSION_TAG_RE)) {
      checkedCount += 1;
      const found = match[1];
      if (found !== expectedVersion) {
        mismatchCount += 1;
        recordFail(
          `README.md:${lineNum} references '${match[0]}' (version ${found}), expected ${expectedVersion} to match extension/manifest.json`
        );
      }
    }

    for (const match of line.matchAll(extensionSemverRe)) {
      checkedCount += 1;
      const found = match[1];
      if (found !== expectedVersion) {
        mismatchCount += 1;
        recordFail(
          `README.md:${lineNum} references extension version '${match[0]}' (${found}), expected ${expectedVersion} to match extension/manifest.json`
        );
      }
    }
  }

  if (checkedCount === 0) {
    recordFail(
      `README.md contains no extension version references matching extension/manifest.json (${expectedVersion})`
    );
  } else if (mismatchCount === 0) {
    recordPass(
      `README.md: all ${checkedCount} extension version reference(s) match extension/manifest.json (${expectedVersion})`
    );
  }

  return { passed: localPasses, failures: localFailures };
}

const QA_EXTENSION_VERSION_RE = /^\*\*Version:\*\*\s*([^\s]+)\s*$/m;
const QA_WORKFLOW_REF_RE = /\.github\/workflows\/([a-z0-9._-]+\.ya?ml)\b/gi;
const QA_WHATSAPP_FLORISTONE_EXPECTATION_RE =
  /(?:whatsapp[^\n]*(?:and\s+(?:the\s+)?(?:floristone|bouquet)[^\n]*link|includes?\s+(?:the\s+)?(?:floristone|bouquet)[^\n]*link)|floristone\s+gifting\s+link)/i;
const QA_STALE_POPUP_IMPORT_DROP_RE =
  /(?:#creatorTabImport[^\n]*(?:drop\s+or\s+browse|browse\s+or\s+drop)|(?:drop\s+or\s+browse|browse\s+or\s+drop)[^\n]*#creatorTabImport)/i;

const QA_EXTENSION_REQUIRED_MARKERS = [
  {
    label: 'full-tab CSV/ICS import handoff (?view=import-csv)',
    test: (text) => text.includes('?view=import-csv'),
  },
  {
    label: 'full-tab backup restore handoff (?view=restore-backup)',
    test: (text) => text.includes('?view=restore-backup'),
  },
  {
    label: 'inline edit / delete / undo flow',
    test: (text) => /inline\s+edit/i.test(text) && /\bundo\b/i.test(text),
  },
  {
    label: 'JSON/CSV backup & restore flow',
    test: (text) => /\bbackup\b/i.test(text) && /\brestore\b/i.test(text),
  },
  {
    label: 'bulk import summary & retry flow',
    test: (text) => /\bretry\b/i.test(text),
  },
  {
    label: 'recipient profiles flow',
    test: (text) => /recipient\s+profile/i.test(text),
  },
  {
    label: 'gift tracker flow',
    test: (text) => /gift\s+tracker/i.test(text),
  },
  {
    label: 'overdue & snooze queue flow',
    test: (text) => /\boverdue\b/i.test(text) && /\bsnooze/i.test(text),
  },
];

const QA_ADDON_REQUIRED_MARKERS = [
  {
    label: 'Calendar Picker & Bulk Import (CSV / ICS) flow',
    test: (text) => /calendar\s+picker/i.test(text) && /bulk\s+import/i.test(text),
  },
  {
    label: 'Optional-Year Quick-Add flow',
    test: (text) =>
      /quick[\s-]+add/i.test(text) && /optional[\s-]+year|origin\s+year|quickAddYear/i.test(text),
  },
  {
    label: 'Inline Edit / Delete & Safe Undo flow',
    test: (text) =>
      /edit\s+event/i.test(text) && /delete\s+event/i.test(text) && /undo\s+delete/i.test(text),
  },
  {
    label: 'Recipient Profiles & JSON Backup flow',
    test: (text) => /recipient\s+profile/i.test(text) && /backup/i.test(text),
  },
  {
    label: 'Contacts / OpenLink URL allowlist guard flow',
    test: (text) => /openlink/i.test(text) && /allowlist/i.test(text),
  },
];

export function verifyManualQaChecklistHygiene(rootDir = DEFAULT_ROOT_DIR) {
  const localFailures = [];
  const localPasses = [];
  const recordPass = (msg) => localPasses.push(msg);
  const recordFail = (msg) => localFailures.push(msg);

  const extManifestPath = path.join(rootDir, 'extension', 'manifest.json');
  const gasManifestPath = path.join(rootDir, 'gas', 'appsscript.json');
  const extChecklistRel = 'internal-docs/qa/MANUAL_QA_EXTENSION.md';
  const addonChecklistRel = 'internal-docs/qa/MANUAL_QA_ADDON.md';
  const extChecklistPath = path.join(rootDir, extChecklistRel);
  const addonChecklistPath = path.join(rootDir, addonChecklistRel);

  // 1. Validate Chrome Extension manual QA checklist
  if (!fs.existsSync(extManifestPath)) {
    recordFail('Missing extension/manifest.json for manual QA checklist hygiene check');
  } else if (!fs.existsSync(extChecklistPath)) {
    recordFail(`Missing ${extChecklistRel} for manual QA checklist hygiene check`);
  } else {
    let extManifest;
    try {
      extManifest = JSON.parse(fs.readFileSync(extManifestPath, 'utf8'));
    } catch (err) {
      recordFail(`Invalid JSON in extension/manifest.json: ${err.message}`);
    }

    if (extManifest) {
      const expectedVersion =
        typeof extManifest.version === 'string' ? extManifest.version.trim() : '';
      const extChecklist = fs.readFileSync(extChecklistPath, 'utf8');
      const versionMatch = QA_EXTENSION_VERSION_RE.exec(extChecklist);
      const foundVersion = versionMatch ? versionMatch[1].trim() : '';

      if (!expectedVersion) {
        recordFail('extension/manifest.json is missing a valid version string');
      } else if (foundVersion !== expectedVersion) {
        recordFail(
          `${extChecklistRel} version '${foundVersion || 'missing'}' does not match extension/manifest.json — update ${extChecklistRel} to Version: ${expectedVersion}`
        );
      } else {
        recordPass(`${extChecklistRel} version (${foundVersion}) matches extension/manifest.json`);
      }

      const removedExtLabels = ['Send Bouquet', 'Sync & Enrich All Celebrations'];
      const extLabelHits = [];
      for (const label of removedExtLabels) {
        if (extChecklist.toLowerCase().includes(label.toLowerCase())) {
          extLabelHits.push(label);
          recordFail(`${extChecklistRel} references removed UI label '${label}'`);
        }
      }
      if (extLabelHits.length === 0) {
        recordPass(`${extChecklistRel} contains no removed extension CTA/sync labels`);
      }

      if (QA_WHATSAPP_FLORISTONE_EXPECTATION_RE.test(extChecklist)) {
        recordFail(
          `${extChecklistRel} must not expect FloristOne links in WhatsApp shares (raw floristone.com/cart.cfm URLs are stripped by CoreEngine)`
        );
      } else {
        recordPass(`${extChecklistRel} does not expect FloristOne links in WhatsApp shares`);
      }

      if (QA_STALE_POPUP_IMPORT_DROP_RE.test(extChecklist)) {
        recordFail(
          `${extChecklistRel} contains stale popup file-drop wording inside #creatorTabImport — document the full-tab upload handoff (?view=import-csv)`
        );
      } else {
        recordPass(
          `${extChecklistRel} contains no stale popup file-drop wording in #creatorTabImport`
        );
      }

      const missingExtMarkers = [];
      for (const marker of QA_EXTENSION_REQUIRED_MARKERS) {
        if (!marker.test(extChecklist)) {
          missingExtMarkers.push(marker.label);
          recordFail(`${extChecklistRel} is missing required workflow coverage: ${marker.label}`);
        }
      }
      if (missingExtMarkers.length === 0) {
        recordPass(
          `${extChecklistRel} includes all ${QA_EXTENSION_REQUIRED_MARKERS.length} required workflow markers`
        );
      }
    }
  }

  // 2. Validate Google Workspace Add-on manual QA checklist
  if (!fs.existsSync(gasManifestPath)) {
    recordFail('Missing gas/appsscript.json for manual QA checklist hygiene check');
  } else if (!fs.existsSync(addonChecklistPath)) {
    recordFail(`Missing ${addonChecklistRel} for manual QA checklist hygiene check`);
  } else {
    let gasManifest;
    try {
      gasManifest = JSON.parse(fs.readFileSync(gasManifestPath, 'utf8'));
    } catch (err) {
      recordFail(`Invalid JSON in gas/appsscript.json: ${err.message}`);
    }

    if (gasManifest) {
      const addonChecklist = fs.readFileSync(addonChecklistPath, 'utf8');
      const addonChecklistLower = addonChecklist.toLowerCase();

      // 2a. Workflow filename validation (case-insensitive)
      const workflowsDir = path.join(rootDir, '.github', 'workflows');
      const existingWorkflowsLower = new Set(
        fs.existsSync(workflowsDir)
          ? fs
              .readdirSync(workflowsDir, { withFileTypes: true })
              .filter((entry) => entry.isFile() && /\.(?:ya?ml)$/i.test(entry.name))
              .map((entry) => entry.name.toLowerCase())
          : []
      );

      const referencedWorkflows = [...addonChecklist.matchAll(QA_WORKFLOW_REF_RE)].map((m) => ({
        full: m[0],
        name: m[1],
        nameLower: m[1].toLowerCase(),
      }));

      let workflowMismatch = false;
      const seenMissing = new Set();
      for (const ref of referencedWorkflows) {
        if (!existingWorkflowsLower.has(ref.nameLower) && !seenMissing.has(ref.nameLower)) {
          seenMissing.add(ref.nameLower);
          workflowMismatch = true;
          recordFail(
            `${addonChecklistRel} references nonexistent workflow '${ref.full}' — use an existing file in .github/workflows/`
          );
        }
      }

      const citesDeployYml = referencedWorkflows.some((ref) => ref.nameLower === 'deploy.yml');
      if (!citesDeployYml) {
        workflowMismatch = true;
        recordFail(
          `${addonChecklistRel} must reference .github/workflows/deploy.yml for Google Apps Script deploys`
        );
      }
      if (!workflowMismatch) {
        recordPass(
          `${addonChecklistRel} workflow references are valid and include .github/workflows/deploy.yml`
        );
      }

      // 2b. GAS manifest brand colors (case-insensitive)
      const layout = gasManifest.addOns?.common?.layoutProperties || {};
      const expectedPrimary = String(layout.primaryColor || '').trim();
      const expectedSecondary = String(layout.secondaryColor || '').trim();
      let colorError = false;

      if (!expectedPrimary || !expectedSecondary) {
        colorError = true;
        recordFail(
          'gas/appsscript.json is missing addOns.common.layoutProperties primaryColor or secondaryColor'
        );
      } else {
        if (!addonChecklistLower.includes(expectedPrimary.toLowerCase())) {
          colorError = true;
          recordFail(
            `${addonChecklistRel} is missing gas/appsscript.json primaryColor ${expectedPrimary}`
          );
        }
        if (!addonChecklistLower.includes(expectedSecondary.toLowerCase())) {
          colorError = true;
          recordFail(
            `${addonChecklistRel} is missing gas/appsscript.json secondaryColor ${expectedSecondary}`
          );
        }
      }

      const legacyColors = ['#FF3008', '#006241'];
      for (const legacyHex of legacyColors) {
        if (addonChecklistLower.includes(legacyHex.toLowerCase())) {
          colorError = true;
          recordFail(`${addonChecklistRel} contains legacy brand color ${legacyHex}`);
        }
      }
      if (!colorError) {
        recordPass(
          `${addonChecklistRel} brand colors match gas/appsscript.json (${expectedPrimary} / ${expectedSecondary})`
        );
      }

      // 2c. Removed labels & WhatsApp FloristOne link expectation
      if (addonChecklistLower.includes('send bouquet')) {
        recordFail(`${addonChecklistRel} references removed UI label 'Send Bouquet'`);
      } else {
        recordPass(`${addonChecklistRel} contains no removed add-on CTA labels`);
      }

      if (QA_WHATSAPP_FLORISTONE_EXPECTATION_RE.test(addonChecklist)) {
        recordFail(
          `${addonChecklistRel} must not expect FloristOne or bouquet links in WhatsApp shares`
        );
      } else {
        recordPass(`${addonChecklistRel} does not expect FloristOne links in WhatsApp shares`);
      }

      const missingAddonMarkers = [];
      for (const marker of QA_ADDON_REQUIRED_MARKERS) {
        if (!marker.test(addonChecklist)) {
          missingAddonMarkers.push(marker.label);
          recordFail(`${addonChecklistRel} is missing required workflow coverage: ${marker.label}`);
        }
      }
      if (missingAddonMarkers.length === 0) {
        recordPass(
          `${addonChecklistRel} includes all ${QA_ADDON_REQUIRED_MARKERS.length} required workflow markers`
        );
      }
    }
  }

  return { passed: localPasses, failures: localFailures };
}

function runCli() {
  console.log('=== Running Repository Hygiene Checks ===');

  // 1. Validate JSON & webmanifest files
  const jsonFiles = [
    ...walkFiles(
      ROOT_DIR,
      (_full, name) => name.endsWith('.json') || name.endsWith('.webmanifest')
    ),
  ];

  for (const file of jsonFiles) {
    const rel = path.relative(ROOT_DIR, file);
    try {
      JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      fail(`Invalid JSON in ${rel}: ${err.message}`);
    }
  }
  pass(`Validated ${jsonFiles.length} JSON/webmanifest files`);

  // 2. Validate Chrome extension manifest & referenced files
  const extManifestPath = path.join(ROOT_DIR, 'extension', 'manifest.json');
  if (!fs.existsSync(extManifestPath)) {
    fail('Missing extension/manifest.json');
  } else {
    const manifest = JSON.parse(fs.readFileSync(extManifestPath, 'utf8'));
    if (manifest.manifest_version !== 3) {
      fail(
        `extension/manifest.json must declare manifest_version 3 (found ${manifest.manifest_version})`
      );
    } else {
      pass(`extension/manifest.json is MV3 (v${manifest.version})`);
    }

    const versionMatch =
      typeof manifest.version === 'string' && /^(\d+)\.(\d+)\.(\d+)$/.exec(manifest.version);
    if (!versionMatch) {
      fail(`extension/manifest.json version '${manifest.version}' must be X.Y.Z semver`);
    } else {
      const [, maj, min, pat] = versionMatch.map((n) => Number.parseInt(n, 10));
      const isAboveLive107 = maj > 1 || (maj === 1 && (min > 0 || pat >= 8));
      if (!isAboveLive107) {
        fail(
          `extension/manifest.json version ${manifest.version} must be >= 1.0.8 (above live CWS 1.0.7)`
        );
      } else {
        pass(`extension/manifest.json version ${manifest.version} is monotonically >= 1.0.8`);
      }
    }

    // Block stale ZIP archives committed in repository root
    const rootZipFiles = fs
      .readdirSync(ROOT_DIR, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.zip'))
      .map((entry) => entry.name);
    if (rootZipFiles.length > 0) {
      fail(
        `Stale root ZIP archive(s) found in repository root: ${rootZipFiles.join(', ')} — remove them and build via 'npm run package:extension' into dist/`
      );
    } else {
      pass('No stale ZIP archives in repository root');
    }

    // Enforce extension privacy & secret guardrails
    const telemetryPath = path.join(ROOT_DIR, 'extension', 'core', 'telemetry.js');
    if (fs.existsSync(telemetryPath)) {
      const telemetrySrc = fs.readFileSync(telemetryPath, 'utf8');
      if (/\bfetch\s*\(/.test(telemetrySrc)) {
        fail('extension/core/telemetry.js must not perform automatic remote fetch() POSTs');
      } else {
        pass('extension/core/telemetry.js is strictly local-only (no remote fetch POSTs)');
      }
    }

    const extJsFiles = walkFiles(path.join(ROOT_DIR, 'extension'), (_full, name) =>
      name.endsWith('.js')
    );
    const secretOrTrackerHits = [];
    for (const extFile of extJsFiles) {
      const src = fs.readFileSync(extFile, 'utf8');
      if (/GA_API_SECRET|google-analytics\.com\/mp\/collect/.test(src)) {
        secretOrTrackerHits.push(path.relative(ROOT_DIR, extFile));
      }
    }
    if (secretOrTrackerHits.length > 0) {
      fail(
        `Embedded analytics secret or GA4 tracker detected in: ${secretOrTrackerHits.join(', ')}`
      );
    } else {
      pass(
        `No embedded analytics secrets or GA4 trackers in extension/ (${extJsFiles.length} JS files scanned)`
      );
    }

    const referencedPaths = [];
    if (manifest.background?.service_worker)
      referencedPaths.push(manifest.background.service_worker);
    if (manifest.action?.default_popup) referencedPaths.push(manifest.action.default_popup);
    for (const iconPath of Object.values(manifest.icons || {})) referencedPaths.push(iconPath);
    for (const iconPath of Object.values(manifest.action?.default_icon || {}))
      referencedPaths.push(iconPath);
    for (const cs of manifest.content_scripts || []) {
      for (const jsFile of cs.js || []) referencedPaths.push(jsFile);
      for (const cssFile of cs.css || []) referencedPaths.push(cssFile);
    }

    const syncedExtensionSources = new Map([
      ['core/CoreEngine.js', 'shared/CoreEngine.js'],
      ['core/piiRedactor.js', 'shared/piiRedactor.js'],
    ]);

    const missingRefs = [...new Set(referencedPaths)].filter((p) => {
      if (fs.existsSync(path.join(ROOT_DIR, 'extension', p))) {
        return false;
      }
      const canonicalRel = syncedExtensionSources.get(p);
      if (canonicalRel && fs.existsSync(path.join(ROOT_DIR, canonicalRel))) {
        return false;
      }
      return true;
    });
    if (missingRefs.length > 0) {
      fail(`extension/manifest.json references missing files: ${missingRefs.join(', ')}`);
    } else {
      pass(
        `All ${new Set(referencedPaths).size} files referenced in extension/manifest.json exist (or have canonical shared/ sources)`
      );
    }
  }

  // 3. Validate GAS appsscript.json and .clasp.json
  const gasManifestPath = path.join(ROOT_DIR, 'gas', 'appsscript.json');
  if (!fs.existsSync(gasManifestPath)) {
    fail('Missing gas/appsscript.json');
  } else {
    const gasManifest = JSON.parse(fs.readFileSync(gasManifestPath, 'utf8'));
    if (gasManifest.runtimeVersion !== 'V8') {
      fail(`gas/appsscript.json expected runtimeVersion 'V8', got '${gasManifest.runtimeVersion}'`);
    } else {
      pass('gas/appsscript.json valid (V8 runtime)');
    }
  }

  const claspExamplePath = path.join(ROOT_DIR, '.clasp.json.example');
  if (!fs.existsSync(claspExamplePath)) {
    fail('Missing .clasp.json.example');
  } else {
    const claspExample = JSON.parse(fs.readFileSync(claspExamplePath, 'utf8'));
    if (!claspExample.scriptId || !claspExample.rootDir) {
      fail('.clasp.json.example must define scriptId and rootDir');
    } else {
      pass(`.clasp.json.example valid (rootDir=${claspExample.rootDir})`);
    }
  }

  const claspPath = path.join(ROOT_DIR, '.clasp.json');
  if (fs.existsSync(claspPath)) {
    const clasp = JSON.parse(fs.readFileSync(claspPath, 'utf8'));
    if (!clasp.scriptId || !clasp.rootDir) {
      fail('.clasp.json must define scriptId and rootDir');
    } else {
      pass(`.clasp.json valid (rootDir=${clasp.rootDir})`);
    }
  }

  // 4. Shared bundle byte-identical parity across shared/, gas/, extension/core/
  // Read-only: canonical shared/ sources are required; any present gitignored copies in
  // gas/ or extension/core/ must match byte-for-byte, while absent copies on a fresh
  // checkout pass until `npm run build:core` generates them.
  const syncedBundles = [
    {
      name: 'CoreEngine.js',
      canonical: 'shared/CoreEngine.js',
      targets: ['gas/CoreEngine.js', 'extension/core/CoreEngine.js'],
    },
    {
      name: 'piiRedactor.js',
      canonical: 'shared/piiRedactor.js',
      targets: ['gas/PiiRedactor.js', 'extension/core/piiRedactor.js'],
    },
  ];
  for (const bundle of syncedBundles) {
    const canonicalAbs = path.join(ROOT_DIR, bundle.canonical);
    if (!fs.existsSync(canonicalAbs)) {
      fail(`Missing canonical ${bundle.name} bundle: ${bundle.canonical}`);
      continue;
    }

    const base = fs.readFileSync(canonicalAbs);
    const presentTargets = [];
    const mismatchedTargets = [];

    for (const rel of bundle.targets) {
      const abs = path.join(ROOT_DIR, rel);
      if (!fs.existsSync(abs)) {
        continue;
      }
      presentTargets.push(rel);
      const targetBuf = fs.readFileSync(abs);
      if (!base.equals(targetBuf)) {
        mismatchedTargets.push(rel);
      }
    }

    if (mismatchedTargets.length > 0) {
      fail(
        `${bundle.name} drift detected (${mismatchedTargets.join(', ')} differs from ${bundle.canonical}) — run npm run build:core`
      );
    } else if (presentTargets.length > 0) {
      pass(
        `${bundle.name} is byte-identical across ${[bundle.canonical, ...presentTargets].join(', ')}`
      );
    } else {
      pass(
        `${bundle.name} canonical source present (${bundle.canonical}); gitignored synced copies not generated yet`
      );
    }
  }

  // 5. JS syntax check via `node --check` on extension/, gas/, shared/, scripts/
  const jsDirs = ['extension', 'gas', 'shared', 'scripts'];
  const jsFiles = jsDirs.flatMap((d) =>
    walkFiles(
      path.join(ROOT_DIR, d),
      (_full, name) => name.endsWith('.js') || name.endsWith('.mjs')
    )
  );
  let syntaxErrors = 0;
  for (const file of jsFiles) {
    try {
      execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    } catch (err) {
      syntaxErrors += 1;
      fail(
        `JS syntax error in ${path.relative(ROOT_DIR, file)}: ${err.stderr?.toString().trim() || err.message}`
      );
    }
  }
  if (syntaxErrors === 0) {
    pass(`JS syntax verified via node --check (${jsFiles.length} files)`);
  }

  // 6. Check for leftover git merge conflict markers in source/config files
  const textExtensions = new Set([
    '.js',
    '.mjs',
    '.cjs',
    '.ts',
    '.tsx',
    '.json',
    '.yml',
    '.yaml',
    '.html',
    '.css',
    '.md',
  ]);
  const textFiles = walkFiles(ROOT_DIR, (_full, name) =>
    textExtensions.has(path.extname(name).toLowerCase())
  );
  const conflictMarkerRe = /^(<{7} |={7}$|>{7} )/m;
  let conflictHits = 0;
  for (const file of textFiles) {
    const rel = path.relative(ROOT_DIR, file);
    const content = fs.readFileSync(file, 'utf8');
    if (conflictMarkerRe.test(content)) {
      conflictHits += 1;
      fail(`Git merge conflict marker detected in ${rel}`);
    }
  }
  if (conflictHits === 0) {
    pass(`No git merge conflict markers found (${textFiles.length} text files scanned)`);
  }

  // 7. Shared Yearly design tokens parity, GAS manifest colors, and brand copy hygiene
  const tokenCheck = verifyDesignTokensAndBrandHygiene(ROOT_DIR);
  for (const msg of tokenCheck.passed) {
    pass(msg);
  }
  for (const msg of tokenCheck.failures) {
    fail(msg);
  }

  // 8. GitHub Actions workflow supply-chain hygiene (40-char SHA pins & no curl | sh/bash)
  const workflowCheck = verifyWorkflowSupplyChainHygiene(ROOT_DIR);
  for (const msg of workflowCheck.passed) {
    pass(msg);
  }
  for (const msg of workflowCheck.failures) {
    fail(msg);
  }

  // 8b. GitHub Actions workflow job timeouts (explicit 1-60 min on every runs-on job)
  const workflowTimeoutCheck = verifyWorkflowJobTimeouts(ROOT_DIR);
  for (const msg of workflowTimeoutCheck.passed) {
    pass(msg);
  }
  for (const msg of workflowTimeoutCheck.failures) {
    fail(msg);
  }

  // 9. README.md extension version parity against extension/manifest.json
  const readmeVersionCheck = verifyReadmeVersionParity(ROOT_DIR);
  for (const msg of readmeVersionCheck.passed) {
    pass(msg);
  }
  for (const msg of readmeVersionCheck.failures) {
    fail(msg);
  }

  // 10. Manual QA checklists parity against manifests, workflows, colors, and UI copy
  const qaChecklistCheck = verifyManualQaChecklistHygiene(ROOT_DIR);
  for (const msg of qaChecklistCheck.passed) {
    pass(msg);
  }
  for (const msg of qaChecklistCheck.failures) {
    fail(msg);
  }

  console.log(`\nSummary: ${passed} passed, ${failures.length} failed.`);
  if (failures.length > 0) {
    process.exit(1);
  }
}

const isMainModule =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMainModule) {
  runCli();
}
