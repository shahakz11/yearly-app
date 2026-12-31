import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT_DIR = path.resolve(__dirname, '..');
const SCRIPT_PATH = path.join(ROOT_DIR, 'scripts', 'check-instagram-hygiene.mjs');
const DRAFT_VALIDATOR_PATH = path.join(ROOT_DIR, 'scripts', 'validate-instagram-draft.mjs');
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
  notices?: string[];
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
      buildRegistryFixture({ uncheckedArchives: 2 })
    );
    const { status, json } = runCheck(['--registry', registryPath, '--now', '2026-12-28']);

    expect(status).toBe(1);
    expect(json.ok).toBe(false);
    expect(
      json.failures.some((f) => f.id === 'archive_runbook' && f.message.includes('2 unchecked'))
    ).toBe(true);
  });

  it('fails when Section 6 bio URL is cleartext HTTP', () => {
    const registryPath = writeTempFile(
      'http-bio.md',
      buildRegistryFixture({ bioUrl: 'http://Yearly.click', bioChecked: true })
    );
    const { status, json } = runCheck(['--registry', registryPath, '--now', '2026-12-28']);

    expect(status).toBe(1);
    expect(json.ok).toBe(false);
    expect(
      json.failures.some((f) => f.id === 'bio_url' && f.message.includes('Cleartext HTTP'))
    ).toBe(true);
  });

  it('fails when bio update checkbox is still unchecked', () => {
    const registryPath = writeTempFile(
      'unchecked-bio.md',
      buildRegistryFixture({ bioUrl: CANONICAL_BIO_URL, bioChecked: false })
    );
    const { status, json } = runCheck(['--registry', registryPath, '--now', '2026-12-28']);

    expect(status).toBe(1);
    expect(json.ok).toBe(false);
    expect(
      json.failures.some((f) => f.id === 'bio_url' && f.message.includes('still unchecked'))
    ).toBe(true);
  });

  it('detects duplicate captions in active historical KEEP posts and published Reels', () => {
    const histDupPath = writeTempFile(
      'dup-hist.md',
      buildRegistryFixture({ duplicateHistoricalKeep: true })
    );
    const histRes = runCheck(['--registry', histDupPath, '--now', '2026-12-28']);
    expect(histRes.status).toBe(1);
    expect(histRes.json.failures.some((f) => f.id === 'duplicate_captions')).toBe(true);

    const pubDupPath = writeTempFile(
      'dup-pub.md',
      buildRegistryFixture({ duplicatePublishedCaption: true })
    );
    const pubRes = runCheck(['--registry', pubDupPath, '--now', '2026-12-28']);
    expect(pubRes.status).toBe(1);
    expect(pubRes.json.failures.some((f) => f.id === 'duplicate_captions')).toBe(true);
  });

  it('fails when publishing dormancy exceeds 14 days or no non-AI Reel is logged', () => {
    const stalePath = writeTempFile(
      'stale.md',
      buildRegistryFixture({ publishedNonAiDate: '2026-12-01' })
    );
    const staleRes = runCheck(['--registry', stalePath, '--now', '2026-12-28']);
    expect(staleRes.status).toBe(1);
    expect(
      staleRes.json.failures.some(
        (f) => f.id === 'non_ai_cadence' && f.message.includes('27 days old')
      )
    ).toBe(true);

    const emptyPath = writeTempFile(
      'empty-pub.md',
      buildRegistryFixture({ publishedNonAiDate: null })
    );
    const emptyRes = runCheck(['--registry', emptyPath, '--now', '2026-12-28']);
    expect(emptyRes.status).toBe(1);
    expect(
      emptyRes.json.failures.some(
        (f) => f.id === 'non_ai_cadence' && f.message.includes('No published non-AI Reel')
      )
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
      })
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
      })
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
      expect.arrayContaining(['live_website', 'live_media_count', 'live_dormancy'])
    );
  });

  it('parses the repository caption registry without crashing and verifies canonical bio URL is synced', () => {
    const repoRegistryPath = path.join(
      ROOT_DIR,
      'marketing-kit',
      'instagram-reels-caption-registry.md'
    );
    const { json } = runCheck(['--registry', repoRegistryPath, '--now', '2026-12-30']);

    // Duplicate caption check should pass on the repo's 20 KEEP rows + logged DhjGnRExVQy
    const dupCheck = json.checks.find((c) => c.id === 'duplicate_captions');
    expect(dupCheck?.ok).toBe(true);

    // Bio URL should match canonical HTTPS UTM URL (even while manual app checkbox remains pending)
    const bioCheck = json.checks.find((c) => c.id === 'bio_url');
    expect(bioCheck?.message).toContain(CANONICAL_BIO_URL);

    // Reels DhjGnRExVQy and DhoECsDROTh are logged in Section 5, bringing expected active media count to 22 (20 KEEP + 2 logged)
    expect(json.expectedMediaCount).toBe(22);
  });

  it('fetchLiveSnapshot requests caption and is_ai_generated with limit=25', () => {
    const script = `
      import { pathToFileURL } from 'node:url';
      const mod = await import(pathToFileURL(${JSON.stringify(SCRIPT_PATH)}).href);
      const requestedUrls = [];
      const mockFetch = async (url) => {
        requestedUrls.push(url);
        if (url.includes('/media?')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: [
                {
                  id: '18064843673799503',
                  timestamp: '2026-12-29T22:02:23+0000',
                  media_product_type: 'REELS',
                  permalink: 'https://www.instagram.com/reel/DhjGnRExVQy/',
                  caption: 'Sample caption',
                  is_ai_generated: true,
                },
              ],
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: '29356148547383983',
            username: 'yearly.click',
            website: ${JSON.stringify(CANONICAL_BIO_URL)},
            media_count: 21,
          }),
        };
      };
      const snapshot = await mod.fetchLiveSnapshot({
        accessToken: 'test-token',
        accountId: '29356148547383983',
        fetchImpl: mockFetch,
      });
      console.log(JSON.stringify({ requestedUrls, snapshot }));
    `;
    const proc = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      encoding: 'utf8',
    });
    expect(proc.status).toBe(0);
    const { requestedUrls, snapshot } = JSON.parse(proc.stdout) as {
      requestedUrls: string[];
      snapshot: {
        media: Array<{ caption?: string; is_ai_generated?: boolean }>;
      };
    };

    const mediaUrl = requestedUrls.find((u) => u.includes('/media?'));
    expect(mediaUrl).toBeDefined();
    expect(mediaUrl).toContain(
      'fields=id,timestamp,media_product_type,permalink,caption,is_ai_generated'
    );
    expect(mediaUrl).toContain('limit=25');
    expect(snapshot.media[0]?.caption).toBe('Sample caption');
    expect(snapshot.media[0]?.is_ai_generated).toBe(true);
  });

  it('passes live Reel guardrail checks for compliant post-baseline Reels while ignoring pre-baseline historical Reels', () => {
    const registryPath = writeTempFile(
      'clean-post-baseline.md',
      buildRegistryFixture({ publishedNonAiDate: '2026-12-29' })
    );
    const snapshotPath = writeTempFile(
      'snapshot-compliant-reels.json',
      JSON.stringify({
        website: CANONICAL_BIO_URL,
        media_count: 3,
        media: [
          {
            id: '19000000000000001',
            timestamp: '2026-12-29T18:00:00Z',
            media_product_type: 'REELS',
            permalink: 'https://www.instagram.com/reel/DhNewReel01/',
            caption:
              'Wait why did flowers just arrive on Tuesday?\n\nSend this to your partner or save it before your next anniversary: https://yearly.click/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=tuesday_flowers',
            is_ai_generated: false,
          },
          {
            // Pre-baseline historical Reel (2026-12-18 <= 2026-12-28) should not fail post-baseline gates
            id: '18137368357835227',
            timestamp: '2026-12-18T20:31:46+0000',
            media_product_type: 'REELS',
            permalink: 'https://www.instagram.com/reel/DhGnfyLgXbv/',
            caption: 'Zero forms. Zero stress. 100% of the emotional credit.',
            is_ai_generated: true,
          },
        ],
      })
    );

    const { status, json } = runCheck([
      '--registry',
      registryPath,
      '--snapshot',
      snapshotPath,
      '--now',
      '2026-12-30',
    ]);
    expect(status).toBe(0);
    expect(json.ok).toBe(true);
    expect(json.checks.map((c) => c.id)).toEqual(
      expect.arrayContaining([
        'live_unique_caption',
        'live_ai_generated',
        'live_share_save_cta',
        'live_quiz_utm',
        'live_registry_logged',
      ])
    );
  });

  it('detects live is_ai_generated Reels unless logged as a creative test in Section 5', () => {
    const registryPath = writeTempFile(
      'ai-live.md',
      buildRegistryFixture({ publishedNonAiDate: '2026-12-29' })
    );
    const aiSnapshotPath = writeTempFile(
      'snapshot-ai.json',
      JSON.stringify({
        website: CANONICAL_BIO_URL,
        media_count: 3,
        media: [
          {
            id: '19000000000000002',
            timestamp: '2026-12-29T22:02:23+0000',
            media_product_type: 'REELS',
            permalink: 'https://www.instagram.com/reel/DhNewReel01/',
            caption:
              'Save this before your next anniversary! Take the quiz: https://yearly.click/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=ai_test',
            is_ai_generated: true,
          },
        ],
      })
    );

    const aiRes = runCheck([
      '--registry',
      registryPath,
      '--snapshot',
      aiSnapshotPath,
      '--now',
      '2026-12-30',
    ]);
    expect(aiRes.status).toBe(1);
    expect(aiRes.json.failures.some((f) => f.id === 'live_ai_generated')).toBe(true);

    // Explicitly logging a creative test in Section 5 exempts Gate #2
    const creativeTestRegistry = buildRegistryFixture({
      publishedNonAiDate: '2026-12-29',
    }).replace(
      '| POV iMessage | 21s | video-ad-player.html + Pexels | No |',
      '| POV iMessage (Creative Test) | 21s | AI creative test | Yes (creative test) |'
    );
    // Add a non-AI reel row too so static non_ai_cadence still passes
    const creativeTestWithNonAi = creativeTestRegistry.replace(
      '## 6. Bio Website HTTPS UTM Update',
      '| 2 | 2026-12-29 | https://www.instagram.com/reel/DhNonAiReel/ | POV iMessage | 20s | video-ad-player.html + Pexels | No | [x] Yes | Share / Save + yearly.click | Unique non-AI hook | 45% | 220 | 5 | 8 |\n\n## 6. Bio Website HTTPS UTM Update'
    );
    const creativeRegistryPath = writeTempFile('creative-test.md', creativeTestWithNonAi);
    const creativeSnapshotPath = writeTempFile(
      'snapshot-creative-test.json',
      JSON.stringify({
        website: CANONICAL_BIO_URL,
        media_count: 4,
        media: [
          {
            id: '19000000000000002',
            timestamp: '2026-12-29T22:02:23+0000',
            media_product_type: 'REELS',
            permalink: 'https://www.instagram.com/reel/DhNewReel01/',
            caption:
              'Save this before your next anniversary! Take the quiz: https://yearly.click/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=creative_test',
            is_ai_generated: true,
          },
        ],
      })
    );
    const creativeRes = runCheck([
      '--registry',
      creativeRegistryPath,
      '--snapshot',
      creativeSnapshotPath,
      '--now',
      '2026-12-30',
    ]);
    expect(creativeRes.status).toBe(0);
    expect(creativeRes.json.ok).toBe(true);
  });

  it('fails when post-baseline live Reel omits share/save CTA or HTTPS /quiz/ UTM link', () => {
    const registryPath = writeTempFile(
      'cta-utm.md',
      buildRegistryFixture({ publishedNonAiDate: '2026-12-29' })
    );
    const missingBothPath = writeTempFile(
      'snapshot-missing-cta-utm.json',
      JSON.stringify({
        website: CANONICAL_BIO_URL,
        media_count: 3,
        media: [
          {
            id: '18064843673799503',
            timestamp: '2026-12-29T22:02:23+0000',
            media_product_type: 'REELS',
            permalink: 'https://www.instagram.com/reel/DhNewReel01/',
            caption:
              'Letting the sibling group chat fight over a gift card is honestly my favorite sport. Visit yearly.click today.',
            is_ai_generated: false,
          },
        ],
      })
    );

    const res = runCheck([
      '--registry',
      registryPath,
      '--snapshot',
      missingBothPath,
      '--now',
      '2026-12-30',
    ]);
    expect(res.status).toBe(1);
    expect(res.json.failures.map((f) => f.id)).toEqual(
      expect.arrayContaining(['live_share_save_cta', 'live_quiz_utm'])
    );

    // Cleartext http:// or missing UTM query params must still fail live_quiz_utm
    const httpUtmPath = writeTempFile(
      'snapshot-http-utm.json',
      JSON.stringify({
        website: CANONICAL_BIO_URL,
        media_count: 3,
        media: [
          {
            id: '18064843673799504',
            timestamp: '2026-12-29T22:02:23+0000',
            media_product_type: 'REELS',
            permalink: 'https://www.instagram.com/reel/DhNewReel01/',
            caption:
              'Share this with your partner! http://yearly.click/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=test',
            is_ai_generated: false,
          },
        ],
      })
    );
    const httpRes = runCheck([
      '--registry',
      registryPath,
      '--snapshot',
      httpUtmPath,
      '--now',
      '2026-12-30',
    ]);
    expect(httpRes.status).toBe(1);
    expect(httpRes.json.failures.map((f) => f.id)).toContain('live_quiz_utm');
    expect(httpRes.json.failures.map((f) => f.id)).not.toContain('live_share_save_cta');
  });

  it('detects live duplicate captions and unlogged post-baseline Reels', () => {
    const registryPath = writeTempFile(
      'dup-unlogged.md',
      buildRegistryFixture({ publishedNonAiDate: '2026-12-29' })
    );
    const dupCaption =
      'Send this to your sibling group chat! https://yearly.click/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=dup_test';
    const snapshotPath = writeTempFile(
      'snapshot-dup-unlogged.json',
      JSON.stringify({
        website: CANONICAL_BIO_URL,
        media_count: 3,
        media: [
          {
            id: '19000000000000010',
            timestamp: '2026-12-29T20:00:00Z',
            media_product_type: 'REELS',
            permalink: 'https://www.instagram.com/reel/DhNewReel01/',
            caption: dupCaption,
            is_ai_generated: false,
          },
          {
            id: '19000000000000011',
            timestamp: '2026-12-29T21:00:00Z',
            media_product_type: 'REELS',
            permalink: 'https://www.instagram.com/reel/DhUnloggedReel/',
            caption: dupCaption,
            is_ai_generated: false,
          },
        ],
      })
    );

    const res = runCheck([
      '--registry',
      registryPath,
      '--snapshot',
      snapshotPath,
      '--now',
      '2026-12-30',
    ]);
    expect(res.status).toBe(1);
    expect(res.json.failures.map((f) => f.id)).toEqual(
      expect.arrayContaining(['live_unique_caption', 'live_registry_logged'])
    );

    // Reusing a historical verbatim caption from Section 4 must also fail live_unique_caption
    const histReusePath = writeTempFile(
      'snapshot-hist-reuse.json',
      JSON.stringify({
        website: CANONICAL_BIO_URL,
        media_count: 3,
        media: [
          {
            id: '19000000000000012',
            timestamp: '2026-12-29T22:00:00Z',
            media_product_type: 'REELS',
            permalink: 'https://www.instagram.com/reel/DhNewReel01/',
            caption: 'Zero forms. Zero stress. 100% of the emotional credit.',
            is_ai_generated: false,
          },
        ],
      })
    );
    const histRes = runCheck([
      '--registry',
      registryPath,
      '--snapshot',
      histReusePath,
      '--now',
      '2026-12-30',
    ]);
    expect(histRes.status).toBe(1);
    expect(histRes.json.failures.some((f) => f.id === 'live_unique_caption')).toBe(true);
  });

  it('supports --pr-gate mode: passes with pending manual app notices while still failing duplicate captions or non-canonical bio URLs', () => {
    const repoRegistryPath = path.join(
      ROOT_DIR,
      'marketing-kit',
      'instagram-reels-caption-registry.md'
    );
    const prRepoRes = runCheck([
      '--registry',
      repoRegistryPath,
      '--now',
      '2026-12-30',
      '--pr-gate',
    ]);
    expect(prRepoRes.status).toBe(0);
    expect(prRepoRes.json.ok).toBe(true);
    expect(prRepoRes.json.checks.map((c) => c.id)).toEqual(
      expect.arrayContaining(['bio_url', 'duplicate_captions'])
    );
    expect((prRepoRes.json.notices ?? []).length).toBeGreaterThan(0);

    // PR gate must still fail on duplicate captions
    const dupPath = writeTempFile(
      'pr-dup.md',
      buildRegistryFixture({
        uncheckedArchives: 2,
        bioChecked: false,
        publishedNonAiDate: '2026-12-29',
        duplicatePublishedCaption: true,
      })
    );
    const dupRes = runCheck(['--registry', dupPath, '--now', '2026-12-30', '--pr-gate']);
    expect(dupRes.status).toBe(1);
    expect(dupRes.json.failures.some((f) => f.id === 'duplicate_captions')).toBe(true);

    // PR gate must still fail on cleartext HTTP bio URL
    const httpBioPath = writeTempFile(
      'pr-http-bio.md',
      buildRegistryFixture({
        uncheckedArchives: 2,
        bioUrl: 'http://Yearly.click',
        bioChecked: false,
        publishedNonAiDate: null,
      })
    );
    const httpBioRes = runCheck(['--registry', httpBioPath, '--now', '2026-12-30', '--pr-gate']);
    expect(httpBioRes.status).toBe(1);
    expect(
      httpBioRes.json.failures.some(
        (f) => f.id === 'bio_url' && f.message.includes('Cleartext HTTP')
      )
    ).toBe(true);
  });

  it('fetchLiveSnapshot paginates across multiple pages via paging.next (>25 items) and deduplicates media IDs', () => {
    const script = `
      import { pathToFileURL } from 'node:url';
      const mod = await import(pathToFileURL(${JSON.stringify(SCRIPT_PATH)}).href);
      const requestedUrls = [];
      const page1Items = Array.from({ length: 25 }, (_, i) => ({
        id: String(1000 + i),
        timestamp: '2026-12-20T12:00:00+0000',
        media_product_type: 'REELS',
        permalink: 'https://www.instagram.com/reel/Page1Item' + i + '/',
        caption: 'Page 1 caption ' + i,
        is_ai_generated: false,
      }));
      const page2Items = [
        // Overlapping duplicate from page 1 should be deduplicated
        {
          id: '1024',
          timestamp: '2026-12-20T12:00:00+0000',
          media_product_type: 'REELS',
          permalink: 'https://www.instagram.com/reel/Page1Item24/',
          caption: 'Page 1 caption 24',
          is_ai_generated: false,
        },
        ...Array.from({ length: 12 }, (_, i) => ({
          id: String(2000 + i),
          timestamp: '2026-11-15T12:00:00+0000',
          media_product_type: 'REELS',
          permalink: 'https://www.instagram.com/reel/Page2Item' + i + '/',
          caption: 'Page 2 caption ' + i,
          is_ai_generated: false,
        })),
      ];
      const page2Url = 'https://graph.instagram.com/v21.0/29356148547383983/media?limit=25&after=cursor_page_2';
      const mockFetch = async (url) => {
        requestedUrls.push(url);
        if (url === page2Url) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: page2Items,
              paging: { cursors: { before: 'b2', after: 'cursor_end' } },
            }),
          };
        }
        if (url.includes('after=cursor_end')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ data: [] }),
          };
        }
        if (url.includes('/media?')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: page1Items,
              paging: {
                cursors: { before: 'b1', after: 'cursor_page_2' },
                next: page2Url,
              },
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: '29356148547383983',
            username: 'yearly.click',
            website: ${JSON.stringify(CANONICAL_BIO_URL)},
            media_count: 37,
          }),
        };
      };
      const snapshot = await mod.fetchLiveSnapshot({
        accessToken: 'test-token',
        accountId: '29356148547383983',
        fetchImpl: mockFetch,
      });
      console.log(JSON.stringify({ requestedUrls, mediaCount: snapshot.media.length, ids: snapshot.media.map((m) => m.id) }));
    `;
    const proc = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      encoding: 'utf8',
    });
    expect(proc.status).toBe(0);
    const { requestedUrls, mediaCount, ids } = JSON.parse(proc.stdout) as {
      requestedUrls: string[];
      mediaCount: number;
      ids: string[];
    };

    expect(mediaCount).toBe(37);
    expect(new Set(ids).size).toBe(37);
    expect(ids).toContain('1000');
    expect(ids).toContain('2011');
    expect(requestedUrls.some((u) => u.includes('after=cursor_page_2'))).toBe(true);
  });

  it('fetchLiveSnapshot paginates via paging.cursors.after and guards against cyclic URLs and maxPages cap', () => {
    const script = `
      import { pathToFileURL } from 'node:url';
      const mod = await import(pathToFileURL(${JSON.stringify(SCRIPT_PATH)}).href);

      // 1. Cursor-only pagination (no paging.next)
      const cursorUrls = [];
      const cursorFetch = async (url) => {
        cursorUrls.push(url);
        if (url.includes('after=c2')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: [{ id: 'm3', timestamp: '2026-12-20T00:00:00Z' }],
            }),
          };
        }
        if (url.includes('/media?')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: [
                { id: 'm1', timestamp: '2026-12-22T00:00:00Z' },
                { id: 'm2', timestamp: '2026-12-21T00:00:00Z' },
              ],
              paging: { cursors: { after: 'c2' } },
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: '1', username: 'yearly.click', website: '', media_count: 3 }),
        };
      };
      const cursorSnap = await mod.fetchLiveSnapshot({
        accessToken: 'tok',
        accountId: '1',
        fetchImpl: cursorFetch,
      });

      // 2. Cyclic paging.next stops immediately without looping
      let cyclicCalls = 0;
      const cyclicUrl = 'https://graph.instagram.com/v21.0/1/media?after=loop';
      const cyclicFetch = async (url) => {
        if (url.includes('/media')) {
          cyclicCalls += 1;
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: [{ id: 'loop-' + cyclicCalls }],
              paging: { next: cyclicUrl },
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: '1', username: 'yearly.click', website: '', media_count: 2 }),
        };
      };
      const cyclicSnap = await mod.fetchLiveSnapshot({
        accessToken: 'tok',
        accountId: '1',
        fetchImpl: cyclicFetch,
      });

      // 3. maxPages cap stops unbounded unique paging.next chains
      let boundedCalls = 0;
      const boundedFetch = async (url) => {
        if (url.includes('/media')) {
          boundedCalls += 1;
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: [{ id: 'page-' + boundedCalls }],
              paging: { next: 'https://graph.instagram.com/v21.0/1/media?page=' + (boundedCalls + 1) },
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: '1', username: 'yearly.click', website: '', media_count: 100 }),
        };
      };
      const boundedSnap = await mod.fetchLiveSnapshot({
        accessToken: 'tok',
        accountId: '1',
        fetchImpl: boundedFetch,
        maxPages: 3,
      });

      console.log(JSON.stringify({
        cursorIds: cursorSnap.media.map((m) => m.id),
        cursorUrls,
        cyclicCalls,
        cyclicCount: cyclicSnap.media.length,
        boundedCalls,
        boundedCount: boundedSnap.media.length,
      }));
    `;
    const proc = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      encoding: 'utf8',
    });
    expect(proc.status).toBe(0);
    const out = JSON.parse(proc.stdout) as {
      cursorIds: string[];
      cursorUrls: string[];
      cyclicCalls: number;
      cyclicCount: number;
      boundedCalls: number;
      boundedCount: number;
    };

    expect(out.cursorIds).toEqual(['m1', 'm2', 'm3']);
    expect(out.cursorUrls.some((u) => u.includes('&after=c2'))).toBe(true);
    expect(out.cyclicCalls).toBe(2); // initial page + cyclicUrl once, then stopped
    expect(out.cyclicCount).toBe(2);
    expect(out.boundedCalls).toBe(3);
    expect(out.boundedCount).toBe(3);
  });

  it('fails with exit code 1 and setup instructions under --require-live when IG_ACCESS_TOKEN is empty', () => {
    const registryPath = writeTempFile('clean-require-live.md', buildRegistryFixture());

    // Plain-text CLI mode
    const textProc = spawnSync(
      process.execPath,
      [SCRIPT_PATH, '--registry', registryPath, '--now', '2026-12-28', '--require-live'],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          IG_ACCESS_TOKEN: '',
          IG_ACCOUNT_ID: '',
        },
      }
    );
    expect(textProc.status).toBe(1);
    const combinedText = `${textProc.stdout}\n${textProc.stderr}`;
    expect(combinedText).toContain('IG_ACCESS_TOKEN');
    expect(combinedText).toContain('IG_ACCOUNT_ID');
    expect(combinedText).toContain('29356148547383983');

    // JSON CLI mode
    const jsonRes = runCheck(['--registry', registryPath, '--now', '2026-12-28', '--require-live']);
    expect(jsonRes.status).toBe(1);
    expect(jsonRes.json.ok).toBe(false);
    expect(
      jsonRes.json.failures.some(
        (f) =>
          f.id === 'live_credentials' &&
          f.message.includes('IG_ACCESS_TOKEN') &&
          f.message.includes('IG_ACCOUNT_ID')
      )
    ).toBe(true);

    // Passing --snapshot satisfies --require-live even without IG_ACCESS_TOKEN
    const snapshotPath = writeTempFile(
      'snapshot-require-live.json',
      JSON.stringify({
        website: CANONICAL_BIO_URL,
        media_count: 3,
        latest_post_timestamp: '2026-12-20T18:00:00Z',
      })
    );
    const snapRes = runCheck([
      '--registry',
      registryPath,
      '--snapshot',
      snapshotPath,
      '--now',
      '2026-12-28',
      '--require-live',
    ]);
    expect(snapRes.status).toBe(0);
    expect(snapRes.json.ok).toBe(true);
  });
});

interface DraftValidationResult {
  ok: boolean;
  passedCount: number;
  failedCount: number;
  checks: HygieneCheckItem[];
  failures: HygieneCheckItem[];
}

function runDraftValidator(args: string[]): {
  status: number | null;
  stdout: string;
  stderr: string;
  json: DraftValidationResult;
} {
  const proc = spawnSync(process.execPath, [DRAFT_VALIDATOR_PATH, ...args, '--json'], {
    encoding: 'utf8',
  });
  const parsed = JSON.parse(proc.stdout) as DraftValidationResult;
  return { status: proc.status, stdout: proc.stdout, stderr: proc.stderr, json: parsed };
}

describe('scripts/validate-instagram-draft.mjs', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-ig-draft-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function writeTempFile(name: string, content: string): string {
    const filePath = path.join(tmpDir, name);
    fs.writeFileSync(filePath, content, 'utf8');
    return filePath;
  }

  const COMPLIANT_CAPTION =
    'When she asks what day Tuesday is and Google Calendar saves your life.\n\nSave this before your next anniversary or send it to a friend who always forgets: https://yearly.click/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=tuesday_rescue';

  it('passes for a compliant standalone non-AI draft via CLI flags and via --draft JSON file', () => {
    const registryPath = writeTempFile('registry.md', buildRegistryFixture());

    const cliRes = runDraftValidator([
      '--registry',
      registryPath,
      '--duration',
      '21s',
      '--visual-source',
      'Native iOS capture + Pexels B-roll',
      '--caption',
      COMPLIANT_CAPTION,
    ]);
    expect(cliRes.status).toBe(0);
    expect(cliRes.json.ok).toBe(true);
    expect(cliRes.json.failedCount).toBe(0);
    expect(cliRes.json.passedCount).toBe(6);

    const draftJsonPath = writeTempFile(
      'draft.json',
      JSON.stringify({
        caption: COMPLIANT_CAPTION,
        duration_seconds: 18,
        visual_source: 'Local studio export + Mixkit B-roll',
        is_ai_generated: false,
      })
    );
    const fileRes = runDraftValidator(['--registry', registryPath, '--draft', draftJsonPath]);
    expect(fileRes.status).toBe(0);
    expect(fileRes.json.ok).toBe(true);
    expect(fileRes.json.failedCount).toBe(0);
  });

  it('fails when draft caption duplicates a historical verbatim caption or logged Reel opening line', () => {
    const registryPath = writeTempFile('registry.md', buildRegistryFixture());

    // Exact verbatim match against Section 4 caption
    const verbatimDup = runDraftValidator([
      '--registry',
      registryPath,
      '--duration',
      '22',
      '--visual-source',
      'Native iOS capture + Pexels B-roll',
      '--caption',
      'Zero forms. Zero stress. 100% of the emotional credit.',
    ]);
    expect(verbatimDup.status).toBe(1);
    expect(verbatimDup.json.failures.some((f) => f.id === 'unique_caption')).toBe(true);

    // Opening-line match against Section 5 published Reel
    const publishedOpeningDup = runDraftValidator([
      '--registry',
      registryPath,
      '--duration',
      '22',
      '--visual-source',
      'Native iOS capture + Pexels B-roll',
      '--caption',
      'Wait why did flowers just arrive on Tuesday?\n\nSave this: https://yearly.click/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=dup_hook',
    ]);
    expect(publishedOpeningDup.status).toBe(1);
    expect(
      publishedOpeningDup.json.failures.some(
        (f) => f.id === 'unique_caption' && f.message.includes('Section 5')
      )
    ).toBe(true);

    // Opening-line match against live repo registry's logged DhoECsDROTh Reel
    const repoRegistryPath = path.join(
      ROOT_DIR,
      'marketing-kit',
      'instagram-reels-caption-registry.md'
    );
    const dhoDup = runDraftValidator([
      '--registry',
      repoRegistryPath,
      '--duration',
      '22',
      '--visual-source',
      'Native iOS capture + Pexels B-roll',
      '--caption',
      '14 Zoom calls deep and Ava still got her roses and peruvian lilies on time. 🌹\n\nSave this: https://yearly.click/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=zoom_dup',
    ]);
    expect(dhoDup.status).toBe(1);
    expect(
      dhoDup.json.failures.some(
        (f) => f.id === 'unique_caption' && f.message.includes('DhoECsDROTh')
      )
    ).toBe(true);
  });

  it('fails when Share/Save CTA is missing', () => {
    const registryPath = writeTempFile('registry.md', buildRegistryFixture());

    const res = runDraftValidator([
      '--registry',
      registryPath,
      '--duration',
      '22',
      '--visual-source',
      'Native iOS capture + Pexels B-roll',
      '--caption',
      'Never forget an anniversary again with Google Calendar alerts. https://yearly.click/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=no_cta',
    ]);
    expect(res.status).toBe(1);
    expect(res.json.failures.map((f) => f.id)).toEqual(['share_save_cta']);
  });

  it('fails on cleartext HTTP links and missing UTM parameters with exact diagnostics', () => {
    const registryPath = writeTempFile('registry.md', buildRegistryFixture());

    // Cleartext http:// link
    const httpRes = runDraftValidator([
      '--registry',
      registryPath,
      '--duration',
      '22',
      '--visual-source',
      'Native iOS capture + Pexels B-roll',
      '--caption',
      'Send this to your partner! http://yearly.click/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=http_fail',
    ]);
    expect(httpRes.status).toBe(1);
    expect(
      httpRes.json.failures.some(
        (f) => f.id === 'https_quiz_utm' && f.message.includes('Cleartext HTTP')
      )
    ).toBe(true);

    // Missing utm_medium and utm_campaign
    const missingUtmRes = runDraftValidator([
      '--registry',
      registryPath,
      '--duration',
      '22',
      '--visual-source',
      'Native iOS capture + Pexels B-roll',
      '--caption',
      'Save this before your next anniversary: https://yearly.click/quiz/?utm_source=instagram',
    ]);
    expect(missingUtmRes.status).toBe(1);
    expect(
      missingUtmRes.json.failures.some(
        (f) =>
          f.id === 'https_quiz_utm' &&
          f.message.includes('utm_medium') &&
          f.message.includes('utm_campaign')
      )
    ).toBe(true);
  });

  it('fails on unapproved AI flags or AI video generators unless --creative-test is explicitly set', () => {
    const registryPath = writeTempFile('registry.md', buildRegistryFixture());

    // Unapproved is_ai_generated=true
    const aiFlagRes = runDraftValidator([
      '--registry',
      registryPath,
      '--duration',
      '22',
      '--visual-source',
      'Native iOS capture + Pexels B-roll',
      '--is-ai-generated',
      '--caption',
      COMPLIANT_CAPTION,
    ]);
    expect(aiFlagRes.status).toBe(1);
    expect(aiFlagRes.json.failures.map((f) => f.id)).toEqual(['non_ai_visual_source']);

    // Disallowed AI visual generator in --visual-source
    const klingRes = runDraftValidator([
      '--registry',
      registryPath,
      '--duration',
      '22',
      '--visual-source',
      'Kling AI video + CapCut captions',
      '--caption',
      COMPLIANT_CAPTION,
    ]);
    expect(klingRes.status).toBe(1);
    expect(
      klingRes.json.failures.some(
        (f) => f.id === 'non_ai_visual_source' && f.message.includes('Kling AI')
      )
    ).toBe(true);

    // Explicit --creative-test exemption passes
    const creativeTestRes = runDraftValidator([
      '--registry',
      registryPath,
      '--duration',
      '22',
      '--visual-source',
      'Kling AI video (logged A/B test)',
      '--is-ai-generated',
      '--creative-test',
      '--caption',
      COMPLIANT_CAPTION,
    ]);
    expect(creativeTestRes.status).toBe(0);
    expect(creativeTestRes.json.ok).toBe(true);
  });

  it('enforces 18-26s runtime and standalone story format unless --all-parts-ready is passed', () => {
    const registryPath = writeTempFile('registry.md', buildRegistryFixture());

    // Too short (< 18s)
    const shortRes = runDraftValidator([
      '--registry',
      registryPath,
      '--duration',
      '12',
      '--visual-source',
      'Native iOS capture + Pexels B-roll',
      '--caption',
      COMPLIANT_CAPTION,
    ]);
    expect(shortRes.status).toBe(1);
    expect(shortRes.json.failures.map((f) => f.id)).toEqual(['duration_range']);

    // Too long (> 26s)
    const longRes = runDraftValidator([
      '--registry',
      registryPath,
      '--duration',
      '32',
      '--visual-source',
      'Native iOS capture + Pexels B-roll',
      '--caption',
      COMPLIANT_CAPTION,
    ]);
    expect(longRes.status).toBe(1);
    expect(longRes.json.failures.map((f) => f.id)).toEqual(['duration_range']);

    // Multi-part cliffhanger [Part 1/4] rejected by default
    const cliffhangerCaption = `[Part 1/4] "The Surprise"\n\n${COMPLIANT_CAPTION}`;
    const cliffRes = runDraftValidator([
      '--registry',
      registryPath,
      '--duration',
      '26',
      '--visual-source',
      'Native iOS capture + Pexels B-roll',
      '--caption',
      cliffhangerCaption,
    ]);
    expect(cliffRes.status).toBe(1);
    expect(cliffRes.json.failures.map((f) => f.id)).toEqual(['standalone_story']);

    // Multi-part allowed when --all-parts-ready is confirmed
    const allPartsRes = runDraftValidator([
      '--registry',
      registryPath,
      '--duration',
      '26',
      '--visual-source',
      'Native iOS capture + Pexels B-roll',
      '--all-parts-ready',
      '--caption',
      cliffhangerCaption,
    ]);
    expect(allPartsRes.status).toBe(0);
    expect(allPartsRes.json.ok).toBe(true);
  });
});
