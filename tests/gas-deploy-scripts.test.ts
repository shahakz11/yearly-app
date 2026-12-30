import fs from 'fs';
import os from 'os';
import path from 'path';

const deployGas = require('../scripts/deploy-gas');
const archiveStale = require('../scripts/archive-stale-gas-deployments');

describe('GAS single-version deploy, stale deployment archival, and CI path filtering', () => {
  describe('scripts/deploy-gas.js', () => {
    it('parses clasp --json version and plain-text Created version outputs', () => {
      expect(deployGas.parseClaspVersionOutput('{\n  "versionNumber": 138\n}\n')).toBe(138);
      expect(deployGas.parseClaspVersionOutput('Created version 142.')).toBe(142);
      expect(() => deployGas.parseClaspVersionOutput('')).toThrow(/empty output/i);
      expect(() => deployGas.parseClaspVersionOutput('unexpected output')).toThrow(
        /Unable to parse/i
      );
    });

    it('mints 1 immutable version and updates only the configured Add-on deployment to that exact version', () => {
      const calls: Array<{ cmd: string; args: string[] }> = [];
      const logs: string[] = [];
      const warnings: string[] = [];
      const tmpOutput = path.join(os.tmpdir(), `gh-output-${Date.now()}.txt`);

      try {
        const result = deployGas.runGasDeploy({
          description: 'CI test release',
          githubOutputPath: tmpOutput,
          log: (m: string) => logs.push(m),
          warn: (m: string) => warnings.push(m),
          exec: (cmd: string, args: string[]) => {
            calls.push({ cmd, args });
            if (args.includes('version')) {
              return JSON.stringify({ versionNumber: 138 });
            }
            return 'Deployed successfully';
          },
        });

        expect(result.versionNumber).toBe(138);
        expect(result.quotaWarning).toBeNull();
        expect(warnings).toHaveLength(0);

        // Exactly 1 version call + 1 deploy call (AddOn only) = 2 clasp invocations
        expect(calls).toHaveLength(2);
        expect(calls[0].args).toEqual(['@google/clasp', '--json', 'version', 'CI test release']);
        expect(calls[1].args).toEqual([
          '@google/clasp',
          'deploy',
          '-i',
          'AKfycbz6HLaUuVMPfzcdryqjXcYRmtgCCifgWsFuq9HT8JRu5ghBB3q9UwLN2EFBHqKC9cRc',
          '-V',
          '138',
          '-d',
          'Auto-deploy AddOn (v138)',
        ]);

        expect(fs.readFileSync(tmpOutput, 'utf8')).toContain('version_number=138');
      } finally {
        if (fs.existsSync(tmpOutput)) fs.unlinkSync(tmpOutput);
      }
    });

    it('emits a GitHub Actions warning when the new version exceeds 170 of 200', () => {
      const warnings: string[] = [];

      const atThreshold = deployGas.checkVersionQuota(170);
      expect(atThreshold.shouldWarn).toBe(false);

      const aboveThreshold = deployGas.runGasDeploy({
        githubOutputPath: '',
        log: () => {},
        warn: (m: string) => warnings.push(m),
        exec: (_cmd: string, args: string[]) => {
          if (args.includes('version')) {
            return JSON.stringify({ versionNumber: 171 });
          }
          return 'ok';
        },
      });

      expect(aboveThreshold.versionNumber).toBe(171);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain('::warning::');
      expect(warnings[0]).toContain('171');
      expect(warnings[0]).toContain('170');
      expect(warnings[0]).toContain('200');
    });
  });

  describe('scripts/archive-stale-gas-deployments.js', () => {
    const sampleLiveDeployments = [
      {
        deploymentId: 'AKfycbz7YOofTlYT7kr1P5IRwF9C64kCX_D1VhJPFrabD1Y',
        versionNumber: null,
        description: null,
      },
      {
        deploymentId: 'AKfycbysnOIH2O1XRp79qeAhZAwuu9Mw8mH0L2bEldTA_X_9fBppWMaP2LkZx5xhzeJe485T',
        versionNumber: 33,
        description: 'Auto-update Web App',
      },
      {
        deploymentId: 'AKfycbyZOUAQnz7IawRwS7ypBeG1WvvyckPdxhgd7iKfVD8nt4lcZ6uq8N3CtywHrVtmsRGU',
        versionNumber: 35,
        description: 'New Web App Deployment',
      },
      {
        deploymentId: 'AKfycbz6HLaUuVMPfzcdryqjXcYRmtgCCifgWsFuq9HT8JRu5ghBB3q9UwLN2EFBHqKC9cRc',
        versionNumber: 138,
        description: 'Auto-deploy AddOn (v138)',
      },
      {
        deploymentId: 'AKfycbx0mXRiHdlmwtfx8K82d4IB9u-WW6EYPb_FL4ryYcXBI-Trc4hPr41frFdj9TN4y2s5',
        versionNumber: 36,
        description: 'Auto-Gifter Web App',
      },
      {
        deploymentId: 'AKfycbxj8A8nR6GWPae55H78tCM9g5d_pwzA7zMsdlcGAl6C8zdyjBBLVsV3Cwvy0vhwmtcI',
        versionNumber: 138,
        description: 'Auto-deploy Web App (v138)',
      },
    ];

    it('archives stale non-production deployments (including retired Web App deployments) and strictly protects Add-on and HEAD', () => {
      const undeployCalls: string[] = [];

      const res = archiveStale.archiveStaleDeployments({
        log: () => {},
        exec: (_cmd: string, args: string[]) => {
          if (args.includes('deployments')) {
            return JSON.stringify(sampleLiveDeployments);
          }
          if (args.includes('undeploy')) {
            undeployCalls.push(args[args.length - 1]);
            return 'Undeployed';
          }
          throw new Error(`Unexpected clasp call: ${args.join(' ')}`);
        },
      });

      expect(res.archived.map((d: any) => d.versionNumber)).toEqual([33, 35, 36, 138]);
      expect(undeployCalls).toEqual([
        'AKfycbysnOIH2O1XRp79qeAhZAwuu9Mw8mH0L2bEldTA_X_9fBppWMaP2LkZx5xhzeJe485T',
        'AKfycbyZOUAQnz7IawRwS7ypBeG1WvvyckPdxhgd7iKfVD8nt4lcZ6uq8N3CtywHrVtmsRGU',
        'AKfycbx0mXRiHdlmwtfx8K82d4IB9u-WW6EYPb_FL4ryYcXBI-Trc4hPr41frFdj9TN4y2s5',
        'AKfycbxj8A8nR6GWPae55H78tCM9g5d_pwzA7zMsdlcGAl6C8zdyjBBLVsV3Cwvy0vhwmtcI',
      ]);
      // Protected deployments are never undeployed
      expect(undeployCalls).not.toContain('AKfycbz7YOofTlYT7kr1P5IRwF9C64kCX_D1VhJPFrabD1Y');
      expect(undeployCalls).not.toContain(deployGas.ADDON_DEPLOYMENT_ID);
    });

    it('supports --dry-run without invoking clasp undeploy', () => {
      const calls: string[][] = [];
      const res = archiveStale.archiveStaleDeployments({
        dryRun: true,
        log: () => {},
        exec: (_cmd: string, args: string[]) => {
          calls.push(args);
          return JSON.stringify(sampleLiveDeployments);
        },
      });

      expect(res.dryRun).toBe(true);
      expect(res.archived).toHaveLength(4);
      expect(calls).toHaveLength(1); // Only `clasp --json deployments`
    });
  });

  describe('.github/workflows/deploy.yml GAS path filter & gating', () => {
    it('detects GAS-relevant paths in verify-gas-bundle and gates deploy-gas on gas_changed or workflow_dispatch', () => {
      const deployYml = fs.readFileSync(
        path.resolve(__dirname, '..', '.github', 'workflows', 'deploy.yml'),
        'utf8'
      );

      expect(deployYml).toContain('gas_changed: ${{ steps.gas-changes.outputs.changed }}');
      expect(deployYml).toContain(
        'git diff --name-only "${BEFORE_SHA}" "${AFTER_SHA}" -- gas/ shared/CoreEngine.js shared/piiRedactor.js .clasp.json .clasp.json.example scripts/sync-core-engine.js scripts/deploy-gas.js scripts/archive-stale-gas-deployments.js'
      );
      expect(deployYml).toContain(
        "(github.event_name == 'workflow_dispatch' || needs.verify-gas-bundle.outputs.gas_changed == 'true')"
      );
    });

    it('generates temporary .clasp.json from GAS_SCRIPT_ID and cleans up credentials in deploy-gas', () => {
      const deployYml = fs.readFileSync(
        path.resolve(__dirname, '..', '.github', 'workflows', 'deploy.yml'),
        'utf8'
      );

      expect(deployYml).toContain('CLASPRC_JSON: ${{ secrets.CLASPRC_JSON }}');
      expect(deployYml).toContain(
        'GAS_SCRIPT_ID: ${{ secrets.GAS_SCRIPT_ID || vars.GAS_SCRIPT_ID }}'
      );
      expect(deployYml).toContain('if [[ -z "${CLASPRC_JSON}" || -z "${GAS_SCRIPT_ID}" ]]; then');
      expect(deployYml).toContain('chmod 600 "${HOME}/.clasprc.json"');
      expect(deployYml).toContain('\'{scriptId: $scriptId, rootDir: "./gas"}\' > .clasp.json');
      expect(deployYml).toContain('chmod 600 .clasp.json');
      expect(deployYml).toContain('trap \'rm -f "${HOME}/.clasprc.json" .clasp.json\' EXIT');
      expect(deployYml).toContain('npm run gas:ship');
    });

    it('wires npm run gas:ship to forced manifest push (clasp push -f) and single-version Add-on deployment', () => {
      const packageJson = JSON.parse(
        fs.readFileSync(path.resolve(__dirname, '..', 'package.json'), 'utf8')
      );

      expect(packageJson.scripts['gas:push']).toBe(
        'npm run build:core && npx @google/clasp push -f'
      );
      expect(packageJson.scripts['gas:deploy:all']).toBe('node scripts/deploy-gas.js');
      expect(packageJson.scripts['gas:ship']).toBe('npm run gas:push && npm run gas:deploy:all');
    });

    it('skips Chrome Web Store upload with a warning when ITEM_NOT_UPDATABLE is returned', () => {
      const deployYml = fs.readFileSync(
        path.resolve(__dirname, '..', '.github', 'workflows', 'deploy.yml'),
        'utf8'
      );

      expect(deployYml).toContain(
        'ERROR_CODES="$(echo "${UPLOAD_RESP}" | jq -r \'[.itemError[]?.error_code] | join(",")\')"'
      );
      expect(deployYml).toContain('if [[ "${ERROR_CODES}" == "ITEM_NOT_UPDATABLE" ]]; then');
      expect(deployYml).toContain('::warning::Skipping Chrome Web Store publish:');
    });

    it('removes overlapping staging/production deploy jobs from deploy-gas.yml while preserving PR verification', () => {
      const deployGasYml = fs.readFileSync(
        path.resolve(__dirname, '..', '.github', 'workflows', 'deploy-gas.yml'),
        'utf8'
      );

      expect(deployGasYml).toContain('verify:');
      expect(deployGasYml).toContain("'shared/piiRedactor.js'");
      expect(deployGasYml).toContain('diff -u shared/CoreEngine.js gas/CoreEngine.js');
      expect(deployGasYml).toContain('diff -u shared/piiRedactor.js gas/PiiRedactor.js');
      expect(deployGasYml).toContain('npm run lint:hygiene');
      expect(deployGasYml).not.toMatch(/^\s*deploy-staging:/m);
      expect(deployGasYml).not.toMatch(/^\s*deploy-production:/m);
      expect(deployGasYml).not.toMatch(/^\s*package-and-attest:/m);
      expect(deployGasYml).not.toContain('gas-staging');
      expect(deployGasYml).not.toContain('gas-production');
      expect(deployGasYml).not.toMatch(/push:\s*\n\s*branches:\s*\n\s*-\s*main/);
      expect(deployGasYml).not.toMatch(/push:\s*\n\s*tags:/);
    });

    it('runs CWS and GAS store deployments on a 48-hour schedule (or workflow_dispatch) and skips unchanged versions', () => {
      const deployYml = fs.readFileSync(
        path.resolve(__dirname, '..', '.github', 'workflows', 'deploy.yml'),
        'utf8'
      );
      const deployGasYml = fs.readFileSync(
        path.resolve(__dirname, '..', '.github', 'workflows', 'deploy-gas.yml'),
        'utf8'
      );

      expect(deployYml).toContain("- cron: '0 6 */2 * *'");
      expect(deployYml).toContain(
        "if: github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'"
      );
      expect(deployYml).toContain('?projection=DRAFT');
      expect(deployYml).toContain(
        "(github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') &&"
      );
      expect(deployGasYml).not.toMatch(/push:\s*\n\s*branches:\s*\n\s*-\s*main/);
    });
  });
});
