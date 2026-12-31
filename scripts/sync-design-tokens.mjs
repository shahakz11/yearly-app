#!/usr/bin/env node
/**
 * Deterministically generates extension/shared/tokens.css from shared/tokens.json
 * and syncs extension/core/contrast-tokens.css from shared/tokens/contrast-tokens.css.
 * Uses only Node.js built-in modules (zero third-party dependencies).
 *
 * Usage:
 *   node scripts/sync-design-tokens.mjs          # Write extension/shared/tokens.css & sync contrast tokens
 *   node scripts/sync-design-tokens.mjs --check  # Verify parity without writing
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

function toKebabCase(str) {
  return String(str)
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .toLowerCase();
}

export function renderTokensCss(tokens) {
  const rose = tokens?.colors?.rose || {};
  const slate = tokens?.colors?.slate || {};
  const semantic = tokens?.colors?.semantic || {};
  const dark = tokens?.colors?.dark || {};

  const lines = [
    '/* AUTO-GENERATED FILE — DO NOT EDIT DIRECTLY. */',
    '/* Source of truth: shared/tokens.json (run `npm run build:tokens`) */',
    '',
    ':root {',
    '  /* Yearly Rose Brand Palette */',
  ];

  for (const [key, value] of Object.entries(rose)) {
    lines.push(`  --yearly-rose-${toKebabCase(key)}: ${value};`);
  }

  lines.push('');
  lines.push('  /* Yearly Slate Neutral Palette */');
  for (const [key, value] of Object.entries(slate)) {
    lines.push(`  --yearly-slate-${toKebabCase(key)}: ${value};`);
  }

  lines.push('');
  lines.push('  /* Semantic Partner / Action & Surface Tokens */');
  for (const [key, value] of Object.entries(semantic)) {
    lines.push(`  --yearly-${toKebabCase(key)}: ${value};`);
  }

  if (Object.keys(dark).length > 0) {
    lines.push('');
    lines.push('  /* Dark Mode Palette Tokens */');
    for (const [key, value] of Object.entries(dark)) {
      lines.push(`  --yearly-dark-${toKebabCase(key)}: ${value};`);
    }
  }

  lines.push('');
  lines.push('  /* High-Level Semantic Aliases */');
  lines.push('  --yearly-brand-primary: var(--yearly-rose-primary);');
  lines.push('  --yearly-brand-primary-hover: var(--yearly-rose-hover);');
  lines.push('  --yearly-brand-primary-dark: var(--yearly-rose-dark);');
  lines.push('  --yearly-brand-primary-light: var(--yearly-rose-light);');
  lines.push('  --yearly-brand-primary-subtle: var(--yearly-rose-subtle);');
  lines.push('  --yearly-brand-secondary: var(--yearly-slate-neutral);');
  lines.push('  --yearly-focus-ring: var(--yearly-rose-hover);');
  lines.push('}');

  const darkSemanticOverrides = Object.keys(dark).filter((key) =>
    Object.prototype.hasOwnProperty.call(semantic, key)
  );
  if (darkSemanticOverrides.length > 0) {
    lines.push('');
    lines.push('@media (prefers-color-scheme: dark) {');
    lines.push('  :root {');
    for (const key of darkSemanticOverrides) {
      const kebab = toKebabCase(key);
      lines.push(`    --yearly-${kebab}: var(--yearly-dark-${kebab});`);
    }
    lines.push('  }');
    lines.push('}');
  }

  lines.push('');

  return lines.join('\n');
}

export function syncDesignTokens({ rootDir = DEFAULT_ROOT_DIR, checkOnly = false } = {}) {
  const sourcePath = path.join(rootDir, 'shared', 'tokens.json');
  const targetPath = path.join(rootDir, 'extension', 'shared', 'tokens.css');
  const contrastSourcePath = path.join(rootDir, 'shared', 'tokens', 'contrast-tokens.css');
  const contrastTargetPath = path.join(rootDir, 'extension', 'core', 'contrast-tokens.css');

  if (!fs.existsSync(sourcePath)) {
    return {
      ok: false,
      message: `Canonical design token source not found: ${path.relative(rootDir, sourcePath)}`,
    };
  }

  if (!fs.existsSync(contrastSourcePath)) {
    return {
      ok: false,
      message: `Canonical contrast token source not found: ${path.relative(rootDir, contrastSourcePath)}`,
    };
  }

  const tokens = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
  const expectedCss = renderTokensCss(tokens);
  const expectedContrastBuf = fs.readFileSync(contrastSourcePath);

  if (checkOnly) {
    if (!fs.existsSync(targetPath)) {
      return {
        ok: false,
        message: `Generated token stylesheet missing: ${path.relative(rootDir, targetPath)} — run npm run build:tokens`,
      };
    }
    const actualCss = fs.readFileSync(targetPath, 'utf8');
    if (actualCss !== expectedCss) {
      return {
        ok: false,
        message: `${path.relative(rootDir, targetPath)} is out of sync with shared/tokens.json — run npm run build:tokens`,
      };
    }

    if (!fs.existsSync(contrastTargetPath)) {
      return {
        ok: false,
        message: `Synced contrast token stylesheet missing: ${path.relative(rootDir, contrastTargetPath)} — run npm run build:tokens`,
      };
    }
    const actualContrastBuf = fs.readFileSync(contrastTargetPath);
    if (!actualContrastBuf.equals(expectedContrastBuf)) {
      return {
        ok: false,
        message: `${path.relative(rootDir, contrastTargetPath)} is out of sync with shared/tokens/contrast-tokens.css — edit shared/tokens/contrast-tokens.css and run npm run build:tokens`,
      };
    }

    return {
      ok: true,
      message: `${path.relative(rootDir, targetPath)} matches shared/tokens.json; ${path.relative(rootDir, contrastTargetPath)} matches shared/tokens/contrast-tokens.css`,
    };
  }

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, expectedCss, 'utf8');

  fs.mkdirSync(path.dirname(contrastTargetPath), { recursive: true });
  fs.writeFileSync(contrastTargetPath, expectedContrastBuf);

  return {
    ok: true,
    message: `Generated ${path.relative(rootDir, targetPath)} from shared/tokens.json and synced ${path.relative(rootDir, contrastTargetPath)} from shared/tokens/contrast-tokens.css`,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const argv = process.argv.slice(2);
  const checkOnly = argv.includes('--check');
  const rootDir = parseRootArg(argv);
  const result = syncDesignTokens({ rootDir, checkOnly });
  if (!result.ok) {
    console.error(`Error: ${result.message}`);
    process.exit(1);
  }
  console.log(`✓ ${result.message}`);
}
