import fs from 'fs';
import os from 'os';
import path from 'path';

const deployGas = require('../scripts/deploy-gas');
const archiveStale = require('../scripts/archive-stale-gas-deployments');
const manifestLock = require('../scripts/verify-gas-manifest-lock');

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

    it('forwards explicit --auth, --project, and --ignore flags in runGasDeploy and parses env fallbacks', () => {
      expect(
        deployGas.parseClaspConfigArgs(
          ['--auth', '/tmp/auth.json', '--project', '/tmp/proj.json', '--ignore', '/tmp/.ignore'],
          {}
        )
      ).toEqual({
        authPath: '/tmp/auth.json',
        projectPath: '/tmp/proj.json',
        ignorePath: '/tmp/.ignore',
      });

      expect(
        deployGas.parseClaspConfigArgs([], {
          CLASP_AUTH_FILE: '/env/auth.json',
          CLASP_PROJECT_FILE: '/env/proj.json',
          CLASP_IGNORE_FILE: '/env/.ignore',
        })
      ).toEqual({
        authPath: '/env/auth.json',
        projectPath: '/env/proj.json',
        ignorePath: '/env/.ignore',
      });

      const calls: string[][] = [];
      deployGas.runGasDeploy({
        description: 'Ephemeral CI release',
        githubOutputPath: '',
        authPath: '/tmp/clasp-auth.json',
        projectPath: '/tmp/clasp-project.json',
        ignorePath: '/workspace/.claspignore',
        log: () => {},
        warn: () => {},
        exec: (_cmd: string, args: string[]) => {
          calls.push(args);
          if (args.includes('version')) {
            return JSON.stringify({ versionNumber: 139 });
          }
          return 'Deployed';
        },
      });

      expect(calls).toHaveLength(2);
      expect(calls[0]).toEqual([
        '@google/clasp',
        '--auth',
        '/tmp/clasp-auth.json',
        '--project',
        '/tmp/clasp-project.json',
        '--ignore',
        '/workspace/.claspignore',
        '--json',
        'version',
        'Ephemeral CI release',
      ]);
      expect(calls[1]).toEqual([
        '@google/clasp',
        '--auth',
        '/tmp/clasp-auth.json',
        '--project',
        '/tmp/clasp-project.json',
        '--ignore',
        '/workspace/.claspignore',
        'deploy',
        '-i',
        deployGas.ADDON_DEPLOYMENT_ID,
        '-V',
        '139',
        '-d',
        'Auto-deploy AddOn (v139)',
      ]);
    });

    it('runs non-force clasp push with explicit config flags and fails loudly on Skipping push', () => {
      const calls: string[][] = [];
      const ok = deployGas.runGasPush({
        authPath: '/tmp/clasp-auth.json',
        projectPath: '/tmp/clasp-project.json',
        ignorePath: '/workspace/.claspignore',
        log: () => {},
        exec: (_cmd: string, args: string[]) => {
          calls.push(args);
          return 'Pushed 6 files.';
        },
      });

      expect(ok.dryRun).toBe(false);
      expect(calls).toHaveLength(1);
      expect(calls[0]).toEqual([
        '@google/clasp',
        '--auth',
        '/tmp/clasp-auth.json',
        '--project',
        '/tmp/clasp-project.json',
        '--ignore',
        '/workspace/.claspignore',
        'push',
      ]);
      expect(calls[0]).not.toContain('-f');
      expect(calls[0]).not.toContain('--force');

      expect(() =>
        deployGas.runGasPush({
          authPath: '/tmp/clasp-auth.json',
          projectPath: '/tmp/clasp-project.json',
          log: () => {},
          warn: () => {},
          exec: () =>
            '? Manifest file has been updated. Do you want to push and overwrite? No\nSkipping push.',
        })
      ).toThrow(/Skipping push|appsscript\.json/i);
    });

    it('computes sorted structural JSON diffs and highlights sensitive manifest fields', () => {
      const remoteManifest = {
        timeZone: 'Etc/UTC',
        webapp: { access: 'ANYONE', executeAs: 'USER_DEPLOYING' },
        oauthScopes: ['https://www.googleapis.com/auth/calendar.events'],
        urlFetchWhitelist: ['https://legacy.example.com/'],
        dependencies: {
          enabledAdvancedServices: [
            { version: 'v3', userSymbol: 'Calendar', serviceId: 'calendar' },
          ],
        },
        addOns: {
          common: {
            layoutProperties: { secondaryColor: '#000000', primaryColor: '#111111' },
            openLinkUrlPrefixes: ['https://yearly.click/'],
          },
        },
      };

      const localManifest = {
        timeZone: 'Etc/UTC',
        oauthScopes: [
          'https://www.googleapis.com/auth/calendar.events',
          'https://www.googleapis.com/auth/script.scriptapp',
        ],
        dependencies: {
          enabledAdvancedServices: [
            { serviceId: 'calendar', userSymbol: 'Calendar', version: 'v3' },
            { serviceId: 'peopleapi', userSymbol: 'People', version: 'v1' },
          ],
        },
        addOns: {
          common: {
            layoutProperties: { primaryColor: '#E11D48', secondaryColor: '#000000' },
            openLinkUrlPrefixes: ['https://yearly.click/', 'https://www.floristone.com/'],
          },
        },
      };

      const diffs = deployGas.diffManifestObjects(remoteManifest, localManifest);
      expect(diffs.map((d: any) => d.path)).toEqual([
        'addOns.common.layoutProperties.primaryColor',
        'addOns.common.openLinkUrlPrefixes',
        'dependencies.enabledAdvancedServices',
        'oauthScopes',
        'urlFetchWhitelist',
        'webapp',
      ]);

      const byPath = Object.fromEntries(diffs.map((d: any) => [d.path, d]));
      expect(byPath['addOns.common.layoutProperties.primaryColor'].sensitive).toBe(false);
      expect(byPath['addOns.common.openLinkUrlPrefixes'].sensitive).toBe(false);
      expect(byPath['dependencies.enabledAdvancedServices'].sensitive).toBe(true);
      expect(byPath.oauthScopes.sensitive).toBe(true);
      expect(byPath.urlFetchWhitelist).toMatchObject({ changeType: 'removed', sensitive: true });
      expect(byPath.webapp).toMatchObject({ changeType: 'removed', sensitive: true });

      const report = deployGas.formatManifestDiffReport(diffs, { mode: 'blocked' });
      expect(report.sensitivePaths).toEqual([
        'dependencies.enabledAdvancedServices',
        'oauthScopes',
        'urlFetchWhitelist',
        'webapp',
      ]);
      expect(report.text).toContain('[SENSITIVE] oauthScopes (changed)');
      expect(report.text).toContain('[SENSITIVE] webapp (removed)');
      expect(report.text).toContain('[SENSITIVE] urlFetchWhitelist (removed)');
      expect(report.text).toContain('[SENSITIVE] dependencies.enabledAdvancedServices (changed)');
      expect(report.text).toContain('allow_manifest_overwrite=true');
      expect(report.markdown).toContain('Sensitive manifest fields changed');
      expect(report.markdown).toContain('| `oauthScopes` | `changed` | **YES** |');
      expect(report.markdown).toContain('| `addOns.common.openLinkUrlPrefixes` | `changed` | no |');
    });

    it('inspects live remote appsscript.json in an ephemeral temp directory and reports diff on Skipping push', () => {
      const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-gas-push-test-'));
      const projectFile = path.join(tmpRoot, 'clasp-project.json');
      const localManifestFile = path.join(tmpRoot, 'local-appsscript.json');
      const summaryFile = path.join(tmpRoot, 'step-summary.md');

      try {
        fs.writeFileSync(
          projectFile,
          JSON.stringify({
            scriptId: '1npdnwVfvZjFN144mZbavVA5PkoMPh6hs8oK8lE8iqYfojG2rwjRB26NA',
            rootDir: tmpRoot,
          }),
          'utf8'
        );
        fs.writeFileSync(
          localManifestFile,
          JSON.stringify({
            timeZone: 'Etc/UTC',
            oauthScopes: [
              'https://www.googleapis.com/auth/calendar.events',
              'https://www.googleapis.com/auth/script.scriptapp',
            ],
          }),
          'utf8'
        );

        const logs: string[] = [];
        const calls: string[][] = [];
        let inspectedPullDir = '';

        expect(() =>
          deployGas.runGasPush({
            authPath: '/tmp/clasp-auth.json',
            projectPath: projectFile,
            ignorePath: '/workspace/.claspignore',
            localManifestPath: localManifestFile,
            tempDir: tmpRoot,
            githubStepSummaryPath: summaryFile,
            env: { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'push' },
            log: (msg: string) => logs.push(msg),
            exec: (_cmd: string, args: string[]) => {
              calls.push(args);
              if (args.includes('push')) {
                return '? Manifest file has been updated. Do you want to push and overwrite? No\nSkipping push.';
              }
              if (args.includes('pull')) {
                const projIdx = args.indexOf('--project');
                const pullProject = JSON.parse(fs.readFileSync(args[projIdx + 1], 'utf8'));
                expect(pullProject.scriptId).toBe(
                  '1npdnwVfvZjFN144mZbavVA5PkoMPh6hs8oK8lE8iqYfojG2rwjRB26NA'
                );
                expect(pullProject.rootDir).toContain('gas-remote-manifest-');
                inspectedPullDir = path.dirname(pullProject.rootDir);
                fs.writeFileSync(
                  path.join(pullProject.rootDir, 'appsscript.json'),
                  JSON.stringify({
                    timeZone: 'Etc/UTC',
                    oauthScopes: ['https://www.googleapis.com/auth/calendar.events'],
                  }),
                  'utf8'
                );
                return 'Cloned 1 file.';
              }
              throw new Error(`Unexpected clasp command: ${args.join(' ')}`);
            },
          })
        ).toThrow(
          /clasp push skipped.*oauthScopes.*workflow_dispatch.*allow_manifest_overwrite=true/i
        );

        // Non-force push first, then ephemeral clasp pull
        expect(calls).toHaveLength(2);
        expect(calls[0]).toContain('push');
        expect(calls[0]).not.toContain('--force');
        expect(calls[0]).not.toContain('-f');
        expect(calls[1]).toContain('pull');

        // Ephemeral pull directory was cleaned up
        expect(inspectedPullDir).toBeTruthy();
        expect(fs.existsSync(inspectedPullDir)).toBe(false);

        // Diff was logged to stdout and $GITHUB_STEP_SUMMARY
        expect(logs.join('\n')).toContain('[SENSITIVE] oauthScopes (changed)');
        const summary = fs.readFileSync(summaryFile, 'utf8');
        expect(summary).toContain('Google Apps Script Manifest Drift Detected');
        expect(summary).toContain('`oauthScopes`');
        expect(summary).toContain('allow_manifest_overwrite');
      } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
      }
    });

    it('rejects --force-manifest in automated non-dispatch contexts and never invokes clasp push --force', () => {
      expect(deployGas.isForceManifestAllowed({ GITHUB_EVENT_NAME: 'push' })).toBe(false);
      expect(deployGas.isForceManifestAllowed({ GITHUB_EVENT_NAME: 'schedule' })).toBe(false);
      expect(deployGas.isForceManifestAllowed({ GITHUB_EVENT_NAME: 'pull_request' })).toBe(false);
      expect(deployGas.isForceManifestAllowed({ GITHUB_ACTIONS: 'true' })).toBe(false);
      expect(deployGas.isForceManifestAllowed({ CI: 'true' })).toBe(false);
      expect(
        deployGas.isForceManifestAllowed({
          GITHUB_ACTIONS: 'true',
          GITHUB_EVENT_NAME: 'workflow_dispatch',
        })
      ).toBe(true);
      expect(deployGas.isForceManifestAllowed({})).toBe(true);

      for (const blockedEnv of [
        { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'push' },
        { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'schedule' },
        { CI: 'true' },
      ]) {
        const calls: string[][] = [];
        expect(() =>
          deployGas.runGasPush({
            forceManifest: true,
            env: blockedEnv,
            log: () => {},
            exec: (_cmd: string, args: string[]) => {
              calls.push(args);
              return 'should never run';
            },
          })
        ).toThrow(/Refusing --force-manifest/i);
        expect(calls).toHaveLength(0);
      }
    });

    it('allows --force-manifest on workflow_dispatch, logs diff before clasp push --force, and supports dry-run', () => {
      const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-gas-force-test-'));
      const projectFile = path.join(tmpRoot, 'clasp-project.json');
      const localManifestFile = path.join(tmpRoot, 'local-appsscript.json');
      const summaryFile = path.join(tmpRoot, 'step-summary.md');

      try {
        fs.writeFileSync(
          projectFile,
          JSON.stringify({ scriptId: 'script-123', rootDir: tmpRoot }),
          'utf8'
        );
        fs.writeFileSync(
          localManifestFile,
          JSON.stringify({
            timeZone: 'Etc/UTC',
            addOns: { common: { layoutProperties: { primaryColor: '#E11D48' } } },
          }),
          'utf8'
        );

        const dryRes = deployGas.runGasPush({
          dryRun: true,
          forceManifest: true,
          authPath: '/tmp/clasp-auth.json',
          projectPath: projectFile,
          env: { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch' },
          log: () => {},
        });
        expect(dryRes.dryRun).toBe(true);
        expect(dryRes.forceManifest).toBe(true);
        expect(dryRes.args).toContain('push');
        expect(dryRes.args).toContain('--force');

        const events: string[] = [];
        const logs: string[] = [];
        const result = deployGas.runGasPush({
          forceManifest: true,
          authPath: '/tmp/clasp-auth.json',
          projectPath: projectFile,
          ignorePath: '/workspace/.claspignore',
          localManifestPath: localManifestFile,
          tempDir: tmpRoot,
          githubStepSummaryPath: summaryFile,
          env: { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch' },
          log: (msg: string) => logs.push(msg),
          exec: (_cmd: string, args: string[]) => {
            if (args.includes('pull')) {
              events.push('pull');
              const projIdx = args.indexOf('--project');
              const pullProject = JSON.parse(fs.readFileSync(args[projIdx + 1], 'utf8'));
              fs.writeFileSync(
                path.join(pullProject.rootDir, 'appsscript.json'),
                JSON.stringify({
                  timeZone: 'Etc/UTC',
                  addOns: { common: { layoutProperties: { primaryColor: '#000000' } } },
                }),
                'utf8'
              );
              return 'Pulled.';
            }
            if (args.includes('push')) {
              events.push('push');
              expect(args).toContain('--force');
              // Summary must already contain the diff BEFORE force push runs
              expect(fs.readFileSync(summaryFile, 'utf8')).toContain(
                'addOns.common.layoutProperties.primaryColor'
              );
              return 'Pushed 6 files.';
            }
            throw new Error(`Unexpected clasp call: ${args.join(' ')}`);
          },
        });

        expect(result.dryRun).toBe(false);
        expect(result.forceManifest).toBe(true);
        expect(events).toEqual(['pull', 'push']);
        expect(logs.join('\n')).toContain('addOns.common.layoutProperties.primaryColor');
        expect(fs.readFileSync(summaryFile, 'utf8')).toContain(
          'Applying via workflow_dispatch --force'
        );
      } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
      }
    });

    it('allows --approved-manifest-lock on schedule/push only when canonical SHA-256 matches and logs sensitive-field diff before clasp push --force', () => {
      expect(
        deployGas.isForceManifestAllowed(
          { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'schedule' },
          { manifestLockVerified: true }
        )
      ).toBe(true);
      expect(
        deployGas.isForceManifestAllowed(
          { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'push' },
          { manifestLockVerified: true }
        )
      ).toBe(true);
      expect(
        deployGas.isForceManifestAllowed(
          { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'pull_request' },
          { manifestLockVerified: true }
        )
      ).toBe(false);
      expect(
        deployGas.isForceManifestAllowed({ GITHUB_ACTIONS: 'true' }, { manifestLockVerified: true })
      ).toBe(false);

      const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-gas-lock-ok-'));
      const projectFile = path.join(tmpRoot, 'clasp-project.json');
      const localManifestFile = path.join(tmpRoot, 'appsscript.json');
      const lockFile = path.join(tmpRoot, 'appsscript.approved.json');
      const summaryFile = path.join(tmpRoot, 'step-summary.md');

      try {
        const localManifest = {
          timeZone: 'Etc/UTC',
          oauthScopes: [
            'https://www.googleapis.com/auth/calendar.events',
            'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
          ],
          addOns: { common: { layoutProperties: { primaryColor: '#E11D48' } } },
        };
        fs.writeFileSync(
          projectFile,
          JSON.stringify({ scriptId: 'script-lock-ok', rootDir: tmpRoot }),
          'utf8'
        );
        fs.writeFileSync(localManifestFile, JSON.stringify(localManifest, null, 2), 'utf8');
        fs.writeFileSync(
          lockFile,
          JSON.stringify(
            {
              schemaVersion: 1,
              manifestPath: 'gas/appsscript.json',
              sha256: manifestLock.computeManifestSha256(localManifest),
              oauthScopes: localManifest.oauthScopes,
            },
            null,
            2
          ),
          'utf8'
        );

        const events: string[] = [];
        const logs: string[] = [];
        const result = deployGas.runGasPush({
          approvedManifestLock: true,
          authPath: '/tmp/clasp-auth.json',
          projectPath: projectFile,
          ignorePath: '/workspace/.claspignore',
          localManifestPath: localManifestFile,
          manifestLockPath: lockFile,
          tempDir: tmpRoot,
          githubStepSummaryPath: summaryFile,
          env: { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'schedule' },
          log: (msg: string) => logs.push(msg),
          exec: (_cmd: string, args: string[]) => {
            if (args.includes('pull')) {
              events.push('pull');
              const projIdx = args.indexOf('--project');
              const pullProject = JSON.parse(fs.readFileSync(args[projIdx + 1], 'utf8'));
              fs.writeFileSync(
                path.join(pullProject.rootDir, 'appsscript.json'),
                JSON.stringify({
                  timeZone: 'Etc/UTC',
                  oauthScopes: [
                    'https://www.googleapis.com/auth/calendar.events',
                    'https://www.googleapis.com/auth/script.external_request',
                  ],
                  webapp: { access: 'ANYONE' },
                }),
                'utf8'
              );
              return 'Pulled.';
            }
            if (args.includes('push')) {
              events.push('push');
              expect(args).toContain('--force');
              // Diff including sensitive fields must already be written before push runs
              const currentSummary = fs.readFileSync(summaryFile, 'utf8');
              expect(currentSummary).toContain('Applying via lock-verified --force');
              expect(currentSummary).toContain('| `oauthScopes` | `changed` | **YES** |');
              expect(currentSummary).toContain('| `webapp` | `removed` | **YES** |');
              return 'Pushed 6 files.';
            }
            throw new Error(`Unexpected clasp call: ${args.join(' ')}`);
          },
        });

        expect(result.dryRun).toBe(false);
        expect(result.forceManifest).toBe(true);
        expect(result.manifestLockVerified).toBe(true);
        expect(events).toEqual(['pull', 'push']);
        expect(logs.join('\n')).toContain('[SENSITIVE] oauthScopes (changed)');
        expect(logs.join('\n')).toContain('[SENSITIVE] webapp (removed)');
      } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
      }
    });

    it('fails fast before clasp push when manifest hash mismatches lock file or lock file is missing', () => {
      const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-gas-lock-fail-'));
      const projectFile = path.join(tmpRoot, 'clasp-project.json');
      const localManifestFile = path.join(tmpRoot, 'appsscript.json');
      const lockFile = path.join(tmpRoot, 'appsscript.approved.json');
      const missingLockFile = path.join(tmpRoot, 'does-not-exist.approved.json');
      const summaryFile = path.join(tmpRoot, 'step-summary.md');

      try {
        fs.writeFileSync(
          projectFile,
          JSON.stringify({ scriptId: 'script-lock-fail', rootDir: tmpRoot }),
          'utf8'
        );
        fs.writeFileSync(
          localManifestFile,
          JSON.stringify({
            timeZone: 'Etc/UTC',
            oauthScopes: ['https://www.googleapis.com/auth/calendar.events'],
          }),
          'utf8'
        );
        fs.writeFileSync(
          lockFile,
          JSON.stringify({
            schemaVersion: 1,
            manifestPath: 'gas/appsscript.json',
            sha256: '0'.repeat(64),
            oauthScopes: ['https://www.googleapis.com/auth/calendar.events'],
          }),
          'utf8'
        );

        const pushCalls: string[][] = [];
        expect(() =>
          deployGas.runGasPush({
            approvedManifestLock: true,
            projectPath: projectFile,
            localManifestPath: localManifestFile,
            manifestLockPath: lockFile,
            tempDir: tmpRoot,
            githubStepSummaryPath: summaryFile,
            env: { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'schedule' },
            log: () => {},
            exec: (_cmd: string, args: string[]) => {
              if (args.includes('push')) {
                pushCalls.push(args);
              }
              if (args.includes('pull')) {
                const projIdx = args.indexOf('--project');
                const pullProject = JSON.parse(fs.readFileSync(args[projIdx + 1], 'utf8'));
                fs.writeFileSync(
                  path.join(pullProject.rootDir, 'appsscript.json'),
                  JSON.stringify({
                    timeZone: 'Etc/UTC',
                    oauthScopes: ['https://www.googleapis.com/auth/script.external_request'],
                  }),
                  'utf8'
                );
                return 'Pulled.';
              }
              return '';
            },
          })
        ).toThrow(/SHA-256 mismatch/i);

        expect(pushCalls).toHaveLength(0);
        const summary = fs.readFileSync(summaryFile, 'utf8');
        expect(summary).toContain('Manifest Lock Verification Failed');
        expect(summary).toContain('| `oauthScopes` | `changed` | **YES** |');

        // Missing lock file also fails fast without invoking clasp push
        expect(() =>
          deployGas.runGasPush({
            approvedManifestLock: true,
            dryRun: true,
            localManifestPath: localManifestFile,
            manifestLockPath: missingLockFile,
            env: { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'schedule' },
            log: () => {},
            exec: (_cmd: string, args: string[]) => {
              pushCalls.push(args);
              return '';
            },
          })
        ).toThrow(/Missing approved GAS manifest lock file/i);
        expect(pushCalls).toHaveLength(0);
      } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
      }
    });
  });

  describe('scripts/verify-gas-manifest-lock.js', () => {
    it('verifies committed gas/appsscript.json against gas/appsscript.approved.json and marketing-kit/gwm-store-listing.md', () => {
      const result = manifestLock.verifyManifestLock();
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.actualSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(result.actualSha256).toBe(result.expectedSha256);
      expect(result.manifestScopes).toHaveLength(6);
      expect(result.gwmScopes).toEqual(result.manifestScopes);
      expect(result.manifestScopes).not.toContain(
        'https://www.googleapis.com/auth/script.external_request'
      );
    });

    it('fails when gas/appsscript.json changes without updating the lock, or includes script.external_request', () => {
      const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-manifest-lock-test-'));
      const manifestFile = path.join(tmpRoot, 'appsscript.json');
      const lockFile = path.join(tmpRoot, 'appsscript.approved.json');
      const listingFile = path.join(tmpRoot, 'gwm-store-listing.md');

      try {
        const baseManifest = {
          timeZone: 'Etc/UTC',
          oauthScopes: ['https://www.googleapis.com/auth/calendar.events'],
        };
        fs.writeFileSync(manifestFile, JSON.stringify(baseManifest, null, 2), 'utf8');
        fs.writeFileSync(
          listingFile,
          [
            '## 4. OAuth Scope Parity Checklist (1 Active Scope)',
            '| # | OAuth Scope URI |',
            '| :---: | :--- |',
            '| 1 | `https://www.googleapis.com/auth/calendar.events` |',
          ].join('\n'),
          'utf8'
        );

        // Local lock write succeeds outside CI
        manifestLock.writeManifestLock({
          manifestPath: manifestFile,
          lockPath: lockFile,
          env: {},
        });
        expect(
          manifestLock.verifyManifestLock({
            manifestPath: manifestFile,
            lockPath: lockFile,
            gwmListingPath: listingFile,
          }).valid
        ).toBe(true);

        // Refuses lock rewrite in CI
        expect(() =>
          manifestLock.writeManifestLock({
            manifestPath: manifestFile,
            lockPath: lockFile,
            env: { CI: 'true' },
          })
        ).toThrow(/Refusing to rewrite/i);

        // Changing manifest without updating lock fails
        fs.writeFileSync(
          manifestFile,
          JSON.stringify({ ...baseManifest, timeZone: 'America/New_York' }, null, 2),
          'utf8'
        );
        const driftResult = manifestLock.verifyManifestLock({
          manifestPath: manifestFile,
          lockPath: lockFile,
          gwmListingPath: listingFile,
        });
        expect(driftResult.valid).toBe(false);
        expect(driftResult.errors.join(' ')).toMatch(/SHA-256 mismatch/i);

        // Adding forbidden script.external_request fails even if lock hash is updated
        const forbiddenManifest = {
          timeZone: 'Etc/UTC',
          oauthScopes: [
            'https://www.googleapis.com/auth/calendar.events',
            'https://www.googleapis.com/auth/script.external_request',
          ],
        };
        fs.writeFileSync(manifestFile, JSON.stringify(forbiddenManifest, null, 2), 'utf8');
        fs.writeFileSync(
          lockFile,
          JSON.stringify({
            schemaVersion: 1,
            manifestPath: 'gas/appsscript.json',
            sha256: manifestLock.computeManifestSha256(forbiddenManifest),
            oauthScopes: forbiddenManifest.oauthScopes,
          }),
          'utf8'
        );
        const forbiddenResult = manifestLock.verifyManifestLock({
          manifestPath: manifestFile,
          lockPath: lockFile,
          gwmListingPath: listingFile,
        });
        expect(forbiddenResult.valid).toBe(false);
        expect(forbiddenResult.errors.join(' ')).toMatch(/forbidden legacy OAuth scope/i);
      } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
      }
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

    it('forwards explicit --auth, --project, and --ignore flags when listing and undeploying', () => {
      const calls: string[][] = [];
      archiveStale.archiveStaleDeployments({
        authPath: '/tmp/clasp-auth.json',
        projectPath: '/tmp/clasp-project.json',
        ignorePath: '/workspace/.claspignore',
        log: () => {},
        exec: (_cmd: string, args: string[]) => {
          calls.push(args);
          if (args.includes('deployments')) {
            return JSON.stringify([sampleLiveDeployments[1]]);
          }
          return 'Undeployed';
        },
      });

      expect(calls).toEqual([
        [
          '@google/clasp',
          '--auth',
          '/tmp/clasp-auth.json',
          '--project',
          '/tmp/clasp-project.json',
          '--ignore',
          '/workspace/.claspignore',
          '--json',
          'deployments',
        ],
        [
          '@google/clasp',
          '--auth',
          '/tmp/clasp-auth.json',
          '--project',
          '/tmp/clasp-project.json',
          '--ignore',
          '/workspace/.claspignore',
          'undeploy',
          sampleLiveDeployments[1].deploymentId,
        ],
      ]);
    });
  });

  describe('.github/workflows/deploy.yml GAS path filter & consolidated pipeline', () => {
    const deployYmlPath = path.resolve(__dirname, '..', '.github', 'workflows', 'deploy.yml');
    const deployGasYmlPath = path.resolve(
      __dirname,
      '..',
      '.github',
      'workflows',
      'deploy-gas.yml'
    );

    it('removes .github/workflows/deploy-gas.yml so deploy.yml is the single GAS pipeline', () => {
      expect(fs.existsSync(deployGasYmlPath)).toBe(false);
    });

    it('detects GAS-relevant paths in verify-gas-bundle and gates deploy-gas on gas_changed or workflow_dispatch', () => {
      const deployYml = fs.readFileSync(deployYmlPath, 'utf8');

      expect(deployYml).toContain('gas_changed: ${{ steps.gas-changes.outputs.changed }}');
      expect(deployYml).toContain('bash scripts/detect-deploy-changes.sh');
      expect(deployYml).toContain('--mode "schedule"');
      expect(deployYml).toContain(
        'gas/ shared/CoreEngine.js shared/piiRedactor.js .clasp.json .clasp.json.example scripts/sync-core-engine.js scripts/deploy-gas.js scripts/archive-stale-gas-deployments.js'
      );
      expect(deployYml).toContain(
        "(github.event_name == 'workflow_dispatch' || needs.verify-gas-bundle.outputs.gas_changed == 'true')"
      );
    });

    it('generates ephemeral clasp config in RUNNER_TEMP with staged gas/ runtime copy and explicit flags', () => {
      const deployYml = fs.readFileSync(deployYmlPath, 'utf8');

      expect(deployYml).toContain('CLASPRC_JSON: ${{ secrets.CLASPRC_JSON }}');
      expect(deployYml).toContain(
        'GAS_SCRIPT_ID: ${{ vars.GAS_SCRIPT_ID || secrets.GAS_SCRIPT_ID }}'
      );
      expect(deployYml).toContain('if [[ -z "${CLASPRC_JSON}" || -z "${GAS_SCRIPT_ID}" ]]; then');
      expect(deployYml).toContain('echo "::notice::Skipping Google Apps Script deployment:');
      expect(deployYml).toContain('AUTH_FILE="${RUNNER_TEMP}/clasp-auth.json"');
      expect(deployYml).toContain('PROJECT_FILE="${RUNNER_TEMP}/clasp-project.json"');
      expect(deployYml).toContain('STAGE_DIR="${RUNNER_TEMP}/gas-stage"');
      expect(deployYml).toContain('umask 077');
      expect(deployYml).toContain('chmod 600 "${AUTH_FILE}"');
      expect(deployYml).toContain('chmod 600 "${PROJECT_FILE}"');
      expect(deployYml).toContain(
        '\'{scriptId: $scriptId, rootDir: $rootDir}\' > "${PROJECT_FILE}"'
      );
      expect(deployYml).toContain('trap cleanup EXIT');
      expect(deployYml).toContain('if: always()');
      expect(deployYml).toContain('npm run gas:push --');
      expect(deployYml).toContain('npm run gas:deploy:all --');
      expect(deployYml).toContain('--auth "${AUTH_FILE}"');
      expect(deployYml).toContain('--project "${PROJECT_FILE}"');
      expect(deployYml).toContain('--ignore "${IGNORE_FILE}"');
      expect(deployYml).toContain('archive_stale_gas_deployments:');
      expect(deployYml).toContain('allow_manifest_overwrite:');
      expect(deployYml).toContain(
        'ALLOW_MANIFEST_OVERWRITE: ${{ inputs.allow_manifest_overwrite }}'
      );
      expect(deployYml).toContain('EVENT_NAME: ${{ github.event_name }}');
      expect(deployYml).toContain(
        'if [[ "${EVENT_NAME}" == "workflow_dispatch" && "${ALLOW_MANIFEST_OVERWRITE}" == "true" ]]; then'
      );
      expect(deployYml).toContain('--force-manifest');
      expect(deployYml).toContain('--approved-manifest-lock');
      expect(deployYml).toContain('npm run gas:manifest:verify');
      expect(deployYml).toContain('test -f gas/appsscript.approved.json');
      expect(deployYml).toContain('npm run gas:archive:stale --');
    });

    it('preserves SHA-256 checksums and build provenance attestation with scoped write permissions', () => {
      const deployYml = fs.readFileSync(deployYmlPath, 'utf8');
      const pkgIdx = deployYml.indexOf('  package-gas-bundle:');
      expect(pkgIdx).toBeGreaterThan(-1);

      const pkgBlock = deployYml.slice(pkgIdx);
      expect(pkgBlock).toContain('id-token: write');
      expect(pkgBlock).toContain('attestations: write');
      expect(pkgBlock).toContain('diff -u shared/CoreEngine.js gas/CoreEngine.js');
      expect(pkgBlock).toContain('diff -u shared/piiRedactor.js gas/PiiRedactor.js');
      expect(pkgBlock).toContain('sha256sum "${BUNDLE_FILENAME}" > SHA256SUMS.txt');
      expect(pkgBlock).toContain('actions/attest-build-provenance@');

      // Top-level workflow permissions remain read-only
      const header = deployYml.slice(0, deployYml.indexOf('\njobs:'));
      expect(header).toMatch(/permissions:\s*\n\s+contents:\s*read/);
      expect(header).not.toContain('id-token: write');
      expect(header).not.toContain('attestations: write');
    });

    it('wires npm run gas:push to non-force deploy-gas.js --push-only and single-version Add-on deployment', () => {
      const packageJson = JSON.parse(
        fs.readFileSync(path.resolve(__dirname, '..', 'package.json'), 'utf8')
      );

      expect(packageJson.scripts['gas:manifest:verify']).toBe(
        'node scripts/verify-gas-manifest-lock.js'
      );
      expect(packageJson.scripts['gas:manifest:lock']).toBe(
        'node scripts/verify-gas-manifest-lock.js --write'
      );
      expect(packageJson.scripts['gas:push']).toBe(
        'npm run build:core && node scripts/deploy-gas.js --push-only'
      );
      expect(packageJson.scripts['gas:deploy:all']).toBe('node scripts/deploy-gas.js');
      expect(packageJson.scripts['gas:ship']).toBe('npm run gas:push && npm run gas:deploy:all');
    });

    it('skips Chrome Web Store upload with a warning when ITEM_NOT_UPDATABLE is returned', () => {
      const deployYml = fs.readFileSync(deployYmlPath, 'utf8');

      expect(deployYml).toContain(
        'ERROR_CODES="$(echo "${UPLOAD_RESP}" | jq -r \'[.itemError[]?.error_code] | join(",")\')"'
      );
      expect(deployYml).toContain('if [[ "${ERROR_CODES}" == "ITEM_NOT_UPDATABLE" ]]; then');
      expect(deployYml).toContain('::warning::Skipping Chrome Web Store publish:');
    });

    it('gates GAS packaging and deploy to schedule and workflow_dispatch while preserving 48-hour store schedule', () => {
      const deployYml = fs.readFileSync(deployYmlPath, 'utf8');

      expect(deployYml).toContain("- cron: '0 6 */2 * *'");
      expect(deployYml).toContain("github.event_name == 'schedule' ||");
      expect(deployYml).toContain("github.event_name == 'workflow_dispatch' ||");
      expect(deployYml).toContain(
        "(github.event_name == 'push' && github.ref == 'refs/heads/main' && needs.verify-extension-package.outputs.extension_changed == 'true')"
      );
      expect(deployYml).toContain('?projection=DRAFT');

      const deployGasIdx = deployYml.indexOf('  deploy-gas:');
      const pkgGasIdx = deployYml.indexOf('  package-gas-bundle:');
      const deployGasBlock = deployYml.slice(deployGasIdx, pkgGasIdx);
      const pkgGasBlock = deployYml.slice(pkgGasIdx);
      expect(deployGasBlock).toContain(
        "(github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') &&"
      );
      expect(deployGasBlock).not.toContain("github.event_name != 'pull_request'");
      expect(deployGasBlock).toContain("needs.package-gas-bundle.result == 'success' &&");
      expect(pkgGasBlock).toContain(
        "(github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') &&"
      );
      expect(pkgGasBlock).not.toContain("github.event_name != 'pull_request'");
    });

    it('guards existing GAS copies with conditional diff -u checks before npm run build:core in deploy-gas and package-gas-bundle', () => {
      const deployYml = fs.readFileSync(deployYmlPath, 'utf8');
      const deployGasIdx = deployYml.indexOf('  deploy-gas:');
      const pkgGasIdx = deployYml.indexOf('  package-gas-bundle:');
      expect(deployGasIdx).toBeGreaterThan(-1);
      expect(pkgGasIdx).toBeGreaterThan(deployGasIdx);

      const coreGuard =
        'if [[ -f gas/CoreEngine.js ]]; then diff -u shared/CoreEngine.js gas/CoreEngine.js; fi';
      const piiGuard =
        'if [[ -f gas/PiiRedactor.js ]]; then diff -u shared/piiRedactor.js gas/PiiRedactor.js; fi';
      const syncCmd = 'npm run build:core';
      const postCoreDiff = 'diff -u shared/CoreEngine.js gas/CoreEngine.js';
      const postPiiDiff = 'diff -u shared/piiRedactor.js gas/PiiRedactor.js';

      for (const block of [deployYml.slice(deployGasIdx, pkgGasIdx), deployYml.slice(pkgGasIdx)]) {
        const coreGuardIdx = block.indexOf(coreGuard);
        const piiGuardIdx = block.indexOf(piiGuard);
        const syncIdx = block.indexOf(syncCmd);
        const postCoreIdx = block.indexOf(postCoreDiff, syncIdx);
        const postPiiIdx = block.indexOf(postPiiDiff, syncIdx);

        expect(coreGuardIdx).toBeGreaterThan(-1);
        expect(piiGuardIdx).toBeGreaterThan(-1);
        expect(syncIdx).toBeGreaterThan(coreGuardIdx);
        expect(syncIdx).toBeGreaterThan(piiGuardIdx);
        expect(postCoreIdx).toBeGreaterThan(syncIdx);
        expect(postPiiIdx).toBeGreaterThan(syncIdx);
      }
    });
  });
});
