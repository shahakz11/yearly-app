import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const REPO_ROOT = path.resolve(__dirname, '..');
const HYGIENE_SCRIPT_URL = new URL(
  `file://${path.resolve(REPO_ROOT, 'scripts', 'verify-repo-hygiene.mjs')}`
).href;

interface HygieneResult {
  passed: string[];
  failures: string[];
}

function runWorkflowHygiene(rootDir: string): HygieneResult {
  const script = `
    import { verifyWorkflowSupplyChainHygiene } from ${JSON.stringify(HYGIENE_SCRIPT_URL)};
    const result = verifyWorkflowSupplyChainHygiene(${JSON.stringify(rootDir)});
    process.stdout.write(JSON.stringify(result));
  `;
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  if (res.status !== 0) {
    throw new Error(`verifyWorkflowSupplyChainHygiene runner failed: ${res.stderr || res.stdout}`);
  }
  return JSON.parse(res.stdout) as HygieneResult;
}

describe('verifyWorkflowSupplyChainHygiene', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-workflow-hygiene-'));
    fs.mkdirSync(path.join(tmpDir, '.github', 'workflows'), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('passes on the real repository workflows', () => {
    const result = runWorkflowHygiene(REPO_ROOT);
    expect(result.failures).toEqual([]);
    expect(result.passed.length).toBeGreaterThanOrEqual(2);
  });

  it('allows 40-char SHA-pinned external actions, local reusable workflows, and safe curl calls', () => {
    fs.writeFileSync(
      path.join(tmpDir, '.github', 'workflows', 'valid.yml'),
      [
        'name: Valid',
        'on: push',
        'jobs:',
        '  reusable:',
        '    uses: ./.github/workflows/ci.yml',
        '  build:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1',
        '      - uses: "actions/cache@0057852bfaa89a56745cba8c7296529d2fc39830" # v4.3.0',
        '      - run: |',
        '          curl -sSfL -o /tmp/archive.tar.gz https://example.com/archive.tar.gz',
        '          echo "deadbeef  /tmp/archive.tar.gz" | sha256sum -c -',
      ].join('\n')
    );

    const result = runWorkflowHygiene(tmpDir);
    expect(result.failures).toEqual([]);
  });

  it('fails when a non-local uses: reference is not pinned to a 40-char commit SHA', () => {
    fs.writeFileSync(
      path.join(tmpDir, '.github', 'workflows', 'unpinned.yaml'),
      [
        'name: Unpinned',
        'on: push',
        'jobs:',
        '  test:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - uses: actions/checkout@v4',
        '      - uses: actions/setup-node@8fccf15',
      ].join('\n')
    );

    const result = runWorkflowHygiene(tmpDir);
    expect(result.failures).toHaveLength(2);
    expect(result.failures[0]).toContain('.github/workflows/unpinned.yaml:7');
    expect(result.failures[0]).toContain('actions/checkout@v4');
    expect(result.failures[1]).toContain('.github/workflows/unpinned.yaml:8');
    expect(result.failures[1]).toContain('actions/setup-node@8fccf15');
  });

  it('fails on both single-line and multi-line curl pipe-to-shell commands', () => {
    fs.writeFileSync(
      path.join(tmpDir, '.github', 'workflows', 'curl-pipe.yml'),
      [
        'name: CurlPipe',
        'on: push',
        'jobs:',
        '  lint:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - run: curl -sSfL https://example.com/install.sh | sh',
        '      - run: |',
        '          curl -sSfL https://example.com/download.bash \\',
        '            | bash -s -- 1.7.7 /tmp',
      ].join('\n')
    );

    const result = runWorkflowHygiene(tmpDir);
    expect(result.failures).toHaveLength(2);
    expect(result.failures[0]).toContain('.github/workflows/curl-pipe.yml:7');
    expect(result.failures[1]).toContain('.github/workflows/curl-pipe.yml:9');
  });

  it('verifies .github/workflows/lint.yml downloads pinned actionlint v1.7.7 with sha256sum verification', () => {
    const lintYml = fs.readFileSync(
      path.join(REPO_ROOT, '.github', 'workflows', 'lint.yml'),
      'utf8'
    );
    expect(lintYml).toContain("ACTIONLINT_VERSION: '1.7.7'");
    expect(lintYml).toContain(
      "ACTIONLINT_SHA256: '023070a287cd8cccd71515fedc843f1985bf96c436b7effaecce67290e7e0757'"
    );
    expect(lintYml).toContain('sha256sum -c -');
    expect(lintYml).not.toContain('download-actionlint.bash');
  });

  it('verifies .github/workflows/auto-merge-prs.yml sets read-only top-level permissions and scopes write permissions to enable-auto-merge', () => {
    const autoMergeYml = fs.readFileSync(
      path.join(REPO_ROOT, '.github', 'workflows', 'auto-merge-prs.yml'),
      'utf8'
    );

    const topLevelPermissionsMatch = /^permissions:\r?\n((?:[ \t]+[^\r\n]+\r?\n?)+)/m.exec(
      autoMergeYml
    );
    expect(topLevelPermissionsMatch).not.toBeNull();
    const topLevelPermissions = topLevelPermissionsMatch?.[1] ?? '';
    expect(topLevelPermissions).toMatch(/^\s+contents:\s*read\s*$/m);
    expect(topLevelPermissions).not.toMatch(/:\s*write\b/);

    const enableAutoMergeJobMatch =
      /^ {2}enable-auto-merge:\r?\n([\s\S]*?)(?=^ {2}[a-zA-Z0-9_-]+:|(?![\s\S]))/m.exec(
        autoMergeYml
      );
    expect(enableAutoMergeJobMatch).not.toBeNull();
    const enableAutoMergeJob = enableAutoMergeJobMatch?.[1] ?? '';

    const jobPermissionsMatch = /^ {4}permissions:\r?\n((?: {6}[^\r\n]+\r?\n?)+)/m.exec(
      enableAutoMergeJob
    );
    expect(jobPermissionsMatch).not.toBeNull();
    const jobPermissions = jobPermissionsMatch?.[1] ?? '';
    expect(jobPermissions).toMatch(/^\s+contents:\s*write\s*$/m);
    expect(jobPermissions).toMatch(/^\s+pull-requests:\s*write\s*$/m);
  });

  it('verifies .github/workflows/auto-merge-prs.yml mints a scoped Governance App token with GITHUB_TOKEN fallback', () => {
    const autoMergeYml = fs.readFileSync(
      path.join(REPO_ROOT, '.github', 'workflows', 'auto-merge-prs.yml'),
      'utf8'
    );

    expect(autoMergeYml).toContain("HAS_APP_ID: ${{ vars.GOVERNANCE_APP_ID != '' }}");
    expect(autoMergeYml).toContain(
      "HAS_APP_PRIVATE_KEY: ${{ secrets.GOVERNANCE_APP_PRIVATE_KEY != '' }}"
    );
    expect(autoMergeYml).toContain(
      'uses: actions/create-github-app-token@acaece7d8da19e4b5d04e168913c70a76932682e # v3.5.0'
    );
    expect(autoMergeYml).toContain('permission-contents: write');
    expect(autoMergeYml).toContain('permission-pull-requests: write');
    expect(autoMergeYml).not.toContain('permission-administration');
    expect(autoMergeYml).toContain(
      'github-token: ${{ steps.app-token.outputs.token || github.token }}'
    );
    expect(autoMergeYml).toContain('npm run bootstrap:governance');
    expect(autoMergeYml).toContain('GITHUB_STEP_SUMMARY');
    expect(autoMergeYml).not.toContain('continue-on-error: true');
  });
});

function runWorkflowJobTimeouts(rootDir: string): HygieneResult {
  const script = `
    import { verifyWorkflowJobTimeouts } from ${JSON.stringify(HYGIENE_SCRIPT_URL)};
    const result = verifyWorkflowJobTimeouts(${JSON.stringify(rootDir)});
    process.stdout.write(JSON.stringify(result));
  `;
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  if (res.status !== 0) {
    throw new Error(`verifyWorkflowJobTimeouts runner failed: ${res.stderr || res.stdout}`);
  }
  return JSON.parse(res.stdout) as HygieneResult;
}

describe('verifyWorkflowJobTimeouts', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-workflow-timeouts-'));
    fs.mkdirSync(path.join(tmpDir, '.github', 'workflows'), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('passes on the real repository workflows', () => {
    const result = runWorkflowJobTimeouts(REPO_ROOT);
    expect(result.failures).toEqual([]);
    expect(result.passed).toHaveLength(1);
    expect(result.passed[0]).toContain('31 standard workflow jobs');
    expect(result.passed[0]).toContain('3 reusable workflow caller jobs skipped');
  });

  it('allows valid integer timeout-minutes on runs-on jobs and skips reusable workflow caller jobs', () => {
    fs.writeFileSync(
      path.join(tmpDir, '.github', 'workflows', 'valid.yml'),
      [
        'name: Valid',
        'on: push',
        'jobs:',
        '  reusable-gate:',
        '    name: Reusable Gate',
        '    uses: ./.github/workflows/ci.yml',
        '  fast-check:',
        '    runs-on: ubuntu-latest',
        '    timeout-minutes: 10 # inline comment',
        '    steps:',
        '      - run: echo ok',
        '  browser-check:',
        '    timeout-minutes: 20',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - run: echo ok',
      ].join('\n')
    );

    const result = runWorkflowJobTimeouts(tmpDir);
    expect(result.failures).toEqual([]);
    expect(result.passed[0]).toContain('2 standard workflow jobs');
    expect(result.passed[0]).toContain('1 reusable workflow caller jobs skipped');
  });

  it('fails when a runs-on job omits timeout-minutes even if a step defines timeout-minutes', () => {
    fs.writeFileSync(
      path.join(tmpDir, '.github', 'workflows', 'missing.yml'),
      [
        'name: Missing',
        'on: push',
        'jobs:',
        '  build:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - name: Run build',
        '        timeout-minutes: 5',
        '        run: echo ok',
      ].join('\n')
    );

    const result = runWorkflowJobTimeouts(tmpDir);
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]).toContain('.github/workflows/missing.yml:4');
    expect(result.failures[0]).toContain("job 'build'");
    expect(result.failures[0]).toContain('missing explicit timeout-minutes');
  });

  it('fails when timeout-minutes is non-positive, non-integer, or exceeds 60 minutes', () => {
    fs.writeFileSync(
      path.join(tmpDir, '.github', 'workflows', 'invalid.yml'),
      [
        'name: Invalid',
        'on: push',
        'jobs:',
        '  zero-timeout:',
        '    runs-on: ubuntu-latest',
        '    timeout-minutes: 0',
        '    steps:',
        '      - run: echo ok',
        '  negative-timeout:',
        '    runs-on: ubuntu-latest',
        '    timeout-minutes: -5',
        '    steps:',
        '      - run: echo ok',
        '  oversized-timeout:',
        '    runs-on: ubuntu-latest',
        '    timeout-minutes: 61',
        '    steps:',
        '      - run: echo ok',
        '  float-timeout:',
        '    runs-on: ubuntu-latest',
        '    timeout-minutes: 10.5',
        '    steps:',
        '      - run: echo ok',
      ].join('\n')
    );

    const result = runWorkflowJobTimeouts(tmpDir);
    expect(result.failures).toHaveLength(4);
    expect(result.failures[0]).toContain("job 'zero-timeout'");
    expect(result.failures[1]).toContain("job 'negative-timeout'");
    expect(result.failures[2]).toContain("job 'oversized-timeout'");
    expect(result.failures[3]).toContain("job 'float-timeout'");
  });
});
