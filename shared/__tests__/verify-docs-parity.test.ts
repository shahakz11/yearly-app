import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const PARITY_SCRIPT = path.join(REPO_ROOT, 'scripts', 'verify-docs-parity.mjs');
const DOCS_DIR = path.join(REPO_ROOT, 'docs');

function runParityScript(docsDir: string) {
  return spawnSync(process.execPath, [PARITY_SCRIPT, '--docs-dir', docsDir], {
    encoding: 'utf8',
  });
}

function createTempDocsCopy(): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-docs-parity-'));
  const files = [
    'index.html',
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
    expect(res.stdout).toContain('all 9 public HTML pages load assets/analytics.js');
    expect(res.stdout).toContain('docs/privacy.html discloses active gtag.js ID G-2KK154DBE3');
    expect(res.stdout).toContain('docs/privacy.html discloses active gtag.js ID AW-18531225974');
    expect(res.stdout).toContain('docs/privacy.html explicitly discloses Google Consent Mode v2');
  });

  it('exits non-zero when a public page is missing assets/analytics.js', () => {
    const tmpDir = createTempDocsCopy();
    tempDirs.push(tmpDir);

    const termsPath = path.join(tmpDir, 'terms.html');
    const html = fs.readFileSync(termsPath, 'utf8');
    fs.writeFileSync(
      termsPath,
      html.replace('<script src="assets/analytics.js"></script>', ''),
      'utf8'
    );

    const res = runParityScript(tmpDir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain(
      'public HTML page(s) missing assets/analytics.js include: terms.html'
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
      '`calendar.calendarlist.readonly` (plus extension permissions `storage`, `identity`, `alarms`)',
      '(plus extension permissions `storage`, `tabs`, `identity`, `alarms`)'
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
});
