import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = path.resolve(__dirname, '..');
const INDEX_HTML_PATH = path.join(ROOT_DIR, 'docs', 'index.html');
const QUIZ_HTML_PATH = path.join(ROOT_DIR, 'docs', 'quiz', 'index.html');
const QUIZ_JS_PATH = path.join(ROOT_DIR, 'docs', 'assets', 'quiz.js');
const QUIZ_EXTRAS_JS_PATH = path.join(ROOT_DIR, 'docs', 'assets', 'quiz-results-extras.js');

describe('Milestone Memory Quiz honest copy, state integrity, and accessibility guardrails', () => {
  const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const quizHtml = fs.readFileSync(QUIZ_HTML_PATH, 'utf8');
  const quizJs = fs.readFileSync(QUIZ_JS_PATH, 'utf8');
  const quizExtrasJs = fs.readFileSync(QUIZ_EXTRAS_JS_PATH, 'utf8');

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

  test('tracks GA4 beacon events for #desktop-quiz-band-cta and uses unified YearlyAnalytics context for quiz FloristOne links without duplicate quiz_affiliate_click', () => {
    expect(indexHtml).toContain("document.getElementById('desktop-quiz-band-cta')");
    expect(indexHtml).toContain("window.YearlyAnalytics.trackEvent('desktop_quiz_band_click'");
    expect(indexHtml).toContain("cta_location: 'desktop_quiz_band'");
    expect(indexHtml).toContain("transport_type: 'beacon'");

    expect(quizHtml).toContain(
      'href="https://www.floristone.com/index.cfm?source_id=aff&amp;affiliateid=2026097209&amp;sub_id=web_quiz__general__browse"'
    );
    expect(quizHtml).toContain('data-cta-location="quiz_result_browse"');
    expect(quizHtml).toContain('id="result-gifting-delivery-note"');

    // Unified affiliate tracking via YearlyAnalytics.setContext (no duplicate quiz_affiliate_click)
    expect(quizJs).not.toContain('quiz_affiliate_click');
    expect(quizJs).toMatch(
      /window\.YearlyAnalytics\.setContext\(\{\s*quiz_tier:\s*tierKey,\s*score:\s*scorePercent,?\s*\}\)/
    );
    expect(quizJs).toContain('window.YearlyAnalytics.setContext({ quiz_tier: null, score: null })');
    expect(quizJs).toContain('QUIZ_TIER_BOUQUETS');
    expect(quizJs).toContain('renderPersonalizedGiftingOffers');
    expect(quizJs).toContain("sku: 'F1-120'");
    expect(quizJs).toContain("sku: 'F1-119'");
    expect(quizJs).toContain("price: '$79.95'");
  });

  test('decorates mobile handoff and share channel URLs with distinct utm_content parameters', () => {
    expect(quizJs).toContain(
      "const HANDOFF_UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];"
    );
    expect(quizJs).toContain('function buildHandoffStoreUrl(baseUrl, action)');
    expect(quizJs).toContain("if (!urlObj.searchParams.has('utm_source')) {");
    expect(quizJs).toContain("urlObj.searchParams.set('utm_source', 'quiz_handoff');");
    expect(quizJs).toContain("if (!urlObj.searchParams.has('utm_medium')) {");
    expect(quizJs).toContain("urlObj.searchParams.set('utm_medium', 'mobile_handoff');");
    expect(quizJs).toContain("urlObj.searchParams.set('utm_content', action)");
    expect(quizJs).toContain("buildHandoffStoreUrl(CHROME_STORE_URL, 'calendar')");
    expect(quizJs).toContain("buildHandoffStoreUrl(WORKSPACE_ADDON_URL, 'calendar')");
    expect(quizJs).toContain("buildHandoffStoreUrl(CHROME_STORE_URL, 'email')");
    expect(quizJs).toContain("buildHandoffStoreUrl(WORKSPACE_ADDON_URL, 'email')");
    expect(quizJs).toContain("buildHandoffStoreUrl(CHROME_STORE_URL, 'sms')");
    expect(quizJs).toContain("buildHandoffStoreUrl(CHROME_STORE_URL, 'copy')");

    expect(quizJs).toContain('function buildChallengeUrl(score, tierKey, channel)');
    expect(quizJs).toContain("params.set('utm_content', String(channel))");
    expect(quizJs).toContain("buildChallengeUrl(score, currentTierKey, 'native_share')");
    expect(quizJs).toContain("buildChallengeUrl(score, currentTierKey, 'story_card')");
    expect(quizJs).toContain("buildChallengeUrl(score, currentTierKey, 'sms')");
    expect(quizJs).toContain("buildChallengeUrl(score, currentTierKey, 'whatsapp')");
    expect(quizJs).toContain("buildChallengeUrl(score, currentTierKey, 'twitter')");
    expect(quizJs).toContain("buildChallengeUrl(score, currentTierKey, 'clipboard')");
  });

  test('updates #story-preview-modal-desc with desktop download instructions when direct download is allowed', () => {
    expect(quizExtrasJs).toContain("document.getElementById('story-preview-modal-desc')");
    expect(quizExtrasJs).toContain("? 'Click Download PNG to save your card'");
    expect(quizExtrasJs).toContain(": 'Press and hold the image to save to Photos'");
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
    expect(quizJs).not.toMatch(/userAnswers\[qIdx\]\s*\?\?\s*0/);
    expect(quizJs).toContain('findFirstUnansweredIndex');
    expect(quizJs).toContain('isValidAnswerForQuestion');
  });

  test('resets score gauge strokeDashoffset, score text, and active timers on retake', () => {
    expect(quizJs).toContain("const GAUGE_CIRCUMFERENCE = '314.159'");
    expect(quizJs).toContain('circle.style.strokeDashoffset = GAUGE_CIRCUMFERENCE');
    expect(quizJs).toContain("scoreDisplay.textContent = '0%'");
    expect(quizJs).toContain('clearTimeout(gaugeAnimationTimer)');
    expect(quizJs).toContain('clearInterval(scoreCountUpTimer)');
  });

  test('includes required WAI-ARIA semantics and reduced-motion safeguards', () => {
    expect(quizHtml).toMatch(
      /<fieldset\b[^>]*id="options-container"[^>]*role="radiogroup"[^>]*aria-labelledby="question-title"/i
    );
    expect(quizHtml).toMatch(/<div\b[^>]*id="toast"[^>]*role="status"[^>]*aria-live="polite"/i);
    expect(quizHtml).toMatch(/id="btn-share-twitter"[^>]*aria-label=/i);
    expect(quizHtml).toMatch(/id="btn-share-whatsapp"[^>]*aria-label=/i);
    expect(quizHtml).toMatch(/<canvas\b[^>]*id="confetti-canvas"[^>]*aria-hidden="true"/i);
    expect(quizJs).toContain("window.matchMedia('(prefers-reduced-motion: reduce)').matches");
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

  test('keeps #quiz-overview visible in static HTML with all 6 questions and choices and toggles hidden in transitionToScreen()', () => {
    const normalizeText = (value: string): string =>
      value
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&rsquo;|&#39;|&apos;/gi, "'")
        .replace(/&ldquo;|&rdquo;|&quot;/gi, '"')
        .replace(/&mdash;/gi, '—')
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/\s+/g, ' ')
        .replace(/\s+([,.:;?!])/g, '$1')
        .trim();

    const overviewMatch = quizHtml.match(
      /<section\b([^>]*\bid="quiz-overview"[^>]*)>([\s\S]*?)<\/section>/i
    );
    expect(overviewMatch).toBeTruthy();
    const overviewAttrs = overviewMatch?.[1] || '';
    const overviewText = normalizeText(overviewMatch?.[2] || '');
    expect(overviewAttrs).not.toMatch(/\b(?:hidden|sr-only)\b/i);

    const questionsArrayMatch = quizJs.match(/const questions = (\[[\s\S]*?\n {2}\]);/);
    expect(questionsArrayMatch).toBeTruthy();
    const canonicalQuestions = Function(
      `"use strict"; return (${questionsArrayMatch?.[1]});`
    )() as Array<{
      id: number;
      category: string;
      title: string;
      options: Array<{ text: string; score: number }>;
    }>;
    expect(canonicalQuestions).toHaveLength(6);

    for (const q of canonicalQuestions) {
      expect(overviewText).toContain(normalizeText(q.title));
      for (const option of q.options) {
        expect(overviewText).toContain(normalizeText(option.text));
      }
    }

    const jsonLdMatch = quizHtml.match(
      /<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i
    );
    expect(jsonLdMatch).toBeTruthy();
    const parsedGraph = JSON.parse(jsonLdMatch?.[1] || '{}') as {
      '@graph'?: Array<{
        '@type'?: string | string[];
        '@id'?: string;
        about?: { '@id'?: string };
        itemListElement?: Array<unknown>;
        mainEntity?: Array<{
          '@type'?: string;
          name?: string;
          acceptedAnswer?: { '@type'?: string; text?: string };
        }>;
      }>;
    };
    const graphNodes = parsedGraph['@graph'] || [];
    expect(
      graphNodes.some(
        (node) =>
          node['@type'] === 'Quiz' ||
          (Array.isArray(node['@type']) && node['@type'].includes('Quiz'))
      )
    ).toBe(false);

    const webPageNode = graphNodes.find((node) => node['@type'] === 'WebPage');
    expect(webPageNode?.about).toEqual({ '@id': 'https://yearly.click/#app' });

    const breadcrumbNode = graphNodes.find((node) => node['@type'] === 'BreadcrumbList');
    expect(breadcrumbNode?.itemListElement?.length).toBeGreaterThanOrEqual(2);

    const faqNode = graphNodes.find(
      (node) => node['@type'] === 'FAQPage' && node['@id'] === 'https://yearly.click/quiz/#faq'
    );
    expect(faqNode?.mainEntity).toHaveLength(3);
    for (const faqItem of faqNode?.mainEntity || []) {
      expect(faqItem['@type']).toBe('Question');
      expect(faqItem.acceptedAnswer?.['@type']).toBe('Answer');
      expect(overviewText).toContain(normalizeText(faqItem.name || ''));
      expect(overviewText).toContain(normalizeText(faqItem.acceptedAnswer?.text || ''));
    }

    expect(quizJs).toContain("const quizOverview = document.getElementById('quiz-overview');");
    expect(quizJs).toMatch(
      /function transitionToScreen\([\s\S]*?if \(quizOverview\)[\s\S]*?targetScreen === screenIntro[\s\S]*?quizOverview\.classList\.remove\('hidden'\)[\s\S]*?quizOverview\.classList\.add\('hidden'\)/
    );
  });
});
