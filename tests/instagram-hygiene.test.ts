import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT_DIR = path.resolve(__dirname, '..');
const SCRIPT_PATH = path.join(ROOT_DIR, 'scripts', 'check-instagram-hygiene.mjs');
const CANONICAL_BIO_URL =
  'https://yearly.click/quiz/?utm_source=instagram&utm_medium=bio&utm_campaign=quiz_funnel';

interface HygieneCheckItem {
  id: string;
  ok: boolean;
  message: string;
}

interface HygieneResult {
  ok: boolean;
  passedCount: number;
  failedCount: number;
  expectedMediaCount: number;
  checks: HygieneCheckItem[];
  failures: HygieneCheckItem[];
  liveModeNote: string;
}

function buildRegistryFixture(options?: {
  uncheckedArchives?: number;
  bioUrl?: string;
  bioChecked?: boolean;
  duplicateHistoricalKeep?: boolean;
  duplicatePublishedCaption?: boolean;
  publishedNonAiDate?: string | null;
  publishedIsAi?: boolean;
}): string {
  const {
    uncheckedArchives = 0,
    bioUrl = CANONICAL_BIO_URL,
    bioChecked = true,
    duplicateHistoricalKeep = false,
    duplicatePublishedCaption = false,
    publishedNonAiDate = '2026-12-20',
    publishedIsAi = false,
  } = options ?? {};

  const archiveStatus1 = uncheckedArchives >= 1 ? '[ ] **ARCHIVE**' : '[x] **ARCHIVE**';
  const archiveStatus2 = uncheckedArchives >= 2 ? '[ ] **ARCHIVE**' : '[x] **ARCHIVE**';
  const bioCheckbox = bioChecked ? '[x]' : '[ ]';

  const caption1Posts = duplicateHistoricalKeep
    ? '`18137368357835227` (2026-12-18, KEEP), `18039358724892700` (2026-11-07, KEEP)'
    : '`18137368357835227` (2026-12-18, KEEP), `18039358724892700` (2026-11-07, ARCHIVE)';

  const publishedRows = publishedNonAiDate
    ? [
        `| 1 | ${publishedNonAiDate} | https://www.instagram.com/reel/DhNewReel01/ | POV iMessage | 21s | video-ad-player.html + Pexels | ${publishedIsAi ? 'Yes' : 'No'} | [x] Yes | Share / Save + yearly.click | Wait why did flowers just arrive on Tuesday? | 48% | 210 | 4 | 6 |`,
        ...(duplicatePublishedCaption
          ? [
              `| 2 | ${publishedNonAiDate} | https://www.instagram.com/reel/DhNewReel02/ | POV iMessage | 20s | video-ad-player.html + Pexels | No | [x] Yes | Share / Save + yearly.click | Wait why did flowers just arrive on Tuesday? | 50% | 150 | 2 | 3 |`,
            ]
          : []),
      ].join('\n')
    : '| 1 | _YYYY-MM-DD_ | _pending_ | _POV iMessage / Dramatic Twist_ | _18–26s_ | _video-ad-player.html + Pexels/Mixkit_ | _No_ | _[ ] Yes_ | _Share / Save + yearly.click_ | _TBD_ | _—_ | _—_ | _—_ | _—_ |';

  return `# \`@yearly.click\` Instagram Reels Caption Registry & Grid Cleanup Runbook

## 2. Manual Grid Cleanup Runbook (Archive — Do Not Delete)

### Part A: Stray & Unfinished Posts to Archive (2 Reels)

| Status | Date | Media ID | Permalink | Live Metrics | Reason |
|---|---|---|---|---|---|
| ${archiveStatus1} | 2026-11-05 | \`18109888958180951\` | https://www.instagram.com/reel/DfWs6jFtZ5b/ | 126 views | Test post |
| ${archiveStatus2} | 2026-12-03 | \`18663077206012777\` | https://www.instagram.com/reel/Dgf4BAsvgr7/ | 113 views | Orphaned Part 1/4 |

## 4. Complete Historical Caption Log (All 36 Reels)

| # | Date | Media ID | Permalink | Group / Tag | Grid Action | Opening Line |
|---:|---|---|---|---|---|---|
| 1 | 2026-12-18 | \`18137368357835227\` | https://www.instagram.com/reel/DhGnfyLgXbv/ | \`DUP-T7\` | **KEEP** | Zero forms. Zero stress. 100% of the emotional credit. |
| 2 | 2026-11-17 | \`18115355887882155\` | https://www.instagram.com/reel/Df2ig5Ryv9i/ | \`UNIQUE\` | **KEEP** | Bro code: Never let your roommate get dumped on an anniversary |

### Full Verbatim Captions

#### Caption 1 (\`DUP-T7\` · 2 posts)
- **Posts:** ${caption1Posts}

\`\`\`text
Zero forms. Zero stress. 100% of the emotional credit.
\`\`\`

#### Caption 2 (\`UNIQUE\` · 1 post)
- **Posts:** \`18115355887882155\` (2026-11-17, KEEP)

\`\`\`text
Bro code: Never let your roommate get dumped on an anniversary
\`\`\`

## 5. New Reels Publishing Log (Next 6+ Guardrail-Compliant Reels)

| # | Publish Date | Permalink | Format | Duration | Visual Source | \`is_ai_generated\` | Unique Caption Verified | Share/Save CTA | Opening Line (Verbatim) | 3s Skip Rate | Views | Shares | Saves |
|---:|---|---|---|---|---|---|---|---|---|---:|---:|---:|---:|
${publishedRows}

## 6. Bio Website HTTPS UTM Update & Reel Caption UTM Templates

### Profile Bio Website Update (Manual — Graph API is Read-Only)
- **Replace:** \`http://Yearly.click\`
- **With:** \`${bioUrl}\`
- ${bioCheckbox} Updated \`@yearly.click\` bio website in the Instagram app to the HTTPS UTM quiz URL above.
`;
}

function runCheck(args: string[]): { status: number | null; json: HygieneResult } {
  const proc = spawnSync(process.execPath, [SCRIPT_PATH, ...args, '--json'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      IG_ACCESS_TOKEN: '',
      IG_ACCOUNT_ID: '',
    },
  });
  const parsed = JSON.parse(proc.stdout) as HygieneResult;
  return { status: proc.status, json: parsed };
}

describe('scripts/check-instagram-hygiene.mjs', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-ig-hygiene-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function writeTempFile(name: string, content: string): string {
    const filePath = path.join(tmpDir, name);
    fs.writeFileSync(filePath, content, 'utf8');
    return filePath;
  }

  it('passes on a clean registry state and falls back gracefully when IG_ACCESS_TOKEN is absent', () => {
    const registryPath = writeTempFile('clean.md', buildRegistryFixture());
    const { status, json } = runCheck(['--registry', registryPath, '--now', '2026-12-28']);

    expect(status).toBe(0);
    expect(json.ok).toBe(true);
    expect(json.failedCount).toBe(0);
    expect(json.liveModeNote).toContain('IG_ACCESS_TOKEN not set');
  });

  it('fails when unchecked [ ] ARCHIVE rows remain', () => {
    const registryPath = writeTempFile(
      'unchecked.md',
      buildRegistryFixture({ uncheckedArchives: 2 }),
    );
    const { status, json } = runCheck(['--registry', registryPath, '--now', '2026-12-28']);

    expect(status).toBe(1);
    expect(json.ok).toBe(false);
    expect(json.failures.some((f) => f.id === 'archive_runbook' && f.message.includes('2 unchecked'))).toBe(true);
  });

  it('fails when Section 6 bio URL is cleartext HTTP', () => {
    const registryPath = writeTempFile(
      'http-bio.md',
      buildRegistryFixture({ bioUrl: 'http://Yearly.click', bioChecked: true }),
    );
    const { status, json } = runCheck(['--registry', registryPath, '--now', '2026-12-28']);

    expect(status).toBe(1);
    expect(json.ok).toBe(false);
    expect(
      json.failures.some((f) => f.id === 'bio_url' && f.message.includes('Cleartext HTTP')),
    ).toBe(true);
  });

  it('fails when bio update checkbox is still unchecked', () => {
    const registryPath = writeTempFile(
      'unchecked-bio.md',
      buildRegistryFixture({ bioUrl: CANONICAL_BIO_URL, bioChecked: false }),
    );
    const { status, json } = runCheck(['--registry', registryPath, '--now', '2026-12-28']);

    expect(status).toBe(1);
    expect(json.ok).toBe(false);
    expect(
      json.failures.some((f) => f.id === 'bio_url' && f.message.includes('still unchecked')),
    ).toBe(true);
  });

  it('detects duplicate captions in active historical KEEP posts and published Reels', () => {
    const histDupPath = writeTempFile(
      'dup-hist.md',
      buildRegistryFixture({ duplicateHistoricalKeep: true }),
    );
    const histRes = runCheck(['--registry', histDupPath, '--now', '2026-12-28']);
    expect(histRes.status).toBe(1);
    expect(histRes.json.failures.some((f) => f.id === 'duplicate_captions')).toBe(true);

    const pubDupPath = writeTempFile(
      'dup-pub.md',
      buildRegistryFixture({ duplicatePublishedCaption: true }),
    );
    const pubRes = runCheck(['--registry', pubDupPath, '--now', '2026-12-28']);
    expect(pubRes.status).toBe(1);
    expect(pubRes.json.failures.some((f) => f.id === 'duplicate_captions')).toBe(true);
  });

  it('fails when publishing dormancy exceeds 14 days or no non-AI Reel is logged', () => {
    const stalePath = writeTempFile(
      'stale.md',
      buildRegistryFixture({ publishedNonAiDate: '2026-12-01' }),
    );
    const staleRes = runCheck(['--registry', stalePath, '--now', '2026-12-28']);
    expect(staleRes.status).toBe(1);
    expect(
      staleRes.json.failures.some(
        (f) => f.id === 'non_ai_cadence' && f.message.includes('27 days old'),
      ),
    ).toBe(true);

    const emptyPath = writeTempFile(
      'empty-pub.md',
      buildRegistryFixture({ publishedNonAiDate: null }),
    );
    const emptyRes = runCheck(['--registry', emptyPath, '--now', '2026-12-28']);
    expect(emptyRes.status).toBe(1);
    expect(
      emptyRes.json.failures.some(
        (f) => f.id === 'non_ai_cadence' && f.message.includes('No published non-AI Reel'),
      ),
    ).toBe(true);
  });

  it('validates live snapshot JSON for website, media_count, and dormancy', () => {
    const registryPath = writeTempFile('clean.md', buildRegistryFixture());

    const cleanSnapshotPath = writeTempFile(
      'snapshot-clean.json',
      JSON.stringify({
        website: CANONICAL_BIO_URL,
        media_count: 3, // 2 KEEP + 1 published
        latest_post_timestamp: '2026-12-20T18:00:00Z',
      }),
    );
    const cleanRes = runCheck([
      '--registry',
      registryPath,
      '--snapshot',
      cleanSnapshotPath,
      '--now',
      '2026-12-28',
    ]);
    expect(cleanRes.status).toBe(0);
    expect(cleanRes.json.ok).toBe(true);

    const driftedSnapshotPath = writeTempFile(
      'snapshot-drift.json',
      JSON.stringify({
        website: 'http://Yearly.click',
        media_count: 36,
        latest_post_timestamp: '2026-12-01T18:00:00Z',
      }),
    );
    const driftRes = runCheck([
      '--registry',
      registryPath,
      '--snapshot',
      driftedSnapshotPath,
      '--now',
      '2026-12-28',
    ]);
    expect(driftRes.status).toBe(1);
    expect(driftRes.json.failures.map((f) => f.id)).toEqual(
      expect.arrayContaining(['live_website', 'live_media_count', 'live_dormancy']),
    );
  });

  it('parses the repository caption registry without crashing and verifies canonical bio URL is synced', () => {
    const repoRegistryPath = path.join(
      ROOT_DIR,
      'marketing-kit',
      'instagram-reels-caption-registry.md',
    );
    const { json } = runCheck(['--registry', repoRegistryPath, '--now', '2026-12-28']);

    // Duplicate caption check should pass on the repo's 20 KEEP rows (no false positive on Part C near-duplicates)
    const dupCheck = json.checks.find((c) => c.id === 'duplicate_captions');
    expect(dupCheck?.ok).toBe(true);

    // Bio URL should match canonical HTTPS UTM URL (even while manual app checkbox remains pending)
    const bioCheck = json.checks.find((c) => c.id === 'bio_url');
    expect(bioCheck?.message).toContain(CANONICAL_BIO_URL);
  });
});
