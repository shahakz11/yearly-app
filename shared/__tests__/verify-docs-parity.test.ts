import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const PARITY_SCRIPT = path.join(REPO_ROOT, 'scripts', 'verify-docs-parity.mjs');
const DOCS_DIR = path.join(REPO_ROOT, 'docs');

function runParityScript(docsDir: string, repoRoot?: string) {
  const args = [PARITY_SCRIPT, '--docs-dir', docsDir];
  if (repoRoot) {
    args.push('--repo-root', repoRoot);
  }
  return spawnSync(process.execPath, args, {
    encoding: 'utf8',
  });
}

function createTempRepoCopy(): string {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-repo-parity-'));
  const files = [
    'README.md',
    'extension/manifest.json',
    'gas/appsscript.json',
    'gas/AddOn.js',
    'gas/ReminderHelper.js',
    'shared/CoreEngine.js',
    'marketing-kit/cws-store-listing.md',
    'marketing-kit/gwm-store-listing.md',
    'internal-docs/OAUTH_SCOPE_JUSTIFICATION.md',
  ];
  for (const rel of files) {
    const src = path.join(REPO_ROOT, rel);
    const dst = path.join(tmpRepo, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
  return tmpRepo;
}

function createTempDocsCopy(): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-docs-parity-'));
  const files = [
    'index.html',
    'about.html',
    'support.html',
    'privacy.html',
    'terms.html',
    'quiz/index.html',
    'google-calendar-birthday-reminders/index.html',
    'send-flowers-from-google-calendar/index.html',
    'how-to-never-forget-birthdays/index.html',
    'yearly-vs-calendar-reminders-and-florists/index.html',
    'sitemap.xml',
    'llms.txt',
    'llms-full.txt',
    'assets/analytics.js',
    'assets/quiz.js',
  ];
  for (const rel of files) {
    const src = path.join(DOCS_DIR, rel);
    const dst = path.join(tmpDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
  return tmpDir;
}

describe('verify-docs-parity.mjs', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exits with status 0 on the reconciled docs/ directory', () => {
    const res = runParityScript(DOCS_DIR);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain(
      'docs/support.html: all 12 FAQPage JSON-LD entries match visible <details> verbatim'
    );
    expect(res.stdout).toContain('all 10 public HTML pages load assets/analytics.js');
    expect(res.stdout).toContain('docs/privacy.html discloses active gtag.js ID G-2KK154DBE3');
    expect(res.stdout).toContain('docs/privacy.html discloses active gtag.js ID AW-18531225974');
    expect(res.stdout).toContain('docs/privacy.html explicitly discloses Google Consent Mode v2');
    expect(res.stdout).toContain(
      'marketing-kit/gwm-store-listing.md: Section 1 App Title ("Yearly") matches gas/appsscript.json addOns.common.name ("Yearly") and complies with Google Workspace Marketplace naming policy'
    );
    expect(res.stdout).toContain(
      'marketing-kit/gwm-store-listing.md Section 4 vs gas/appsscript.json: exact 1-to-1 parity (6 scopes)'
    );
    expect(res.stdout).toContain(
      'marketing-kit/gwm-store-listing.md: Section 4 declared scope count matches gas/appsscript.json (6)'
    );
    expect(res.stdout).toContain(
      'marketing-kit/gwm-store-listing.md: Section 5 declared scope count matches gas/appsscript.json (6)'
    );
    expect(res.stdout).toContain(
      'marketing-kit/gwm-store-listing.md: contains no stale 30-day sync window claims'
    );
    expect(res.stdout).toContain(
      'internal-docs/OAUTH_SCOPE_JUSTIFICATION.md: contains no stale 30-day sync window claims'
    );
    expect(res.stdout).toContain(
      'marketing-kit/gwm-store-listing.md: all 3 referenced gas/ and shared/ source path(s) exist'
    );
    expect(res.stdout).toContain(
      'internal-docs/OAUTH_SCOPE_JUSTIFICATION.md: all 3 referenced gas/ and shared/ source path(s) exist'
    );
  });

  it('exits non-zero when a public page is missing assets/analytics.js', () => {
    const tmpDir = createTempDocsCopy();
    tempDirs.push(tmpDir);

    const termsPath = path.join(tmpDir, 'terms.html');
    const html = fs.readFileSync(termsPath, 'utf8');
    fs.writeFileSync(
      termsPath,
      html.replace('<script src="assets/analytics.js" defer></script>', ''),
      'utf8'
    );

    const res = runParityScript(tmpDir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'public HTML page(s) missing assets/analytics.js include: terms.html'
    );
  });

  it('exits non-zero when a public page loads assets/analytics.js without defer or async', () => {
    const tmpDir = createTempDocsCopy();
    tempDirs.push(tmpDir);

    const termsPath = path.join(tmpDir, 'terms.html');
    const html = fs.readFileSync(termsPath, 'utf8');
    const mutated = html.replace(
      '<script src="assets/analytics.js" defer></script>',
      '<script src="assets/analytics.js"></script>'
    );
    expect(mutated).not.toBe(html);
    fs.writeFileSync(termsPath, mutated, 'utf8');

    const res = runParityScript(tmpDir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'public HTML page(s) load assets/analytics.js without defer or async: terms.html'
    );
  });

  it('exits non-zero when a public page omits the googletagmanager.com preconnect hint', () => {
    const tmpDir = createTempDocsCopy();
    tempDirs.push(tmpDir);

    const termsPath = path.join(tmpDir, 'terms.html');
    const html = fs.readFileSync(termsPath, 'utf8');
    const mutated = html.replace(
      '<link rel="preconnect" href="https://www.googletagmanager.com">',
      ''
    );
    expect(mutated).not.toBe(html);
    fs.writeFileSync(termsPath, mutated, 'utf8');

    const res = runParityScript(tmpDir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'public HTML page(s) missing https://www.googletagmanager.com preconnect hint: terms.html'
    );
  });

  it('exits non-zero when a public page places async gtag.js before the inline consent bootstrap', () => {
    const tmpDir = createTempDocsCopy();
    tempDirs.push(tmpDir);

    const termsPath = path.join(tmpDir, 'terms.html');
    const html = fs.readFileSync(termsPath, 'utf8');
    const gtagTag =
      '<script async src="https://www.googletagmanager.com/gtag/js?id=G-2KK154DBE3"></script>';
    const mutated = html
      .replace(gtagTag, '')
      .replace(
        '<script src="assets/analytics.js" defer></script>',
        `${gtagTag}\n  <script src="assets/analytics.js" defer></script>`
      );
    expect(mutated).not.toBe(html);
    fs.writeFileSync(termsPath, mutated, 'utf8');

    const res = runParityScript(tmpDir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'public HTML page(s) have invalid inline Consent Mode v2 bootstrap placement relative to stylesheets or async gtag.js: terms.html'
    );
  });

  it('exits non-zero when gwm-release-flag.js or install-cta.js omits defer on a public page', () => {
    const tmpDir = createTempDocsCopy();
    tempDirs.push(tmpDir);

    const termsPath = path.join(tmpDir, 'terms.html');
    const html = fs.readFileSync(termsPath, 'utf8');
    const mutated = html.replace(
      '<script src="assets/install-cta.js" defer></script>',
      '<script src="assets/install-cta.js"></script>'
    );
    expect(mutated).not.toBe(html);
    fs.writeFileSync(termsPath, mutated, 'utf8');

    const res = runParityScript(tmpDir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'public HTML page(s) missing defer or valid ordering on gwm-release-flag.js / install-cta.js: terms.html'
    );
  });

  it('exits non-zero when FAQPage JSON-LD diverges from visible <details> text', () => {
    const tmpDir = createTempDocsCopy();
    tempDirs.push(tmpDir);

    const supportPath = path.join(tmpDir, 'support.html');
    const html = fs.readFileSync(supportPath, 'utf8');
    const mutated = html.replace(
      'This ensures fresh flowers and supports local florists.',
      'This ensures fresh flowers and supports local florists everywhere.'
    );
    expect(mutated).not.toBe(html);
    fs.writeFileSync(supportPath, mutated, 'utf8');

    const res = runParityScript(tmpDir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('docs/support.html FAQ Q6 answer mismatch');
  });

  it('exits non-zero when an undisclosed gtag.js script appears on a public page', () => {
    const tmpDir = createTempDocsCopy();
    tempDirs.push(tmpDir);

    const termsPath = path.join(tmpDir, 'terms.html');
    const html = fs.readFileSync(termsPath, 'utf8');
    const mutated = html.replace(
      '</head>',
      '<script async src="https://www.googletagmanager.com/gtag/js?id=AW-99999999999"></script>\n</head>'
    );
    fs.writeFileSync(termsPath, mutated, 'utf8');

    const res = runParityScript(tmpDir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'docs/privacy.html does not disclose active gtag.js ID AW-99999999999'
    );
  });

  it('exits non-zero when privacy.html contains a contradictory zero-tracking-pixels claim while gtag.js is active', () => {
    const tmpDir = createTempDocsCopy();
    tempDirs.push(tmpDir);

    const indexPath = path.join(tmpDir, 'index.html');
    const indexHtml = fs.readFileSync(indexPath, 'utf8');
    fs.writeFileSync(
      indexPath,
      indexHtml.replace(
        '</head>',
        '<script async src="https://www.googletagmanager.com/gtag/js?id=AW-18531225974"></script>\n</head>'
      ),
      'utf8'
    );

    const privacyPath = path.join(tmpDir, 'privacy.html');
    const html = fs.readFileSync(privacyPath, 'utf8');
    const mutated = html.replace(
      '</ul>',
      '<li>No hardcoded administrative tokens or third-party tracking pixels exist within our client extensions or web pages.</li></ul>'
    );
    fs.writeFileSync(privacyPath, mutated, 'utf8');

    const res = runParityScript(tmpDir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('contradictory zero-tracking-pixels-on-web-pages claim');
  });

  it('exits non-zero when banned obsolete terms appear in docs/', () => {
    const tmpDir = createTempDocsCopy();
    tempDirs.push(tmpDir);

    const privacyPath = path.join(tmpDir, 'privacy.html');
    const html = fs.readFileSync(privacyPath, 'utf8');
    const mutated = html.replace(
      '</body>',
      '<p>Logged to CelebrationLog via Gemini with Amazon gift cards.</p></body>'
    );
    fs.writeFileSync(privacyPath, mutated, 'utf8');

    const res = runParityScript(tmpDir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('CelebrationLog');
    expect(res.stderr).toContain('Gemini API');
    expect(res.stderr).toContain('Amazon gift card brand');
  });

  it('exits non-zero when a canonical sitemap URL is omitted from llms.txt or llms-full.txt', () => {
    const tmpDir = createTempDocsCopy();
    tempDirs.push(tmpDir);

    const llmsPath = path.join(tmpDir, 'llms.txt');
    const content = fs.readFileSync(llmsPath, 'utf8');
    const mutated = content.replace(
      'https://yearly.click/google-calendar-birthday-reminders/',
      'https://yearly.click/removed/'
    );
    expect(mutated).not.toBe(content);
    fs.writeFileSync(llmsPath, mutated, 'utf8');

    const res = runParityScript(tmpDir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('docs/llms.txt: missing canonical sitemap URL(s)');
    expect(res.stderr).toContain('https://yearly.click/google-calendar-birthday-reminders/');
  });

  it('exits non-zero when llms-full.txt claims undeclared tabs permission or omits manifest scopes', () => {
    const tmpDir = createTempDocsCopy();
    tempDirs.push(tmpDir);

    const llmsFullPath = path.join(tmpDir, 'llms-full.txt');
    const content = fs.readFileSync(llmsFullPath, 'utf8');
    const mutated = content.replace(
      '`calendar.calendarlist.readonly` (plus extension permissions `storage`, `identity`, `alarms`, and optional `notifications`)',
      '(plus extension permissions `storage`, `tabs`, `identity`, `alarms`, and optional `notifications`)'
    );
    expect(mutated).not.toBe(content);
    fs.writeFileSync(llmsFullPath, mutated, 'utf8');

    const res = runParityScript(tmpDir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('undeclared Chrome Extension "tabs" permission');
    expect(res.stderr).toContain('calendar.calendarlist.readonly');
  });

  it('exits non-zero when privacy.html OAuth scopes or scope count drift from manifests', () => {
    const tmpDir = createTempDocsCopy();
    tempDirs.push(tmpDir);

    const privacyPath = path.join(tmpDir, 'privacy.html');
    const html = fs.readFileSync(privacyPath, 'utf8');
    const mutated = html
      .replaceAll(
        'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
        'https://www.googleapis.com/auth/calendar.readonly'
      )
      .replace('only the 6 OAuth scopes', 'only the 9 OAuth scopes');
    expect(mutated).not.toBe(html);
    fs.writeFileSync(privacyPath, mutated, 'utf8');

    const res = runParityScript(tmpDir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('states stale OAuth scope count (9) instead of 6');
    expect(res.stderr).toContain('Section 3.2 Chrome Extension permissions diverge');
  });

  it('exits non-zero when a subpage re-declares #app SoftwareApplication fields instead of @id only', () => {
    const tmpDir = createTempDocsCopy();
    tempDirs.push(tmpDir);

    const subpagePath = path.join(tmpDir, 'google-calendar-birthday-reminders', 'index.html');
    const html = fs.readFileSync(subpagePath, 'utf8');
    const mutated = html.replace(
      '"about": {\n          "@id": "https://yearly.click/#app"\n        }',
      '"about": {\n          "@type": "SoftwareApplication",\n          "@id": "https://yearly.click/#app",\n          "name": "Yearly"\n        }'
    );
    expect(mutated).not.toBe(html);
    fs.writeFileSync(subpagePath, mutated, 'utf8');

    const res = runParityScript(tmpDir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('re-declares https://yearly.click/#app with non-@id field(s)');
  });

  it('exits non-zero when an extra/stale OAuth scope is added to marketing-kit/gwm-store-listing.md', () => {
    const tmpRepo = createTempRepoCopy();
    tempDirs.push(tmpRepo);

    const gwmPath = path.join(tmpRepo, 'marketing-kit', 'gwm-store-listing.md');
    const content = fs.readFileSync(gwmPath, 'utf8');
    const mutated = content.replace(
      '| 6 | `https://www.googleapis.com/auth/script.scriptapp`',
      '| 6 | `https://www.googleapis.com/auth/script.external_request` | [x] | [ ] Verify | [ ] Verify | Extra stale scope |\n| 7 | `https://www.googleapis.com/auth/script.scriptapp`'
    );
    expect(mutated).not.toBe(content);
    fs.writeFileSync(gwmPath, mutated, 'utf8');

    const res = runParityScript(DOCS_DIR, tmpRepo);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'marketing-kit/gwm-store-listing.md Section 4 vs gas/appsscript.json: extra/stale: https://www.googleapis.com/auth/script.external_request'
    );
  });

  it('exits non-zero when a required OAuth scope is removed from marketing-kit/gwm-store-listing.md', () => {
    const tmpRepo = createTempRepoCopy();
    tempDirs.push(tmpRepo);

    const gwmPath = path.join(tmpRepo, 'marketing-kit', 'gwm-store-listing.md');
    const content = fs.readFileSync(gwmPath, 'utf8');
    const mutated = content.replace(
      /^\| 2 \| `https:\/\/www\.googleapis\.com\/auth\/calendar\.calendarlist\.readonly`.*\r?\n/m,
      ''
    );
    expect(mutated).not.toBe(content);
    fs.writeFileSync(gwmPath, mutated, 'utf8');

    const res = runParityScript(DOCS_DIR, tmpRepo);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'marketing-kit/gwm-store-listing.md Section 4 vs gas/appsscript.json: missing: https://www.googleapis.com/auth/calendar.calendarlist.readonly'
    );
  });

  it('exits non-zero when declared scope counts in marketing-kit/gwm-store-listing.md Section 4 or Section 5 drift', () => {
    const tmpRepo = createTempRepoCopy();
    tempDirs.push(tmpRepo);

    const gwmPath = path.join(tmpRepo, 'marketing-kit', 'gwm-store-listing.md');
    const content = fs.readFileSync(gwmPath, 'utf8');
    const mutated = content
      .replace('6 Active Scopes', '9 Active Scopes')
      .replace('all 6 scopes above', 'all 9 scopes above');
    expect(mutated).not.toBe(content);
    fs.writeFileSync(gwmPath, mutated, 'utf8');

    const res = runParityScript(DOCS_DIR, tmpRepo);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'marketing-kit/gwm-store-listing.md: Section 4 states stale OAuth scope count (9) instead of 6'
    );
    expect(res.stderr).toContain(
      'marketing-kit/gwm-store-listing.md: Section 5 states stale OAuth scope count (9) instead of 6'
    );
  });

  it('exits non-zero when marketing-kit/gwm-store-listing.md App Title contains forbidden Google names or trademark symbols', () => {
    const tmpRepo = createTempRepoCopy();
    tempDirs.push(tmpRepo);

    const gwmPath = path.join(tmpRepo, 'marketing-kit', 'gwm-store-listing.md');
    const content = fs.readFileSync(gwmPath, 'utf8');
    const mutated = content.replace(
      '| **App Title** | `Yearly` |',
      '| **App Title** | `Yearly for Google Calendar™` |'
    );
    expect(mutated).not.toBe(content);
    fs.writeFileSync(gwmPath, mutated, 'utf8');

    const res = runParityScript(DOCS_DIR, tmpRepo);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'marketing-kit/gwm-store-listing.md: Section 1 App Title contains forbidden trademark symbol'
    );
    expect(res.stderr).toContain(
      'marketing-kit/gwm-store-listing.md: Section 1 App Title contains forbidden Google brand/product name(s) (Google, Calendar)'
    );
  });

  it('exits non-zero when marketing-kit/gwm-store-listing.md App Title exceeds 50 characters', () => {
    const tmpRepo = createTempRepoCopy();
    tempDirs.push(tmpRepo);

    const gwmPath = path.join(tmpRepo, 'marketing-kit', 'gwm-store-listing.md');
    const content = fs.readFileSync(gwmPath, 'utf8');
    const longTitle = 'Yearly - Automated Birthday and Anniversary Gift Reminders';
    expect(longTitle.length).toBeGreaterThan(50);
    const mutated = content.replace(
      '| **App Title** | `Yearly` |',
      `| **App Title** | \`${longTitle}\` |`
    );
    expect(mutated).not.toBe(content);
    fs.writeFileSync(gwmPath, mutated, 'utf8');

    const res = runParityScript(DOCS_DIR, tmpRepo);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      `marketing-kit/gwm-store-listing.md: Section 1 App Title exceeds 50-character Marketplace limit (${longTitle.length} chars)`
    );
  });

  it('exits non-zero when marketing-kit/gwm-store-listing.md App Title does not match gas/appsscript.json addOns.common.name', () => {
    const tmpRepo = createTempRepoCopy();
    tempDirs.push(tmpRepo);

    const gwmPath = path.join(tmpRepo, 'marketing-kit', 'gwm-store-listing.md');
    const content = fs.readFileSync(gwmPath, 'utf8');
    const mutated = content.replace(
      '| **App Title** | `Yearly` |',
      '| **App Title** | `Birthday Reminders Pro` |'
    );
    expect(mutated).not.toBe(content);
    fs.writeFileSync(gwmPath, mutated, 'utf8');

    const res = runParityScript(DOCS_DIR, tmpRepo);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'marketing-kit/gwm-store-listing.md: Section 1 App Title ("Birthday Reminders Pro") does not match gas/appsscript.json addOns.common.name ("Yearly")'
    );
  });

  it('exits non-zero when marketing-kit/gwm-store-listing.md App Title is missing', () => {
    const tmpRepo = createTempRepoCopy();
    tempDirs.push(tmpRepo);

    const gwmPath = path.join(tmpRepo, 'marketing-kit', 'gwm-store-listing.md');
    const content = fs.readFileSync(gwmPath, 'utf8');
    const mutated = content.replace(/^\| \*\*App Title\*\* \|.*\r?\n/m, '');
    expect(mutated).not.toBe(content);
    fs.writeFileSync(gwmPath, mutated, 'utf8');

    const res = runParityScript(DOCS_DIR, tmpRepo);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'marketing-kit/gwm-store-listing.md: Section 1 missing App Title value'
    );
  });

  it('allows a Google-free subtitle starting with addOns.common.name within 50 chars without word-boundary false positives', () => {
    const tmpRepo = createTempRepoCopy();
    tempDirs.push(tmpRepo);

    const gwmPath = path.join(tmpRepo, 'marketing-kit', 'gwm-store-listing.md');
    const content = fs.readFileSync(gwmPath, 'utf8');
    const validSubtitle = 'Yearly - Meeting & Driven Milestone Reminders';
    expect(validSubtitle.length).toBeLessThanOrEqual(50);
    const mutated = content.replace(
      '| **App Title** | `Yearly` |',
      `| **App Title** | \`${validSubtitle}\` |`
    );
    expect(mutated).not.toBe(content);
    fs.writeFileSync(gwmPath, mutated, 'utf8');

    const res = runParityScript(DOCS_DIR, tmpRepo);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain(
      `marketing-kit/gwm-store-listing.md: Section 1 App Title ("${validSubtitle}") matches gas/appsscript.json addOns.common.name ("Yearly") and complies with Google Workspace Marketplace naming policy`
    );
  });

  it('exits non-zero when stale 30-day sync copy appears in HTML pages, quiz.js, llms.txt, or llms-full.txt', () => {
    const tmpDir = createTempDocsCopy();
    tempDirs.push(tmpDir);

    const quizJsPath = path.join(tmpDir, 'assets', 'quiz.js');
    fs.writeFileSync(
      quizJsPath,
      fs
        .readFileSync(quizJsPath, 'utf8')
        .replace('daily 24-hour Chrome sync', 'weekly 30-day sync'),
      'utf8'
    );

    const privacyPath = path.join(tmpDir, 'privacy.html');
    fs.writeFileSync(
      privacyPath,
      fs
        .readFileSync(privacyPath, 'utf8')
        .replace('365-day Workspace scan window', '30-day lookahead'),
      'utf8'
    );

    const llmsPath = path.join(tmpDir, 'llms.txt');
    fs.writeFileSync(
      llmsPath,
      fs
        .readFileSync(llmsPath, 'utf8')
        .replace(
          'daily 24-hour Chrome sync and a 365-day Workspace scan window with opt-in weekly sync',
          'weekly 30-day background sync'
        ),
      'utf8'
    );

    const res = runParityScript(tmpDir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('docs/assets/quiz.js: reminder cadence / sync mismatch');
    expect(res.stderr).toContain('weekly 30-day');
    expect(res.stderr).toContain('docs/privacy.html: reminder cadence / sync mismatch');
    expect(res.stderr).toContain('30-day lookahead');
    expect(res.stderr).toContain('docs/llms.txt: reminder cadence / sync mismatch');
  });

  it('exits non-zero when support.html or llms-full.txt claims a Workspace Add-on identity scope', () => {
    const tmpDir = createTempDocsCopy();
    tempDirs.push(tmpDir);

    const supportPath = path.join(tmpDir, 'support.html');
    const supportHtml = fs.readFileSync(supportPath, 'utf8');
    fs.writeFileSync(
      supportPath,
      supportHtml.replaceAll(
        'narrow Calendar and Apps Script execution scopes',
        'narrow Calendar, identity, and Apps Script execution scopes'
      ),
      'utf8'
    );

    const llmsFullPath = path.join(tmpDir, 'llms-full.txt');
    const llmsFull = fs.readFileSync(llmsFullPath, 'utf8');
    fs.writeFileSync(
      llmsFullPath,
      llmsFull.replace(
        'narrow Calendar and Apps Script execution scopes',
        'narrow Calendar, identity, and Apps Script execution scopes'
      ),
      'utf8'
    );

    const res = runParityScript(tmpDir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'docs/support.html: contains false Google Workspace Add-on identity scope claim'
    );
    expect(res.stderr).toContain(
      'docs/llms-full.txt: contains false Google Workspace Add-on identity scope claim'
    );
  });

  it('exits non-zero when "Free forever tier" appears on a public page', () => {
    const tmpDir = createTempDocsCopy();
    tempDirs.push(tmpDir);

    const quizPath = path.join(tmpDir, 'quiz', 'index.html');
    const quizHtml = fs.readFileSync(quizPath, 'utf8');
    fs.writeFileSync(
      quizPath,
      quizHtml.replace(
        'No credit card needed • 100% free to use',
        'No credit card needed • Free forever tier'
      ),
      'utf8'
    );

    const res = runParityScript(tmpDir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'docs/quiz/index.html: contains banned obsolete term (Free forever tier pricing claim)'
    );
  });

  it('exits non-zero when docs/index.html comparison table exposes raw storage API names', () => {
    const tmpDir = createTempDocsCopy();
    tempDirs.push(tmpDir);

    const indexPath = path.join(tmpDir, 'index.html');
    const indexHtml = fs.readFileSync(indexPath, 'utf8');
    fs.writeFileSync(
      indexPath,
      indexHtml.replace(
        'Saved privately in your browser; zero centralized database',
        '100% client-side in browser (localStorage / chrome.storage.sync); zero centralized database'
      ),
      'utf8'
    );

    const res = runParityScript(tmpDir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'docs/index.html: comparison table exposes raw storage API name(s): localStorage, chrome.storage.sync'
    );
  });

  it('exits non-zero when an optional_permissions entry is omitted from docs/privacy.html', () => {
    const tmpDir = createTempDocsCopy();
    tempDirs.push(tmpDir);

    const privacyPath = path.join(tmpDir, 'privacy.html');
    const html = fs.readFileSync(privacyPath, 'utf8');
    const mutated = html.replace(/\s*<tr>\s*<td[^>]*>notifications<\/td>[\s\S]*?<\/tr>/, '');
    expect(mutated).not.toBe(html);
    fs.writeFileSync(privacyPath, mutated, 'utf8');

    const res = runParityScript(tmpDir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'docs/privacy.html: Section 3.2 Chrome Extension permissions diverge from extension/manifest.json (missing: notifications)'
    );
  });

  it('exits non-zero when an optional_permissions entry is omitted from docs/llms-full.txt', () => {
    const tmpDir = createTempDocsCopy();
    tempDirs.push(tmpDir);

    const llmsFullPath = path.join(tmpDir, 'llms-full.txt');
    const content = fs.readFileSync(llmsFullPath, 'utf8');
    const mutated = content.replace(
      '`storage`, `identity`, `alarms`, and optional `notifications`',
      '`storage`, `identity`, `alarms`'
    );
    expect(mutated).not.toBe(content);
    fs.writeFileSync(llmsFullPath, mutated, 'utf8');

    const res = runParityScript(tmpDir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'docs/llms-full.txt: Chrome Extension row missing item(s) from extension/manifest.json: notifications'
    );
  });

  it('exits non-zero when an optional_permissions entry is omitted from marketing-kit/cws-store-listing.md', () => {
    const tmpRepo = createTempRepoCopy();
    tempDirs.push(tmpRepo);

    const cwsPath = path.join(tmpRepo, 'marketing-kit', 'cws-store-listing.md');
    const content = fs.readFileSync(cwsPath, 'utf8');
    const mutated = content.replace(/^\| `notifications` \|[^\n]*\n/m, '');
    expect(mutated).not.toBe(content);
    fs.writeFileSync(cwsPath, mutated, 'utf8');

    const res = runParityScript(DOCS_DIR, tmpRepo);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'marketing-kit/cws-store-listing.md Section 4 vs extension/manifest.json: missing: notifications'
    );
  });

  it('handles manifests where optional_permissions is absent without crashing', () => {
    const tmpDir = createTempDocsCopy();
    const tmpRepo = createTempRepoCopy();
    tempDirs.push(tmpDir, tmpRepo);

    const manifestPath = path.join(tmpRepo, 'extension', 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    delete manifest.optional_permissions;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

    const privacyPath = path.join(tmpDir, 'privacy.html');
    fs.writeFileSync(
      privacyPath,
      fs
        .readFileSync(privacyPath, 'utf8')
        .replace(/\s*<tr>\s*<td[^>]*>notifications<\/td>[\s\S]*?<\/tr>/, ''),
      'utf8'
    );

    const cwsPath = path.join(tmpRepo, 'marketing-kit', 'cws-store-listing.md');
    fs.writeFileSync(
      cwsPath,
      fs.readFileSync(cwsPath, 'utf8').replace(/^\| `notifications` \|[^\n]*\n/m, ''),
      'utf8'
    );

    const res = runParityScript(tmpDir, tmpRepo);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('(3 permissions, 0 optional permissions, 2 scopes)');
  });

  it('exits non-zero when Marketplace review docs contain stale 30-day sync claims', () => {
    const tmpRepo = createTempRepoCopy();
    tempDirs.push(tmpRepo);

    const gwmPath = path.join(tmpRepo, 'marketing-kit', 'gwm-store-listing.md');
    const gwmContent = fs.readFileSync(gwmPath, 'utf8');
    const mutatedGwm = gwmContent.replace(
      'across a 365-day Workspace scan window',
      'across the next 30 days'
    );
    expect(mutatedGwm).not.toBe(gwmContent);
    fs.writeFileSync(gwmPath, mutatedGwm, 'utf8');

    const oauthPath = path.join(tmpRepo, 'internal-docs', 'OAUTH_SCOPE_JUSTIFICATION.md');
    const oauthContent = fs.readFileSync(oauthPath, 'utf8');
    const mutatedOauth = oauthContent.replace(
      'across a 365-day Workspace scan window',
      'with a 30-day lookahead'
    );
    expect(mutatedOauth).not.toBe(oauthContent);
    fs.writeFileSync(oauthPath, mutatedOauth, 'utf8');

    const res = runParityScript(DOCS_DIR, tmpRepo);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'marketing-kit/gwm-store-listing.md: contains stale sync claim(s): next 30 days'
    );
    expect(res.stderr).toContain(
      'internal-docs/OAUTH_SCOPE_JUSTIFICATION.md: contains stale sync claim(s): 30-day lookahead'
    );
  });

  it('exits non-zero when Marketplace review docs cite deleted source files', () => {
    const tmpRepo = createTempRepoCopy();
    tempDirs.push(tmpRepo);

    const gwmPath = path.join(tmpRepo, 'marketing-kit', 'gwm-store-listing.md');
    const gwmContent = fs.readFileSync(gwmPath, 'utf8');
    const mutatedGwm = gwmContent.replace('`shared/CoreEngine.js`', '`gas/CoreEngine.js`');
    expect(mutatedGwm).not.toBe(gwmContent);
    fs.writeFileSync(gwmPath, mutatedGwm, 'utf8');

    const oauthPath = path.join(tmpRepo, 'internal-docs', 'OAUTH_SCOPE_JUSTIFICATION.md');
    const oauthContent = fs.readFileSync(oauthPath, 'utf8');
    const mutatedOauth = oauthContent
      .replace('`shared/CoreEngine.js`', '`gas/CoreEngine.js`')
      .replace('in `gas/AddOn.js` to scan', 'in `gas/AddOn.js` and `gas/WebApp.js` to scan');
    expect(mutatedOauth).not.toBe(oauthContent);
    fs.writeFileSync(oauthPath, mutatedOauth, 'utf8');

    const res = runParityScript(DOCS_DIR, tmpRepo);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'marketing-kit/gwm-store-listing.md: references missing source file path(s): gas/CoreEngine.js'
    );
    expect(res.stderr).toContain(
      'internal-docs/OAUTH_SCOPE_JUSTIFICATION.md: references missing source file path(s): gas/CoreEngine.js, gas/WebApp.js'
    );
  });
});
