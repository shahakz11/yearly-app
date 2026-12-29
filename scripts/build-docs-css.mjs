#!/usr/bin/env node
/**
 * Compiles docs/assets/styles.css using the installed Tailwind CSS v3 CLI.
 * Honors styles/docs.css and tailwind.config.js (including theme extensions and safelist).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(ROOT_DIR, 'tailwind.config.js');
const INPUT_CSS = path.join(ROOT_DIR, 'styles', 'docs.css');
const OUTPUT_CSS = path.join(ROOT_DIR, 'docs', 'assets', 'styles.css');

const require = createRequire(import.meta.url);
const tailwindCliPath = require.resolve('tailwindcss/lib/cli.js');
const isWatch = process.argv.includes('--watch');

fs.mkdirSync(path.dirname(OUTPUT_CSS), { recursive: true });

const args = [
  tailwindCliPath,
  '-c',
  CONFIG_PATH,
  '-i',
  INPUT_CSS,
  '-o',
  OUTPUT_CSS,
  isWatch ? '--watch' : '--minify',
];

const result = spawnSync(process.execPath, args, {
  cwd: ROOT_DIR,
  stdio: 'inherit',
});

if (result.error) {
  console.error('Failed to execute Tailwind CSS CLI:', result.error);
  process.exit(1);
}

process.exit(result.status ?? 0);
