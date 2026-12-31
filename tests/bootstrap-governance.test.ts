import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT_DIR = path.resolve(__dirname, '..');
const SCRIPT_PATH = path.join(ROOT_DIR, 'scripts', 'bootstrap-governance.mjs');
const RULESET_PATH = path.join(ROOT_DIR, '.github', 'rulesets', 'main-branch-protection.json');

interface BootstrapStep {
  step: string;
  status: string;
  detail: string;
}

interface BootstrapResult {
  ok: boolean;
  dryRun: boolean;
  repo: string;
  rulesetName: string | null;
  steps: BootstrapStep[];
  warnings?: string[];
  adminScopeError: boolean;
  remediation?: string;
  errors: string[];
}

interface RecordedGhCall {
  args: string[];
  stdin: string;
}

const FAKE_PEM_SECRET = [
  '-----BEGIN RSA PRIVATE KEY-----',
  'MIIEpAIBAAKCAQEA0FAKEKEYMATERIALFORUNITTESTS1234567890ABCDEF',
  '-----END RSA PRIVATE KEY-----',
].join('\n');

function runBootstrapCli(
  args: string[],
  envOverrides: Record<string, string> = {}
): { status: number | null; stdout: string; stderr: string; json: BootstrapResult | null } {
  const res = spawnSync(process.execPath, [SCRIPT_PATH, ...args], {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    env: {
      ...process.env,
      GOVERNANCE_APP_ID: '',
      GOVERNANCE_APP_PRIVATE_KEY_FILE: '',
      GH_BIN: '',
      ...envOverrides,
    },
  });

  let json: BootstrapResult | null = null;
  if (args.includes('--json') && res.stdout.trim()) {
    json = JSON.parse(res.stdout) as BootstrapResult;
  }

  return {
    status: res.status,
    stdout: res.stdout,
    stderr: res.stderr,
    json,
  };
}

function createFakeGhBinary(
  dir: string,
  behavior: {
    authExit?: number;
    authStderr?: string;
    existingRulesets?: Array<{ id: number; name: string }>;
    listExit?: number;
    listStderr?: string;
    upsertExit?: number;
    upsertStderr?: string;
    classicProtectionActive?: boolean;
    classicProtectionExit?: number;
    classicProtectionStderr?: string;
    homepageExit?: number;
    homepageStderr?: string;
    topicsExit?: number;
    topicsStderr?: string;
    varExit?: number;
    varStderr?: string;
    secretExit?: number;
    secretStderr?: string;
    workflowExit?: number;
    workflowStderr?: string;
  } = {}
): { binPath: string; logPath: string } {
  const logPath = path.join(dir, 'gh-calls.jsonl');
  const binPath = path.join(dir, 'fake-gh.js');
  const script = `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const stdin = fs.readFileSync(0, 'utf8');
const behavior = ${JSON.stringify(behavior)};
fs.appendFileSync(${JSON.stringify(logPath)}, JSON.stringify({ args, stdin }) + '\\n', 'utf8');

if (args[0] === 'auth' && args[1] === 'status') {
  if (behavior.authExit) {
    process.stderr.write(behavior.authStderr || 'You are not logged into any GitHub hosts.');
    process.exit(behavior.authExit);
  }
  process.stdout.write('Logged in to github.com as test-admin\\n');
  process.exit(0);
}

if (args[0] === 'api' && args[1] && args[1].includes('/rulesets?includes_parents=false')) {
  if (behavior.listExit) {
    process.stderr.write(behavior.listStderr || 'gh: HTTP 403: Resource not accessible');
    process.exit(behavior.listExit);
  }
  process.stdout.write(JSON.stringify(behavior.existingRulesets || []));
  process.exit(0);
}

if (args[0] === 'api' && args[1] && args[1].endsWith('/branches/main/protection')) {
  if (behavior.classicProtectionExit) {
    process.stderr.write(
      behavior.classicProtectionStderr || 'gh: HTTP 403: Must have admin rights to Repository.'
    );
    process.exit(behavior.classicProtectionExit);
  }
  if (behavior.classicProtectionActive) {
    process.stdout.write(JSON.stringify({ url: 'https://api.github.com/repos/shahakz11/yearly-app/branches/main/protection' }));
    process.exit(0);
  }
  process.stderr.write('gh: Branch not protected (HTTP 404)');
  process.exit(1);
}

if (args[0] === 'api' && args[1] === '--method' && args[2] === 'PATCH' && args[3] && !args[3].includes('/rulesets')) {
  if (behavior.homepageExit) {
    process.stderr.write(behavior.homepageStderr || 'gh: HTTP 403: Resource not accessible');
    process.exit(behavior.homepageExit);
  }
  process.stdout.write(JSON.stringify({ homepage: 'https://yearly.click' }));
  process.exit(0);
}

if (args[0] === 'api' && args[1] === '--method' && args[2] === 'PUT' && args[3] && args[3].endsWith('/topics')) {
  if (behavior.topicsExit) {
    process.stderr.write(behavior.topicsStderr || 'gh: HTTP 403: Resource not accessible');
    process.exit(behavior.topicsExit);
  }
  process.stdout.write(JSON.stringify({ names: [] }));
  process.exit(0);
}

if (args[0] === 'api' && args[1] === '--method' && (args[2] === 'POST' || args[2] === 'PUT') && args[3] && args[3].includes('/rulesets')) {
  if (behavior.upsertExit) {
    process.stderr.write(behavior.upsertStderr || 'gh: Must have admin rights to Repository. (HTTP 403)');
    process.exit(behavior.upsertExit);
  }
  process.stdout.write(JSON.stringify({ id: 999, name: 'main-branch-protection' }));
  process.exit(0);
}

if (args[0] === 'variable' && args[1] === 'set') {
  if (behavior.varExit) {
    process.stderr.write(behavior.varStderr || 'gh: HTTP 403: Forbidden');
    process.exit(behavior.varExit);
  }
  process.exit(0);
}

if (args[0] === 'secret' && args[1] === 'set') {
  if (behavior.secretExit) {
    process.stderr.write(behavior.secretStderr || 'gh: HTTP 403: Forbidden');
    process.exit(behavior.secretExit);
  }
  process.exit(0);
}

if (args[0] === 'workflow' && args[1] === 'run') {
  if (behavior.workflowExit) {
    process.stderr.write(behavior.workflowStderr || 'gh: HTTP 403: Resource not accessible');
    process.exit(behavior.workflowExit);
  }
  process.exit(0);
}

process.stderr.write('Unexpected gh invocation: ' + JSON.stringify(args));
process.exit(1);
`;
  fs.writeFileSync(binPath, script, { encoding: 'utf8', mode: 0o755 });
  return { binPath, logPath };
}

function readRecordedGhCalls(logPath: string): RecordedGhCall[] {
  if (!fs.existsSync(logPath)) return [];
  return fs
    .readFileSync(logPath, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as RecordedGhCall);
}

describe('scripts/bootstrap-governance.mjs', () => {
  let tmpDir: string;
  let pemPath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-bootstrap-gov-'));
    pemPath = path.join(tmpDir, 'governance-app.pem');
    fs.writeFileSync(pemPath, FAKE_PEM_SECRET, 'utf8');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('validates .github/rulesets/main-branch-protection.json and previews all steps in --dry-run without mutating GitHub', () => {
    const { binPath, logPath } = createFakeGhBinary(tmpDir);
    const res = runBootstrapCli(['--dry-run', '--gh-bin', binPath, '--json']);

    expect(res.status).toBe(0);
    expect(res.json?.ok).toBe(true);
    expect(res.json?.dryRun).toBe(true);
    expect(res.json?.rulesetName).toBe('main-branch-protection');
    expect(res.json?.steps.map((s) => s.step)).toEqual([
      'validate-ruleset',
      'validate-metadata',
      'apply-ruleset',
      'check-classic-branch-protection',
      'apply-metadata',
      'set-variable',
      'set-secret',
      'dispatch-sync_branch_protection.yml',
      'dispatch-sync-repo-metadata.yml',
      'dispatch-auto-update-prs.yml',
    ]);
    expect(readRecordedGhCalls(logPath)).toEqual([]);
  });

  it('rejects required_status_checks entries with missing or invalid integration_id', () => {
    const badRulesetPath = path.join(tmpDir, 'missing-integration-id.json');
    const validRuleset = JSON.parse(fs.readFileSync(RULESET_PATH, 'utf8')) as {
      rules: Array<{
        type: string;
        parameters?: { required_status_checks?: Array<Record<string, unknown>> };
      }>;
    };
    const statusRule = validRuleset.rules.find((r) => r.type === 'required_status_checks');
    if (statusRule?.parameters?.required_status_checks) {
      delete statusRule.parameters.required_status_checks[0].integration_id;
      statusRule.parameters.required_status_checks[1].integration_id = 0;
    }
    fs.writeFileSync(badRulesetPath, JSON.stringify(validRuleset), 'utf8');

    const res = runBootstrapCli(['--dry-run', '--ruleset', badRulesetPath, '--json']);
    expect(res.status).toBe(1);
    expect(res.json?.ok).toBe(false);
    expect(res.json?.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          'required_status_checks[0] must define a positive integer "integration_id"'
        ),
        expect.stringContaining(
          'required_status_checks[1] must define a positive integer "integration_id"'
        ),
      ])
    );
  });

  it('rejects invalid repository metadata JSON configurations', () => {
    const badMetadataPath = path.join(tmpDir, 'bad-metadata.json');
    fs.writeFileSync(
      badMetadataPath,
      JSON.stringify({ homepage: 'http://not-https.example', topics: ['Invalid Topic!'] }),
      'utf8'
    );

    const res = runBootstrapCli(['--dry-run', '--metadata', badMetadataPath, '--json']);
    expect(res.status).toBe(1);
    expect(res.json?.ok).toBe(false);
    expect(res.json?.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining('must use HTTPS'),
        expect.stringContaining('Invalid topic'),
      ])
    );
  });

  it('rejects invalid ruleset JSON configurations', () => {
    const badRulesetPath = path.join(tmpDir, 'bad-ruleset.json');
    fs.writeFileSync(
      badRulesetPath,
      JSON.stringify({ name: '', target: 'invalid', enforcement: 'maybe', rules: [] }),
      'utf8'
    );

    const res = runBootstrapCli(['--dry-run', '--ruleset', badRulesetPath, '--json']);
    expect(res.status).toBe(1);
    expect(res.json?.ok).toBe(false);
    expect(res.json?.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining('field "name"'),
        expect.stringContaining('field "target"'),
        expect.stringContaining('field "enforcement"'),
        expect.stringContaining('conditions.ref_name.include'),
        expect.stringContaining('field "rules"'),
      ])
    );
  });

  it('creates ruleset via POST when absent, applies metadata, sets variable/secret via stdin without logging PEM, and dispatches all three dry-run workflows', () => {
    const { binPath, logPath } = createFakeGhBinary(tmpDir, { existingRulesets: [] });
    const res = runBootstrapCli([
      '--app-id',
      '123456',
      '--private-key-file',
      pemPath,
      '--gh-bin',
      binPath,
      '--json',
    ]);

    expect(res.status).toBe(0);
    expect(res.json?.ok).toBe(true);
    expect(res.json?.dryRun).toBe(false);
    expect(res.json?.warnings).toEqual([]);
    expect(res.stdout).not.toContain('MIIEpAIBAAKCAQEA0FAKEKEYMATERIAL');
    expect(res.stderr).not.toContain('MIIEpAIBAAKCAQEA0FAKEKEYMATERIAL');

    const calls = readRecordedGhCalls(logPath);
    expect(calls).toHaveLength(11);
    expect(calls[0].args).toEqual(['auth', 'status']);
    expect(calls[1].args).toEqual([
      'api',
      'repos/shahakz11/yearly-app/rulesets?includes_parents=false',
    ]);
    expect(calls[2].args).toEqual([
      'api',
      '--method',
      'POST',
      'repos/shahakz11/yearly-app/rulesets',
      '--input',
      RULESET_PATH,
    ]);
    expect(calls[3].args).toEqual(['api', 'repos/shahakz11/yearly-app/branches/main/protection']);
    expect(calls[4].args).toEqual([
      'api',
      '--method',
      'PATCH',
      'repos/shahakz11/yearly-app',
      '--input',
      '-',
    ]);
    expect(JSON.parse(calls[4].stdin)).toEqual({ homepage: 'https://yearly.click' });
    expect(calls[5].args).toEqual([
      'api',
      '--method',
      'PUT',
      'repos/shahakz11/yearly-app/topics',
      '--input',
      '-',
    ]);
    expect(JSON.parse(calls[5].stdin)).toEqual({
      names: [
        'apps-script',
        'birthday-reminders',
        'chrome-extension',
        'floristone',
        'gifting',
        'google-calendar',
        'google-workspace-addon',
      ],
    });
    expect(calls[6].args).toEqual([
      'variable',
      'set',
      'GOVERNANCE_APP_ID',
      '--repo',
      'shahakz11/yearly-app',
      '--body',
      '123456',
    ]);
    expect(calls[7].args).toEqual([
      'secret',
      'set',
      'GOVERNANCE_APP_PRIVATE_KEY',
      '--repo',
      'shahakz11/yearly-app',
    ]);
    expect(calls[7].stdin).toBe(FAKE_PEM_SECRET);
    expect(calls[7].args.join(' ')).not.toContain('MIIEpAIBAAKCAQEA0FAKEKEYMATERIAL');

    expect(calls[8].args).toEqual([
      'workflow',
      'run',
      'sync_branch_protection.yml',
      '--repo',
      'shahakz11/yearly-app',
      '-f',
      'mode=audit',
      '-f',
      'dry_run=true',
    ]);
    expect(calls[9].args).toEqual([
      'workflow',
      'run',
      'sync-repo-metadata.yml',
      '--repo',
      'shahakz11/yearly-app',
      '-f',
      'mode=audit',
      '-f',
      'dry_run=true',
    ]);
    expect(calls[10].args).toEqual([
      'workflow',
      'run',
      'auto-update-prs.yml',
      '--repo',
      'shahakz11/yearly-app',
      '-f',
      'dry_run=true',
    ]);
  });

  it('emits a warning when classic branch protection is active on main alongside rulesets', () => {
    const { binPath } = createFakeGhBinary(tmpDir, {
      existingRulesets: [{ id: 4242, name: 'main-branch-protection' }],
      classicProtectionActive: true,
    });
    const res = runBootstrapCli([
      '--app-id',
      '654321',
      '--private-key-file',
      pemPath,
      '--gh-bin',
      binPath,
      '--skip-workflows',
      '--json',
    ]);

    expect(res.status).toBe(0);
    expect(res.json?.ok).toBe(true);
    const classicStep = res.json?.steps.find((s) => s.step === 'check-classic-branch-protection');
    expect(classicStep?.status).toBe('warning');
    expect(classicStep?.detail).toContain('Classic branch protection is active on "main"');
    expect(res.json?.warnings).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Classic branch protection is active on "main"'),
      ])
    );
  });

  it('updates existing ruleset idempotently via PUT when main-branch-protection already exists', () => {
    const { binPath, logPath } = createFakeGhBinary(tmpDir, {
      existingRulesets: [{ id: 4242, name: 'main-branch-protection' }],
    });
    const res = runBootstrapCli([
      '--app-id',
      '654321',
      '--private-key-file',
      pemPath,
      '--gh-bin',
      binPath,
      '--skip-workflows',
      '--json',
    ]);

    expect(res.status).toBe(0);
    expect(res.json?.ok).toBe(true);
    const applyStep = res.json?.steps.find((s) => s.step === 'apply-ruleset');
    expect(applyStep?.status).toBe('updated');

    const calls = readRecordedGhCalls(logPath);
    expect(calls[2].args).toEqual([
      'api',
      '--method',
      'PUT',
      'repos/shahakz11/yearly-app/rulesets/4242',
      '--input',
      RULESET_PATH,
    ]);
  });

  it('prints exact remediation steps when gh lacks admin scope (HTTP 403)', () => {
    const { binPath } = createFakeGhBinary(tmpDir, {
      upsertExit: 1,
      upsertStderr: 'gh: Must have admin rights to Repository. (HTTP 403)',
    });
    const res = runBootstrapCli([
      '--app-id',
      '123456',
      '--private-key-file',
      pemPath,
      '--gh-bin',
      binPath,
    ]);

    expect(res.status).toBe(1);
    expect(res.stderr).toContain('Must have admin rights to Repository');
    expect(res.stderr).toContain('gh auth refresh -h github.com -s repo,workflow');
    expect(res.stderr).toContain('Administration: Read and write');
    expect(res.stderr).not.toContain('MIIEpAIBAAKCAQEA0FAKEKEYMATERIAL');
  });

  it('fails fast in live mode when app-id or private-key-file is missing or invalid', () => {
    const badPem = path.join(tmpDir, 'not-a-pem.txt');
    fs.writeFileSync(badPem, 'just plain text', 'utf8');

    const res = runBootstrapCli([
      '--app-id',
      'not-a-number',
      '--private-key-file',
      badPem,
      '--json',
    ]);

    expect(res.status).toBe(1);
    expect(res.json?.ok).toBe(false);
    expect(res.json?.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Invalid --app-id'),
        expect.stringContaining('valid PEM private key'),
      ])
    );
  });
});
