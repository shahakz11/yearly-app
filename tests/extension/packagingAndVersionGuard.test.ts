import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ROOT_DIR = path.resolve(__dirname, '../..');
const EXT_DIR = path.join(ROOT_DIR, 'extension');
const PACKAGE_SCRIPT = path.join(ROOT_DIR, 'scripts', 'package-extension.mjs');
const VERSION_GUARD_SCRIPT = path.join(ROOT_DIR, 'scripts', 'check-extension-version-bump.mjs');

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
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-pkg-det-'));
    const distDir = path.join(tempRoot, 'dist');
    try {
      const manifestVersion = JSON.parse(
        fs.readFileSync(path.join(EXT_DIR, 'manifest.json'), 'utf8')
      ).version;
      const run1 = runNode(PACKAGE_SCRIPT, ['--ext-dir', EXT_DIR, '--dist-dir', distDir]);
      expect(run1.status).toBe(0);
      const zipPath = path.join(distDir, `yearly-extension-v${manifestVersion}.zip`);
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
