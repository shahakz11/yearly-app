import { execFileSync, spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const DEPLOY_YML_PATH = path.resolve(__dirname, '..', '.github', 'workflows', 'deploy.yml');
const DETECT_SCRIPT_PATH = path.resolve(__dirname, '..', 'scripts', 'detect-deploy-changes.sh');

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

describe('.github/workflows/deploy.yml extension path filter & CWS review-lock guards', () => {
  const deployYml = fs.readFileSync(DEPLOY_YML_PATH, 'utf8');

  describe('workflow structure and guardrails', () => {
    it('defines workflow_dispatch cws_publish_target choice input with default, trustedTesters, and draft_only', () => {
      expect(deployYml).toMatch(
        /workflow_dispatch:\s*\n\s+inputs:\s*\n\s+cws_publish_target:\s*\n[\s\S]*?default:\s*'default'\s*\n\s+type:\s*choice\s*\n\s+options:\s*\n\s+-\s*default\s*\n\s+-\s*trustedTesters\s*\n\s+-\s*draft_only/
      );
    });

    it('exposes extension_changed output with full push history and required paths in verify-extension-package', () => {
      expect(deployYml).toContain(
        'extension_changed: ${{ steps.extension-changes.outputs.changed }}'
      );
      const detectScript = extractStepRunScript(deployYml, 'Detect Chrome extension path changes');
      expect(detectScript).toContain('bash scripts/detect-deploy-changes.sh');
      expect(detectScript).toContain('--mode "push"');
      expect(detectScript).toContain(
        'extension/ shared/CoreEngine.js shared/piiRedactor.js shared/tokens.css shared/tokens.json scripts/sync-core-engine.js scripts/sync-design-tokens.mjs scripts/package-extension.mjs .github/workflows/deploy.yml'
      );
    });

    it('gates deploy-extension on verify-extension-package output while keeping ci-gate, lint-gate, and deploy-pr-verification-gate intact', () => {
      const deployExtIdx = deployYml.indexOf('  deploy-extension:');
      const deployGasIdx = deployYml.indexOf('  deploy-gas:');
      expect(deployExtIdx).toBeGreaterThan(-1);
      expect(deployGasIdx).toBeGreaterThan(deployExtIdx);

      const deployExtBlock = deployYml.slice(deployExtIdx, deployGasIdx);
      expect(deployExtBlock).toContain('- ci-gate');
      expect(deployExtBlock).toContain('- lint-gate');
      expect(deployExtBlock).toContain('- deploy-pr-verification-gate');
      expect(deployExtBlock).toContain('- verify-extension-package');
      expect(deployExtBlock).toContain(
        "(github.event_name == 'workflow_dispatch' || github.event_name == 'schedule' || needs.verify-extension-package.outputs.extension_changed == 'true')"
      );
      expect(deployExtBlock).toContain(
        "(github.event_name == 'push' && github.ref == 'refs/heads/main' && needs.verify-extension-package.outputs.extension_changed == 'true')"
      );
      expect(deployExtBlock).toContain('- name: Check Chrome Web Store version drift');
      expect(deployExtBlock).toContain("if: github.event_name == 'schedule'");
      expect(deployExtBlock).toContain('PUBLISH_OUTCOME: ${{ steps.cws-publish.outputs.outcome }}');
    });

    it('declares attestation permissions, disambiguated run-attempt artifact names, if-no-files-found: error, and pinned provenance attestation in deploy-extension', () => {
      const deployExtIdx = deployYml.indexOf('  deploy-extension:');
      const deployGasIdx = deployYml.indexOf('  deploy-gas:');
      expect(deployExtIdx).toBeGreaterThan(-1);
      expect(deployGasIdx).toBeGreaterThan(deployExtIdx);

      const deployExtBlock = deployYml.slice(deployExtIdx, deployGasIdx);
      expect(deployExtBlock).toMatch(
        /permissions:\s*\n\s+contents:\s*read\s*\n\s+id-token:\s*write\s*\n\s+attestations:\s*write/
      );

      const expectedArtifactName =
        'yearly-extension-release-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}';
      expect(deployExtBlock).toContain(`name: ${expectedArtifactName}`);
      expect(deployExtBlock).toContain('if-no-files-found: error');
      expect(deployExtBlock).not.toMatch(
        /yearly-extension-release-\$\{\{\s*github\.sha\s*\}\}\s*$/m
      );

      const artifactEnvMatches = deployExtBlock.match(
        new RegExp(
          `ARTIFACT_NAME: ${expectedArtifactName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`,
          'g'
        )
      );
      expect(artifactEnvMatches).toHaveLength(2);

      const packageStepIdx = deployExtBlock.indexOf(
        '- name: Package Chrome extension & SHA-256 checksum'
      );
      const attestStepIdx = deployExtBlock.indexOf('- name: Generate build provenance attestation');
      const publishStepIdx = deployExtBlock.indexOf(
        '- name: Publish to Chrome Web Store (optional)'
      );
      expect(packageStepIdx).toBeGreaterThan(-1);
      expect(attestStepIdx).toBeGreaterThan(packageStepIdx);
      expect(publishStepIdx).toBeGreaterThan(attestStepIdx);

      expect(deployExtBlock).toContain(
        'uses: actions/attest-build-provenance@4d101475d8b20a2381f78447822ac1eab6504dd8 # v4.2.2'
      );
      expect(deployExtBlock).toContain('subject-path: dist/yearly-extension-v*.zip');
    });

    it('gates deploy-gas and package-gas-bundle to schedule or workflow_dispatch while keeping verify-gas-bundle in deploy-pr-verification-gate', () => {
      const verifyGasIdx = deployYml.indexOf('  verify-gas-bundle:');
      const prGateIdx = deployYml.indexOf('  deploy-pr-verification-gate:');
      const ciGateIdx = deployYml.indexOf('  ci-gate:');
      const deployGasIdx = deployYml.indexOf('  deploy-gas:');
      const pkgGasIdx = deployYml.indexOf('  package-gas-bundle:');

      expect(verifyGasIdx).toBeGreaterThan(-1);
      expect(prGateIdx).toBeGreaterThan(verifyGasIdx);
      expect(ciGateIdx).toBeGreaterThan(prGateIdx);
      expect(deployGasIdx).toBeGreaterThan(ciGateIdx);
      expect(pkgGasIdx).toBeGreaterThan(deployGasIdx);

      const verifyGasBlock = deployYml.slice(verifyGasIdx, prGateIdx);
      expect(verifyGasBlock).toContain(
        "fetch-depth: ${{ github.event_name == 'schedule' && 0 || 1 }}"
      );
      expect(verifyGasBlock).toContain("if: github.event_name == 'schedule'");
      expect(verifyGasBlock).not.toContain(
        "if: github.event_name == 'push' || github.event_name == 'schedule'"
      );

      const prGateBlock = deployYml.slice(prGateIdx, ciGateIdx);
      expect(prGateBlock).toContain('- verify-gas-bundle');
      expect(prGateBlock).toContain('RESULT_GAS: ${{ needs.verify-gas-bundle.result }}');

      const deployGasBlock = deployYml.slice(deployGasIdx, pkgGasIdx);
      expect(deployGasBlock).toContain(
        "(github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') &&"
      );
      expect(deployGasBlock).not.toContain("github.event_name != 'pull_request'");
      expect(deployGasBlock).toContain("needs.ci-gate.result == 'success' &&");
      expect(deployGasBlock).toContain("needs.lint-gate.result == 'success' &&");
      expect(deployGasBlock).toContain("needs.deploy-pr-verification-gate.result == 'success' &&");
      expect(deployGasBlock).toContain("needs.package-gas-bundle.result == 'success' &&");
      expect(deployGasBlock).toContain(
        "(github.event_name == 'workflow_dispatch' || needs.verify-gas-bundle.outputs.gas_changed == 'true')"
      );

      const pkgGasBlock = deployYml.slice(pkgGasIdx);
      expect(pkgGasBlock).toContain(
        "(github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') &&"
      );
      expect(pkgGasBlock).not.toContain("github.event_name != 'pull_request'");
      expect(pkgGasBlock).toContain("needs.ci-gate.result == 'success' &&");
      expect(pkgGasBlock).toContain("needs.lint-gate.result == 'success' &&");
      expect(pkgGasBlock).toContain("needs.deploy-pr-verification-gate.result == 'success' &&");
      expect(pkgGasBlock).toContain(
        "(github.event_name == 'workflow_dispatch' || needs.verify-gas-bundle.outputs.gas_changed == 'true')"
      );
    });

    it('does not add trigger-level paths/paths-ignore filters or suppress errors with continue-on-error / || true', () => {
      const triggerSection = deployYml.slice(0, deployYml.indexOf('\njobs:'));
      expect(triggerSection).not.toMatch(/^\s+paths(-ignore)?:/m);
      expect(deployYml).not.toContain('continue-on-error: true');
      expect(deployYml).not.toContain('|| true');
    });
  });

  describe('Detect Chrome extension path changes step behavior', () => {
    const detectScript = extractStepRunScript(deployYml, 'Detect Chrome extension path changes');
    let tmpRepo: string;

    beforeEach(() => {
      tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-ext-diff-'));
      execFileSync('git', ['init'], { cwd: tmpRepo });
      execFileSync('git', ['config', 'user.email', 'ci@yearly.click'], { cwd: tmpRepo });
      execFileSync('git', ['config', 'user.name', 'Yearly CI'], { cwd: tmpRepo });

      fs.mkdirSync(path.join(tmpRepo, 'docs'), { recursive: true });
      fs.mkdirSync(path.join(tmpRepo, 'gas'), { recursive: true });
      fs.mkdirSync(path.join(tmpRepo, 'extension'), { recursive: true });
      fs.mkdirSync(path.join(tmpRepo, 'shared'), { recursive: true });
      fs.writeFileSync(path.join(tmpRepo, 'docs', 'index.html'), '<h1>initial</h1>\n');
      fs.writeFileSync(path.join(tmpRepo, 'gas', 'Code.js'), 'function init() {}\n');
      fs.writeFileSync(path.join(tmpRepo, 'extension', 'manifest.json'), '{"version":"1.0.32"}\n');
      fs.writeFileSync(path.join(tmpRepo, 'shared', 'CoreEngine.js'), 'module.exports = {};\n');

      execFileSync('git', ['add', '.'], { cwd: tmpRepo });
      execFileSync('git', ['commit', '-m', 'initial commit'], { cwd: tmpRepo });
    });

    afterEach(() => {
      fs.rmSync(tmpRepo, { recursive: true, force: true });
    });

    function runDetect(beforeSha: string, afterSha: string): { status: number; changed: string } {
      const ghOutput = path.join(tmpRepo, 'github-output.txt');
      fs.writeFileSync(ghOutput, '');
      const resolvedDetectScript = detectScript.replace(
        'scripts/detect-deploy-changes.sh',
        `'${DETECT_SCRIPT_PATH}'`
      );
      const res = spawnSync('bash', ['-c', resolvedDetectScript], {
        cwd: tmpRepo,
        env: {
          ...process.env,
          BEFORE_SHA: beforeSha,
          AFTER_SHA: afterSha,
          GITHUB_OUTPUT: ghOutput,
        },
        encoding: 'utf8',
      });
      const output = fs.readFileSync(ghOutput, 'utf8');
      const match = output.match(/^changed=(true|false)$/m);
      return { status: res.status ?? 1, changed: match ? match[1] : '' };
    }

    it('sets changed=false when only docs/ or gas/ files change', () => {
      const baseSha = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: tmpRepo,
        encoding: 'utf8',
      }).trim();

      fs.writeFileSync(path.join(tmpRepo, 'docs', 'index.html'), '<h1>updated docs</h1>\n');
      execFileSync('git', ['add', 'docs/index.html'], { cwd: tmpRepo });
      execFileSync('git', ['commit', '-m', 'update docs'], { cwd: tmpRepo });
      const docsSha = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: tmpRepo,
        encoding: 'utf8',
      }).trim();

      expect(runDetect(baseSha, docsSha)).toEqual({ status: 0, changed: 'false' });

      fs.writeFileSync(path.join(tmpRepo, 'gas', 'Code.js'), 'function updated() {}\n');
      execFileSync('git', ['add', 'gas/Code.js'], { cwd: tmpRepo });
      execFileSync('git', ['commit', '-m', 'update gas'], { cwd: tmpRepo });
      const gasSha = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: tmpRepo,
        encoding: 'utf8',
      }).trim();

      expect(runDetect(docsSha, gasSha)).toEqual({ status: 0, changed: 'false' });
    });

    it('sets changed=true when extension/ or shared/CoreEngine.js changes', () => {
      const baseSha = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: tmpRepo,
        encoding: 'utf8',
      }).trim();

      fs.writeFileSync(path.join(tmpRepo, 'extension', 'manifest.json'), '{"version":"1.0.33"}\n');
      execFileSync('git', ['add', 'extension/manifest.json'], { cwd: tmpRepo });
      execFileSync('git', ['commit', '-m', 'bump extension'], { cwd: tmpRepo });
      const extSha = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: tmpRepo,
        encoding: 'utf8',
      }).trim();

      expect(runDetect(baseSha, extSha)).toEqual({ status: 0, changed: 'true' });

      fs.writeFileSync(
        path.join(tmpRepo, 'shared', 'CoreEngine.js'),
        'module.exports = { v: 2 };\n'
      );
      execFileSync('git', ['add', 'shared/CoreEngine.js'], { cwd: tmpRepo });
      execFileSync('git', ['commit', '-m', 'update shared core engine'], { cwd: tmpRepo });
      const coreSha = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: tmpRepo,
        encoding: 'utf8',
      }).trim();

      expect(runDetect(extSha, coreSha)).toEqual({ status: 0, changed: 'true' });
    });
  });

  describe('Publish to Chrome Web Store step behavior', () => {
    const publishScript = extractStepRunScript(deployYml, 'Publish to Chrome Web Store (optional)');
    let tmpDir: string;
    let binDir: string;
    let curlLogPath: string;
    let summaryPath: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-cws-step-'));
      binDir = path.join(tmpDir, 'bin');
      fs.mkdirSync(binDir, { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'dist'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'extension'), { recursive: true });

      fs.writeFileSync(
        path.join(tmpDir, 'extension', 'manifest.json'),
        JSON.stringify({ version: '1.0.32' })
      );
      fs.writeFileSync(path.join(tmpDir, 'dist', 'yearly-extension-v1.0.32.zip'), 'mock-zip');
      fs.writeFileSync(
        path.join(tmpDir, 'dist', 'yearly-extension-v1.0.32.zip.sha256'),
        'mock-sha256'
      );

      curlLogPath = path.join(tmpDir, 'curl-calls.log');
      summaryPath = path.join(tmpDir, 'step-summary.md');
      fs.writeFileSync(curlLogPath, '');
      fs.writeFileSync(summaryPath, '');

      const mockCurl = `#!/usr/bin/env bash
set -euo pipefail
echo "$*" >> "${curlLogPath}"
if [[ "$*" == *"oauth2.googleapis.com/token"* ]]; then
  if [[ "\${MOCK_OAUTH_FAIL:-}" == "http" ]]; then
    echo "curl: (22) The requested URL returned error: 401" >&2
    exit 22
  fi
  if [[ "\${MOCK_OAUTH_FAIL:-}" == "empty" ]]; then
    echo '{"error":"invalid_grant"}'
    exit 0
  fi
  echo '{"access_token":"secret-mock-access-token-xyz"}'
  exit 0
fi
if [[ "$*" == *"?projection=DRAFT"* ]]; then
  if [[ -n "\${MOCK_DRAFT_RESP:-}" ]]; then
    echo "\${MOCK_DRAFT_RESP}"
  else
    echo '{"crxVersion":"1.0.9","uploadState":"NOT_FOUND"}'
  fi
  exit 0
fi
if [[ "$*" == *"/upload/chromewebstore/v1.1/items/"* ]]; then
  if [[ -n "\${MOCK_UPLOAD_RESP:-}" ]]; then
    echo "\${MOCK_UPLOAD_RESP}"
  else
    echo '{"uploadState":"SUCCESS"}'
  fi
  exit 0
fi
if [[ "$*" == *"/publish"* ]]; then
  echo '{"status":["OK"]}'
  exit 0
fi
echo "Unexpected curl invocation: $*" >&2
exit 1
`;
      const curlPath = path.join(binDir, 'curl');
      fs.writeFileSync(curlPath, mockCurl, { mode: 0o755 });
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    function runPublish(extraEnv: Record<string, string> = {}) {
      const res = spawnSync('bash', ['-c', publishScript], {
        cwd: tmpDir,
        env: {
          ...process.env,
          PATH: `${binDir}:${process.env.PATH ?? ''}`,
          EVENT_NAME: 'workflow_dispatch',
          CWS_PUBLISH_TARGET: 'default',
          ARTIFACT_NAME: 'yearly-extension-release-deadbeef',
          CWS_CLIENT_ID: 'secret-client-id-123',
          CWS_CLIENT_SECRET: 'secret-client-secret-456',
          CWS_REFRESH_TOKEN: 'secret-refresh-token-789',
          CWS_EXTENSION_ID: 'lhifmijfheppabhbjphipdeafeklnpnn',
          GITHUB_STEP_SUMMARY: summaryPath,
          ...extraEnv,
        },
        encoding: 'utf8',
      });
      return {
        status: res.status ?? 1,
        stdout: res.stdout,
        stderr: res.stderr,
        summary: fs.readFileSync(summaryPath, 'utf8'),
        curlLog: fs.readFileSync(curlLogPath, 'utf8'),
      };
    }

    it('logs a warning, writes recovery details to GITHUB_STEP_SUMMARY, and exits 0 on ITEM_NOT_UPDATABLE without leaking secrets', () => {
      const result = runPublish({
        MOCK_UPLOAD_RESP: JSON.stringify({
          id: 'lhifmijfheppabhbjphipdeafeklnpnn',
          uploadState: 'FAILURE',
          itemError: [{ error_code: 'ITEM_NOT_UPDATABLE', error_detail: 'Item is in review' }],
        }),
      });

      expect(result.status).toBe(0);
      expect(result.stdout).toContain('::warning::Skipping Chrome Web Store publish:');
      expect(result.stdout).toContain('v1.0.32');
      expect(result.summary).toContain('ITEM_NOT_UPDATABLE');
      expect(result.summary).toContain('v1.0.32');
      expect(result.summary).toContain('yearly-extension-release-deadbeef');
      expect(result.summary).toContain('cws_publish_target');
      expect(result.curlLog).toContain('?projection=DRAFT');
      expect(result.curlLog).not.toContain('/publish');

      const combinedOutput = `${result.stdout}\n${result.stderr}\n${result.summary}`;
      expect(combinedOutput).not.toContain('secret-mock-access-token-xyz');
      expect(combinedOutput).not.toContain('secret-client-id-123');
      expect(combinedOutput).not.toContain('secret-client-secret-456');
      expect(combinedOutput).not.toContain('secret-refresh-token-789');
      expect(combinedOutput).not.toContain('lhifmijfheppabhbjphipdeafeklnpnn');
    });

    it('fails on missing CWS_* secrets for workflow_dispatch/schedule and warns without failing on push', () => {
      const dispatchMissing = runPublish({
        EVENT_NAME: 'workflow_dispatch',
        CWS_REFRESH_TOKEN: '',
      });
      expect(dispatchMissing.status).not.toBe(0);
      expect(dispatchMissing.stdout).toContain('::error::Chrome Web Store publish failed:');
      expect(dispatchMissing.stdout).toContain('CWS_REFRESH_TOKEN');
      expect(dispatchMissing.summary).toContain('Missing Secrets');
      expect(dispatchMissing.curlLog).toBe('');

      fs.writeFileSync(summaryPath, '');
      const scheduleMissing = runPublish({
        EVENT_NAME: 'schedule',
        CWS_CLIENT_ID: '',
        CWS_EXTENSION_ID: '',
      });
      expect(scheduleMissing.status).not.toBe(0);
      expect(scheduleMissing.stdout).toContain('::error::Chrome Web Store publish failed:');
      expect(scheduleMissing.stdout).toContain('CWS_CLIENT_ID, CWS_EXTENSION_ID');
      expect(scheduleMissing.curlLog).toBe('');

      fs.writeFileSync(summaryPath, '');
      const pushMissing = runPublish({
        EVENT_NAME: 'push',
        CWS_CLIENT_SECRET: '',
      });
      expect(pushMissing.status).toBe(0);
      expect(pushMissing.stdout).toContain('::warning::Skipping Chrome Web Store publish on push:');
      expect(pushMissing.stdout).toContain('CWS_CLIENT_SECRET');
      expect(pushMissing.summary).toContain('Missing Secrets');
      expect(pushMissing.curlLog).toBe('');
    });

    it('skips redundant uploads on push and schedule when store version already matches manifest, but still publishes on workflow_dispatch', () => {
      const matchingDraft = JSON.stringify({
        id: 'lhifmijfheppabhbjphipdeafeklnpnn',
        crxVersion: '1.0.32',
        uploadState: 'SUCCESS',
      });

      const pushSame = runPublish({
        EVENT_NAME: 'push',
        MOCK_DRAFT_RESP: matchingDraft,
      });
      expect(pushSame.status).toBe(0);
      expect(pushSame.stdout).toContain('::notice::Skipping Chrome Web Store publish: v1.0.32');
      expect(pushSame.curlLog).toContain('?projection=DRAFT');
      expect(pushSame.curlLog).not.toContain('/upload/chromewebstore/');
      expect(pushSame.curlLog).not.toContain('/publish');

      fs.writeFileSync(curlLogPath, '');
      const scheduleSame = runPublish({
        EVENT_NAME: 'schedule',
        MOCK_DRAFT_RESP: matchingDraft,
      });
      expect(scheduleSame.status).toBe(0);
      expect(scheduleSame.stdout).toContain('::notice::Skipping Chrome Web Store publish: v1.0.32');
      expect(scheduleSame.curlLog).not.toContain('/upload/chromewebstore/');

      fs.writeFileSync(curlLogPath, '');
      const dispatchSame = runPublish({
        EVENT_NAME: 'workflow_dispatch',
        MOCK_DRAFT_RESP: matchingDraft,
      });
      expect(dispatchSame.status).toBe(0);
      expect(dispatchSame.curlLog).toContain('/upload/chromewebstore/');
      expect(dispatchSame.curlLog).toContain('/publish?publishTarget=default');
    });

    it('defers cleanly on IN_PROGRESS draft state without leaking CWS_EXTENSION_ID', () => {
      const inProgress = runPublish({
        EVENT_NAME: 'push',
        MOCK_DRAFT_RESP: JSON.stringify({
          id: 'lhifmijfheppabhbjphipdeafeklnpnn',
          crxVersion: '1.0.31',
          uploadState: 'IN_PROGRESS',
        }),
      });

      expect(inProgress.status).toBe(0);
      expect(inProgress.stdout).toContain('uploadState=IN_PROGRESS');
      expect(inProgress.summary).toContain('Upload In Progress');
      expect(inProgress.curlLog).not.toContain('/upload/chromewebstore/');
      expect(inProgress.curlLog).not.toContain('/publish');

      const combinedOutput = `${inProgress.stdout}\n${inProgress.stderr}\n${inProgress.summary}`;
      expect(combinedOutput).not.toContain('lhifmijfheppabhbjphipdeafeklnpnn');
      expect(combinedOutput).not.toContain('secret-mock-access-token-xyz');
    });

    it('exits non-zero on OAuth failures and non-lock upload rejections', () => {
      const oauthEmpty = runPublish({ MOCK_OAUTH_FAIL: 'empty' });
      expect(oauthEmpty.status).not.toBe(0);
      expect(oauthEmpty.stdout).toContain('::error::Failed to obtain Chrome Web Store OAuth');

      const oauthHttp = runPublish({ MOCK_OAUTH_FAIL: 'http' });
      expect(oauthHttp.status).not.toBe(0);

      const uploadReject = runPublish({
        MOCK_UPLOAD_RESP: JSON.stringify({
          uploadState: 'FAILURE',
          itemError: [{ error_code: 'INVALID_MANIFEST' }],
        }),
      });
      expect(uploadReject.status).not.toBe(0);
      expect(uploadReject.stdout).toContain('::error::Chrome Web Store upload failed:');
    });

    it('applies cws_publish_target for draft_only, trustedTesters, default, and rejects invalid values', () => {
      const draftOnly = runPublish({ CWS_PUBLISH_TARGET: 'draft_only' });
      expect(draftOnly.status).toBe(0);
      expect(draftOnly.stdout).toContain('cws_publish_target=draft_only');
      expect(draftOnly.summary).toContain('draft_only');
      expect(draftOnly.curlLog).not.toContain('/publish');

      fs.writeFileSync(curlLogPath, '');
      const trustedTesters = runPublish({ CWS_PUBLISH_TARGET: 'trustedTesters' });
      expect(trustedTesters.status).toBe(0);
      expect(trustedTesters.curlLog).toContain('/publish?publishTarget=trustedTesters');

      fs.writeFileSync(curlLogPath, '');
      const defaultTarget = runPublish({ CWS_PUBLISH_TARGET: 'default' });
      expect(defaultTarget.status).toBe(0);
      expect(defaultTarget.curlLog).toContain('/publish?publishTarget=default');

      const invalidTarget = runPublish({ CWS_PUBLISH_TARGET: 'beta_invalid' });
      expect(invalidTarget.status).not.toBe(0);
      expect(invalidTarget.stdout).toContain('::error::Unsupported cws_publish_target');
    });
  });

  describe('Check Chrome Web Store version drift step behavior', () => {
    const driftScript = extractStepRunScript(deployYml, 'Check Chrome Web Store version drift');
    let tmpDir: string;
    let binDir: string;
    let curlLogPath: string;
    let summaryPath: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-cws-drift-'));
      binDir = path.join(tmpDir, 'bin');
      fs.mkdirSync(binDir, { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'extension'), { recursive: true });
      fs.writeFileSync(
        path.join(tmpDir, 'extension', 'manifest.json'),
        JSON.stringify({ version: '1.0.48' })
      );

      curlLogPath = path.join(tmpDir, 'curl-calls.log');
      summaryPath = path.join(tmpDir, 'step-summary.md');
      fs.writeFileSync(curlLogPath, '');
      fs.writeFileSync(summaryPath, '');

      const mockCurl = `#!/usr/bin/env bash
set -euo pipefail
echo "$*" >> "${curlLogPath}"
if [[ "$*" == *"oauth2.googleapis.com/token"* ]]; then
  echo '{"access_token":"secret-mock-access-token-xyz"}'
  exit 0
fi
if [[ "$*" == *"?projection=PUBLISHED"* ]]; then
  if [[ -n "\${MOCK_PUBLISHED_RESP:-}" ]]; then
    echo "\${MOCK_PUBLISHED_RESP}"
  else
    echo '{"id":"lhifmijfheppabhbjphipdeafeklnpnn","crxVersion":"1.0.48"}'
  fi
  exit 0
fi
if [[ "$*" == *"?projection=DRAFT"* ]]; then
  if [[ -n "\${MOCK_DRAFT_RESP:-}" ]]; then
    echo "\${MOCK_DRAFT_RESP}"
  else
    echo '{"id":"lhifmijfheppabhbjphipdeafeklnpnn","crxVersion":"1.0.48","uploadState":"SUCCESS"}'
  fi
  exit 0
fi
echo "Unexpected curl invocation: $*" >&2
exit 1
`;
      fs.writeFileSync(path.join(binDir, 'curl'), mockCurl, { mode: 0o755 });
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    function runDrift(extraEnv: Record<string, string> = {}) {
      const res = spawnSync('bash', ['-c', driftScript], {
        cwd: tmpDir,
        env: {
          ...process.env,
          PATH: `${binDir}:${process.env.PATH ?? ''}`,
          PUBLISH_OUTCOME: 'skipped_same_version',
          ARTIFACT_NAME: 'yearly-extension-release-deadbeef',
          CWS_CLIENT_ID: 'secret-client-id-123',
          CWS_CLIENT_SECRET: 'secret-client-secret-456',
          CWS_REFRESH_TOKEN: 'secret-refresh-token-789',
          CWS_EXTENSION_ID: 'lhifmijfheppabhbjphipdeafeklnpnn',
          GITHUB_STEP_SUMMARY: summaryPath,
          ...extraEnv,
        },
        encoding: 'utf8',
      });
      return {
        status: res.status ?? 1,
        stdout: res.stdout,
        stderr: res.stderr,
        summary: fs.readFileSync(summaryPath, 'utf8'),
        curlLog: fs.readFileSync(curlLogPath, 'utf8'),
      };
    }

    it('passes when live published crxVersion matches extension/manifest.json', () => {
      const res = runDrift();
      expect(res.status).toBe(0);
      expect(res.stdout).toContain('::notice::Chrome Web Store version drift check passed');
      expect(res.summary).toContain('In Sync');
      expect(res.curlLog).toContain('?projection=PUBLISHED');
      expect(res.curlLog).toContain('?projection=DRAFT');

      const combined = `${res.stdout}\n${res.stderr}\n${res.summary}`;
      expect(combined).not.toContain('lhifmijfheppabhbjphipdeafeklnpnn');
      expect(combined).not.toContain('secret-mock-access-token-xyz');
      expect(combined).not.toContain('secret-client-id-123');
      expect(combined).not.toContain('secret-client-secret-456');
      expect(combined).not.toContain('secret-refresh-token-789');
    });

    it('emits an actionable warning when live published version lags during an active publish or review', () => {
      const publishedRes = runDrift({
        PUBLISH_OUTCOME: 'published',
        MOCK_PUBLISHED_RESP: JSON.stringify({ crxVersion: '1.0.9' }),
        MOCK_DRAFT_RESP: JSON.stringify({ crxVersion: '1.0.48', uploadState: 'SUCCESS' }),
      });
      expect(publishedRes.status).toBe(0);
      expect(publishedRes.stdout).toContain('::warning::Chrome Web Store live published version');
      expect(publishedRes.summary).toContain('Review Pending');

      fs.writeFileSync(summaryPath, '');
      const deferredRes = runDrift({
        PUBLISH_OUTCOME: 'deferred',
        MOCK_PUBLISHED_RESP: JSON.stringify({ crxVersion: '1.0.9' }),
        MOCK_DRAFT_RESP: JSON.stringify({ crxVersion: '1.0.47', uploadState: 'IN_PROGRESS' }),
      });
      expect(deferredRes.status).toBe(0);
      expect(deferredRes.stdout).toContain('::warning::Chrome Web Store live published version');
      expect(deferredRes.summary).toContain('Review Pending');
    });

    it('fails with an actionable error when live published version lags main without an active publish or review', () => {
      const driftRes = runDrift({
        PUBLISH_OUTCOME: 'skipped_same_version',
        MOCK_PUBLISHED_RESP: JSON.stringify({
          id: 'lhifmijfheppabhbjphipdeafeklnpnn',
          crxVersion: '1.0.9',
        }),
        MOCK_DRAFT_RESP: JSON.stringify({
          id: 'lhifmijfheppabhbjphipdeafeklnpnn',
          crxVersion: '1.0.48',
          uploadState: 'NOT_FOUND',
        }),
      });
      expect(driftRes.status).not.toBe(0);
      expect(driftRes.stdout).toContain('::error::Chrome Web Store version drift detected:');
      expect(driftRes.stdout).toContain('1.0.9');
      expect(driftRes.stdout).toContain('v1.0.48');
      expect(driftRes.summary).toContain('Action Required');

      const combined = `${driftRes.stdout}\n${driftRes.stderr}\n${driftRes.summary}`;
      expect(combined).not.toContain('lhifmijfheppabhbjphipdeafeklnpnn');
      expect(combined).not.toContain('secret-mock-access-token-xyz');
      expect(combined).not.toContain('secret-client-id-123');
      expect(combined).not.toContain('secret-client-secret-456');
      expect(combined).not.toContain('secret-refresh-token-789');
    });
  });
});
