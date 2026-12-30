import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = path.resolve(__dirname, '..');
const INDEX_HTML_PATH = path.join(ROOT_DIR, 'docs', 'index.html');
const QUIZ_HTML_PATH = path.join(ROOT_DIR, 'docs', 'quiz', 'index.html');

describe('Milestone Memory Quiz honest copy, state integrity, and accessibility guardrails', () => {
  const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const quizHtml = fs.readFileSync(QUIZ_HTML_PATH, 'utf8');

  test('contains zero fabricated social proof, unverified star ratings, unverified percentiles, or fear-based copy', () => {
    expect(quizHtml).not.toContain('14,200+');
    expect(quizHtml).not.toMatch(/>\s*(?:MT|SK|AL)\s*</);
    expect(quizHtml).not.toContain('★★★★★');
    expect(quizHtml).not.toMatch(/top\s*[- ]?\s*4%/i);
    expect(quizHtml).not.toMatch(/top\s*[- ]?\s*38%/i);
    expect(quizHtml).not.toMatch(/relationship catastrophe/i);
    expect(quizHtml).not.toMatch(/Critical Relationship Emergency/i);
    expect(quizHtml).not.toMatch(/relationship treason/i);
    expect(quizHtml).not.toMatch(/Code Red/i);
    expect(quizHtml).not.toMatch(/Panic Probability/i);
    expect(indexHtml).not.toMatch(/panic-risk/i);
  });

  test('tracks GA4 beacon events for #desktop-quiz-band-cta and #result-gifting-cta without altering FloristOne affiliate params', () => {
    expect(indexHtml).toContain("document.getElementById('desktop-quiz-band-cta')");
    expect(indexHtml).toContain("window.YearlyAnalytics.trackEvent('desktop_quiz_band_click'");
    expect(indexHtml).toContain("cta_location: 'desktop_quiz_band'");
    expect(indexHtml).toContain("transport_type: 'beacon'");

    expect(quizHtml).toContain(
      'href="https://www.floristone.com/index.cfm?source_id=aff&amp;affiliateid=2026097209&amp;sub_id=web_quiz__result__browse"'
    );
    expect(quizHtml).toContain("document.getElementById('result-gifting-cta')");
    expect(quizHtml).toContain("trackQuizEvent('quiz_affiliate_click'");
    expect(quizHtml).toContain("affiliate_partner: 'floristone'");
    expect(quizHtml).toContain("transport_type: 'beacon'");
  });

  test('decorates mobile handoff and share channel URLs with distinct utm_content parameters', () => {
    expect(quizHtml).toContain('function buildHandoffStoreUrl(baseUrl, action)');
    expect(quizHtml).toContain("urlObj.searchParams.set('utm_source', 'quiz_handoff')");
    expect(quizHtml).toContain("urlObj.searchParams.set('utm_medium', 'mobile_handoff')");
    expect(quizHtml).toContain("urlObj.searchParams.set('utm_content', action)");
    expect(quizHtml).toContain("buildHandoffStoreUrl(CHROME_STORE_URL, 'calendar')");
    expect(quizHtml).toContain("buildHandoffStoreUrl(WORKSPACE_ADDON_URL, 'calendar')");
    expect(quizHtml).toContain("buildHandoffStoreUrl(CHROME_STORE_URL, 'email')");
    expect(quizHtml).toContain("buildHandoffStoreUrl(WORKSPACE_ADDON_URL, 'email')");
    expect(quizHtml).toContain("buildHandoffStoreUrl(CHROME_STORE_URL, 'sms')");
    expect(quizHtml).toContain("buildHandoffStoreUrl(CHROME_STORE_URL, 'copy')");

    expect(quizHtml).toContain('function buildChallengeUrl(score, tierKey, channel)');
    expect(quizHtml).toContain("params.set('utm_content', String(channel))");
    expect(quizHtml).toContain("buildChallengeUrl(score, currentTierKey, 'native_share')");
    expect(quizHtml).toContain("buildChallengeUrl(score, currentTierKey, 'story_card')");
    expect(quizHtml).toContain("buildChallengeUrl(score, currentTierKey, 'sms')");
    expect(quizHtml).toContain("buildChallengeUrl(score, currentTierKey, 'whatsapp')");
    expect(quizHtml).toContain("buildChallengeUrl(score, currentTierKey, 'twitter')");
    expect(quizHtml).toContain("buildChallengeUrl(score, currentTierKey, 'clipboard')");
  });

  test('updates #story-preview-modal-desc with desktop download instructions when direct download is allowed', () => {
    expect(quizHtml).toContain("document.getElementById('story-preview-modal-desc')");
    expect(quizHtml).toContain("? 'Click Download PNG to save your card'");
    expect(quizHtml).toContain(": 'Press and hold the image to save to Photos'");
  });

  test('displays honest local-browser privacy messaging on the intro card', () => {
    expect(quizHtml).toContain(
      'Yearly Milestone Check • 6 Quick Questions • Runs 100% Locally in Your Browser'
    );
    expect(quizHtml).toContain('6 practical questions');
    expect(quizHtml).toContain('Instant results, no waiting');
    expect(quizHtml).toContain('100% private in your browser');
    expect(quizHtml).toContain(
      'Private by design — your answers stay in this browser tab and are never sent to a server.'
    );
  });

  test('removes the fake analyzing interstitial and artificial delay', () => {
    expect(quizHtml).not.toContain('id="screen-analyzing"');
    expect(quizHtml).not.toContain('analyzing-progress-bar');
    expect(quizHtml).not.toContain('Calculating temporal recall neurons');
  });

  test('validates answers before scoring and never defaults missing answers to index 0', () => {
    expect(quizHtml).not.toMatch(/userAnswers\[qIdx\]\s*\?\?\s*0/);
    expect(quizHtml).toContain('findFirstUnansweredIndex');
    expect(quizHtml).toContain('isValidAnswerForQuestion');
  });

  test('resets score gauge strokeDashoffset, score text, and active timers on retake', () => {
    expect(quizHtml).toContain("const GAUGE_CIRCUMFERENCE = '314.159'");
    expect(quizHtml).toContain('circle.style.strokeDashoffset = GAUGE_CIRCUMFERENCE');
    expect(quizHtml).toContain("scoreDisplay.textContent = '0%'");
    expect(quizHtml).toContain('clearTimeout(gaugeAnimationTimer)');
    expect(quizHtml).toContain('clearInterval(scoreCountUpTimer)');
  });

  test('includes required WAI-ARIA semantics and reduced-motion safeguards', () => {
    expect(quizHtml).toMatch(
      /<fieldset\b[^>]*id="options-container"[^>]*role="radiogroup"[^>]*aria-labelledby="question-title"/i
    );
    expect(quizHtml).toMatch(/<div\b[^>]*id="toast"[^>]*role="status"[^>]*aria-live="polite"/i);
    expect(quizHtml).toMatch(/id="btn-share-twitter"[^>]*aria-label=/i);
    expect(quizHtml).toMatch(/id="btn-share-whatsapp"[^>]*aria-label=/i);
    expect(quizHtml).toMatch(/<canvas\b[^>]*id="confetti-canvas"[^>]*aria-hidden="true"/i);
    expect(quizHtml).toContain("window.matchMedia('(prefers-reduced-motion: reduce)').matches");
  });

  test('stacks #story-preview-modal and top-anchored #toast above the consent banner without losing ARIA attributes', () => {
    const modalTag = quizHtml.match(/<div\b[^>]*id="story-preview-modal"[^>]*>/i)?.[0] || '';
    expect(modalTag).toContain('role="dialog"');
    expect(modalTag).toContain('aria-modal="true"');
    expect(modalTag).toContain('z-[300]');

    const toastTag = quizHtml.match(/<div\b[^>]*id="toast"[^>]*>/i)?.[0] || '';
    expect(toastTag).toContain('role="status"');
    expect(toastTag).toContain('aria-live="polite"');
    expect(toastTag).toContain('aria-atomic="true"');
    expect(toastTag).toContain('top-20');
    expect(toastTag).toContain('z-[400]');
    expect(toastTag).not.toContain('bottom-6');
  });

  test('keeps #quiz-overview visible in static HTML on initial load and toggles hidden in transitionToScreen()', () => {
    const overviewTag = quizHtml.match(/<section\b[^>]*id="quiz-overview"[^>]*>/i)?.[0] || '';
    expect(overviewTag).toBeTruthy();
    expect(overviewTag).not.toMatch(/\bhidden\b/);

    expect(quizHtml).toContain("const quizOverview = document.getElementById('quiz-overview');");
    expect(quizHtml).toMatch(
      /function transitionToScreen\([\s\S]*?if \(quizOverview\)[\s\S]*?targetScreen === screenIntro[\s\S]*?quizOverview\.classList\.remove\('hidden'\)[\s\S]*?quizOverview\.classList\.add\('hidden'\)/
    );
  });
});
