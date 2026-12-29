import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = path.resolve(__dirname, '..');
const QUIZ_HTML_PATH = path.join(ROOT_DIR, 'docs', 'quiz', 'index.html');

describe('Milestone Memory Quiz honest copy, state integrity, and accessibility guardrails', () => {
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
});
