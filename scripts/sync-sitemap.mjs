#!/usr/bin/env node
/**
 * Synchronizes <lastmod> dates in docs/sitemap.xml from git commit history.
 * Zero external dependencies — runs cleanly in Node.js >= 20.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_DOCS_DIR = path.join(DEFAULT_REPO_ROOT, 'docs');

export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const SITEMAP_URL_FILE_MAP = [
  { url: 'https://yearly.click/', file: 'index.html', publishedAt: '2026-10-04' },
  {
    url: 'https://yearly.click/google-calendar-birthday-reminders/',
    file: 'google-calendar-birthday-reminders/index.html',
    publishedAt: '2026-12-27',
  },
  {
    url: 'https://yearly.click/send-flowers-from-google-calendar/',
    file: 'send-flowers-from-google-calendar/index.html',
    publishedAt: '2026-12-27',
  },
  {
    url: 'https://yearly.click/how-to-never-forget-birthdays/',
    file: 'how-to-never-forget-birthdays/index.html',
    publishedAt: '2026-12-27',
  },
  {
    url: 'https://yearly.click/yearly-vs-calendar-reminders-and-florists/',
    file: 'yearly-vs-calendar-reminders-and-florists/index.html',
    publishedAt: '2026-12-27',
  },
  { url: 'https://yearly.click/quiz/', file: 'quiz/index.html', publishedAt: '2026-10-22' },
  { url: 'https://yearly.click/about.html', file: 'about.html', publishedAt: '2027-01-01' },
  { url: 'https://yearly.click/support.html', file: 'support.html', publishedAt: '2026-10-04' },
  { url: 'https://yearly.click/privacy.html', file: 'privacy.html', publishedAt: '2026-10-04' },
  { url: 'https://yearly.click/terms.html', file: 'terms.html', publishedAt: '2026-10-04' },
];

export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

export function parseSitemapEntries(sitemapXml) {
  const entries = [];
  const urlBlockRe = /<url\b[^>]*>([\s\S]*?)<\/url>/gi;
  let match;
  while ((match = urlBlockRe.exec(String(sitemapXml || ''))) !== null) {
    const block = match[1];
    const locMatch = /<loc>([^<]+)<\/loc>/i.exec(block);
    const lastmodMatch = /<lastmod>([^<]*)<\/lastmod>/i.exec(block);
    entries.push({
      loc: locMatch ? locMatch[1].trim() : '',
      lastmod: lastmodMatch ? lastmodMatch[1].trim() : '',
    });
  }
  return entries;
}

export function renderSitemapXml(entries) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ];
  for (const { url, lastmod } of entries) {
    lines.push('  <url>');
    lines.push(`    <loc>${url}</loc>`);
    lines.push(`    <lastmod>${lastmod}</lastmod>`);
    lines.push('  </url>');
  }
  lines.push('</urlset>');
  return `${lines.join('\n')}\n`;
}

function runGit(args, cwd) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

export function isShallowGitRepo(repoRoot = DEFAULT_REPO_ROOT) {
  const out = runGit(['rev-parse', '--is-shallow-repository'], repoRoot);
  if (out === null) return true;
  return out === 'true';
}

export function hasUncommittedChanges(repoRoot, relPath) {
  const out = runGit(['status', '--porcelain', '--', relPath], repoRoot);
  return typeof out === 'string' && out.length > 0;
}

export function getGitLastModDate(repoRoot, relPath) {
  const out = runGit(['log', '-1', '--format=%cs', '--', relPath], repoRoot);
  return out && isValidIsoDate(out) ? out : null;
}

export function getGitCreatedDate(repoRoot, relPath) {
  const out = runGit(
    ['log', '--diff-filter=A', '--follow', '--format=%cs', '--', relPath],
    repoRoot
  );
  if (!out) return null;
  const lines = out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const earliest = lines[lines.length - 1];
  return earliest && isValidIsoDate(earliest) ? earliest : null;
}

function getFileMtimeIsoDate(filePath) {
  const stat = fs.statSync(filePath);
  return stat.mtime.toISOString().slice(0, 10);
}

export function computeExpectedSitemapEntries(options = {}) {
  const repoRoot = options.repoRoot ? path.resolve(options.repoRoot) : DEFAULT_REPO_ROOT;
  const docsDir = options.docsDir ? path.resolve(options.docsDir) : path.join(repoRoot, 'docs');
  const existingMap = options.existingMap || new Map();
  const shallow =
    typeof options.isShallow === 'boolean' ? options.isShallow : isShallowGitRepo(repoRoot);

  const entries = [];
  for (const { url, file } of SITEMAP_URL_FILE_MAP) {
    const absFile = path.join(docsDir, file);
    const relFromRepo = path.relative(repoRoot, absFile).split(path.sep).join('/');
    let lastmod = null;

    if (shallow) {
      if (fs.existsSync(absFile) && hasUncommittedChanges(repoRoot, relFromRepo)) {
        lastmod = getFileMtimeIsoDate(absFile);
      } else if (existingMap.has(url) && isValidIsoDate(existingMap.get(url))) {
        lastmod = existingMap.get(url);
      } else if (fs.existsSync(absFile)) {
        lastmod = getFileMtimeIsoDate(absFile);
      }
    } else {
      if (fs.existsSync(absFile) && hasUncommittedChanges(repoRoot, relFromRepo)) {
        lastmod = getFileMtimeIsoDate(absFile);
      } else {
        lastmod = getGitLastModDate(repoRoot, relFromRepo);
      }
      if (!lastmod && existingMap.has(url) && isValidIsoDate(existingMap.get(url))) {
        lastmod = existingMap.get(url);
      }
      if (!lastmod && fs.existsSync(absFile)) {
        lastmod = getFileMtimeIsoDate(absFile);
      }
    }

    entries.push({ url, file, lastmod: lastmod || '' });
  }

  return { entries, isShallow: shallow };
}

export function syncSitemap(options = {}) {
  const repoRoot = options.repoRoot ? path.resolve(options.repoRoot) : DEFAULT_REPO_ROOT;
  const docsDir = options.docsDir ? path.resolve(options.docsDir) : path.join(repoRoot, 'docs');
  const check = Boolean(options.check);
  const sitemapPath = path.join(docsDir, 'sitemap.xml');

  const existingXml = fs.existsSync(sitemapPath) ? fs.readFileSync(sitemapPath, 'utf8') : '';
  const existingEntries = parseSitemapEntries(existingXml);
  const existingMap = new Map(existingEntries.map((e) => [e.loc, e.lastmod]));

  const { entries, isShallow } = computeExpectedSitemapEntries({
    repoRoot,
    docsDir,
    existingMap,
    isShallow: options.isShallow,
  });

  let dateModifiedDrift = null;
  let indexDateModifiedChanged = false;
  const homepageEntry = entries.find((e) => e.url === 'https://yearly.click/');
  const indexPath = path.join(docsDir, 'index.html');
  if (homepageEntry && isValidIsoDate(homepageEntry.lastmod) && fs.existsSync(indexPath)) {
    const indexHtml = fs.readFileSync(indexPath, 'utf8');
    const dateModifiedRe = /("dateModified"\s*:\s*")([^"]*)(")/;
    const match = dateModifiedRe.exec(indexHtml);
    if (match && match[2] !== homepageEntry.lastmod) {
      let targetDate = homepageEntry.lastmod;
      if (!check) {
        const updatedIndexHtml = indexHtml.replace(dateModifiedRe, `$1${targetDate}$3`);
        fs.writeFileSync(indexPath, updatedIndexHtml, 'utf8');
        const writtenDate = getFileMtimeIsoDate(indexPath);
        if (writtenDate !== targetDate) {
          targetDate = writtenDate;
          homepageEntry.lastmod = targetDate;
          fs.writeFileSync(
            indexPath,
            indexHtml.replace(dateModifiedRe, `$1${targetDate}$3`),
            'utf8'
          );
        }
        indexDateModifiedChanged = true;
      }
      dateModifiedDrift = {
        current: match[2] || '(missing)',
        expected: targetDate,
      };
    }
  }

  const drifted = [];
  for (const entry of entries) {
    const current = existingMap.get(entry.url) || '';
    if (current !== entry.lastmod) {
      drifted.push({
        url: entry.url,
        file: entry.file,
        current: current || '(missing)',
        expected: entry.lastmod,
      });
    }
  }

  const nextXml = renderSitemapXml(entries);
  const changed = existingXml !== nextXml;

  if (!check && changed) {
    fs.writeFileSync(sitemapPath, nextXml, 'utf8');
  }

  return {
    sitemapPath,
    entries,
    drifted,
    changed,
    dateModifiedDrift,
    indexDateModifiedChanged,
    isShallow,
  };
}

function runCli() {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const outcome = syncSitemap({
    repoRoot: DEFAULT_REPO_ROOT,
    docsDir: DEFAULT_DOCS_DIR,
    check,
  });

  if (outcome.isShallow) {
    console.warn(
      'Warning: Shallow git clone detected; preserving existing valid <lastmod> dates for unmodified files.'
    );
  }

  if (check) {
    let hasDrift = false;
    if (outcome.drifted.length > 0) {
      hasDrift = true;
      console.error('docs/sitemap.xml <lastmod> drift detected:');
      for (const item of outcome.drifted) {
        console.error(`  - ${item.url}: found ${item.current}, expected ${item.expected}`);
      }
    }
    if (outcome.dateModifiedDrift) {
      hasDrift = true;
      console.error(
        `docs/index.html SoftwareApplication.dateModified drift detected: found ${outcome.dateModifiedDrift.current}, expected ${outcome.dateModifiedDrift.expected}`
      );
    }
    if (hasDrift) {
      console.error('Run `npm run sync:sitemap` to update docs/sitemap.xml and docs/index.html.');
      process.exit(1);
    }
    console.log(`docs/sitemap.xml is up to date (${outcome.entries.length} canonical URLs).`);
    return;
  }

  if (outcome.changed) {
    console.log(
      `Updated docs/sitemap.xml (${outcome.drifted.length} <lastmod> date(s) refreshed across ${outcome.entries.length} URLs).`
    );
  } else {
    console.log(`docs/sitemap.xml already up to date (${outcome.entries.length} URLs).`);
  }
  if (outcome.indexDateModifiedChanged && outcome.dateModifiedDrift) {
    console.log(
      `Updated docs/index.html SoftwareApplication.dateModified to ${outcome.dateModifiedDrift.expected}.`
    );
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runCli();
}
