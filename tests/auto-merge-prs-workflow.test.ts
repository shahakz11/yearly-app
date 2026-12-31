import fs from 'fs';
import path from 'path';

const WORKFLOW_PATH = path.resolve(__dirname, '..', '.github', 'workflows', 'auto-merge-prs.yml');

interface MockPullRequest {
  id: string;
  number: number;
  isDraft: boolean;
  isCrossRepository: boolean;
  mergeStateStatus?: string;
  headRefOid?: string;
  autoMergeRequest: { enabledAt: string } | null;
  labels: { nodes: Array<{ name: string }> };
}

interface MockContext {
  repo: { owner: string; repo: string };
  eventName: 'pull_request' | 'workflow_dispatch';
  payload: {
    action?: string;
    pull_request?: { number: number };
    inputs?: { dry_run?: boolean | string };
  };
}

interface GraphqlCall {
  query: string;
  variables: Record<string, unknown>;
}

function extractGithubScript(yamlText: string): string {
  const lines = yamlText.split(/\r?\n/);
  const scriptIdx = lines.findIndex((line) => line.trim() === 'script: |');
  if (scriptIdx === -1) {
    throw new Error("Multiline 'script: |' block not found in auto-merge-prs.yml");
  }

  const scriptKeyIndent = lines[scriptIdx].match(/^(\s*)/)?.[1].length ?? 0;
  const scriptLines: string[] = [];
  let blockIndent: number | null = null;

  for (let i = scriptIdx + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim() === '') {
      scriptLines.push('');
      continue;
    }
    const indent = line.match(/^(\s*)/)?.[1].length ?? 0;
    if (indent <= scriptKeyIndent) {
      break;
    }
    if (blockIndent === null) {
      blockIndent = indent;
    }
    scriptLines.push(line.slice(Math.min(blockIndent, indent)));
  }

  return `${scriptLines.join('\n').trimEnd()}\n`;
}

async function runWorkflowScript(options: {
  script: string;
  context: MockContext;
  prs: MockPullRequest[];
  onMutation?: (query: string, variables: Record<string, unknown>) => Promise<unknown> | unknown;
}) {
  const graphqlCalls: GraphqlCall[] = [];
  const infos: string[] = [];
  const warnings: string[] = [];
  let summaryRaw = '';

  interface MockSummaryBuilder {
    addHeading: jest.Mock<MockSummaryBuilder, [string]>;
    addRaw: jest.Mock<MockSummaryBuilder, [string]>;
    write: jest.Mock<Promise<void>, []>;
  }

  const summaryBuilder: MockSummaryBuilder = {
    addHeading: jest.fn<MockSummaryBuilder, [string]>(() => summaryBuilder),
    addRaw: jest.fn<MockSummaryBuilder, [string]>((raw: string) => {
      summaryRaw += raw;
      return summaryBuilder;
    }),
    write: jest.fn<Promise<void>, []>(async () => undefined),
  };

  const core = {
    info: jest.fn((msg: string) => {
      infos.push(msg);
    }),
    warning: jest.fn((msg: string) => {
      warnings.push(msg);
    }),
    summary: summaryBuilder,
  };

  const github = {
    graphql: jest.fn(async (query: string, variables: Record<string, unknown>) => {
      graphqlCalls.push({ query, variables });

      if (query.includes('pullRequest(number: $number)')) {
        const num = variables.number as number;
        const found = options.prs.find((p) => p.number === num) ?? null;
        return { repository: { pullRequest: found } };
      }

      if (query.includes('pullRequests(')) {
        return {
          repository: {
            pullRequests: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: options.prs,
            },
          },
        };
      }

      if (options.onMutation) {
        return await options.onMutation(query, variables);
      }

      return {};
    }),
    rest: {
      pulls: {
        merge: jest.fn(async () => ({})),
      },
    },
  };

  const AsyncFunction = Object.getPrototypeOf(async function () {
    // noop
  }).constructor as new (
    ...args: string[]
  ) => (g: typeof github, c: MockContext, cr: typeof core) => Promise<void>;

  const fn = new AsyncFunction('github', 'context', 'core', options.script);
  await fn(github, options.context, core);

  return {
    graphqlCalls,
    infos,
    warnings,
    summaryRaw,
    core,
    github,
  };
}

describe('.github/workflows/auto-merge-prs.yml', () => {
  const workflowYml = fs.readFileSync(WORKFLOW_PATH, 'utf8');
  const script = extractGithubScript(workflowYml);

  describe('workflow triggers and structure', () => {
    it('lists labeled in on.pull_request.types alongside existing PR event types', () => {
      const typesMatch = /pull_request:\s*\n[\s\S]*?types:\s*\n((?:\s+-\s+\S+\s*\n)+)/.exec(
        workflowYml
      );
      expect(typesMatch).not.toBeNull();
      const typesBlock = typesMatch?.[1] ?? '';
      expect(typesBlock).toMatch(/^\s+-\s+opened\s*$/m);
      expect(typesBlock).toMatch(/^\s+-\s+reopened\s*$/m);
      expect(typesBlock).toMatch(/^\s+-\s+ready_for_review\s*$/m);
      expect(typesBlock).toMatch(/^\s+-\s+labeled\s*$/m);
      expect(typesBlock).toMatch(/^\s+-\s+unlabeled\s*$/m);
    });

    it('keeps draft and fork PR exclusion guards in the job if condition', () => {
      expect(workflowYml).toContain('github.event.pull_request.draft == false');
      expect(workflowYml).toContain(
        'github.event.pull_request.head.repo.full_name == github.repository'
      );
    });

    it('defines disablePullRequestAutoMerge and updates dry_run description for both enabling and disabling', () => {
      expect(workflowYml).toContain('disablePullRequestAutoMerge');
      expect(workflowYml).toContain('enablePullRequestAutoMerge');
      expect(workflowYml).toMatch(/dry_run:\s*\n\s+description:.*enabling.*disabling/i);
    });
  });

  describe('opt-out label and auto-merge decision logic', () => {
    it('disables active auto-merge when an opt-out label is applied (case-insensitive)', async () => {
      const result = await runWorkflowScript({
        script,
        context: {
          repo: { owner: 'shahakz11', repo: 'yearly-app' },
          eventName: 'pull_request',
          payload: { action: 'labeled', pull_request: { number: 42 } },
        },
        prs: [
          {
            id: 'PR_kwDO42',
            number: 42,
            isDraft: false,
            isCrossRepository: false,
            autoMergeRequest: { enabledAt: '2026-01-01T00:00:00Z' },
            labels: { nodes: [{ name: 'Do-Not-Merge' }] },
          },
        ],
      });

      const disableCalls = result.graphqlCalls.filter((c) =>
        c.query.includes('disablePullRequestAutoMerge')
      );
      const enableCalls = result.graphqlCalls.filter((c) =>
        c.query.includes('enablePullRequestAutoMerge')
      );

      expect(disableCalls).toHaveLength(1);
      expect(disableCalls[0].variables).toEqual({ pullRequestId: 'PR_kwDO42' });
      expect(enableCalls).toHaveLength(0);
      expect(result.infos).toContain('Disabled auto-merge on PR #42 due to opt-out label.');
      expect(result.summaryRaw).toContain('| #42 | Auto-merge disabled (opt-out label) |');
    });

    it('skips without calling mutations when an opt-out label is present and auto-merge is not active', async () => {
      const result = await runWorkflowScript({
        script,
        context: {
          repo: { owner: 'shahakz11', repo: 'yearly-app' },
          eventName: 'pull_request',
          payload: { action: 'labeled', pull_request: { number: 43 } },
        },
        prs: [
          {
            id: 'PR_kwDO43',
            number: 43,
            isDraft: false,
            isCrossRepository: false,
            autoMergeRequest: null,
            labels: { nodes: [{ name: 'no-auto-merge' }] },
          },
        ],
      });

      const mutationCalls = result.graphqlCalls.filter((c) => c.query.includes('mutation('));
      expect(mutationCalls).toHaveLength(0);
      expect(result.infos).toContain('Skipping PR #43 due to opt-out label.');
      expect(result.summaryRaw).toContain('| #43 | Skipped (opt-out label) |');
    });

    it('reports both disable and enable previews in dry_run mode without calling mutations', async () => {
      const result = await runWorkflowScript({
        script,
        context: {
          repo: { owner: 'shahakz11', repo: 'yearly-app' },
          eventName: 'workflow_dispatch',
          payload: { inputs: { dry_run: true } },
        },
        prs: [
          {
            id: 'PR_kwDO44',
            number: 44,
            isDraft: false,
            isCrossRepository: false,
            autoMergeRequest: { enabledAt: '2026-01-01T00:00:00Z' },
            labels: { nodes: [{ name: 'no-auto-merge' }] },
          },
          {
            id: 'PR_kwDO45',
            number: 45,
            isDraft: false,
            isCrossRepository: false,
            autoMergeRequest: null,
            labels: { nodes: [{ name: 'enhancement' }] },
          },
        ],
      });

      const mutationCalls = result.graphqlCalls.filter((c) => c.query.includes('mutation('));
      expect(mutationCalls).toHaveLength(0);
      expect(result.infos).toContain(
        '[dry-run] Would disable auto-merge on PR #44 due to opt-out label.'
      );
      expect(result.infos).toContain('[dry-run] Would enable auto-merge (MERGE) on PR #45.');
      expect(result.summaryRaw).toContain(
        '| #44 | Dry-run (would disable auto-merge due to opt-out label) |'
      );
      expect(result.summaryRaw).toContain('| #45 | Dry-run (would enable auto-merge) |');
    });

    it('re-enables auto-merge with MERGE when an opt-out label is removed (unlabeled)', async () => {
      const result = await runWorkflowScript({
        script,
        context: {
          repo: { owner: 'shahakz11', repo: 'yearly-app' },
          eventName: 'pull_request',
          payload: { action: 'unlabeled', pull_request: { number: 46 } },
        },
        prs: [
          {
            id: 'PR_kwDO46',
            number: 46,
            isDraft: false,
            isCrossRepository: false,
            autoMergeRequest: null,
            labels: { nodes: [{ name: 'bug' }] },
          },
        ],
      });

      const enableCalls = result.graphqlCalls.filter((c) =>
        c.query.includes('enablePullRequestAutoMerge')
      );
      const disableCalls = result.graphqlCalls.filter((c) =>
        c.query.includes('disablePullRequestAutoMerge')
      );

      expect(enableCalls).toHaveLength(1);
      expect(enableCalls[0].variables).toEqual({
        pullRequestId: 'PR_kwDO46',
        mergeMethod: 'MERGE',
      });
      expect(disableCalls).toHaveLength(0);
      expect(result.infos).toContain('Enabled auto-merge (MERGE) on PR #46.');
      expect(result.summaryRaw).toContain('| #46 | Auto-merge enabled (merge commit) |');
    });

    it('safely skips with Already enabled when a non-opt-out label triggers labeled', async () => {
      const result = await runWorkflowScript({
        script,
        context: {
          repo: { owner: 'shahakz11', repo: 'yearly-app' },
          eventName: 'pull_request',
          payload: { action: 'labeled', pull_request: { number: 47 } },
        },
        prs: [
          {
            id: 'PR_kwDO47',
            number: 47,
            isDraft: false,
            isCrossRepository: false,
            autoMergeRequest: { enabledAt: '2026-01-01T00:00:00Z' },
            labels: { nodes: [{ name: 'documentation' }] },
          },
        ],
      });

      const mutationCalls = result.graphqlCalls.filter((c) => c.query.includes('mutation('));
      expect(mutationCalls).toHaveLength(0);
      expect(result.infos).toContain('PR #47 already has auto-merge enabled.');
      expect(result.summaryRaw).toContain('| #47 | Already enabled |');
    });

    it('warns and continues processing remaining PRs when disablePullRequestAutoMerge hits an expected race error', async () => {
      const result = await runWorkflowScript({
        script,
        context: {
          repo: { owner: 'shahakz11', repo: 'yearly-app' },
          eventName: 'workflow_dispatch',
          payload: { inputs: { dry_run: false } },
        },
        prs: [
          {
            id: 'PR_kwDO48',
            number: 48,
            isDraft: false,
            isCrossRepository: false,
            autoMergeRequest: { enabledAt: '2026-01-01T00:00:00Z' },
            labels: { nodes: [{ name: 'do-not-merge' }] },
          },
          {
            id: 'PR_kwDO49',
            number: 49,
            isDraft: false,
            isCrossRepository: false,
            autoMergeRequest: { enabledAt: '2026-01-01T00:00:00Z' },
            labels: { nodes: [{ name: 'no-auto-merge' }] },
          },
        ],
        onMutation: (query, variables) => {
          if (
            query.includes('disablePullRequestAutoMerge') &&
            variables.pullRequestId === 'PR_kwDO48'
          ) {
            throw new Error('Pull request Auto merge is not enabled');
          }
          return {};
        },
      });

      const disableCalls = result.graphqlCalls.filter((c) =>
        c.query.includes('disablePullRequestAutoMerge')
      );
      expect(disableCalls).toHaveLength(2);
      expect(result.warnings).toContain(
        'Could not disable auto-merge on PR #48: Pull request Auto merge is not enabled'
      );
      expect(result.summaryRaw).toContain(
        '| #48 | Disable skipped (Pull request Auto merge is not enabled) |'
      );
      expect(result.summaryRaw).toContain('| #49 | Auto-merge disabled (opt-out label) |');
    });

    it('rethrows unexpected errors from disablePullRequestAutoMerge', async () => {
      await expect(
        runWorkflowScript({
          script,
          context: {
            repo: { owner: 'shahakz11', repo: 'yearly-app' },
            eventName: 'pull_request',
            payload: { action: 'labeled', pull_request: { number: 50 } },
          },
          prs: [
            {
              id: 'PR_kwDO50',
              number: 50,
              isDraft: false,
              isCrossRepository: false,
              autoMergeRequest: { enabledAt: '2026-01-01T00:00:00Z' },
              labels: { nodes: [{ name: 'do-not-merge' }] },
            },
          ],
          onMutation: () => {
            throw new Error('Internal server error');
          },
        })
      ).rejects.toThrow('Internal server error');
    });
  });
});
