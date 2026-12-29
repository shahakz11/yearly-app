#!/usr/bin/env node
/**
 * Repository hygiene, manifest/JSON validation, JS syntax check,
 * and CoreEngine.js cross-surface parity verification.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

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

console.log('=== Running Repository Hygiene Checks ===');

// 1. Validate JSON & webmanifest files
const jsonFiles = [
  ...walkFiles(ROOT_DIR, (_full, name) => name.endsWith('.json') || name.endsWith('.webmanifest')),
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
    fail(`Embedded analytics secret or GA4 tracker detected in: ${secretOrTrackerHits.join(', ')}`);
  } else {
    pass(
      `No embedded analytics secrets or GA4 trackers in extension/ (${extJsFiles.length} JS files scanned)`
    );
  }

  const referencedPaths = [];
  if (manifest.background?.service_worker) referencedPaths.push(manifest.background.service_worker);
  if (manifest.action?.default_popup) referencedPaths.push(manifest.action.default_popup);
  for (const iconPath of Object.values(manifest.icons || {})) referencedPaths.push(iconPath);
  for (const iconPath of Object.values(manifest.action?.default_icon || {}))
    referencedPaths.push(iconPath);
  for (const cs of manifest.content_scripts || []) {
    for (const jsFile of cs.js || []) referencedPaths.push(jsFile);
    for (const cssFile of cs.css || []) referencedPaths.push(cssFile);
  }

  const missingRefs = [...new Set(referencedPaths)].filter(
    (p) => !fs.existsSync(path.join(ROOT_DIR, 'extension', p))
  );
  if (missingRefs.length > 0) {
    fail(`extension/manifest.json references missing files: ${missingRefs.join(', ')}`);
  } else {
    pass(`All ${new Set(referencedPaths).size} files referenced in extension/manifest.json exist`);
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

// 4. CoreEngine.js byte-identical parity across shared/, gas/, extension/core/
const corePaths = ['shared/CoreEngine.js', 'gas/CoreEngine.js', 'extension/core/CoreEngine.js'];
const coreBuffers = corePaths.map((rel) => {
  const abs = path.join(ROOT_DIR, rel);
  if (!fs.existsSync(abs)) {
    fail(`Missing CoreEngine bundle: ${rel}`);
    return null;
  }
  return fs.readFileSync(abs);
});
if (coreBuffers.every(Boolean)) {
  const [base, gasBuf, extBuf] = coreBuffers;
  if (base.equals(gasBuf) && base.equals(extBuf)) {
    pass('CoreEngine.js is byte-identical across shared/, gas/, and extension/core/');
  } else {
    fail(
      'CoreEngine.js mismatch across shared/, gas/, and extension/core/ — run npm run build:core'
    );
  }
}

// 5. JS syntax check via `node --check` on extension/, gas/, shared/, scripts/
const jsDirs = ['extension', 'gas', 'shared', 'scripts'];
const jsFiles = jsDirs.flatMap((d) =>
  walkFiles(path.join(ROOT_DIR, d), (_full, name) => name.endsWith('.js') || name.endsWith('.mjs'))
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

console.log(`\nSummary: ${passed} passed, ${failures.length} failed.`);
if (failures.length > 0) {
  process.exit(1);
}
