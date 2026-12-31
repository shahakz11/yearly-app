#!/usr/bin/env node
/**
 * Pre-publish Instagram Reel draft validator CLI for @yearly.click.
 *
 * Enforces all 6 pre-publish guardrails before posting in the Instagram app:
 *   1. Unique caption text (zero verbatim or opening-line reuse vs caption registry)
 *   2. 18–26 second standalone runtime
 *   3. Non-AI visual source (is_ai_generated=false, no AI video generators unless --creative-test)
 *   4. Standalone single-part story format (rejects [Part 1/N] unless --all-parts-ready)
 *   5. Explicit Share or Save CTA in caption
 *   6. Valid HTTPS https://yearly.click/quiz/ URL with utm_source, utm_medium, and utm_campaign
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_REGISTRY_PATH,
  hasHttpsQuizUtm,
  hasShareOrSaveCta,
  normalizeCaptionText,
  parseRegistry,
} from './check-instagram-hygiene.mjs';

const __filename = fileURLToPath(import.meta.url);

export const MIN_DURATION_SECONDS = 18;
export const MAX_DURATION_SECONDS = 26;
export const SAMPLE_REEL_UTM_URL =
  'https://yearly.click/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=<hook_slug>';

const DISALLOWED_AI_SOURCE_RE =
  /\b(kling(?:\s*ai)?|runway(?:\s*gen-?\d*)?|luma(?:\s*dream\s*machine)?|sora|veo|pika(?:\s*labs)?|heygen|synthesia|midjourney|ai[- ]generated)\b/i;

const MULTI_PART_BRACKET_RE = /\[\s*part\s+(\d+)\s*\/\s*(\d+)\s*\]/i;
const MULTI_PART_TEXT_RE = /\bpart\s+(\d+)\s*(?:of|\/)\s*(\d+)\b/i;

export function parseDurationSeconds(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const match = /^(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)?$/i.exec(trimmed);
    if (!match) return null;
    const parsed = Number.parseFloat(match[1]);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

export function detectMultiPartMarker(caption) {
  if (!caption || typeof caption !== 'string') return null;
  const match = MULTI_PART_BRACKET_RE.exec(caption) || MULTI_PART_TEXT_RE.exec(caption);
  if (!match) return null;
  const partNumber = Number.parseInt(match[1], 10);
  const totalParts = Number.parseInt(match[2], 10);
  if (!Number.isInteger(partNumber) || !Number.isInteger(totalParts) || totalParts <= 1) {
    return null;
  }
  return {
    raw: match[0],
    partNumber,
    totalParts,
  };
}

export function detectDisallowedAiSource(visualSource) {
  if (!visualSource || typeof visualSource !== 'string') return null;
  const match = DISALLOWED_AI_SOURCE_RE.exec(visualSource);
  return match ? match[0] : null;
}

export function diagnoseQuizUtmIssue(caption) {
  if (!caption || typeof caption !== 'string') {
    return `Missing HTTPS /quiz/ UTM link in caption. Include ${SAMPLE_REEL_UTM_URL}.`;
  }

  const httpMatch = /http:\/\/(?:www\.)?yearly\.click[^\s<>)"'`]*/i.exec(caption);
  if (httpMatch) {
    return `Cleartext HTTP link detected (${httpMatch[0]}). Replace http:// with ${SAMPLE_REEL_UTM_URL}.`;
  }

  const httpsMatches = caption.match(/https:\/\/[^\s<>)"'`]+/gi) || [];
  let foundYearlyNonQuiz = null;

  for (const rawMatch of httpsMatches) {
    const cleaned = rawMatch.replace(/[.,!?;:)\]]+$/, '');
    try {
      const parsedUrl = new URL(cleaned);
      const host = parsedUrl.hostname.toLowerCase();
      const pathname = parsedUrl.pathname.toLowerCase();
      const isYearlyHost = host === 'yearly.click' || host === 'www.yearly.click';
      if (!isYearlyHost) continue;

      const isQuizPath = pathname === '/quiz' || pathname.startsWith('/quiz/');
      if (!isQuizPath) {
        foundYearlyNonQuiz = cleaned;
        continue;
      }

      const missingParams = [];
      if (!parsedUrl.searchParams.get('utm_source')) missingParams.push('utm_source');
      if (!parsedUrl.searchParams.get('utm_medium')) missingParams.push('utm_medium');
      if (!parsedUrl.searchParams.get('utm_campaign')) missingParams.push('utm_campaign');

      if (missingParams.length > 0) {
        return `HTTPS /quiz/ URL is missing required UTM parameter(s): ${missingParams.join(', ')}. Use ${SAMPLE_REEL_UTM_URL}.`;
      }
    } catch {
      // Ignore malformed URLs and continue checking remaining matches.
    }
  }

  if (foundYearlyNonQuiz) {
    return `Yearly URL (${foundYearlyNonQuiz}) does not point to /quiz/ with UTM parameters. Use ${SAMPLE_REEL_UTM_URL}.`;
  }

  return `Missing HTTPS /quiz/ UTM link in caption. Include ${SAMPLE_REEL_UTM_URL}.`;
}

function extractOpeningLine(caption) {
  if (!caption || typeof caption !== 'string') return '';
  const lines = caption.replace(/\r\n/g, '\n').split('\n');
  for (const line of lines) {
    if (line.trim()) return line.trim();
  }
  return '';
}

/**
 * Validate a Reel draft against all 6 @yearly.click pre-publish guardrails.
 */
export function validateInstagramDraft({
  caption = '',
  durationSeconds = null,
  visualSource = '',
  isAiGenerated = false,
  creativeTest = false,
  allPartsReady = false,
  registryMarkdown = '',
}) {
  const parsedRegistry = parseRegistry(registryMarkdown);
  const checks = [];

  function addPass(id, message) {
    checks.push({ id, ok: true, message });
  }
  function addFail(id, message) {
    checks.push({ id, ok: false, message });
  }

  // Rule 1: Unique caption text (against Section 4 verbatim captions, Section 4 rows, and Section 5 published Reels)
  const captionStr = typeof caption === 'string' ? caption : '';
  const normalizedFull = normalizeCaptionText(captionStr);
  const openingLine = extractOpeningLine(captionStr);
  const normalizedOpening = normalizeCaptionText(openingLine);

  if (!normalizedFull) {
    addFail(
      'unique_caption',
      'Draft caption is empty. Provide a unique caption with a hook, Share/Save CTA, and HTTPS /quiz/ UTM URL.'
    );
  } else {
    const duplicateReasons = [];

    const matchedVerbatim = parsedRegistry.verbatimCaptions.find(
      (entry) => entry.normalizedBody && entry.normalizedBody === normalizedFull
    );
    if (matchedVerbatim) {
      duplicateReasons.push(
        'matches a historical verbatim caption in Section 4 of the caption registry'
      );
    }

    const allHistoricalRows = [
      ...parsedRegistry.historicalKeepRows,
      ...parsedRegistry.historicalArchiveRows,
    ];
    const matchedHistoricalOpening = allHistoricalRows.find(
      (row) => row.openingLine && normalizeCaptionText(row.openingLine) === normalizedOpening
    );
    if (matchedHistoricalOpening) {
      duplicateReasons.push(
        `reuses historical opening line from ${matchedHistoricalOpening.mediaId || matchedHistoricalOpening.permalink} (Section 4)`
      );
    }

    const matchedPublishedOpening = parsedRegistry.publishedReels.find(
      (reel) =>
        reel.openingLine &&
        normalizeCaptionText(reel.openingLine) !== 'tbd' &&
        normalizeCaptionText(reel.openingLine) === normalizedOpening
    );
    if (matchedPublishedOpening) {
      duplicateReasons.push(
        `reuses published Reel opening line from row #${matchedPublishedOpening.index} (${matchedPublishedOpening.permalink}) in Section 5`
      );
    }

    if (duplicateReasons.length > 0) {
      addFail(
        'unique_caption',
        `Duplicate caption detected: draft ${duplicateReasons.join('; ')}. Rewrite the opening hook and body so the caption is 100% unique.`
      );
    } else {
      addPass(
        'unique_caption',
        `Unique caption verified against ${parsedRegistry.verbatimCaptions.length} historical verbatim caption(s) and ${parsedRegistry.publishedReels.length} logged Reel(s).`
      );
    }
  }

  // Rule 2: 18–26 second runtime
  const parsedDuration = parseDurationSeconds(durationSeconds);
  if (parsedDuration === null) {
    addFail(
      'duration_range',
      `Missing or invalid duration. Specify a standalone Reel runtime between ${MIN_DURATION_SECONDS} and ${MAX_DURATION_SECONDS} seconds (e.g., --duration 22).`
    );
  } else if (parsedDuration < MIN_DURATION_SECONDS || parsedDuration > MAX_DURATION_SECONDS) {
    addFail(
      'duration_range',
      `Duration ${parsedDuration}s is outside the required ${MIN_DURATION_SECONDS}–${MAX_DURATION_SECONDS}s standalone Reel window. Trim or extend the edit to ${MIN_DURATION_SECONDS}–${MAX_DURATION_SECONDS} seconds.`
    );
  } else {
    addPass(
      'duration_range',
      `Duration ${parsedDuration}s is within the ${MIN_DURATION_SECONDS}–${MAX_DURATION_SECONDS}s standalone Reel window.`
    );
  }

  // Rule 3: Non-AI visual source (is_ai_generated=false)
  const visualSourceStr = typeof visualSource === 'string' ? visualSource.trim() : '';
  const disallowedAiTool = detectDisallowedAiSource(visualSourceStr);

  if (isAiGenerated === true) {
    if (creativeTest) {
      addPass(
        'non_ai_visual_source',
        'Approved creative test exemption enabled (--creative-test); log the creative test tag in Section 5 immediately after publishing.'
      );
    } else {
      addFail(
        'non_ai_visual_source',
        'Draft is flagged is_ai_generated=true without an approved creative test exemption. Re-shoot using native iOS screen capture or local studio export + Pexels/Mixkit B-roll so is_ai_generated=false.'
      );
    }
  } else if (disallowedAiTool && !creativeTest) {
    addFail(
      'non_ai_visual_source',
      `Visual source "${visualSourceStr}" references disallowed AI generator "${disallowedAiTool}". Replace with native iOS screen capture or local studio export + Pexels/Mixkit B-roll.`
    );
  } else if (!visualSourceStr) {
    addFail(
      'non_ai_visual_source',
      'Missing visual source. Specify a non-AI visual source (e.g., --visual-source "Native iOS capture + Pexels B-roll").'
    );
  } else {
    addPass(
      'non_ai_visual_source',
      `Non-AI visual source verified (${visualSourceStr}; is_ai_generated=false).`
    );
  }

  // Rule 4: Standalone story format (reject [Part 1/N] unless all parts exist)
  const multiPart = detectMultiPartMarker(captionStr);
  if (multiPart && !allPartsReady) {
    addFail(
      'standalone_story',
      `Multi-part cliffhanger marker "${multiPart.raw}" detected without all parts ready. Make this a standalone single-part story (${MIN_DURATION_SECONDS}–${MAX_DURATION_SECONDS}s), or pass --all-parts-ready only if parts 2..${multiPart.totalParts} are already edited, exported, and scheduled.`
    );
  } else if (multiPart && allPartsReady) {
    addPass(
      'standalone_story',
      `Multi-part marker "${multiPart.raw}" allowed because --all-parts-ready is confirmed.`
    );
  } else {
    addPass(
      'standalone_story',
      'Standalone single-part story format verified (no multi-part cliffhanger marker).'
    );
  }

  // Rule 5: Explicit Share or Save CTA
  if (!hasShareOrSaveCta(captionStr)) {
    addFail(
      'share_save_cta',
      'Missing Share or Save CTA in caption. Add an explicit prompt such as "Save this before your next anniversary" or "Send this to your partner".'
    );
  } else {
    addPass('share_save_cta', 'Explicit Share or Save CTA detected in caption.');
  }

  // Rule 6: HTTPS /quiz/ UTM URL
  if (!hasHttpsQuizUtm(captionStr)) {
    addFail('https_quiz_utm', diagnoseQuizUtmIssue(captionStr));
  } else {
    addPass('https_quiz_utm', 'Valid HTTPS /quiz/ UTM URL detected in caption.');
  }

  const failures = checks.filter((c) => !c.ok);
  const passed = checks.filter((c) => c.ok);

  return {
    ok: failures.length === 0,
    passedCount: passed.length,
    failedCount: failures.length,
    checks,
    failures,
  };
}

function parseBooleanValue(raw) {
  const normalized = String(raw).trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
  if (normalized === 'false' || normalized === '0' || normalized === 'no') return false;
  throw new Error(`Invalid boolean value: ${raw}`);
}

function parseCliArgs(argv) {
  const args = {
    registry: DEFAULT_REGISTRY_PATH,
    draft: null,
    caption: undefined,
    captionFile: null,
    duration: undefined,
    visualSource: undefined,
    isAiGenerated: undefined,
    creativeTest: undefined,
    allPartsReady: undefined,
    json: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--registry' && argv[i + 1]) {
      args.registry = path.resolve(argv[++i]);
    } else if ((arg === '--draft' || arg === '--file') && argv[i + 1]) {
      args.draft = path.resolve(argv[++i]);
    } else if (arg === '--caption' && argv[i + 1] !== undefined) {
      args.caption = argv[++i];
    } else if (arg === '--caption-file' && argv[i + 1]) {
      args.captionFile = path.resolve(argv[++i]);
    } else if (
      (arg === '--duration' || arg === '--duration-seconds') &&
      argv[i + 1] !== undefined
    ) {
      args.duration = argv[++i];
    } else if (arg === '--visual-source' && argv[i + 1] !== undefined) {
      args.visualSource = argv[++i];
    } else if (arg === '--ai-generated' || arg === '--is-ai-generated') {
      const next = argv[i + 1];
      if (next && /^(true|false|yes|no|1|0)$/i.test(next)) {
        args.isAiGenerated = parseBooleanValue(argv[++i]);
      } else {
        args.isAiGenerated = true;
      }
    } else if (arg.startsWith('--is-ai-generated=')) {
      args.isAiGenerated = parseBooleanValue(arg.slice('--is-ai-generated='.length));
    } else if (arg.startsWith('--ai-generated=')) {
      args.isAiGenerated = parseBooleanValue(arg.slice('--ai-generated='.length));
    } else if (arg === '--creative-test') {
      args.creativeTest = true;
    } else if (arg === '--all-parts-ready') {
      args.allPartsReady = true;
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

function printUsage() {
  console.log(`Usage: npm run validate:instagram:draft -- [options]

Validate a @yearly.click Instagram Reel draft against all 6 pre-publish guardrails.

Options:
  --draft, --file <path>      Path to a JSON draft file (supports camelCase or snake_case keys)
  --caption <text>            Draft caption text
  --caption-file <path>       Path to a plain-text file containing the draft caption
  --duration <seconds>        Reel runtime in seconds (required: 18–26s, e.g. 22 or 22s)
  --visual-source <text>      Non-AI visual source (e.g. "Native iOS capture + Pexels B-roll")
  --is-ai-generated[=bool]    Flag whether the Reel uses AI-generated visuals (default: false)
  --creative-test             Allow an approved creative test exemption for AI visuals
  --all-parts-ready           Confirm parts 2..N are edited and scheduled for a multi-part series
  --registry <path>           Path to caption registry markdown (default: marketing-kit/instagram-reels-caption-registry.md)
  --json                      Output machine-readable JSON
  -h, --help                  Show this help message

Example:
  npm run validate:instagram:draft -- \\
    --duration 21 \\
    --visual-source "Native iOS capture + Pexels B-roll" \\
    --caption "Wait why did flowers arrive on Tuesday? Save this before your next anniversary: https://yearly.click/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=tuesday_trap"`);
}

export async function runInstagramDraftValidator(argv = process.argv.slice(2)) {
  const args = parseCliArgs(argv);
  if (args.help) {
    printUsage();
    return 0;
  }

  if (!fs.existsSync(args.registry)) {
    console.error(`  ✗ Registry file not found: ${args.registry}`);
    return 1;
  }

  let draftData = {};
  if (args.draft) {
    if (!fs.existsSync(args.draft)) {
      console.error(`  ✗ Draft file not found: ${args.draft}`);
      return 1;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(args.draft, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Draft JSON must be an object.');
      }
      draftData = parsed;
    } catch (err) {
      console.error(`  ✗ Failed to parse draft JSON (${args.draft}): ${err.message}`);
      return 1;
    }
  }

  let captionFromFile;
  if (args.captionFile) {
    if (!fs.existsSync(args.captionFile)) {
      console.error(`  ✗ Caption file not found: ${args.captionFile}`);
      return 1;
    }
    captionFromFile = fs.readFileSync(args.captionFile, 'utf8');
  }

  const caption =
    args.caption !== undefined
      ? args.caption
      : captionFromFile !== undefined
        ? captionFromFile
        : (draftData.caption ?? '');

  const durationSeconds =
    args.duration !== undefined
      ? args.duration
      : (draftData.durationSeconds ?? draftData.duration_seconds ?? draftData.duration ?? null);

  const visualSource =
    args.visualSource !== undefined
      ? args.visualSource
      : (draftData.visualSource ?? draftData.visual_source ?? '');

  const rawAi =
    args.isAiGenerated !== undefined
      ? args.isAiGenerated
      : (draftData.isAiGenerated ?? draftData.is_ai_generated ?? false);
  const isAiGenerated = typeof rawAi === 'boolean' ? rawAi : parseBooleanValue(rawAi);

  const rawCreativeTest =
    args.creativeTest !== undefined
      ? args.creativeTest
      : (draftData.creativeTest ?? draftData.creative_test ?? false);
  const creativeTest =
    typeof rawCreativeTest === 'boolean' ? rawCreativeTest : parseBooleanValue(rawCreativeTest);

  const rawAllParts =
    args.allPartsReady !== undefined
      ? args.allPartsReady
      : (draftData.allPartsReady ?? draftData.all_parts_ready ?? false);
  const allPartsReady =
    typeof rawAllParts === 'boolean' ? rawAllParts : parseBooleanValue(rawAllParts);

  const registryMarkdown = fs.readFileSync(args.registry, 'utf8');
  const result = validateInstagramDraft({
    caption,
    durationSeconds,
    visualSource,
    isAiGenerated,
    creativeTest,
    allPartsReady,
    registryMarkdown,
  });

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log('=== Validating Instagram Reel Draft ===');
    for (const check of result.checks) {
      if (check.ok) {
        console.log(`  ✓ ${check.message}`);
      } else {
        console.error(`  ✗ ${check.message}`);
      }
    }
    console.log(`\nSummary: ${result.passedCount} passed, ${result.failedCount} failed.`);
  }

  return result.ok ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runInstagramDraftValidator()
    .then((code) => {
      process.exit(code);
    })
    .catch((err) => {
      console.error(`Instagram draft validation error: ${err.message}`);
      process.exit(1);
    });
}
