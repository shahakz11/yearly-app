import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ROOT_DIR = path.resolve(__dirname, '../..');
const EXT_DIR = path.join(ROOT_DIR, 'extension');
const PACKAGE_SCRIPT = path.join(ROOT_DIR, 'scripts', 'package-extension.mjs');
const TAG_VERIFY_SCRIPT = path.join(ROOT_DIR, 'scripts', 'verify-extension-tag.mjs');
const VERSION_GUARD_SCRIPT = path.join(ROOT_DIR, 'scripts', 'check-extension-version-bump.mjs');
const RELEASE_WORKFLOW_PATH = path.join(ROOT_DIR, '.github', 'workflows', 'release-extension.yml');

function runNode(scriptPath: string, args: string[] = [], cwd = ROOT_DIR) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd,
    encoding: 'utf8',
  });
}

function runGit(args: string[], cwd: string) {
  const res = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test User',
      GIT_AUTHOR_EMAIL: 'test@yearly.click',
      GIT_COMMITTER_NAME: 'Test User',
      GIT_COMMITTER_EMAIL: 'test@yearly.click',
    },
  });
  if (res.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${res.stderr || res.stdout}`);
  }
  return res.stdout.trim();
}

function createTempExtensionCopy(): { tempRoot: string; extDir: string; distDir: string } {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-pkg-test-'));
  const extDir = path.join(tempRoot, 'extension');
  const distDir = path.join(tempRoot, 'dist');
  fs.cpSync(EXT_DIR, extDir, { recursive: true });
  return { tempRoot, extDir, distDir };
}

function createTempGitRepo(baseVersion = '1.0.7'): string {
  const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-version-guard-'));
  runGit(['init', '-b', 'main'], repoDir);
  fs.mkdirSync(path.join(repoDir, 'extension'), { recursive: true });
  fs.writeFileSync(
    path.join(repoDir, 'extension', 'manifest.json'),
    JSON.stringify({ manifest_version: 3, version: baseVersion }, null, 2),
    'utf8'
  );
  fs.writeFileSync(
    path.join(repoDir, 'extension', 'background.js'),
    'console.log("v1");\n',
    'utf8'
  );
  fs.writeFileSync(path.join(repoDir, 'README.md'), '# Yearly\n', 'utf8');
  runGit(['add', '.'], repoDir);
  runGit(['commit', '-m', 'Initial commit'], repoDir);
  runGit(['checkout', '-b', 'feature-pr'], repoDir);
  return repoDir;
}

describe('scripts/package-extension.mjs', () => {
  it('packages extension deterministically with identical SHA-256 across repeated runs', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'manifest.json'), 'utf8'));
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-pkg-det-'));
    const distDir = path.join(tempRoot, 'dist');
    try {
      const run1 = runNode(PACKAGE_SCRIPT, ['--ext-dir', EXT_DIR, '--dist-dir', distDir]);
      expect(run1.status).toBe(0);
      const zipPath = path.join(distDir, `yearly-extension-v${manifest.version}.zip`);
      const shaPath = `${zipPath}.sha256`;
      expect(fs.existsSync(zipPath)).toBe(true);
      expect(fs.existsSync(shaPath)).toBe(true);
      const sha1 = fs.readFileSync(shaPath, 'utf8').trim();

      const run2 = runNode(PACKAGE_SCRIPT, ['--ext-dir', EXT_DIR, '--dist-dir', distDir]);
      expect(run2.status).toBe(0);
      const sha2 = fs.readFileSync(shaPath, 'utf8').trim();

      expect(sha2).toBe(sha1);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('rejects manifest versions lower than 1.0.8', () => {
    const { tempRoot, extDir, distDir } = createTempExtensionCopy();
    try {
      const manifestPath = path.join(extDir, 'manifest.json');
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      manifest.version = '1.0.7';
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

      const res = runNode(PACKAGE_SCRIPT, ['--ext-dir', extDir, '--dist-dir', distDir]);
      expect(res.status).toBe(1);
      expect(res.stderr).toContain('must be >= 1.0.8');
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('rejects extName longer than 75 characters', () => {
    const { tempRoot, extDir, distDir } = createTempExtensionCopy();
    try {
      const messagesPath = path.join(extDir, '_locales', 'en', 'messages.json');
      const messages = JSON.parse(fs.readFileSync(messagesPath, 'utf8'));
      messages.extName.message = 'A'.repeat(76);
      fs.writeFileSync(messagesPath, JSON.stringify(messages, null, 2), 'utf8');

      const res = runNode(PACKAGE_SCRIPT, ['--ext-dir', extDir, '--dist-dir', distDir]);
      expect(res.status).toBe(1);
      expect(res.stderr).toContain('extName.message is 76 characters (max 75)');
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('rejects extDescription longer than 132 characters', () => {
    const { tempRoot, extDir, distDir } = createTempExtensionCopy();
    try {
      const messagesPath = path.join(extDir, '_locales', 'en', 'messages.json');
      const messages = JSON.parse(fs.readFileSync(messagesPath, 'utf8'));
      messages.extDescription.message = 'B'.repeat(133);
      fs.writeFileSync(messagesPath, JSON.stringify(messages, null, 2), 'utf8');

      const res = runNode(PACKAGE_SCRIPT, ['--ext-dir', extDir, '--dist-dir', distDir]);
      expect(res.status).toBe(1);
      expect(res.stderr).toContain('extDescription.message is 133 characters (max 132)');
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('accepts boundary lengths of 75 chars for extName and 132 chars for extDescription', () => {
    const { tempRoot, extDir, distDir } = createTempExtensionCopy();
    try {
      const messagesPath = path.join(extDir, '_locales', 'en', 'messages.json');
      const messages = JSON.parse(fs.readFileSync(messagesPath, 'utf8'));
      messages.extName.message = 'A'.repeat(75);
      messages.extDescription.message = 'B'.repeat(132);
      fs.writeFileSync(messagesPath, JSON.stringify(messages, null, 2), 'utf8');

      const res = runNode(PACKAGE_SCRIPT, ['--ext-dir', extDir, '--dist-dir', distDir]);
      expect(res.status).toBe(0);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('excludes OS metadata files and test directories from the packaged zip', () => {
    const { tempRoot, extDir, distDir } = createTempExtensionCopy();
    try {
      const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
      fs.writeFileSync(path.join(extDir, '.DS_Store'), 'junk', 'utf8');
      fs.writeFileSync(path.join(extDir, 'Thumbs.db'), 'junk', 'utf8');
      fs.writeFileSync(path.join(extDir, '._background.js'), 'junk', 'utf8');
      fs.mkdirSync(path.join(extDir, '__tests__'), { recursive: true });
      fs.writeFileSync(path.join(extDir, '__tests__', 'sample.test.js'), 'test', 'utf8');
      fs.mkdirSync(path.join(extDir, 'tests'), { recursive: true });
      fs.writeFileSync(path.join(extDir, 'tests', 'helper.js'), 'test', 'utf8');

      const res = runNode(PACKAGE_SCRIPT, ['--ext-dir', extDir, '--dist-dir', distDir]);
      expect(res.status).toBe(0);

      const zipPath = path.join(distDir, `yearly-extension-v${manifest.version}.zip`);
      const listRes = spawnSync('unzip', ['-Z1', zipPath], { encoding: 'utf8' });
      expect(listRes.status).toBe(0);
      const entries = listRes.stdout.split(/\r?\n/).filter(Boolean);

      expect(entries).toContain('manifest.json');
      expect(entries).toContain('core/partnerConfig.js');
      expect(entries).not.toContain('.DS_Store');
      expect(entries).not.toContain('Thumbs.db');
      expect(entries).not.toContain('._background.js');
      expect(entries.some((e) => e.includes('__tests__'))).toBe(false);
      expect(entries.some((e) => e.startsWith('tests/'))).toBe(false);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('injects build-time partner credentials into packaged core/partnerConfig.js deterministically without mutating source', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'manifest.json'), 'utf8'));
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-pkg-partner-'));
    const distDir = path.join(tempRoot, 'dist');
    const sourcePartnerConfigBefore = fs.readFileSync(
      path.join(EXT_DIR, 'core', 'partnerConfig.js'),
      'utf8'
    );
    const buildEnv = {
      ...process.env,
      GIFTCARDS_COM_AFFILIATE_ID: 'ci_gc_partner_1',
      AMAZON_ASSOCIATES_TAG: 'ciamz-20',
      GOODY_PARTNER_ID: 'ci_goody_partner_1',
    };
    try {
      const run1 = spawnSync(
        process.execPath,
        [PACKAGE_SCRIPT, '--ext-dir', EXT_DIR, '--dist-dir', distDir],
        { cwd: ROOT_DIR, encoding: 'utf8', env: buildEnv }
      );
      expect(run1.status).toBe(0);
      const zipPath = path.join(distDir, `yearly-extension-v${manifest.version}.zip`);
      const sha1 = fs.readFileSync(`${zipPath}.sha256`, 'utf8').trim();

      const packagedCfg = spawnSync('unzip', ['-p', zipPath, 'core/partnerConfig.js'], {
        encoding: 'utf8',
      });
      expect(packagedCfg.status).toBe(0);
      expect(packagedCfg.stdout).toContain('"ci_gc_partner_1"');
      expect(packagedCfg.stdout).toContain('"ciamz-20"');
      expect(packagedCfg.stdout).toContain('"ci_goody_partner_1"');

      const run2 = spawnSync(
        process.execPath,
        [PACKAGE_SCRIPT, '--ext-dir', EXT_DIR, '--dist-dir', distDir],
        { cwd: ROOT_DIR, encoding: 'utf8', env: buildEnv }
      );
      expect(run2.status).toBe(0);
      const sha2 = fs.readFileSync(`${zipPath}.sha256`, 'utf8').trim();
      expect(sha2).toBe(sha1);

      // Source extension/core/partnerConfig.js remains untouched with empty defaults
      const sourcePartnerConfigAfter = fs.readFileSync(
        path.join(EXT_DIR, 'core', 'partnerConfig.js'),
        'utf8'
      );
      expect(sourcePartnerConfigAfter).toBe(sourcePartnerConfigBefore);
      expect(sourcePartnerConfigAfter).not.toContain('ci_goody_partner_1');
      expect(run1.stdout).toContain('3 active non-floral partner(s)');
      expect(run1.stdout).toContain('giftcards_com');
      expect(run1.stdout).toContain('amazon_egift');
      expect(run1.stdout).toContain('goody');
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('warns when production releases package zero active non-floral partners and verifies CI workflows pass partner secrets', () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-pkg-warn-'));
    const distDir = path.join(tempRoot, 'dist');
    const cleanEnv: NodeJS.ProcessEnv = {
      ...process.env,
      GIFTCARDS_COM_AFFILIATE_ID: '',
      AMAZON_ASSOCIATES_TAG: '',
      IMPACT_PARTNER_ID: '',
      CJ_PUBLISHER_ID: '',
      TARGET_IMPACT_PARTNER_ID: '',
      GOODY_PARTNER_ID: '',
      FLORISTONE_AFFILIATE_ID: '',
      YEARLY_PRODUCTION_RELEASE: 'true',
      GITHUB_ACTIONS: 'true',
    };
    try {
      const res = spawnSync(
        process.execPath,
        [PACKAGE_SCRIPT, '--ext-dir', EXT_DIR, '--dist-dir', distDir],
        { cwd: ROOT_DIR, encoding: 'utf8', env: cleanEnv }
      );
      expect(res.status).toBe(0);
      expect(res.stdout).toContain('0 active non-floral partner(s)');
      expect(res.stderr).toContain('::warning::');
      expect(res.stderr).toContain('0 active non-floral partners');
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }

    const expectedSecretKeys = [
      'GIFTCARDS_COM_AFFILIATE_ID',
      'AMAZON_ASSOCIATES_TAG',
      'IMPACT_PARTNER_ID',
      'CJ_PUBLISHER_ID',
      'TARGET_IMPACT_PARTNER_ID',
      'GOODY_PARTNER_ID',
      'FLORISTONE_AFFILIATE_ID',
    ];
    const deployYml = fs.readFileSync(
      path.join(ROOT_DIR, '.github', 'workflows', 'deploy.yml'),
      'utf8'
    );
    const releaseYml = fs.readFileSync(
      path.join(ROOT_DIR, '.github', 'workflows', 'release-extension.yml'),
      'utf8'
    );
    for (const key of expectedSecretKeys) {
      const secretRef = `${key}: \${{ secrets.${key} }}`;
      expect(deployYml.split(secretRef).length - 1).toBeGreaterThanOrEqual(2);
      expect(releaseYml).toContain(secretRef);
    }
  });
});

describe('scripts/verify-extension-tag.mjs', () => {
  it('passes when tag matches extension/manifest.json version', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'manifest.json'), 'utf8'));
    const res = runNode(TAG_VERIFY_SCRIPT, ['--tag', `extension-v${manifest.version}`]);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain(`extension-v${manifest.version}`);
  });

  it('fails fast when tag version disagrees with extension/manifest.json', () => {
    const res = runNode(TAG_VERIFY_SCRIPT, ['--tag', 'extension-v9.9.9']);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('does not match extension/manifest.json version');
  });

  it('rejects malformed release tags', () => {
    for (const badTag of ['v1.0.11', 'extension-v1.0', 'extension-v1.0.11-rc1', 'release-1.0.11']) {
      const res = runNode(TAG_VERIFY_SCRIPT, ['--tag', badTag]);
      expect(res.status).toBe(1);
      expect(res.stderr).toContain('does not match required format');
    }
  });
});

describe('.github/workflows/release-extension.yml guardrails', () => {
  it('exists with read-only default permissions, scoped release write permissions, and provenance attestation', () => {
    expect(fs.existsSync(RELEASE_WORKFLOW_PATH)).toBe(true);
    const content = fs.readFileSync(RELEASE_WORKFLOW_PATH, 'utf8');

    expect(content).toContain("tags:\n      - 'extension-v*'");
    expect(content).toContain('workflow_dispatch:');
    expect(content).toContain('permissions:\n  contents: read');
    expect(content).toContain('contents: write');
    expect(content).toContain('id-token: write');
    expect(content).toContain('attestations: write');
    expect(content).toContain('actions/attest-build-provenance@');
    expect(content).toContain('scripts/verify-extension-tag.mjs');
    // Ensure untrusted ref names are passed via env vars rather than interpolated into shell run blocks
    expect(content).not.toMatch(/run:.*\$\{\{\s*github\.ref_name\s*\}\}/);
  });
});

describe('scripts/check-extension-version-bump.mjs', () => {
  it('passes when PR only modifies files outside extension/', () => {
    const repoDir = createTempGitRepo('1.0.7');
    try {
      fs.writeFileSync(path.join(repoDir, 'README.md'), '# Updated\n', 'utf8');
      runGit(['add', 'README.md'], repoDir);
      runGit(['commit', '-m', 'Update README'], repoDir);

      const res = runNode(VERSION_GUARD_SCRIPT, ['--base', 'main', '--cwd', repoDir]);
      expect(res.status).toBe(0);
      expect(res.stdout).toContain('No files changed under extension/');
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  it('fails when PR edits extension/ without bumping manifest.json version', () => {
    const repoDir = createTempGitRepo('1.0.7');
    try {
      fs.writeFileSync(
        path.join(repoDir, 'extension', 'background.js'),
        'console.log("v2");\n',
        'utf8'
      );
      runGit(['add', 'extension/background.js'], repoDir);
      runGit(['commit', '-m', 'Update background without version bump'], repoDir);

      const res = runNode(VERSION_GUARD_SCRIPT, ['--base', 'main', '--cwd', repoDir]);
      expect(res.status).toBe(1);
      expect(res.stderr).toContain('not strictly higher than main (1.0.7)');
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  it('fails when PR edits extension/ and downgrades manifest.json version', () => {
    const repoDir = createTempGitRepo('1.0.8');
    try {
      fs.writeFileSync(
        path.join(repoDir, 'extension', 'manifest.json'),
        JSON.stringify({ manifest_version: 3, version: '1.0.7' }, null, 2),
        'utf8'
      );
      runGit(['add', 'extension/manifest.json'], repoDir);
      runGit(['commit', '-m', 'Downgrade version'], repoDir);

      const res = runNode(VERSION_GUARD_SCRIPT, ['--base', 'main', '--cwd', repoDir]);
      expect(res.status).toBe(1);
      expect(res.stderr).toContain('not strictly higher than main (1.0.8)');
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  it('passes when PR edits extension/ and increments manifest.json version (1.0.7 -> 1.0.8)', () => {
    const repoDir = createTempGitRepo('1.0.7');
    try {
      fs.writeFileSync(
        path.join(repoDir, 'extension', 'background.js'),
        'console.log("v2");\n',
        'utf8'
      );
      fs.writeFileSync(
        path.join(repoDir, 'extension', 'manifest.json'),
        JSON.stringify({ manifest_version: 3, version: '1.0.8' }, null, 2),
        'utf8'
      );
      runGit(['add', 'extension/'], repoDir);
      runGit(['commit', '-m', 'Bump version to 1.0.8'], repoDir);

      const res = runNode(VERSION_GUARD_SCRIPT, ['--base', 'main', '--cwd', repoDir]);
      expect(res.status).toBe(0);
      expect(res.stdout).toContain('Extension version bumped: 1.0.7 -> 1.0.8');
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  it('uses numeric semver comparison so 1.0.9 -> 1.0.10 passes', () => {
    const repoDir = createTempGitRepo('1.0.9');
    try {
      fs.writeFileSync(
        path.join(repoDir, 'extension', 'manifest.json'),
        JSON.stringify({ manifest_version: 3, version: '1.0.10' }, null, 2),
        'utf8'
      );
      runGit(['add', 'extension/manifest.json'], repoDir);
      runGit(['commit', '-m', 'Bump version to 1.0.10'], repoDir);

      const res = runNode(VERSION_GUARD_SCRIPT, ['--base', 'main', '--cwd', repoDir]);
      expect(res.status).toBe(0);
      expect(res.stdout).toContain('Extension version bumped: 1.0.9 -> 1.0.10');
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });
});
