#!/usr/bin/env node
/**
 * Compiles docs/assets/styles.css using the pinned Tailwind CSS v3 CLI.
 * Honors styles/docs.css and tailwind.config.js (including theme extensions and safelist).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');
const CONFIG_PATH = path.join(ROOT_DIR, 'tailwind.config.js');
const INPUT_CSS = path.join(ROOT_DIR, 'styles', 'docs.css');
const OUTPUT_CSS = path.join(DOCS_DIR, 'assets', 'styles.css');
const TAILWIND_CLI = path.join(ROOT_DIR, 'node_modules', 'tailwindcss', 'lib', 'cli.js');

if (!fs.existsSync(TAILWIND_CLI)) {
  console.error(`Missing Tailwind CSS CLI at ${TAILWIND_CLI}. Run "npm ci" first.`);
  process.exit(1);
}

fs.mkdirSync(path.dirname(OUTPUT_CSS), { recursive: true });

const args = [TAILWIND_CLI, '-c', CONFIG_PATH, '-i', INPUT_CSS, '-o', OUTPUT_CSS];
if (process.argv.includes('--watch')) {
  args.push('--watch');
} else {
  args.push('--minify');
}

execFileSync(process.execPath, args, {
  cwd: ROOT_DIR,
  stdio: 'inherit',
});

if (!process.argv.includes('--watch') && fs.existsSync(OUTPUT_CSS)) {
  const bytes = fs.statSync(OUTPUT_CSS).size;
  console.log(`Built ${path.relative(ROOT_DIR, OUTPUT_CSS)} (${bytes} bytes)`);
}
