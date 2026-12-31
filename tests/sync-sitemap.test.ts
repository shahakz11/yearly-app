import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SYNC_SITEMAP_SCRIPT = path.resolve(__dirname, '..', 'scripts', 'sync-sitemap.mjs');

describe('scripts/sync-sitemap.mjs', () => {
  it('validates ISO dates, renders XML, and detects drift in a real git repo', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-sitemap-test-'));
    try {
      const docsDir = path.join(tmpDir, 'docs');
      const pages = [
        'index.html',
        'google-calendar-birthday-reminders/index.html',
        'send-flowers-from-google-calendar/index.html',
        'how-to-never-forget-birthdays/index.html',
        'yearly-vs-calendar-reminders-and-florists/index.html',
        'quiz/index.html',
        'support.html',
        'privacy.html',
        'terms.html',
      ];

      for (const rel of pages) {
        const full = path.join(docsDir, rel);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, '<html><body>test</body></html>\n', 'utf8');
      }

      execFileSync('git', ['init'], { cwd: tmpDir, stdio: 'ignore' });
      execFileSync('git', ['config', 'user.email', 'test@yearly.click'], {
        cwd: tmpDir,
        stdio: 'ignore',
      });
      execFileSync('git', ['config', 'user.name', 'Test'], { cwd: tmpDir, stdio: 'ignore' });
      execFileSync('git', ['add', '.'], { cwd: tmpDir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'initial'], {
        cwd: tmpDir,
        stdio: 'ignore',
        env: {
          ...process.env,
          GIT_AUTHOR_DATE: '2026-12-28T12:00:00Z',
          GIT_COMMITTER_DATE: '2026-12-28T12:00:00Z',
        },
      });

      // Run node ESM test harness against the exported functions
      const probe = `
        import { isValidIsoDate, syncSitemap, parseSitemapEntries } from ${JSON.stringify(SYNC_SITEMAP_SCRIPT)};
        const valid = isValidIsoDate('2026-12-30') && !isValidIsoDate('2026-02-30') && !isValidIsoDate('2026-13-01') && !isValidIsoDate('bad');
        const first = syncSitemap({ repoRoot: ${JSON.stringify(tmpDir)}, docsDir: ${JSON.stringify(docsDir)}, check: false });
        const second = syncSitemap({ repoRoot: ${JSON.stringify(tmpDir)}, docsDir: ${JSON.stringify(docsDir)}, check: true });
        const shallow = syncSitemap({ repoRoot: ${JSON.stringify(tmpDir)}, docsDir: ${JSON.stringify(docsDir)}, check: true, isShallow: true });
        console.log(JSON.stringify({ valid, firstCount: first.entries.length, firstDrifted: first.drifted.length, secondDrifted: second.drifted.length, shallowDrifted: shallow.drifted.length, sampleDate: first.entries[0].lastmod }));
      `;
      const out = execFileSync(process.execPath, ['--input-type=module', '-e', probe], {
        encoding: 'utf8',
      }).trim();
      const parsed = JSON.parse(out);

      expect(parsed.valid).toBe(true);
      expect(parsed.firstCount).toBe(9);
      expect(parsed.firstDrifted).toBe(9);
      expect(parsed.secondDrifted).toBe(0);
      expect(parsed.shallowDrifted).toBe(0);
      expect(parsed.sampleDate).toBe('2026-12-28');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
