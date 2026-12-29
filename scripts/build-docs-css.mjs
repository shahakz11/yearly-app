#!/usr/bin/env node
/**
 * Compiles docs/assets/styles.css using the installed Tailwind CSS v3 CLI
 * while honoring styles/docs.css and tailwind.config.js (including theme
 * extensions and safelist).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');
const INPUT_CSS = path.join(ROOT_DIR, 'styles', 'docs.css');
const OUTPUT_CSS = path.join(DOCS_DIR, 'assets', 'styles.css');
const CONFIG_PATH = path.join(ROOT_DIR, 'tailwind.config.js');

const require = createRequire(import.meta.url);
const tailwindPkgDir = path.dirname(require.resolve('tailwindcss/package.json'));
const tailwindCliPath = path.join(tailwindPkgDir, 'lib', 'cli.js');

if (!fs.existsSync(tailwindCliPath)) {
  console.error(`Tailwind CSS CLI not found at ${tailwindCliPath}`);
  process.exit(1);
}

fs.mkdirSync(path.dirname(OUTPUT_CSS), { recursive: true });

const isWatch = process.argv.includes('--watch');
const cliArgs = [tailwindCliPath, '-c', CONFIG_PATH, '-i', INPUT_CSS, '-o', OUTPUT_CSS];
if (isWatch) {
  cliArgs.push('--watch');
} else {
  cliArgs.push('--minify');
}

const result = spawnSync(process.execPath, cliArgs, {
  cwd: ROOT_DIR,
  stdio: 'inherit',
});

if (result.error) {
  console.error('Failed to run Tailwind CSS CLI:', result.error);
  process.exit(1);
}

if (typeof result.status === 'number' && result.status !== 0) {
  process.exit(result.status);
}

if (!isWatch && fs.existsSync(OUTPUT_CSS)) {
  const { size } = fs.statSync(OUTPUT_CSS);
  console.log(`Built ${path.relative(ROOT_DIR, OUTPUT_CSS)} (${size} bytes)`);
}
