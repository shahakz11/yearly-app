import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT_DIR = path.resolve(__dirname, '..');
const VIDEO_PLAYER_PATH = path.join(ROOT_DIR, 'marketing-kit', 'video-ad-player.html');
const VIDEO_SCRIPTS_PATH = path.join(
  ROOT_DIR,
  'marketing-kit',
  'creative-strategy-and-video-scripts.md'
);

interface PresetCopy {
  tiktok?: {
    hooks?: string;
    caption?: string;
  };
  youtube?: {
    titles?: string;
    description?: string;
  };
  ads?: {
    primary?: string;
    headline?: string;
  };
}

interface StudioPreset {
  name: string;
  payoffTitle: string;
  payoffBody: string;
  payoffBtn: string;
  payoffHref?: string;
  notifHeader?: string;
  notifTitle: string;
  notifBody: string;
  defaultCopy?: PresetCopy;
}

const REEL_QUIZ_UTM_REGEX =
  /https:\/\/yearly\.click\/quiz\/\?utm_source=instagram&utm_medium=reel&utm_campaign=[a-z0-9_]+/;
const GATE5_SHARE_OR_SAVE_REGEX =
  /\b(save this|send this|share this|send it|share it|send him|send her)\b/i;

function extractConstFromHtml<T>(html: string, constName: string): T {
  const startToken = `const ${constName} = `;
  const startIdx = html.indexOf(startToken);
  if (startIdx === -1) {
    throw new Error(`Could not find "${startToken}" in video-ad-player.html`);
  }

  let i = startIdx + startToken.length;
  while (i < html.length && /\s/.test(html[i])) i++;

  const openChar = html[i];
  const closeChar = openChar === '{' ? '}' : openChar === '[' ? ']' : '';
  if (!closeChar) {
    throw new Error(`Unexpected token "${openChar}" for ${constName}`);
  }

  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let escaped = false;
  const exprStart = i;

  for (; i < html.length; i++) {
    const ch = html[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (!inDouble && !inTemplate && ch === "'") {
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle && !inTemplate && ch === '"') {
      inDouble = !inDouble;
      continue;
    }
    if (!inSingle && !inDouble && ch === '`') {
      inTemplate = !inTemplate;
      continue;
    }
    if (inSingle || inDouble || inTemplate) continue;

    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        const literal = html.slice(exprStart, i + 1);
        return vm.runInNewContext(`(${literal})`) as T;
      }
    }
  }

  throw new Error(`Unterminated literal for ${constName}`);
}

function validateReelCaption(caption: string): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!GATE5_SHARE_OR_SAVE_REGEX.test(caption)) {
    errors.push('Missing Mandatory Gate #5 concrete share or save CTA');
  }
  if (!REEL_QUIZ_UTM_REGEX.test(caption)) {
    errors.push(
      'Missing HTTPS /quiz/ UTM link (https://yearly.click/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=<hook_slug>)'
    );
  }
  return { valid: errors.length === 0, errors };
}

const hasVideoAdPlayer = fs.existsSync(VIDEO_PLAYER_PATH);
const describeVideoPlayer = hasVideoAdPlayer ? describe : describe.skip;

describe('Video Ad Player & Reels Gate #5 Guardrails', () => {
  describeVideoPlayer('Video Ad Player studio (when local gitignored HTML is present)', () => {
    let html = '';
    let presets: Record<string, StudioPreset> = {};
    let builtinPresetIds: string[] = [];
    let presetEntries: Array<[string, StudioPreset]> = [];

    beforeAll(() => {
      html = fs.readFileSync(VIDEO_PLAYER_PATH, 'utf8');
      presets = extractConstFromHtml<Record<string, StudioPreset>>(html, 'DEFAULT_PRESETS');
      builtinPresetIds = extractConstFromHtml<string[]>(html, 'BUILTIN_PRESET_IDS');
      presetEntries = Object.entries(presets);
    });

    it('includes dedicated Milestone Memory Quiz and Google Workspace Add-on presets in DEFAULT_PRESETS, BUILTIN_PRESET_IDS, and #presetSelect', () => {
      expect(presetEntries.length).toBeGreaterThanOrEqual(13);

      const quizPreset = presetEntries.find(
        ([, preset]) =>
          /milestone memory quiz/i.test(preset.name) &&
          /yearly\.click\/quiz/i.test(`${preset.payoffBody} ${preset.payoffBtn}`)
      );
      const workspacePreset = presetEntries.find(
        ([, preset]) =>
          /google workspace add-on/i.test(preset.name) &&
          /google workspace add-on/i.test(
            `${preset.payoffBody} ${preset.defaultCopy?.tiktok?.caption || ''}`
          )
      );

      expect(quizPreset).toBeDefined();
      expect(workspacePreset).toBeDefined();

      for (const [id] of presetEntries) {
        expect(builtinPresetIds).toContain(id);
        expect(html).toContain(`<option value="${id}">`);
      }
    });

    it('routes default payoff overlay and every preset payoffHref to HTTPS /quiz/ UTM links from Section 6 of the caption registry', () => {
      const defaultPayoffMatch = html.match(/<a id="uiPayoffBtn" href="([^"]+)"/);
      expect(defaultPayoffMatch).not.toBeNull();
      expect(defaultPayoffMatch?.[1]).toMatch(REEL_QUIZ_UTM_REGEX);

      for (const [id, preset] of presetEntries) {
        expect({ id, payoffHref: preset.payoffHref }).toEqual({
          id,
          payoffHref: expect.stringMatching(REEL_QUIZ_UTM_REGEX),
        });
      }
    });

    it('enforces Mandatory Gate #5 share/save CTA, HTTPS /quiz/ UTM links, and Gate #1 uniqueness across all TikTok/Reels preset captions and default copy card', () => {
      const seenCaptions = new Set<string>();

      for (const [id, preset] of presetEntries) {
        const caption = preset.defaultCopy?.tiktok?.caption ?? '';
        const result = validateReelCaption(caption);
        expect({ id, ...result }).toEqual({ id, valid: true, errors: [] });

        const normalized = caption.trim().toLowerCase();
        expect(seenCaptions.has(normalized)).toBe(false);
        seenCaptions.add(normalized);
      }

      const defaultCaptionMatch = html.match(
        /<div class="copy-box" id="copyTikTokCaption">([\s\S]*?)<\/div>/
      );
      expect(defaultCaptionMatch).not.toBeNull();
      const defaultCaptionResult = validateReelCaption(defaultCaptionMatch?.[1] ?? '');
      expect(defaultCaptionResult).toEqual({ valid: true, errors: [] });
    });

    it('updates generateCopywritingWithGroq and generateOfflineCopy for quiz, Workspace Add-on, Gate #5, and preserves accuracy and GWM approval guardrails', () => {
      const groqStart = html.indexOf('async function generateCopywritingWithGroq()');
      const offlineStart = html.indexOf('function generateOfflineCopy()');
      const applyStart = html.indexOf('function applyGeneratedCopy(data)');

      expect(groqStart).toBeGreaterThan(-1);
      expect(offlineStart).toBeGreaterThan(groqStart);
      expect(applyStart).toBeGreaterThan(offlineStart);

      const groqBlock = html.slice(groqStart, offlineStart);
      const offlineBlock = html.slice(offlineStart, applyStart);

      // Accuracy & GWM approval guardrails
      expect(groqBlock).toContain(
        'Do NOT claim 1-click auto-ordering, zero-form checkout, or iOS push checkout.'
      );
      expect(html).not.toMatch(/workspace\.google\.com\/marketplace/i);

      // Quiz, Google Workspace Add-on, and Gate #5 coverage in Groq generator
      expect(groqBlock).toMatch(/yearly\.click\/quiz/i);
      expect(groqBlock).toMatch(/Milestone Memory Quiz/i);
      expect(groqBlock).toMatch(/Google Workspace Add-on/i);
      expect(groqBlock).toMatch(/Gate #5/i);
      expect(groqBlock).toMatch(REEL_QUIZ_UTM_REGEX);

      // Quiz, Google Workspace Add-on, and Gate #5 coverage in Offline generator
      expect(offlineBlock).toMatch(/yearly\.click\/quiz/i);
      expect(offlineBlock).toMatch(/Milestone Memory Quiz/i);
      expect(offlineBlock).toMatch(/Google Workspace Add-on/i);
      expect(validateReelCaption(offlineBlock)).toEqual({ valid: true, errors: [] });
    });
  });

  it('ensures all 3 standalone scripts in creative-strategy-and-video-scripts.md reference yearly.click/quiz and the Google Workspace Add-on', () => {
    const scriptsMd = fs.readFileSync(VIDEO_SCRIPTS_PATH, 'utf8');
    const video1Start = scriptsMd.indexOf('### Video 1:');
    const video2Start = scriptsMd.indexOf('### Video 2:');
    const video3Start = scriptsMd.indexOf('### Video 3:');
    const section5Start = scriptsMd.indexOf('## 5. Visual Asset Specifications');

    expect(video1Start).toBeGreaterThan(-1);
    expect(video2Start).toBeGreaterThan(video1Start);
    expect(video3Start).toBeGreaterThan(video2Start);
    expect(section5Start).toBeGreaterThan(video3Start);

    const scripts = [
      { name: 'Video 1', text: scriptsMd.slice(video1Start, video2Start) },
      { name: 'Video 2', text: scriptsMd.slice(video2Start, video3Start) },
      { name: 'Video 3', text: scriptsMd.slice(video3Start, section5Start) },
    ];

    for (const script of scripts) {
      expect(script.text).toContain('yearly.click/quiz');
      expect(script.text).toMatch(/Google Workspace Add-on/i);
      expect(GATE5_SHARE_OR_SAVE_REGEX.test(script.text)).toBe(true);
    }
  });

  it('fails validation when a caption omits its share/save CTA or /quiz/ UTM link', () => {
    const missingShareSave =
      'Saved at the buzzer! Try the quiz: https://yearly.click/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=test_hook #yearly';
    expect(validateReelCaption(missingShareSave).valid).toBe(false);
    expect(validateReelCaption(missingShareSave).errors[0]).toMatch(/Gate #5/);

    const missingQuizUtm =
      'Save this before your next anniversary! Visit https://yearly.click #yearly';
    expect(validateReelCaption(missingQuizUtm).valid).toBe(false);
    expect(validateReelCaption(missingQuizUtm).errors[0]).toMatch(/HTTPS \/quiz\/ UTM/);
  });
});
