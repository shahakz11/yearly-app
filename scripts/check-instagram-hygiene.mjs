#!/usr/bin/env node
/**
 * Instagram profile & Reels caption registry hygiene verification.
 *
 * Static checks against marketing-kit/instagram-reels-caption-registry.md:
 *   1. Zero unchecked `[ ] ARCHIVE` rows in the manual grid cleanup runbook
 *   2. Canonical HTTPS UTM bio URL configured and checked off in Section 6
 *   3. Zero duplicate verbatim captions in the active log / publishing log
 *   4. At least one logged non-AI Reel published within the last 14 days
 *
 * Optional live check:
 *   - Uses `--snapshot <path>` JSON file when provided, or
 *   - Queries the read-only Instagram Graph API when `IG_ACCESS_TOKEN` is set
 *   - Falls back to static validation without failing when `IG_ACCESS_TOKEN` is absent
 *   - Pass `--require-live` (used by scheduled/manual CI) to fail fast when neither
 *     `--snapshot` nor `IG_ACCESS_TOKEN` is provided
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export const CANONICAL_BIO_URL =
  'https://yearly.click/quiz/?utm_source=instagram&utm_medium=bio&utm_campaign=quiz_funnel';
export const DEFAULT_MAX_DORMANCY_DAYS = 14;
export const DEFAULT_BASELINE_DATE = '2026-12-28';
export const DEFAULT_MAX_MEDIA_PAGES = 20;
export const DEFAULT_REGISTRY_PATH = path.join(
  ROOT_DIR,
  'marketing-kit',
  'instagram-reels-caption-registry.md'
);

function normalizeCell(cell) {
  return cell
    .trim()
    .replace(/^[_*`]+|[_*`]+$/g, '')
    .trim();
}

export function normalizeCaptionText(text) {
  return text.replace(/\r\n/g, '\n').trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizePermalink(url) {
  if (!url || typeof url !== 'string') return '';
  const cleaned = normalizeCell(url).split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase();
  const shortcodeMatch = /\/(?:reel|p)\/([a-z0-9_-]+)$/i.exec(cleaned);
  if (shortcodeMatch) {
    return `instagram:${shortcodeMatch[1].toLowerCase()}`;
  }
  return cleaned;
}

function formatReelRef(reel) {
  return reel?.permalink || reel?.id || 'unknown-reel';
}

function parseBaselineCutoffMs(baselineDate) {
  if (!baselineDate || typeof baselineDate !== 'string') return null;
  const trimmed = baselineDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const ms = Date.parse(`${trimmed}T23:59:59.999Z`);
    return Number.isNaN(ms) ? null : ms;
  }
  return parseIsoDateMs(trimmed);
}

export function hasShareOrSaveCta(caption) {
  if (!caption || typeof caption !== 'string') return false;
  return /\b(share|save|bookmark|send\s+(?:this|it|to)|forward\s+(?:this|it|to)|tag\s+(?:a|your|someone))\b/i.test(
    caption
  );
}

export function hasHttpsQuizUtm(caption) {
  if (!caption || typeof caption !== 'string') return false;
  const urlMatches = caption.match(/https:\/\/[^\s<>)"'`]+/gi);
  if (!urlMatches) return false;

  for (const rawMatch of urlMatches) {
    const cleaned = rawMatch.replace(/[.,!?;:)\]]+$/, '');
    try {
      const parsedUrl = new URL(cleaned);
      const host = parsedUrl.hostname.toLowerCase();
      const pathname = parsedUrl.pathname.toLowerCase();
      const isYearlyHost = host === 'yearly.click' || host === 'www.yearly.click';
      const isQuizPath = pathname === '/quiz' || pathname.startsWith('/quiz/');
      const hasUtms =
        Boolean(parsedUrl.searchParams.get('utm_source')) &&
        Boolean(parsedUrl.searchParams.get('utm_medium')) &&
        Boolean(parsedUrl.searchParams.get('utm_campaign'));
      if (parsedUrl.protocol === 'https:' && isYearlyHost && isQuizPath && hasUtms) {
        return true;
      }
    } catch {
      // Ignore malformed URLs and continue checking remaining matches.
    }
  }
  return false;
}

function parseSection(markdown, headingRegex) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const startIdx = lines.findIndex((line) => headingRegex.test(line));
  if (startIdx === -1) return '';

  const startLevelMatch = /^(#+)\s/.exec(lines[startIdx]);
  const startLevel = startLevelMatch ? startLevelMatch[1].length : 2;

  let endIdx = lines.length;
  for (let i = startIdx + 1; i < lines.length; i += 1) {
    const levelMatch = /^(#+)\s/.exec(lines[i]);
    if (levelMatch && levelMatch[1].length <= startLevel) {
      endIdx = i;
      break;
    }
  }
  return lines.slice(startIdx, endIdx).join('\n');
}

function parseIsoDateMs(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const ms = Date.parse(`${trimmed}T00:00:00Z`);
    return Number.isNaN(ms) ? null : ms;
  }
  const ms = Date.parse(trimmed);
  return Number.isNaN(ms) ? null : ms;
}

function daysBetween(olderMs, newerMs) {
  const diffMs = newerMs - olderMs;
  if (diffMs <= 0) return 0;
  return Math.floor(diffMs / 86_400_000);
}

/**
 * Parse marketing-kit/instagram-reels-caption-registry.md into structured data.
 */
export function parseRegistry(markdown) {
  const normalized = markdown.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');

  // 0. Section 1: Audit Snapshot baseline date (if present)
  const section1 = parseSection(normalized, /^##\s+1\.\s+/);
  const auditSnapshotMatch = /\*\*Audit Snapshot \((\d{4}-\d{2}-\d{2})\):\*\*/i.exec(section1);
  const auditSnapshotDate = auditSnapshotMatch ? auditSnapshotMatch[1] : null;

  // 1. Unchecked archive rows
  const uncheckedArchiveRows = [];
  const checkedArchiveRows = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim().startsWith('|')) continue;
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells.length < 3) continue;
    const actionCell = cells[0];
    if (/\[\s\]\s*(?:\*\*)?ARCHIVE(?:\*\*)?/i.test(actionCell)) {
      uncheckedArchiveRows.push({
        line: i + 1,
        date: normalizeCell(cells[1] || ''),
        mediaId: normalizeCell(cells[2] || ''),
      });
    } else if (/\[[xX]\]\s*(?:\*\*)?ARCHIVE(?:\*\*)?/i.test(actionCell)) {
      checkedArchiveRows.push({
        line: i + 1,
        date: normalizeCell(cells[1] || ''),
        mediaId: normalizeCell(cells[2] || ''),
      });
    }
  }

  // 2. Section 4: Historical Caption Log & Full Verbatim Captions
  const section4 = parseSection(normalized, /^##\s+4\.\s+/);
  const historicalKeepRows = [];
  const historicalArchiveRows = [];
  const s4Lines = section4.split('\n');
  for (const line of s4Lines) {
    if (!line.trim().startsWith('|')) continue;
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells.length < 7) continue;
    if (!/^\d+$/.test(cells[0])) continue;

    const row = {
      index: Number.parseInt(cells[0], 10),
      date: normalizeCell(cells[1]),
      mediaId: normalizeCell(cells[2]),
      permalink: normalizeCell(cells[3]),
      groupTag: normalizeCell(cells[4]),
      gridAction: normalizeCell(cells[5]).toUpperCase(),
      openingLine: cells[6].trim(),
    };
    if (row.gridAction.includes('KEEP')) {
      historicalKeepRows.push(row);
    } else if (row.gridAction.includes('ARCHIVE')) {
      historicalArchiveRows.push(row);
    }
  }

  // Parse Full Verbatim Captions blocks in Section 4 (if present)
  const verbatimCaptions = [];
  const captionBlockRe =
    /####\s+Caption\s+\d+[^\n]*\n-\s+\*\*Posts:\*\*\s*([^\n]+)\n+```(?:text)?\n([\s\S]*?)```/g;
  let capMatch;
  while ((capMatch = captionBlockRe.exec(section4)) !== null) {
    const postsLine = capMatch[1];
    const body = capMatch[2].trim();
    const keepMediaIds = [];
    const postEntryRe = /`([^`]+)`\s*\(([^)]*)\)/g;
    let postMatch;
    while ((postMatch = postEntryRe.exec(postsLine)) !== null) {
      const mediaId = postMatch[1].trim();
      const meta = postMatch[2].toUpperCase();
      if (meta.includes('KEEP')) {
        keepMediaIds.push(mediaId);
      }
    }
    verbatimCaptions.push({
      keepMediaIds,
      body,
      normalizedBody: normalizeCaptionText(body),
    });
  }

  // 3. Section 5: New Reels Publishing Log
  const section5 = parseSection(normalized, /^##\s+5\.\s+/);
  const publishedReels = [];
  for (const line of section5.split('\n')) {
    if (!line.trim().startsWith('|')) continue;
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells.length < 10) continue;
    if (!/^\d+$/.test(cells[0])) continue;

    const publishDate = normalizeCell(cells[1]);
    const permalink = normalizeCell(cells[2]);
    const isAiRaw = normalizeCell(cells[6]).toLowerCase();
    const openingLine = normalizeCell(cells[9]);

    const hasValidDate = /^\d{4}-\d{2}-\d{2}$/.test(publishDate);
    const hasPermalink =
      Boolean(permalink) &&
      permalink.toLowerCase() !== 'pending' &&
      permalink.toLowerCase() !== 'tbd' &&
      permalink !== '—';

    if (hasValidDate && hasPermalink) {
      const format = normalizeCell(cells[3]);
      const visualSource = normalizeCell(cells[5]);
      const aiMeta = `${isAiRaw} ${format} ${visualSource}`;
      const isAiGenerated = /^(yes|true)\b/i.test(isAiRaw);
      const isCreativeTest =
        /\b(?:creative\s*test|ai\s*test)\b/i.test(aiMeta) &&
        !/\b(?:not|no|non)[- ]+(?:a\s+)?(?:creative\s*test|ai\s*test)\b/i.test(aiMeta);
      publishedReels.push({
        index: Number.parseInt(cells[0], 10),
        date: publishDate,
        permalink,
        normalizedPermalink: normalizePermalink(permalink),
        format,
        duration: normalizeCell(cells[4]),
        visualSource,
        isAiRaw,
        isAiGenerated,
        isCreativeTest,
        openingLine,
      });
    }
  }

  // 4. Section 6: Bio Website HTTPS UTM Update
  const section6 = parseSection(normalized, /^##\s+6\.\s+/);
  const bioWithMatch =
    /-\s+\*\*With:\*\*\s*`([^`]+)`/.exec(section6) ||
    /-\s+\*\*With:\*\*\s*(https?:\/\/\S+)/i.exec(section6);
  const bioTargetUrl = bioWithMatch ? bioWithMatch[1].trim() : null;

  const bioUpdatedChecked = /-\s+\[[xX]\]\s+Updated\b[^\n]*bio\s+website/i.test(section6);
  const bioUpdatedUnchecked = /-\s+\[\s\]\s+Updated\b[^\n]*bio\s+website/i.test(section6);

  return {
    auditSnapshotDate,
    uncheckedArchiveRows,
    checkedArchiveRows,
    historicalKeepRows,
    historicalArchiveRows,
    verbatimCaptions,
    publishedReels,
    bioTargetUrl,
    bioUpdatedChecked,
    bioUpdatedUnchecked,
  };
}

/**
 * Evaluate static registry state and optional live Instagram snapshot.
 */
export function evaluateInstagramHygiene({
  registryMarkdown,
  liveSnapshot = null,
  now = new Date(),
  maxDormancyDays = DEFAULT_MAX_DORMANCY_DAYS,
  canonicalBioUrl = CANONICAL_BIO_URL,
  baselineDate = null,
  prGate = false,
}) {
  const nowMs = now instanceof Date ? now.getTime() : parseIsoDateMs(String(now));
  if (nowMs === null) {
    throw new Error(`Invalid reference timestamp: ${now}`);
  }

  const parsed = parseRegistry(registryMarkdown);
  const effectiveBaselineDate = baselineDate || parsed.auditSnapshotDate || DEFAULT_BASELINE_DATE;
  const baselineCutoffMs = parseBaselineCutoffMs(effectiveBaselineDate);
  if (baselineCutoffMs === null) {
    throw new Error(`Invalid baseline date: ${effectiveBaselineDate}`);
  }
  const checks = [];
  const notices = [];

  function addPass(id, message) {
    checks.push({ id, ok: true, message });
  }
  function addFail(id, message) {
    checks.push({ id, ok: false, message });
  }
  function addNotice(message) {
    notices.push(message);
  }

  // Check 1: Zero unchecked `[ ] ARCHIVE` rows
  if (parsed.uncheckedArchiveRows.length > 0) {
    const sampleIds = parsed.uncheckedArchiveRows
      .slice(0, 5)
      .map((r) => r.mediaId || `line:${r.line}`)
      .join(', ');
    const more =
      parsed.uncheckedArchiveRows.length > 5
        ? ` (+${parsed.uncheckedArchiveRows.length - 5} more)`
        : '';
    const archiveMsg = `${parsed.uncheckedArchiveRows.length} unchecked [ ] ARCHIVE row(s) remain in the manual cleanup runbook (${sampleIds}${more}).`;
    if (prGate) {
      addNotice(`Pending manual Instagram app action: ${archiveMsg}`);
    } else {
      addFail('archive_runbook', archiveMsg);
    }
  } else {
    addPass(
      'archive_runbook',
      `Zero unchecked [ ] ARCHIVE rows remain (${parsed.checkedArchiveRows.length} archived).`
    );
  }

  // Check 2: Bio URL is canonical HTTPS UTM URL and checked off
  if (!parsed.bioTargetUrl) {
    addFail(
      'bio_url',
      `Missing target bio website URL in Section 6 (expected ${canonicalBioUrl}).`
    );
  } else if (/^http:\/\//i.test(parsed.bioTargetUrl)) {
    addFail(
      'bio_url',
      `Cleartext HTTP bio URL detected in Section 6: ${parsed.bioTargetUrl} (expected ${canonicalBioUrl}).`
    );
  } else if (parsed.bioTargetUrl !== canonicalBioUrl) {
    addFail(
      'bio_url',
      `Bio target URL mismatch in Section 6: found ${parsed.bioTargetUrl}, expected ${canonicalBioUrl}.`
    );
  } else if (!parsed.bioUpdatedChecked) {
    if (prGate) {
      addPass(
        'bio_url',
        `Bio target URL in Section 6 matches canonical HTTPS UTM URL (${canonicalBioUrl}).`
      );
      addNotice(
        `Pending manual Instagram app action: Bio target URL matches canonical HTTPS UTM URL (${canonicalBioUrl}), but the Instagram app update checkbox in Section 6 is still unchecked.`
      );
    } else {
      addFail(
        'bio_url',
        `Bio target URL matches canonical HTTPS UTM URL (${canonicalBioUrl}), but the Instagram app update checkbox in Section 6 is still unchecked.`
      );
    }
  } else {
    addPass(
      'bio_url',
      `Canonical HTTPS UTM bio URL is configured and checked off (${canonicalBioUrl}).`
    );
  }

  // Check 3: Zero duplicate captions in active log
  const duplicateIssues = [];

  if (parsed.verbatimCaptions.length > 0) {
    const seenNormalizedBodies = new Map();
    for (const entry of parsed.verbatimCaptions) {
      if (entry.keepMediaIds.length > 1) {
        duplicateIssues.push(
          `Verbatim caption shared by ${entry.keepMediaIds.length} KEEP posts (${entry.keepMediaIds.join(', ')})`
        );
      }
      if (entry.keepMediaIds.length > 0) {
        const prev = seenNormalizedBodies.get(entry.normalizedBody);
        if (prev) {
          duplicateIssues.push(
            `Duplicate verbatim caption body between KEEP posts ${prev.join(', ')} and ${entry.keepMediaIds.join(', ')}`
          );
        } else {
          seenNormalizedBodies.set(entry.normalizedBody, entry.keepMediaIds);
        }
      }
    }
  } else {
    // Fallback when registry does not include Full Verbatim Captions section:
    // detect duplicate opening lines among active KEEP rows.
    const seenHistorical = new Map();
    for (const row of parsed.historicalKeepRows) {
      const key = normalizeCaptionText(row.openingLine);
      if (!key) continue;
      if (seenHistorical.has(key)) {
        duplicateIssues.push(
          `Duplicate active caption "${row.openingLine}" on KEEP rows ${seenHistorical.get(key)} and ${row.mediaId}`
        );
      } else {
        seenHistorical.set(key, row.mediaId);
      }
    }
  }

  // Also check Section 5 published Reels for duplicate captions against each other and historical KEEP rows
  const historicalKeepOpenings = new Set(
    parsed.historicalKeepRows.map((r) => normalizeCaptionText(r.openingLine)).filter(Boolean)
  );
  const seenPublishedOpenings = new Map();
  for (const reel of parsed.publishedReels) {
    const key = normalizeCaptionText(reel.openingLine);
    if (!key || key === 'tbd') continue;
    if (seenPublishedOpenings.has(key)) {
      duplicateIssues.push(
        `Duplicate published Reel caption "${reel.openingLine}" (rows #${seenPublishedOpenings.get(key)} and #${reel.index})`
      );
    } else {
      seenPublishedOpenings.set(key, reel.index);
    }
    if (historicalKeepOpenings.has(key)) {
      duplicateIssues.push(
        `Published Reel row #${reel.index} reuses historical KEEP caption "${reel.openingLine}"`
      );
    }
  }

  if (duplicateIssues.length > 0) {
    addFail(
      'duplicate_captions',
      `Duplicate active caption(s) detected: ${duplicateIssues.join('; ')}.`
    );
  } else {
    addPass(
      'duplicate_captions',
      `Zero duplicate captions across ${parsed.historicalKeepRows.length} active historical KEEP posts and ${parsed.publishedReels.length} published Reels.`
    );
  }

  // Check 4: At least one logged non-AI Reel published within the last 14 days
  const nonAiReels = parsed.publishedReels
    .filter((r) => !r.isAiGenerated)
    .map((r) => ({ ...r, dateMs: parseIsoDateMs(r.date) }))
    .filter((r) => r.dateMs !== null)
    .sort((a, b) => b.dateMs - a.dateMs);

  if (nonAiReels.length === 0) {
    const cadenceMsg = `No published non-AI Reel logged in Section 5 (expected at least 1 within the last ${maxDormancyDays} days).`;
    if (prGate) {
      addNotice(`Pending manual Instagram app action: ${cadenceMsg}`);
    } else {
      addFail('non_ai_cadence', cadenceMsg);
    }
  } else {
    const latest = nonAiReels[0];
    const ageDays = daysBetween(latest.dateMs, nowMs);
    if (ageDays > maxDormancyDays) {
      const dormancyMsg = `Latest logged non-AI Reel (${latest.date}, ${latest.permalink}) is ${ageDays} days old (exceeds ${maxDormancyDays}-day dormancy limit).`;
      if (prGate) {
        addNotice(`Pending manual Instagram app action: ${dormancyMsg}`);
      } else {
        addFail('non_ai_cadence', dormancyMsg);
      }
    } else {
      addPass(
        'non_ai_cadence',
        `Latest logged non-AI Reel published ${latest.date} (${ageDays}d ago, within ${maxDormancyDays}d limit).`
      );
    }
  }

  // Optional Check 5: Live Instagram snapshot validation
  const expectedMediaCount = parsed.historicalKeepRows.length + parsed.publishedReels.length;

  if (liveSnapshot) {
    const liveWebsite = typeof liveSnapshot.website === 'string' ? liveSnapshot.website.trim() : '';
    if (!liveWebsite) {
      addFail(
        'live_website',
        `Live Instagram profile website is empty (expected ${canonicalBioUrl}).`
      );
    } else if (/^http:\/\//i.test(liveWebsite)) {
      addFail(
        'live_website',
        `Live Instagram profile uses cleartext HTTP bio URL: ${liveWebsite} (expected ${canonicalBioUrl}).`
      );
    } else if (liveWebsite !== canonicalBioUrl) {
      addFail(
        'live_website',
        `Live Instagram profile website mismatch: found ${liveWebsite}, expected ${canonicalBioUrl}.`
      );
    } else {
      addPass('live_website', `Live Instagram profile website matches ${canonicalBioUrl}.`);
    }

    if (typeof liveSnapshot.media_count === 'number') {
      if (liveSnapshot.media_count !== expectedMediaCount) {
        addFail(
          'live_media_count',
          `Live media_count (${liveSnapshot.media_count}) does not match active registry count (${expectedMediaCount} = ${parsed.historicalKeepRows.length} KEEP + ${parsed.publishedReels.length} new).`
        );
      } else {
        addPass(
          'live_media_count',
          `Live media_count (${liveSnapshot.media_count}) matches active registry count.`
        );
      }
    }

    let latestLiveTimestamp = liveSnapshot.latest_post_timestamp || null;
    if (
      !latestLiveTimestamp &&
      Array.isArray(liveSnapshot.media) &&
      liveSnapshot.media.length > 0
    ) {
      const timestamps = liveSnapshot.media
        .map((m) => m && m.timestamp)
        .filter((ts) => parseIsoDateMs(ts) !== null)
        .sort((a, b) => parseIsoDateMs(b) - parseIsoDateMs(a));
      latestLiveTimestamp = timestamps[0] || null;
    }

    if (latestLiveTimestamp) {
      const latestLiveMs = parseIsoDateMs(latestLiveTimestamp);
      if (latestLiveMs === null) {
        addFail('live_dormancy', `Invalid live latest_post_timestamp: ${latestLiveTimestamp}`);
      } else {
        const liveAgeDays = daysBetween(latestLiveMs, nowMs);
        if (liveAgeDays > maxDormancyDays) {
          addFail(
            'live_dormancy',
            `Live account dormancy is ${liveAgeDays} days (latest post ${latestLiveTimestamp}, limit ${maxDormancyDays} days).`
          );
        } else {
          addPass(
            'live_dormancy',
            `Live account dormancy is ${liveAgeDays} days (latest post ${latestLiveTimestamp}, within ${maxDormancyDays}-day limit).`
          );
        }
      }
    }

    if (Array.isArray(liveSnapshot.media)) {
      const liveReels = liveSnapshot.media.filter(
        (m) =>
          m && (!m.media_product_type || String(m.media_product_type).toUpperCase() === 'REELS')
      );
      const postBaselineReels = liveReels.filter((m) => {
        const tsMs = parseIsoDateMs(m.timestamp);
        return tsMs !== null && tsMs > baselineCutoffMs;
      });

      const publishedByPermalink = new Map();
      for (const row of parsed.publishedReels) {
        if (row.normalizedPermalink) {
          publishedByPermalink.set(row.normalizedPermalink, row);
        }
      }
      const historicalVerbatimSet = new Set(
        parsed.verbatimCaptions.map((v) => v.normalizedBody).filter(Boolean)
      );

      // Gate #1: Unique caption across live media and historical verbatim captions
      const liveCaptionIssues = [];
      const seenLiveCaptions = new Map();
      for (const reel of liveReels) {
        const normCap = typeof reel.caption === 'string' ? normalizeCaptionText(reel.caption) : '';
        if (!normCap) continue;
        const list = seenLiveCaptions.get(normCap) || [];
        list.push(reel);
        seenLiveCaptions.set(normCap, list);
      }
      for (const reel of postBaselineReels) {
        const ref = formatReelRef(reel);
        const normCap = typeof reel.caption === 'string' ? normalizeCaptionText(reel.caption) : '';
        if (!normCap) {
          liveCaptionIssues.push(`${ref} is missing a caption`);
          continue;
        }
        const matchingLive = (seenLiveCaptions.get(normCap) || []).filter(
          (other) =>
            other !== reel &&
            !(reel.id && other.id && String(reel.id) === String(other.id)) &&
            !(
              reel.permalink &&
              other.permalink &&
              normalizePermalink(reel.permalink) === normalizePermalink(other.permalink)
            )
        );
        if (matchingLive.length > 0) {
          liveCaptionIssues.push(
            `${ref} duplicates live caption from ${matchingLive.map(formatReelRef).join(', ')}`
          );
        } else if (historicalVerbatimSet.has(normCap)) {
          liveCaptionIssues.push(`${ref} reuses a historical verbatim caption from Section 4`);
        }
      }
      if (liveCaptionIssues.length > 0) {
        addFail(
          'live_unique_caption',
          `Gate #1 failed for post-baseline live Reel(s): ${liveCaptionIssues.join('; ')}.`
        );
      } else {
        addPass(
          'live_unique_caption',
          `Gate #1 passed: ${postBaselineReels.length} post-baseline live Reel(s) have unique captions.`
        );
      }

      // Gate #2: is_ai_generated must be false unless explicitly logged as a creative test
      const liveAiIssues = [];
      for (const reel of postBaselineReels) {
        if (reel.is_ai_generated === true) {
          const matchedRow = publishedByPermalink.get(normalizePermalink(reel.permalink));
          if (!matchedRow || !matchedRow.isCreativeTest) {
            liveAiIssues.push(
              `${formatReelRef(reel)} has is_ai_generated=true without a logged creative test exemption in Section 5`
            );
          }
        }
      }
      if (liveAiIssues.length > 0) {
        addFail(
          'live_ai_generated',
          `Gate #2 failed for post-baseline live Reel(s): ${liveAiIssues.join('; ')}.`
        );
      } else {
        addPass(
          'live_ai_generated',
          `Gate #2 passed: ${postBaselineReels.length} post-baseline live Reel(s) comply with non-AI guardrail.`
        );
      }

      // Gate #5a: Explicit share or save CTA prompt in caption
      const liveCtaIssues = [];
      for (const reel of postBaselineReels) {
        if (!hasShareOrSaveCta(reel.caption || '')) {
          liveCtaIssues.push(`${formatReelRef(reel)} is missing a share or save CTA prompt`);
        }
      }
      if (liveCtaIssues.length > 0) {
        addFail(
          'live_share_save_cta',
          `Gate #5 (CTA) failed for post-baseline live Reel(s): ${liveCtaIssues.join('; ')}.`
        );
      } else {
        addPass(
          'live_share_save_cta',
          `Gate #5 (CTA) passed: ${postBaselineReels.length} post-baseline live Reel(s) include a share or save prompt.`
        );
      }

      // Gate #5b: HTTPS /quiz/ UTM reference in caption
      const liveUtmIssues = [];
      for (const reel of postBaselineReels) {
        if (!hasHttpsQuizUtm(reel.caption || '')) {
          liveUtmIssues.push(
            `${formatReelRef(reel)} is missing an HTTPS https://yearly.click/quiz/ UTM link`
          );
        }
      }
      if (liveUtmIssues.length > 0) {
        addFail(
          'live_quiz_utm',
          `Gate #5 (UTM) failed for post-baseline live Reel(s): ${liveUtmIssues.join('; ')}.`
        );
      } else {
        addPass(
          'live_quiz_utm',
          `Gate #5 (UTM) passed: ${postBaselineReels.length} post-baseline live Reel(s) include an HTTPS /quiz/ UTM link.`
        );
      }

      // Gate #6: Permalink exists in Section 5 of marketing-kit/instagram-reels-caption-registry.md
      const liveUnloggedIssues = [];
      for (const reel of postBaselineReels) {
        const normLink = normalizePermalink(reel.permalink);
        if (!normLink || !publishedByPermalink.has(normLink)) {
          liveUnloggedIssues.push(
            `${formatReelRef(reel)} (posted ${reel.timestamp || 'unknown'}) is not logged in Section 5`
          );
        }
      }
      if (liveUnloggedIssues.length > 0) {
        addFail(
          'live_registry_logged',
          `Gate #6 failed for post-baseline live Reel(s): ${liveUnloggedIssues.join('; ')}.`
        );
      } else {
        addPass(
          'live_registry_logged',
          `Gate #6 passed: all ${postBaselineReels.length} post-baseline live Reel(s) are logged in Section 5.`
        );
      }
    }
  }

  const failures = checks.filter((c) => !c.ok);
  const passed = checks.filter((c) => c.ok);

  return {
    ok: failures.length === 0,
    passedCount: passed.length,
    failedCount: failures.length,
    expectedMediaCount,
    checks,
    failures,
    notices,
  };
}

/**
 * Fetch a read-only live profile and paginated media snapshot from Instagram Graph API.
 */
export async function fetchLiveSnapshot({
  accessToken,
  accountId = 'me',
  fetchImpl = globalThis.fetch,
  maxPages = DEFAULT_MAX_MEDIA_PAGES,
}) {
  const encodedAccount = encodeURIComponent(accountId);
  const encodedToken = encodeURIComponent(accessToken);
  const profileUrl = `https://graph.instagram.com/v21.0/${encodedAccount}?fields=id,username,website,media_count&access_token=${encodedToken}`;
  const baseMediaUrl = `https://graph.instagram.com/v21.0/${encodedAccount}/media?fields=id,timestamp,media_product_type,permalink,caption,is_ai_generated&limit=25&access_token=${encodedToken}`;

  const profileRes = await fetchImpl(profileUrl);
  if (!profileRes.ok) {
    throw new Error(`Instagram profile API returned HTTP ${profileRes.status}`);
  }
  const profileData = await profileRes.json();

  const effectiveMaxPages =
    Number.isInteger(maxPages) && maxPages > 0 ? maxPages : DEFAULT_MAX_MEDIA_PAGES;
  const mediaList = [];
  const seenMediaIds = new Set();
  const seenUrls = new Set();
  const seenCursors = new Set();

  let nextUrl = baseMediaUrl;
  let pagesFetched = 0;

  while (nextUrl && pagesFetched < effectiveMaxPages) {
    if (seenUrls.has(nextUrl)) {
      break;
    }
    seenUrls.add(nextUrl);
    pagesFetched += 1;

    const mediaRes = await fetchImpl(nextUrl);
    if (!mediaRes.ok) {
      throw new Error(`Instagram media API returned HTTP ${mediaRes.status}`);
    }
    const mediaData = await mediaRes.json();
    const pageItems = Array.isArray(mediaData?.data) ? mediaData.data : [];

    for (const item of pageItems) {
      if (!item || typeof item !== 'object') continue;
      const rawId = item.id !== undefined && item.id !== null ? String(item.id).trim() : '';
      if (rawId) {
        if (seenMediaIds.has(rawId)) continue;
        seenMediaIds.add(rawId);
      }
      mediaList.push(item);
    }

    const paging = mediaData?.paging;
    const pagingNext = typeof paging?.next === 'string' ? paging.next.trim() : '';
    const afterCursor =
      typeof paging?.cursors?.after === 'string' ? paging.cursors.after.trim() : '';

    if (pagingNext) {
      if (seenUrls.has(pagingNext)) {
        break;
      }
      nextUrl = pagingNext;
    } else if (paging?.next !== null && afterCursor && pageItems.length > 0) {
      if (seenCursors.has(afterCursor)) {
        break;
      }
      seenCursors.add(afterCursor);
      nextUrl = `${baseMediaUrl}&after=${encodeURIComponent(afterCursor)}`;
    } else {
      nextUrl = '';
    }
  }

  return {
    id: profileData.id,
    username: profileData.username,
    website: profileData.website ?? '',
    media_count:
      typeof profileData.media_count === 'number'
        ? profileData.media_count
        : Number(profileData.media_count),
    media: mediaList,
  };
}

function parseCliArgs(argv) {
  const args = {
    registry: DEFAULT_REGISTRY_PATH,
    snapshot: null,
    now: new Date(),
    maxDormancyDays: DEFAULT_MAX_DORMANCY_DAYS,
    baselineDate: null,
    prGate: false,
    requireLive: false,
    json: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--registry' && argv[i + 1]) {
      args.registry = path.resolve(argv[++i]);
    } else if (arg === '--snapshot' && argv[i + 1]) {
      args.snapshot = path.resolve(argv[++i]);
    } else if (arg === '--now' && argv[i + 1]) {
      args.now = argv[++i];
    } else if (arg === '--max-dormancy-days' && argv[i + 1]) {
      args.maxDormancyDays = Number.parseInt(argv[++i], 10);
    } else if (arg === '--baseline-date' && argv[i + 1]) {
      args.baselineDate = argv[++i];
    } else if (arg === '--pr-gate') {
      args.prGate = true;
    } else if (arg === '--require-live') {
      args.requireLive = true;
    } else if (arg === '--json') {
      args.json = true;
    } else if (arg === '--help' || arg === '-h') {
      args.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return args;
}

export async function runInstagramHygieneCheck(argv = process.argv.slice(2)) {
  const args = parseCliArgs(argv);
  if (args.help) {
    console.log(
      'Usage: node scripts/check-instagram-hygiene.mjs [--registry <path>] [--snapshot <path>] [--now <iso-or-YYYY-MM-DD>] [--max-dormancy-days <n>] [--baseline-date <YYYY-MM-DD>] [--pr-gate] [--require-live] [--json]'
    );
    return 0;
  }

  if (!fs.existsSync(args.registry)) {
    console.error(`  ✗ Registry file not found: ${args.registry}`);
    return 1;
  }

  const registryMarkdown = fs.readFileSync(args.registry, 'utf8');
  const accessToken = (process.env.IG_ACCESS_TOKEN || '').trim();
  const accountId = (process.env.IG_ACCOUNT_ID || '').trim() || 'me';
  let liveSnapshot = null;
  let liveModeNote =
    'Live Instagram API check skipped (IG_ACCESS_TOKEN not set); static registry validation only.';

  if (args.snapshot) {
    liveSnapshot = JSON.parse(fs.readFileSync(args.snapshot, 'utf8'));
    liveModeNote = `Live snapshot loaded from ${args.snapshot}`;
  } else if (accessToken) {
    try {
      liveSnapshot = await fetchLiveSnapshot({
        accessToken,
        accountId,
      });
      liveModeNote = `Live Instagram API snapshot fetched for account '${accountId}' (${liveSnapshot.media.length} media item(s))`;
    } catch (err) {
      console.error(`  ✗ Failed to fetch live Instagram API snapshot: ${err.message}`);
      return 1;
    }
  } else if (args.requireLive) {
    const setupMessage =
      'Live Instagram API verification is required (--require-live), but neither --snapshot nor IG_ACCESS_TOKEN is configured. Configure GitHub Actions repository secrets IG_ACCESS_TOKEN (long-lived read-only Instagram Graph API token) and IG_ACCOUNT_ID (29356148547383983) — see marketing-kit/instagram-reels-caption-registry.md — or pass --snapshot <path> for offline snapshot validation.';
    if (args.json) {
      const check = { id: 'live_credentials', ok: false, message: setupMessage };
      console.log(
        JSON.stringify(
          {
            ok: false,
            passedCount: 0,
            failedCount: 1,
            expectedMediaCount: 0,
            checks: [check],
            failures: [check],
            notices: [],
            liveModeNote: setupMessage,
          },
          null,
          2
        )
      );
    } else {
      console.error(`  ✗ ${setupMessage}`);
    }
    return 1;
  }

  const result = evaluateInstagramHygiene({
    registryMarkdown,
    liveSnapshot,
    now: args.now,
    maxDormancyDays: args.maxDormancyDays,
    baselineDate: args.baselineDate,
    prGate: args.prGate,
  });

  if (args.json) {
    console.log(JSON.stringify({ ...result, liveModeNote }, null, 2));
  } else {
    console.log('=== Running Instagram Hygiene Checks ===');
    console.log(`  ℹ ${liveModeNote}`);
    if (args.prGate) {
      console.log(
        '  ℹ Mode: PR registry integrity gate (enforces duplicate captions & canonical HTTPS UTM bio URL; pending manual Instagram app actions reported as notices).'
      );
    }
    for (const check of result.checks) {
      if (check.ok) {
        console.log(`  ✓ ${check.message}`);
      } else {
        console.error(`  ✗ ${check.message}`);
      }
    }
    for (const notice of result.notices) {
      console.log(`  ⚠ ${notice}`);
    }
    console.log(`\nSummary: ${result.passedCount} passed, ${result.failedCount} failed.`);
  }

  return result.ok ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runInstagramHygieneCheck()
    .then((code) => {
      process.exit(code);
    })
    .catch((err) => {
      console.error(`Instagram hygiene check error: ${err.message}`);
      process.exit(1);
    });
}
