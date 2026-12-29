import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = path.resolve(__dirname, '..');
const QUIZ_HTML_PATH = path.join(ROOT_DIR, 'docs', 'quiz', 'index.html');

describe('Quiz WebView exports, Story card layout, and truthful copy guardrails', () => {
  const quizHtml = fs.readFileSync(QUIZ_HTML_PATH, 'utf8');

  it('removes unverified social proof, star rating, and 1-Click FloristOne claims', () => {
    expect(quizHtml).not.toContain('14,200+');
    expect(quizHtml).not.toContain('★★★★★');
    expect(quizHtml).not.toContain('1-Click FloristOne');
    expect(quizHtml).toContain('Pre-loaded FloristOne bouquet checkout links (US &amp; CA)');
    expect(quizHtml).toContain('Works directly inside calendar.google.com');
  });

  it('replaces blob .ics download with a Google Calendar template deep link', () => {
    expect(quizHtml).not.toContain('downloadDesktopReminderIcs');
    expect(quizHtml).not.toContain('yearly-desktop-install-reminder.ics');
    expect(quizHtml).not.toContain('Calendar reminder (.ics) downloaded!');
    expect(quizHtml).toMatch(
      /<a\s+id="btn-handoff-ics"[^>]*href="https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE/
    );
    expect(quizHtml).toContain('function buildGoogleCalendarReminderUrl(');
    expect(quizHtml).toContain('https://calendar.google.com/calendar/render?');
  });

  it('awaits document.fonts.ready with a bounded timeout before drawing the Story card canvas', () => {
    expect(quizHtml).toContain('async function waitForFontsReady(');
    expect(quizHtml).toContain('document.fonts.ready');
    expect(quizHtml).toContain('await waitForFontsReady(');
    expect(quizHtml).toContain('async function generateStoryCardBlob(');
  });

  it('provides an accessible inline Story card preview modal with object URL cleanup and no false saved toast on fallback', () => {
    expect(quizHtml).toContain('id="story-preview-modal"');
    expect(quizHtml).toContain('role="dialog"');
    expect(quizHtml).toContain('aria-modal="true"');
    expect(quizHtml).toContain('Press and hold the image to save to Photos');
    expect(quizHtml).toContain('id="story-preview-image"');
    expect(quizHtml).toContain('id="btn-close-story-modal"');
    expect(quizHtml).toContain('id="btn-story-modal-download"');
    expect(quizHtml).toContain('function revokeStoryPreviewUrl()');
    expect(quizHtml).toContain('URL.revokeObjectURL(currentStoryPreviewUrl)');

    const handleDownloadMatch = quizHtml.match(
      /async function handleDownloadStoryCard\([\s\S]*?\n {4}\}/
    );
    expect(handleDownloadMatch).not.toBeNull();
    const handleDownloadFn = handleDownloadMatch![0];
    expect(handleDownloadFn).toContain('openStoryPreviewModal(blob, filename)');
    expect(handleDownloadFn).not.toContain("showToast('9:16 Story card saved!");
  });

  it('preserves og:image, twitter:image, friend-challenge hydration, and device-aware CTA routing', () => {
    expect(quizHtml).toContain(
      '<meta property="og:image" content="https://yearly.click/assets/og-card-quiz.png">'
    );
    expect(quizHtml).toContain(
      '<meta name="twitter:image" content="https://yearly.click/assets/og-card-quiz.png">'
    );
    expect(quizHtml).toContain('function parseIncomingChallenge()');
    expect(quizHtml).toContain('function applyDeviceAwareCtas()');
  });
});
