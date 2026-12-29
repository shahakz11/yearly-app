#!/usr/bin/env node
/**
 * Guardrail: fail if any tracked or staged file matches .gitignore rules.
 */
import { execFileSync } from 'node:child_process';

const output = execFileSync('git', ['ls-files', '-i', '-c', '--exclude-standard'], {
  encoding: 'utf8',
}).trim();

if (output) {
  const files = output.split(/\r?\n/).filter(Boolean);
  console.error('Error: Found tracked or staged file(s) matching .gitignore rules:');
  for (const file of files) {
    console.error(`  - ${file}`);
  }
  console.error('\nUntrack them with: git rm --cached <file>');
  process.exit(1);
}

console.log('✓ Git ignore hygiene check passed (0 tracked ignored files).');
