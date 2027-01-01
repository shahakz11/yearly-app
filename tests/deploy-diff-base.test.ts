import { execFileSync, spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const DEPLOY_YML_PATH = path.resolve(__dirname, '..', '.github', 'workflows', 'deploy.yml');
const DETECT_SCRIPT_PATH = path.resolve(__dirname, '..', 'scripts', 'detect-deploy-changes.sh');

function getJobBlock(yamlText: string, jobName: string, nextJobName: string): string {
  const startIdx = yamlText.indexOf(`  ${jobName}:`);
  const endIdx = yamlText.indexOf(`  ${nextJobName}:`);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    throw new Error(`Unable to locate job block '${jobName}' -> '${nextJobName}'`);
  }
  return yamlText.slice(startIdx, endIdx);
}

function extractDetectStepCommand(jobBlock: string): string {
  const match = jobBlock.match(/bash scripts\/detect-deploy-changes\.sh(?:[^\n]*\\\r?\n)*[^\n]*/);
  if (!match) {
    throw new Error('Could not find bash scripts/detect-deploy-changes.sh invocation in job block');
  }
  return match[0];
}

describe('.github/workflows/deploy.yml push diff-base resolution', () => {
  const deployYml = fs.readFileSync(DEPLOY_YML_PATH, 'utf8');
  const detectScriptSource = fs.readFileSync(DETECT_SCRIPT_PATH, 'utf8');
  const pagesBlock = getJobBlock(deployYml, 'verify-pages-bundle', 'verify-extension-package');
  const extBlock = getJobBlock(deployYml, 'verify-extension-package', 'verify-gas-bundle');
  const gasBlock = getJobBlock(deployYml, 'verify-gas-bundle', 'deploy-pr-verification-gate');
  const pagesScript = extractDetectStepCommand(pagesBlock);
  const extensionScript = extractDetectStepCommand(extBlock);
  const gasScript = extractDetectStepCommand(gasBlock);

  describe('least-privilege permissions and workflow structure', () => {
    it('keeps top-level permissions read-only and grants actions: read only to the three verification jobs', () => {
      const header = deployYml.slice(0, deployYml.indexOf('\njobs:'));
      expect(header).toMatch(/permissions:\s*\n\s+contents:\s*read\s*\n/);
      expect(header).not.toContain('actions: read');

      for (const block of [pagesBlock, extBlock, gasBlock]) {
        expect(block).toMatch(/permissions:\s*\n\s+contents:\s*read\s*\n\s+actions:\s*read/);
        expect(block).toContain('CURRENT_RUN_ID: ${{ github.run_id }}');
        expect(block).toContain('GH_TOKEN: ${{ github.token }}');
        expect(block).toContain('GITHUB_REPOSITORY: ${{ github.repository }}');
        expect(block).toContain('bash scripts/detect-deploy-changes.sh');
      }

      for (const block of [pagesBlock, extBlock]) {
        expect(block).toContain('--mode "push"');
      }

      expect(gasBlock).toContain('--mode "schedule"');
      expect(gasBlock).not.toContain('--mode "push"');
      expect(gasBlock).not.toContain('per_page=20');
      expect(gasBlock).not.toContain('elif [[ "${EVENT_NAME:-}" == "push" ]]');

      expect(pagesScript).toContain(
        'docs/ styles/ shared/tokens/contrast-tokens.css scripts/build-docs-css.mjs tailwind.config.js .github/workflows/deploy.yml'
      );
      expect(extensionScript).toContain(
        'extension/ shared/CoreEngine.js shared/piiRedactor.js shared/tokens.css shared/tokens.json scripts/sync-core-engine.js scripts/sync-design-tokens.mjs scripts/package-extension.mjs .github/workflows/deploy.yml'
      );
      expect(gasScript).toContain(
        'gas/ shared/CoreEngine.js shared/piiRedactor.js .clasp.json .clasp.json.example scripts/sync-core-engine.js scripts/deploy-gas.js scripts/archive-stale-gas-deployments.js'
      );

      expect((fs.statSync(DETECT_SCRIPT_PATH).mode & 0o111) !== 0).toBe(true);
      expect(detectScriptSource).toContain('set -euo pipefail');
      expect(detectScriptSource).toContain(
        'git merge-base --is-ancestor "${BEFORE_SHA}" "${AFTER_SHA}"'
      );
      expect(detectScriptSource).toContain(
        'repos/${GITHUB_REPOSITORY}/actions/workflows/deploy.yml/runs?branch=main&status=success&per_page=20'
      );
      expect(detectScriptSource).toContain(
        'repos/${GITHUB_REPOSITORY}/actions/workflows/deploy.yml/runs?branch=main&status=success&event=schedule&per_page=5'
      );
      expect(detectScriptSource).toContain(
        'repos/${GITHUB_REPOSITORY}/actions/workflows/deploy.yml/runs?branch=main&status=success&event=workflow_dispatch&per_page=5'
      );
    });

    it('preserves Deploy PR Verification Gate name and avoids || true or continue-on-error', () => {
      expect(deployYml).toContain('name: Deploy PR Verification Gate');
      expect(deployYml).not.toContain('|| true');
      expect(deployYml).not.toContain('continue-on-error: true');
      expect(detectScriptSource).not.toContain('|| true');
      expect(detectScriptSource).not.toContain('continue-on-error: true');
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
query_event=""
if [[ "$*" =~ event=([^&[:space:]]+) ]]; then
  query_event="\${BASH_REMATCH[1]}"
fi
query_per_page=""
if [[ "$*" =~ per_page=([0-9]+) ]]; then
  query_per_page="\${BASH_REMATCH[1]}"
fi
if [[ "\${MOCK_GH_FAIL:-}" == "1" ]] || { [[ -n "\${MOCK_GH_FAIL_EVENT:-}" ]] && [[ "\${query_event}" == "\${MOCK_GH_FAIL_EVENT}" ]]; }; then
  echo "HTTP 500: Internal Server Error" >&2
  exit 1
fi
if [[ -n "\${MOCK_GH_RESPONSE:-}" ]]; then
  raw_response="\${MOCK_GH_RESPONSE}"
else
  raw_response='{"workflow_runs":[]}'
fi
printf '%s\\n' "\${raw_response}" | jq -c \\
  --arg event "\${query_event}" \\
  --arg per_page "\${query_per_page}" \\
  '{
    workflow_runs: (
      (.workflow_runs // [])
      | if $event != "" then map(select(.event == $event)) else . end
      | if $per_page != "" then .[:($per_page | tonumber)] else . end
    )
  }'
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
        mockRuns?: Array<{ id: number; event: string; head_sha: string; created_at?: string }>;
        mockGhFail?: boolean;
        mockGhFailEvent?: string;
      }
    ): { status: number; changed: string; stdout: string; stderr: string; ghLog: string } {
      const ghOutput = path.join(tmpDir, `gh-output-${Math.random().toString(36).slice(2)}.txt`);
      fs.writeFileSync(ghOutput, '');
      const resolvedScript = script.replace(
        'scripts/detect-deploy-changes.sh',
        `'${DETECT_SCRIPT_PATH}'`
      );
      const res = spawnSync('bash', ['-c', resolvedScript], {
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
          MOCK_GH_FAIL_EVENT: opts.mockGhFailEvent ?? '',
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

    it('detects docs/ changes across three rapid pushes when intermediate push runs were cancelled', () => {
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

      // Note: github.event.before is push2Sha (missing push1Sha's change),
      // so relying on github.event.before would have skipped earlier commits.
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

    it('selects the newest prior run across schedule and workflow_dispatch events (by created_at and id fallback)', () => {
      const schedSha = commitFile('gas/Code.js', 'function sched() {}\n', 'gas change at schedule');
      const dispatchSha = commitFile(
        'gas/Code.js',
        'function dispatch() {}\n',
        'gas change at workflow_dispatch'
      );
      const readmeSha = commitFile('README.md', '# after dispatch\n', 'readme after dispatch');

      // 1. workflow_dispatch is newer by created_at than schedule -> picks dispatchSha (no gas/ diff to readmeSha)
      const dispatchNewerRes = runStep(gasScript, {
        eventName: 'schedule',
        beforeSha: '',
        afterSha: readmeSha,
        currentRunId: '90000000099',
        mockRuns: [
          {
            id: 90000000099,
            event: 'schedule',
            head_sha: readmeSha,
            created_at: '2026-12-31T06:00:00Z',
          },
          {
            id: 90000000020,
            event: 'workflow_dispatch',
            head_sha: dispatchSha,
            created_at: '2026-12-30T12:00:00Z',
          },
          {
            id: 90000000010,
            event: 'schedule',
            head_sha: schedSha,
            created_at: '2026-12-29T06:00:00Z',
          },
        ],
      });
      expect(dispatchNewerRes.status).toBe(0);
      expect(dispatchNewerRes.changed).toBe('false');
      expect(dispatchNewerRes.stdout).toContain(
        `Resolved base SHA for GAS (schedule): ${dispatchSha}`
      );

      // 2. schedule is newer by created_at than workflow_dispatch -> picks schedSha (sees gas/Code.js diff)
      const scheduleNewerRes = runStep(gasScript, {
        eventName: 'schedule',
        beforeSha: '',
        afterSha: readmeSha,
        currentRunId: '90000000099',
        mockRuns: [
          {
            id: 90000000030,
            event: 'schedule',
            head_sha: schedSha,
            created_at: '2026-12-30T18:00:00Z',
          },
          {
            id: 90000000020,
            event: 'workflow_dispatch',
            head_sha: dispatchSha,
            created_at: '2026-12-30T12:00:00Z',
          },
        ],
      });
      expect(scheduleNewerRes.status).toBe(0);
      expect(scheduleNewerRes.changed).toBe('true');
      expect(scheduleNewerRes.stdout).toContain(
        `Resolved base SHA for GAS (schedule): ${schedSha}`
      );
      expect(scheduleNewerRes.stdout).toContain('gas/Code.js');

      // 3. created_at omitted in fixtures -> falls back to newest by id across both events
      const idFallbackRes = runStep(gasScript, {
        eventName: 'schedule',
        beforeSha: '',
        afterSha: readmeSha,
        currentRunId: '90000000099',
        mockRuns: [
          { id: 90000000025, event: 'workflow_dispatch', head_sha: dispatchSha },
          { id: 90000000010, event: 'schedule', head_sha: schedSha },
        ],
      });
      expect(idFallbackRes.status).toBe(0);
      expect(idFallbackRes.changed).toBe('false');
      expect(idFallbackRes.stdout).toContain(
        `Resolved base SHA for GAS (schedule): ${dispatchSha}`
      );

      // 4. Only workflow_dispatch has prior runs (no prior schedule runs)
      const dispatchOnlyRes = runStep(gasScript, {
        eventName: 'schedule',
        beforeSha: '',
        afterSha: readmeSha,
        currentRunId: '90000000099',
        mockRuns: [
          {
            id: 90000000025,
            event: 'workflow_dispatch',
            head_sha: dispatchSha,
            created_at: '2026-12-30T12:00:00Z',
          },
        ],
      });
      expect(dispatchOnlyRes.status).toBe(0);
      expect(dispatchOnlyRes.changed).toBe('false');
      expect(dispatchOnlyRes.stdout).toContain(
        `Resolved base SHA for GAS (schedule): ${dispatchSha}`
      );
    });

    it('finds prior schedule run for GAS even when >20 intervening push runs succeeded', () => {
      const lastScheduleSha = commitFile('gas/Code.js', 'function deployed() {}\n', 'gas deploy');
      const headSha = commitFile('README.md', '# docs-only change\n', 'readme update');

      // Simulate 25 successful push runs occurring after the last scheduled GAS deploy
      const interveningPushRuns = Array.from({ length: 25 }, (_, i) => ({
        id: 91000000100 - i,
        event: 'push',
        head_sha: headSha,
        created_at: `2026-12-31T05:${String(59 - i).padStart(2, '0')}:00Z`,
      }));

      const mockRuns = [
        ...interveningPushRuns,
        {
          id: 91000000001,
          event: 'schedule',
          head_sha: lastScheduleSha,
          created_at: '2026-12-29T06:00:00Z',
        },
      ];

      const gasRes = runStep(gasScript, {
        eventName: 'schedule',
        beforeSha: '',
        afterSha: headSha,
        currentRunId: '91000000200',
        mockRuns,
      });
      expect(gasRes.status).toBe(0);
      expect(gasRes.changed).toBe('false');
      expect(gasRes.stdout).toContain(`Resolved base SHA for GAS (schedule): ${lastScheduleSha}`);
      expect(gasRes.ghLog).toContain('event=schedule&per_page=5');
      expect(gasRes.ghLog).toContain('event=workflow_dispatch&per_page=5');
    });

    it.each(['schedule', 'workflow_dispatch'])(
      'fails safe to changed=true for GAS schedule when the event=%s API query fails',
      (failingEvent) => {
        const baseSha = commitFile('gas/Code.js', 'function deployed() {}\n', 'gas deploy');
        const headSha = commitFile('README.md', '# harmless change\n', 'readme');

        const res = runStep(gasScript, {
          eventName: 'schedule',
          beforeSha: baseSha,
          afterSha: headSha,
          currentRunId: '92000000010',
          mockGhFailEvent: failingEvent,
          mockRuns: [
            {
              id: 92000000002,
              event: 'workflow_dispatch',
              head_sha: baseSha,
              created_at: '2026-12-30T12:00:00Z',
            },
            {
              id: 92000000001,
              event: 'schedule',
              head_sha: baseSha,
              created_at: '2026-12-29T06:00:00Z',
            },
          ],
        });
        expect(res.status).toBe(0);
        expect(res.changed).toBe('true');
        expect(res.stdout).toContain(
          'Failed to query GitHub Actions API for previous successful scheduled/dispatched GAS deploy run; defaulting to deploy GAS.'
        );
      }
    );

    it.each([
      ['Pages', pagesScript, 'push'],
      ['Chrome extension', extensionScript, 'push'],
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
