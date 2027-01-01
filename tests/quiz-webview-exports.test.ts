import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = path.resolve(__dirname, '..');
const QUIZ_HTML_PATH = path.join(ROOT_DIR, 'docs', 'quiz', 'index.html');
const QUIZ_JS_PATH = path.join(ROOT_DIR, 'docs', 'assets', 'quiz.js');
const QUIZ_EXTRAS_JS_PATH = path.join(ROOT_DIR, 'docs', 'assets', 'quiz-results-extras.js');

describe('Quiz WebView exports, Story card layout, and truthful copy guardrails', () => {
  const quizHtml = fs.readFileSync(QUIZ_HTML_PATH, 'utf8');
  const quizJs = fs.readFileSync(QUIZ_JS_PATH, 'utf8');
  const quizExtrasJs = fs.readFileSync(QUIZ_EXTRAS_JS_PATH, 'utf8');

  it('removes unverified social proof, star rating, and 1-Click FloristOne claims', () => {
    expect(quizHtml).not.toContain('14,200+');
    expect(quizHtml).not.toContain('★★★★★');
    expect(quizHtml).not.toContain('1-Click FloristOne');
    expect(quizHtml).toContain('Pre-loaded FloristOne bouquet checkout links (US &amp; CA)');
    expect(quizHtml).toContain('Works directly inside calendar.google.com');
  });

  it('replaces blob .ics download with a Google Calendar template deep link', () => {
    expect(quizHtml).not.toContain('downloadDesktopReminderIcs');
    expect(quizJs).not.toContain('downloadDesktopReminderIcs');
    expect(quizJs).not.toContain('yearly-desktop-install-reminder.ics');
    expect(quizJs).not.toContain('Calendar reminder (.ics) downloaded!');
    expect(quizHtml).toMatch(
      /<a\s+id="btn-handoff-ics"[^>]*href="https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE/
    );
    expect(quizJs).toContain('function buildGoogleCalendarReminderUrl(');
    expect(quizJs).toContain('https://calendar.google.com/calendar/render?');
  });

  it('awaits document.fonts.ready with a bounded timeout before drawing the Story card canvas', () => {
    expect(quizExtrasJs).toContain('async function waitForFontsReady(');
    expect(quizExtrasJs).toContain('document.fonts.ready');
    expect(quizExtrasJs).toContain('await waitForFontsReady(');
    expect(quizExtrasJs).toContain('async function generateStoryCardBlob(');
  });

  it('provides an accessible inline Story card preview modal with PNG Data URL preview, cleanup on close, and no false saved toast on fallback', () => {
    expect(quizHtml).toContain('id="story-preview-modal"');
    expect(quizHtml).toContain('role="dialog"');
    expect(quizHtml).toContain('aria-modal="true"');
    expect(quizHtml).toContain('id="story-preview-modal-badge"');
    expect(quizHtml).toContain('Press and hold the image to save to Photos');
    expect(quizHtml).toContain('id="story-preview-image"');
    expect(quizHtml).toContain('id="btn-close-story-modal"');
    expect(quizHtml).toContain('id="btn-story-modal-download"');
    expect(quizHtml).toContain('id="btn-story-modal-copy"');
    expect(quizHtml).toContain('Copy Challenge Link');
    expect(quizHtml).toContain('id="story-modal-safari-hint"');
    expect(quizHtml).toContain('Open in Safari');
    expect(quizHtml).toContain('id="story-modal-copy-fallback"');
    expect(quizHtml).toContain('id="story-modal-copy-fallback-input"');
    expect(quizExtrasJs).toContain("canvas.toDataURL('image/png')");
    expect(quizExtrasJs).toContain("storyPreviewImage.removeAttribute('src')");
    expect(quizExtrasJs).not.toContain('currentStoryPreviewUrl = URL.createObjectURL(blob)');

    const handleDownloadMatch = quizExtrasJs.match(
      /async function handleDownloadStoryCard\([\s\S]*?\n\}/
    );
    expect(handleDownloadMatch).not.toBeNull();
    const handleDownloadFn = handleDownloadMatch![0];
    expect(handleDownloadFn).toContain('openStoryPreviewModal(previewDataUrl, filename,');
    expect(handleDownloadFn).not.toContain("showToast('9:16 Story card saved!");
    expect(handleDownloadFn).not.toContain("canvas.toDataURL('image/png')");
  });

  it('encodes Story card PNGs once via canvasToBlob + FileReader Data URL and caches by quiz result with legacy toDataURL fallback', () => {
    expect(quizExtrasJs).toContain('new FileReader()');
    expect(quizExtrasJs).toContain('reader.readAsDataURL(blob)');
    expect(quizExtrasJs).toContain('function buildStoryCardCacheKey(');
    expect(quizExtrasJs).toContain('let cachedStoryCardEntry = null;');
    expect(quizExtrasJs).toContain('let inFlightStoryCardGeneration = null;');
    expect(quizExtrasJs).toContain("if (typeof canvas.toBlob === 'function')");
    expect(quizExtrasJs).toContain("else if (typeof canvas.toDataURL === 'function')");
  });

  it('uses challenge-oriented OG/Twitter metadata, preconnects to FloristOne CDN, and preserves og:image, friend-challenge hydration, and device-aware CTA routing', () => {
    expect(quizHtml).toContain(
      '<meta property="og:title" content="Can You Beat My Score? — Milestone Memory Quiz">'
    );
    expect(quizHtml).toContain(
      '<meta name="twitter:title" content="Can You Beat My Score? — Milestone Memory Quiz">'
    );
    expect(quizHtml).toMatch(/<meta property="og:description"[\s\S]*?beat your friend's score/i);
    expect(quizHtml).toMatch(/<meta name="twitter:description"[\s\S]*?beat your friend's score/i);
    expect(quizHtml).toContain(
      '<link rel="preconnect" href="https://cdn.floristone.com" crossorigin>'
    );
    expect(quizHtml).toContain(
      '<meta property="og:image" content="https://yearly.click/assets/og-card-quiz.png">'
    );
    expect(quizHtml).toContain(
      '<meta name="twitter:image" content="https://yearly.click/assets/og-card-quiz.png">'
    );
    expect(quizJs).toContain('function parseIncomingChallenge()');
    expect(quizJs).toContain('function applyDeviceAwareCtas()');
  });

  it('loads ../assets/quiz.js with defer, contains only the inline Consent Mode v2 bootstrap as a non-JSON-LD inline script, and keeps HTML below 80 KB raw', () => {
    expect(quizHtml).toMatch(
      /<script\s+[^>]*src=["']\.\.\/assets\/quiz\.js["'][^>]*\bdefer\b[^>]*><\/script>/i
    );

    const inlineScriptBlocks = [
      ...quizHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi),
    ].filter(
      (m) => !/\bsrc\s*=/i.test(m[1]) && !/\btype\s*=\s*["']application\/ld\+json["']/i.test(m[1])
    );
    expect(inlineScriptBlocks).toHaveLength(1);
    expect(inlineScriptBlocks[0][2]).toContain('__yearlyConsentBootstrapped');
    expect(Buffer.byteLength(inlineScriptBlocks[0][0], 'utf8')).toBeLessThan(1500);

    const rawBytes = Buffer.byteLength(quizHtml, 'utf8');
    expect(rawBytes).toBeLessThan(80 * 1024);
  });
});
