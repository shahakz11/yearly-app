#!/usr/bin/env node
/**
 * Deterministically generates extension/shared/tokens.css from shared/tokens.json.
 * Uses only Node.js built-in modules (zero third-party dependencies).
 *
 * Usage:
 *   node scripts/sync-design-tokens.mjs          # Write extension/shared/tokens.css
 *   node scripts/sync-design-tokens.mjs --check  # Verify parity without writing
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..');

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
  lines.push('  /* Semantic Partner / Action Tokens */');
  for (const [key, value] of Object.entries(semantic)) {
    lines.push(`  --yearly-${toKebabCase(key)}: ${value};`);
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
  lines.push('');

  return lines.join('\n');
}

export function syncDesignTokens({ rootDir = DEFAULT_ROOT_DIR, checkOnly = false } = {}) {
  const sourcePath = path.join(rootDir, 'shared', 'tokens.json');
  const targetPath = path.join(rootDir, 'extension', 'shared', 'tokens.css');

  if (!fs.existsSync(sourcePath)) {
    return {
      ok: false,
      message: `Canonical design token source not found: ${path.relative(rootDir, sourcePath)}`,
    };
  }

  const tokens = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
  const expectedCss = renderTokensCss(tokens);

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
    return {
      ok: true,
      message: `${path.relative(rootDir, targetPath)} matches shared/tokens.json`,
    };
  }

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, expectedCss, 'utf8');
  return {
    ok: true,
    message: `Generated ${path.relative(rootDir, targetPath)} from shared/tokens.json`,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const checkOnly = process.argv.includes('--check');
  const result = syncDesignTokens({ checkOnly });
  if (!result.ok) {
    console.error(`Error: ${result.message}`);
    process.exit(1);
  }
  console.log(`✓ ${result.message}`);
}
