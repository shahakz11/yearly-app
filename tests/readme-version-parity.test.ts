import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REPO_ROOT = path.resolve(__dirname, '..');
const HYGIENE_SCRIPT_URL = new URL(
  `file://${path.resolve(REPO_ROOT, 'scripts', 'verify-repo-hygiene.mjs')}`
).href;

interface HygieneResult {
  passed: string[];
  failures: string[];
}

function runReadmeVersionParity(rootDir: string): HygieneResult {
  const script = `
    import { verifyReadmeVersionParity } from ${JSON.stringify(HYGIENE_SCRIPT_URL)};
    const result = verifyReadmeVersionParity(${JSON.stringify(rootDir)});
    process.stdout.write(JSON.stringify(result));
  `;
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  if (res.status !== 0) {
    throw new Error(`verifyReadmeVersionParity runner failed: ${res.stderr || res.stdout}`);
  }
  return JSON.parse(res.stdout) as HygieneResult;
}

describe('verifyReadmeVersionParity', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-readme-version-'));
    fs.mkdirSync(path.join(tmpDir, 'extension'), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('passes on the real repository README.md and extension/manifest.json', () => {
    const result = runReadmeVersionParity(REPO_ROOT);
    expect(result.failures).toEqual([]);
    expect(result.passed).toHaveLength(1);
    expect(result.passed[0]).toContain('README.md: all');
  });

  it('passes when all extension version references match manifest.json and ignores unrelated tool versions', () => {
    fs.writeFileSync(
      path.join(tmpDir, 'extension', 'manifest.json'),
      JSON.stringify({ manifest_version: 3, version: '1.0.52' }, null, 2),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'README.md'),
      [
        '# Yearly',
        '> Current version: **1.0.52**',
        '- Node.js `>=20.5.0`',
        '- npm `>=9.0.0`',
        '- Chrome Extension (`extension/`, Manifest V3 — v1.0.52)',
        'git tag extension-v1.0.52',
        'sha256sum -c yearly-extension-v1.0.52.zip.sha256',
      ].join('\n'),
      'utf8'
    );

    const result = runReadmeVersionParity(tmpDir);
    expect(result.failures).toEqual([]);
    expect(result.passed).toHaveLength(1);
    expect(result.passed[0]).toContain('4 extension version reference(s) match');
  });

  it('fails on stale extension version strings and release tag examples such as 1.0.12', () => {
    fs.writeFileSync(
      path.join(tmpDir, 'extension', 'manifest.json'),
      JSON.stringify({ manifest_version: 3, version: '1.0.52' }, null, 2),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'README.md'),
      [
        '# Yearly',
        '> Current version: **1.0.52**',
        '- Node.js `>=20.5.0`',
        '1. Update `extension/manifest.json` (for example, `1.0.12`).',
        'git tag extension-v1.0.12',
        'sha256sum -c yearly-extension-v1.0.12.zip.sha256',
        'git tag extension-v2.0.0',
      ].join('\n'),
      'utf8'
    );

    const result = runReadmeVersionParity(tmpDir);
    expect(result.passed).toEqual([]);
    expect(result.failures).toHaveLength(4);
    expect(result.failures[0]).toContain('README.md:4');
    expect(result.failures[0]).toContain('1.0.12');
    expect(result.failures[1]).toContain('README.md:5');
    expect(result.failures[1]).toContain('extension-v1.0.12');
    expect(result.failures[2]).toContain('README.md:6');
    expect(result.failures[2]).toContain('yearly-extension-v1.0.12');
    expect(result.failures[3]).toContain('README.md:7');
    expect(result.failures[3]).toContain('extension-v2.0.0');
  });
});
