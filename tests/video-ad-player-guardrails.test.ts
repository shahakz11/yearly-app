import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = path.resolve(__dirname, '..');
const VIDEO_SCRIPTS_PATH = path.join(
  ROOT_DIR,
  'marketing-kit',
  'creative-strategy-and-video-scripts.md'
);
const IMESSAGE_SPEC_PATH = path.join(ROOT_DIR, 'marketing-kit', 'imessage-format-spec.md');
const CAPTION_REGISTRY_PATH = path.join(
  ROOT_DIR,
  'marketing-kit',
  'instagram-reels-caption-registry.md'
);
const GWM_RELEASE_FLAG_PATH = path.join(ROOT_DIR, 'docs', 'assets', 'gwm-release-flag.js');
const GWM_LISTING_URL = 'https://workspace.google.com/marketplace/app/yearly/729862306327';

const REEL_QUIZ_UTM_REGEX =
  /https:\/\/yearly\.click\/quiz\/\?utm_source=instagram&utm_medium=reel&utm_campaign=(?:[a-z0-9_]+|<hook_slug>)/;
const BIO_QUIZ_UTM_REGEX =
  /https:\/\/yearly\.click\/quiz\/\?utm_source=instagram&utm_medium=bio&utm_campaign=quiz_funnel/;
const GATE5_SHARE_OR_SAVE_REGEX =
  /\b(save this|send this|share this|send it|share it|send him|send her)\b/i;

const DEAD_STUDIO_LINK_REGEX = /\.\/video-ad-player\.html|video-ad-player\.html/i;
const STALE_FLOOR_PRICING_REGEX = /\$89\.95\s*[-–—]\s*\$119\.95/;
const CHROME_ONLY_WORDING_REGEX =
  /YEARLY CHROME EXTENSION|Yearly is a \*\*Chrome extension\*\* for Google Calendar|to a Chrome extension Google Calendar reminder/i;
const FORBIDDEN_CHECKOUT_CLAIM_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: '1-click auto-ordering', regex: /\b1-click\s+auto-ordering\b/i },
  { label: 'zero-form checkout', regex: /\bzero-form\s+checkout\b/i },
  { label: 'iOS push checkout', regex: /\biOS\s+push\s+checkout\b/i },
];
const NEGATED_DISCLAIMER_REGEX = /\b(rather than|do not claim|does not|not completing|never)\b/i;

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

function validateMarketingSpecAccuracy(markdown: string): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (CHROME_ONLY_WORDING_REGEX.test(markdown)) {
    errors.push(
      'Found Chrome-only wording; copy must reflect both Chrome extension and live Google Workspace Add-on'
    );
  }

  if (STALE_FLOOR_PRICING_REGEX.test(markdown)) {
    errors.push('Found stale $89.95-$119.95 floor pricing; catalog starts at $79.95 up to $269.95');
  }

  for (const line of markdown.split(/\r?\n/)) {
    if (NEGATED_DISCLAIMER_REGEX.test(line)) continue;
    for (const { label, regex } of FORBIDDEN_CHECKOUT_CLAIM_PATTERNS) {
      if (regex.test(line)) {
        errors.push(`Forbidden accuracy claim detected: "${label}"`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

describe('Marketing Kit & Reels Gate #5 Guardrails', () => {
  const scriptsMd = fs.readFileSync(VIDEO_SCRIPTS_PATH, 'utf8');
  const imessageSpecMd = fs.readFileSync(IMESSAGE_SPEC_PATH, 'utf8');
  const captionRegistryMd = fs.readFileSync(CAPTION_REGISTRY_PATH, 'utf8');
  const gwmReleaseFlagJs = fs.readFileSync(GWM_RELEASE_FLAG_PATH, 'utf8');

  it('contains zero dead ./video-ad-player.html links and documents native iOS capture or local studio export', () => {
    expect(scriptsMd).not.toMatch(DEAD_STUDIO_LINK_REGEX);
    expect(captionRegistryMd).not.toMatch(DEAD_STUDIO_LINK_REGEX);

    expect(scriptsMd).toMatch(/native iOS/i);
    expect(scriptsMd).toMatch(/local studio export/i);
    expect(captionRegistryMd).toMatch(/Native iOS capture \/ local studio export/i);
  });

  it('ensures all 3 standalone scripts in creative-strategy-and-video-scripts.md reference yearly.click/quiz, the Google Workspace Add-on, and Gate #5 share/save CTAs', () => {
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

  it('verifies Section 6 of instagram-reels-caption-registry.md keeps HTTPS /quiz/ UTM templates', () => {
    const section6Start = captionRegistryMd.indexOf('## 6. Bio Website HTTPS UTM Update');
    expect(section6Start).toBeGreaterThan(-1);

    const section6 = captionRegistryMd.slice(section6Start);
    expect(section6).toMatch(BIO_QUIZ_UTM_REGEX);
    expect(section6).toMatch(REEL_QUIZ_UTM_REGEX);
  });

  it('enforces current product claims across creative-strategy-and-video-scripts.md and imessage-format-spec.md', () => {
    for (const [name, content] of [
      ['creative-strategy-and-video-scripts.md', scriptsMd],
      ['imessage-format-spec.md', imessageSpecMd],
    ] as const) {
      const accuracy = validateMarketingSpecAccuracy(content);
      expect({ name, ...accuracy }).toEqual({ name, valid: true, errors: [] });

      // Live Google Workspace Add-on & Marketplace URL
      expect(content).toMatch(/Google Workspace Add-on/i);
      expect(content).toContain(GWM_LISTING_URL);

      // 5 reminder lead times, 11:00 AM default Alert Time, and Popup/Email/Both channels
      expect(content).toMatch(/\b14d\b/);
      expect(content).toMatch(/\b7d\b/);
      expect(content).toMatch(/\b3d\b/);
      expect(content).toMatch(/\b1d\b/);
      expect(content).toMatch(/Same day/i);
      expect(content).toContain('11:00 AM');
      expect(content).toMatch(/Popup.*Email.*Both/i);

      // 99 FloristOne bouquets from $79.95 to $269.95 with US/CA vs Global & budget filters
      expect(content).toMatch(/99\b.*bouquets/i);
      expect(content).toContain('$79.95');
      expect(content).toContain('$269.95');
      expect(content).toMatch(/US\/CA.*Global/i);
      expect(content).toMatch(/budget filters/i);
    }

    // Preserve native iOS visual tokens in imessage-format-spec.md (L7-L22)
    for (const token of [
      '#000000',
      '#26252a',
      '#007aff',
      '#0b84fe',
      '#ffffff',
      '#8e8e93',
      'rgba(20, 20, 24, 0.85)',
      '#bf5af2',
      '#ff9f0a',
      '#30d158',
      '#ff375f',
    ]) {
      expect(imessageSpecMd).toContain(token);
    }

    // Preserve explicit external FloristOne checkout disclaimer
    expect(imessageSpecMd).toMatch(
      /external \*\*FloristOne\*\* checkout cart[\s\S]*rather than completing in-app iOS push checkout/i
    );
  });

  it('allows live Google Workspace Marketplace URLs in sync with docs/assets/gwm-release-flag.js', () => {
    expect(gwmReleaseFlagJs).toContain(GWM_LISTING_URL);
    expect(gwmReleaseFlagJs).toMatch(/YEARLY_GWM_MARKETPLACE_APPROVED\s*=\s*true/);

    const copyWithLiveMarketplaceUrl = `Save this before your next anniversary! Install Yearly on Chrome or the Google Workspace Add-on (${GWM_LISTING_URL}) and take the quiz: https://yearly.click/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=gwm_live`;
    expect(validateReelCaption(copyWithLiveMarketplaceUrl)).toEqual({ valid: true, errors: [] });
    expect(validateMarketingSpecAccuracy(copyWithLiveMarketplaceUrl)).toEqual({
      valid: true,
      errors: [],
    });
  });

  it('fails validation when copy reverts to Chrome-only wording, stale $89.95-$119.95 pricing, or forbidden checkout claims', () => {
    const chromeOnly = 'Yearly is a **Chrome extension** for Google Calendar with 7-day reminders.';
    expect(validateMarketingSpecAccuracy(chromeOnly).valid).toBe(false);
    expect(validateMarketingSpecAccuracy(chromeOnly).errors[0]).toMatch(/Chrome-only/i);

    const stalePricing = 'Curated bouquet via FloristOne ($89.95-$119.95).';
    expect(validateMarketingSpecAccuracy(stalePricing).valid).toBe(false);
    expect(validateMarketingSpecAccuracy(stalePricing).errors[0]).toMatch(/\$89\.95-\$119\.95/);

    const autoOrderingClaim = 'Yearly sends flowers with 1-click auto-ordering from your calendar.';
    expect(validateMarketingSpecAccuracy(autoOrderingClaim).valid).toBe(false);
    expect(validateMarketingSpecAccuracy(autoOrderingClaim).errors[0]).toMatch(
      /1-click auto-ordering/i
    );

    const zeroFormClaim = 'Complete zero-form checkout in two seconds flat.';
    expect(validateMarketingSpecAccuracy(zeroFormClaim).valid).toBe(false);
    expect(validateMarketingSpecAccuracy(zeroFormClaim).errors[0]).toMatch(/zero-form checkout/i);

    const iosPushClaim = 'Tap the notification for instant iOS push checkout.';
    expect(validateMarketingSpecAccuracy(iosPushClaim).valid).toBe(false);
    expect(validateMarketingSpecAccuracy(iosPushClaim).errors[0]).toMatch(/iOS push checkout/i);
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
