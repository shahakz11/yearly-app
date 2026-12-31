import { execFileSync, spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const DEPLOY_YML_PATH = path.resolve(__dirname, '..', '.github', 'workflows', 'deploy.yml');

function extractStepRunScript(yamlText: string, stepName: string): string {
  const lines = yamlText.split(/\r?\n/);
  const nameIdx = lines.findIndex((line) => line.trim() === `- name: ${stepName}`);
  if (nameIdx === -1) {
    throw new Error(`Step '${stepName}' not found in deploy.yml`);
  }

  let runIdx = -1;
  for (let i = nameIdx + 1; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith('- name:')) {
      break;
    }
    if (trimmed === 'run: |') {
      runIdx = i;
      break;
    }
  }
  if (runIdx === -1) {
    throw new Error(`Multiline 'run: |' block not found for step '${stepName}'`);
  }

  const runIndent = lines[runIdx].match(/^(\s*)/)?.[1].length ?? 0;
  const scriptLines: string[] = [];
  let blockIndent: number | null = null;

  for (let i = runIdx + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim() === '') {
      scriptLines.push('');
      continue;
    }
    const indent = line.match(/^(\s*)/)?.[1].length ?? 0;
    if (indent <= runIndent) {
      break;
    }
    if (blockIndent === null) {
      blockIndent = indent;
    }
    scriptLines.push(line.slice(Math.min(blockIndent, indent)));
  }

  return scriptLines.join('\n').trimEnd() + '\n';
}

function getJobBlock(yamlText: string, jobName: string, nextJobName: string): string {
  const startIdx = yamlText.indexOf(`  ${jobName}:`);
  const endIdx = yamlText.indexOf(`  ${nextJobName}:`);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    throw new Error(`Unable to locate job block '${jobName}' -> '${nextJobName}'`);
  }
  return yamlText.slice(startIdx, endIdx);
}

describe('.github/workflows/deploy.yml push diff-base resolution', () => {
  const deployYml = fs.readFileSync(DEPLOY_YML_PATH, 'utf8');
  const pagesScript = extractStepRunScript(deployYml, 'Detect GitHub Pages path changes');
  const extensionScript = extractStepRunScript(deployYml, 'Detect Chrome extension path changes');
  const gasScript = extractStepRunScript(deployYml, 'Detect Google Apps Script path changes');

  describe('least-privilege permissions and workflow structure', () => {
    it('keeps top-level permissions read-only and grants actions: read only to the three verification jobs', () => {
      const header = deployYml.slice(0, deployYml.indexOf('\njobs:'));
      expect(header).toMatch(/permissions:\s*\n\s+contents:\s*read\s*\n/);
      expect(header).not.toContain('actions: read');

      const pagesBlock = getJobBlock(deployYml, 'verify-pages-bundle', 'verify-extension-package');
      const extBlock = getJobBlock(deployYml, 'verify-extension-package', 'verify-gas-bundle');
      const gasBlock = getJobBlock(deployYml, 'verify-gas-bundle', 'deploy-pr-verification-gate');

      for (const block of [pagesBlock, extBlock, gasBlock]) {
        expect(block).toMatch(/permissions:\s*\n\s+contents:\s*read\s*\n\s+actions:\s*read/);
        expect(block).toContain('CURRENT_RUN_ID: ${{ github.run_id }}');
        expect(block).toContain('GH_TOKEN: ${{ github.token }}');
        expect(block).toContain('GITHUB_REPOSITORY: ${{ github.repository }}');
        expect(block).toContain(
          'repos/${GITHUB_REPOSITORY}/actions/workflows/deploy.yml/runs?branch=main&status=success&per_page=20'
        );
        expect(block).toContain('git merge-base --is-ancestor "${BEFORE_SHA}" "${AFTER_SHA}"');
      }
    });

    it('preserves Deploy PR Verification Gate name and avoids || true or continue-on-error', () => {
      expect(deployYml).toContain('name: Deploy PR Verification Gate');
      expect(deployYml).not.toContain('|| true');
      expect(deployYml).not.toContain('continue-on-error: true');
    });
  });

  describe('runtime diff-base resolution behavior', () => {
    let tmpDir: string;
    let repoDir: string;
    let binDir: string;
    let ghLogPath: string;

    function git(...args: string[]): string {
      return execFileSync('git', args, { cwd: repoDir, encoding: 'utf8' }).trim();
    }

    function commitFile(relPath: string, content: string, message: string): string {
      const absPath = path.join(repoDir, relPath);
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.writeFileSync(absPath, content);
      git('add', relPath);
      git('commit', '-m', message);
      return git('rev-parse', 'HEAD');
    }

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-diff-base-'));
      repoDir = path.join(tmpDir, 'repo');
      binDir = path.join(tmpDir, 'bin');
      fs.mkdirSync(repoDir, { recursive: true });
      fs.mkdirSync(binDir, { recursive: true });

      git('init');
      git('config', 'user.email', 'ci@yearly.click');
      git('config', 'user.name', 'Yearly CI');

      fs.mkdirSync(path.join(repoDir, 'docs'), { recursive: true });
      fs.mkdirSync(path.join(repoDir, 'gas'), { recursive: true });
      fs.mkdirSync(path.join(repoDir, 'extension'), { recursive: true });
      fs.writeFileSync(path.join(repoDir, 'docs', 'index.html'), '<h1>v0</h1>\n');
      fs.writeFileSync(path.join(repoDir, 'gas', 'Code.js'), 'function v0() {}\n');
      fs.writeFileSync(path.join(repoDir, 'extension', 'manifest.json'), '{"version":"1.0.52"}\n');
      git('add', '.');
      git('commit', '-m', 'initial');

      ghLogPath = path.join(tmpDir, 'gh-calls.log');
      fs.writeFileSync(ghLogPath, '');

      const mockGh = `#!/usr/bin/env bash
set -euo pipefail
echo "$*" >> "${ghLogPath}"
if [[ "\${MOCK_GH_FAIL:-}" == "1" ]]; then
  echo "HTTP 500: Internal Server Error" >&2
  exit 1
fi
if [[ -n "\${MOCK_GH_RESPONSE:-}" ]]; then
  printf '%s\\n' "\${MOCK_GH_RESPONSE}"
else
  printf '%s\\n' '{"workflow_runs":[]}'
fi
`;
      fs.writeFileSync(path.join(binDir, 'gh'), mockGh, { mode: 0o755 });
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    function runStep(
      script: string,
      opts: {
        eventName: string;
        beforeSha: string;
        afterSha: string;
        currentRunId?: string;
        mockRuns?: Array<{ id: number; event: string; head_sha: string }>;
        mockGhFail?: boolean;
      }
    ): { status: number; changed: string; stdout: string; stderr: string; ghLog: string } {
      const ghOutput = path.join(tmpDir, `gh-output-${Math.random().toString(36).slice(2)}.txt`);
      fs.writeFileSync(ghOutput, '');
      const res = spawnSync('bash', ['-c', script], {
        cwd: repoDir,
        env: {
          ...process.env,
          PATH: `${binDir}:${process.env.PATH ?? ''}`,
          EVENT_NAME: opts.eventName,
          BEFORE_SHA: opts.beforeSha,
          AFTER_SHA: opts.afterSha,
          CURRENT_RUN_ID: opts.currentRunId ?? '90000000003',
          GH_TOKEN: 'mock-token',
          GITHUB_REPOSITORY: 'shahakz11/yearly-app',
          GITHUB_OUTPUT: ghOutput,
          MOCK_GH_FAIL: opts.mockGhFail ? '1' : '0',
          MOCK_GH_RESPONSE: JSON.stringify({ workflow_runs: opts.mockRuns ?? [] }),
        },
        encoding: 'utf8',
      });

      const output = fs.readFileSync(ghOutput, 'utf8');
      const match = output.match(/^changed=(true|false)$/m);
      return {
        status: res.status ?? 1,
        changed: match ? match[1] : '',
        stdout: res.stdout,
        stderr: res.stderr,
        ghLog: fs.readFileSync(ghLogPath, 'utf8'),
      };
    }

    it('detects both gas/ and docs/ changes across three rapid pushes when intermediate push runs were cancelled', () => {
      const lastSuccessSha = git('rev-parse', 'HEAD');
      // Push 1 touches gas/ (run cancelled)
      const push1Sha = commitFile('gas/Code.js', 'function v1() {}\n', 'push 1: gas change');
      // Push 2 touches README (run cancelled)
      const push2Sha = commitFile('README.md', '# note\n', 'push 2: readme change');
      // Push 3 touches docs/ (active run)
      const push3Sha = commitFile('docs/index.html', '<h1>v3</h1>\n', 'push 3: docs change');

      // GitHub API returns the current run (which must be excluded) and the pre-push successful run
      const mockRuns = [
        { id: 90000000003, event: 'push', head_sha: push3Sha },
        { id: 90000000000, event: 'push', head_sha: lastSuccessSha },
      ];

      // Note: github.event.before is push2Sha (missing push1Sha's gas/ change),
      // so relying on github.event.before would have skipped gas/.
      const gasRes = runStep(gasScript, {
        eventName: 'push',
        beforeSha: push2Sha,
        afterSha: push3Sha,
        currentRunId: '90000000003',
        mockRuns,
      });
      expect(gasRes.status).toBe(0);
      expect(gasRes.changed).toBe('true');
      expect(gasRes.stdout).toContain(`Resolved base SHA for GAS (push): ${lastSuccessSha}`);
      expect(gasRes.stdout).toContain(`${lastSuccessSha}..${push3Sha}`);
      expect(gasRes.stdout).toContain('gas/Code.js');

      const pagesRes = runStep(pagesScript, {
        eventName: 'push',
        beforeSha: push2Sha,
        afterSha: push3Sha,
        currentRunId: '90000000003',
        mockRuns,
      });
      expect(pagesRes.status).toBe(0);
      expect(pagesRes.changed).toBe('true');
      expect(pagesRes.stdout).toContain(`Resolved base SHA for Pages (push): ${lastSuccessSha}`);
      expect(pagesRes.stdout).toContain(`${lastSuccessSha}..${push3Sha}`);
      expect(pagesRes.stdout).toContain('docs/index.html');

      const extRes = runStep(extensionScript, {
        eventName: 'push',
        beforeSha: push2Sha,
        afterSha: push3Sha,
        currentRunId: '90000000003',
        mockRuns,
      });
      expect(extRes.status).toBe(0);
      expect(extRes.changed).toBe('false');
      expect(extRes.stdout).toContain(
        `Resolved base SHA for Chrome extension (push): ${lastSuccessSha}`
      );
      expect(extRes.stdout).toContain(`${lastSuccessSha}..${push3Sha}`);

      expect(push1Sha).not.toBe(push2Sha);
    });

    it('ignores an intervening schedule run for Pages and Extension pushes so pre-schedule docs/ changes still ship', () => {
      const lastPushSha = git('rev-parse', 'HEAD');
      // Commit 1 touches docs/ (its push deploy was cancelled)
      const docsSha = commitFile('docs/index.html', '<h1>pending docs</h1>\n', 'docs update');
      // Scheduled 48h store run succeeds at docsSha (does not deploy Pages)
      // Commit 2 touches README.md (new push)
      const readmeSha = commitFile('README.md', '# after schedule\n', 'readme update');

      const mockRuns = [
        { id: 90000000002, event: 'schedule', head_sha: docsSha },
        { id: 90000000001, event: 'push', head_sha: lastPushSha },
      ];

      const pagesRes = runStep(pagesScript, {
        eventName: 'push',
        beforeSha: docsSha,
        afterSha: readmeSha,
        currentRunId: '90000000005',
        mockRuns,
      });
      expect(pagesRes.status).toBe(0);
      expect(pagesRes.changed).toBe('true');
      expect(pagesRes.stdout).toContain(`Resolved base SHA for Pages (push): ${lastPushSha}`);
      expect(pagesRes.stdout).toContain('docs/index.html');

      const extRes = runStep(extensionScript, {
        eventName: 'push',
        beforeSha: docsSha,
        afterSha: readmeSha,
        currentRunId: '90000000005',
        mockRuns,
      });
      expect(extRes.status).toBe(0);
      expect(extRes.changed).toBe('false');
      expect(extRes.stdout).toContain(
        `Resolved base SHA for Chrome extension (push): ${lastPushSha}`
      );

      // GAS schedule run uses the schedule run (docsSha) and sees no gas/ changes between docsSha..readmeSha
      const gasSchedRes = runStep(gasScript, {
        eventName: 'schedule',
        beforeSha: '',
        afterSha: readmeSha,
        currentRunId: '90000000006',
        mockRuns,
      });
      expect(gasSchedRes.status).toBe(0);
      expect(gasSchedRes.changed).toBe('false');
      expect(gasSchedRes.stdout).toContain(`Resolved base SHA for GAS (schedule): ${docsSha}`);
    });

    it.each([
      ['Pages', pagesScript, 'push'],
      ['Chrome extension', extensionScript, 'push'],
      ['GAS (push)', gasScript, 'push'],
      ['GAS (schedule)', gasScript, 'schedule'],
    ])(
      '%s fails safe to changed=true and exits 0 on empty API response, API failure, unreachable SHA, or non-ancestor SHA',
      (_label, script, eventName) => {
        const baseSha = git('rev-parse', 'HEAD');
        const headSha = commitFile('README.md', '# harmless change\n', 'readme');

        // 1. Empty API response (no matching successful runs)
        const emptyRes = runStep(script, {
          eventName,
          beforeSha: baseSha,
          afterSha: headSha,
          mockRuns: [],
        });
        expect(emptyRes.status).toBe(0);
        expect(emptyRes.changed).toBe('true');

        // 2. Only current run_id returned (must be excluded -> empty)
        const onlySelfRes = runStep(script, {
          eventName,
          beforeSha: baseSha,
          afterSha: headSha,
          currentRunId: '424242',
          mockRuns: [{ id: 424242, event: eventName, head_sha: headSha }],
        });
        expect(onlySelfRes.status).toBe(0);
        expect(onlySelfRes.changed).toBe('true');

        // 3. GitHub API failure (non-zero exit from gh api)
        const apiFailRes = runStep(script, {
          eventName,
          beforeSha: baseSha,
          afterSha: headSha,
          mockGhFail: true,
        });
        expect(apiFailRes.status).toBe(0);
        expect(apiFailRes.changed).toBe('true');

        // 4. Unreachable SHA (not in local git history)
        const unreachableRes = runStep(script, {
          eventName,
          beforeSha: baseSha,
          afterSha: headSha,
          mockRuns: [
            {
              id: 1001,
              event: eventName,
              head_sha: 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
            },
          ],
        });
        expect(unreachableRes.status).toBe(0);
        expect(unreachableRes.changed).toBe('true');

        // 5. Non-ancestor SHA (e.g., after a force-push / rewritten branch history)
        const currentBranch = git('rev-parse', '--abbrev-ref', 'HEAD');
        git('checkout', '-b', 'diverged-history', baseSha);
        const divergedSha = commitFile('OTHER.md', 'diverged\n', 'diverged commit');
        git('checkout', currentBranch);

        const nonAncestorRes = runStep(script, {
          eventName,
          beforeSha: baseSha,
          afterSha: headSha,
          mockRuns: [{ id: 1002, event: eventName, head_sha: divergedSha }],
        });
        expect(nonAncestorRes.status).toBe(0);
        expect(nonAncestorRes.changed).toBe('true');
      }
    );
  });
});
