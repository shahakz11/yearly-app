import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = path.resolve(__dirname, '..');
const ANALYTICS_PATH = path.join(ROOT_DIR, 'docs', 'assets', 'analytics.js');
const INDEX_HTML_PATH = path.join(ROOT_DIR, 'docs', 'index.html');
const QUIZ_HTML_PATH = path.join(ROOT_DIR, 'docs', 'quiz', 'index.html');

describe('Website mobile quiz handoff & zero-tracking compliance', () => {
  it('includes sm:hidden mobile quiz handoff card in docs/index.html while enabling live GWM CTAs and preserving zero tracking', () => {
    const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
    const quizHtml = fs.readFileSync(QUIZ_HTML_PATH, 'utf8');

    expect(indexHtml).toContain('id="mobile-quiz-handoff"');
    expect(indexHtml).toContain('class="sm:hidden');
    expect(indexHtml).toContain('id="hero-mobile-quiz-cta" href="quiz/"');
    expect(indexHtml).toContain('window.YEARLY_GWM_MARKETPLACE_APPROVED = true');

    // Enforce zero-tracking commitment (no analytics.js, gtag, or YearlyAnalytics hooks)
    expect(fs.existsSync(ANALYTICS_PATH)).toBe(false);
    expect(indexHtml).not.toContain('analytics.js');
    expect(indexHtml).not.toContain('YearlyAnalytics');
    expect(quizHtml).not.toContain('analytics.js');
    expect(quizHtml).not.toContain('YearlyAnalytics');
    expect(quizHtml).not.toContain("trackQuizEvent('quiz_start'");
  });
});
