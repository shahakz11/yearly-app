(function () {
  'use strict';

  const CURRENT_SCRIPT_URL =
    document.currentScript && document.currentScript.src ? document.currentScript.src : '';
  const RESULTS_EXTRAS_URL = CURRENT_SCRIPT_URL
    ? new URL('./quiz-results-extras.js', CURRENT_SCRIPT_URL).href
    : '../assets/quiz-results-extras.js';

  // -------------------------------------------------------------
  // Quiz Questions Data (Calibrated 0 to 24 points)
  // -------------------------------------------------------------
  const questions = [
    {
      id: 1,
      category: 'Recall Timing',
      title: "Your close friend's birthday is next Tuesday. When do you usually notice it?",
      options: [
        { text: '1 to 2 weeks ahead — my message or gift is already planned.', score: 4 },
        { text: 'The morning of, when I see a calendar alert or social post.', score: 2 },
        { text: 'Late in the evening when I check messages or social updates.', score: 1 },
        { text: 'Usually a day or two later when it comes up in conversation.', score: 0 },
      ],
    },
    {
      id: 2,
      category: 'Date Precision',
      title:
        "Can you name your partner or closest friend's exact birthdate without checking a phone or calendar?",
      options: [
        { text: 'Yes, right away without needing to double-check.', score: 4 },
        { text: 'Usually, after pausing for a few seconds to think.', score: 2 },
        { text: 'I remember the month, though I often verify the exact day.', score: 1 },
        { text: 'I usually need to check my phone or messages to be sure.', score: 0 },
      ],
    },
    {
      id: 3,
      category: 'Advance Planning',
      title:
        'How often do you find yourself looking for a gift the evening before a birthday or anniversary?',
      options: [
        { text: 'Rarely — I like having a week or two of lead time.', score: 4 },
        { text: 'Once or twice a year during especially busy weeks.', score: 2 },
        { text: 'Pretty regularly, even when I mean to shop earlier.', score: 1 },
        { text: 'Almost every time — short-notice shopping is my usual pattern.', score: 0 },
      ],
    },
    {
      id: 4,
      category: 'Tracking Setup',
      title: 'How do you currently track birthdays and anniversaries?',
      options: [
        { text: 'Automated calendar reminders timed 14d, 7d, & 3d in advance.', score: 4 },
        { text: 'A mix of social notifications, group chats, and notes.', score: 2 },
        { text: 'Mostly from memory without dedicated reminders.', score: 1 },
        { text: "I don't have a consistent tracking system yet.", score: 0 },
      ],
    },
    {
      id: 5,
      category: 'Gift Preparedness',
      title:
        'If someone asked what your mom, dad, or partner would enjoy for their next milestone, could you answer?',
      options: [
        { text: 'Yes, I keep a running list of gift ideas throughout the year.', score: 4 },
        { text: 'I have a general direction in mind (like something cozy or practical).', score: 2 },
        { text: 'I would need some time to brainstorm or ask around.', score: 1 },
        { text: 'I usually pick up a quick gift card at the last minute.', score: 0 },
      ],
    },
    {
      id: 6,
      category: 'Biggest Reminder Challenge',
      title: 'What is the hardest part of keeping up with birthdays and anniversaries?',
      options: [
        { text: 'Nothing major — early calendar reminders give me plenty of runway.', score: 4 },
        { text: 'Finding time to plan a thoughtful gift during busy work weeks.', score: 2 },
        { text: 'Remembering early enough to reach out before the day gets away.', score: 2 },
        { text: 'Keeping all the dates organized in one reliable place.', score: 0 },
      ],
    },
  ];

  // -------------------------------------------------------------
  // Results Tiers (80-100%, 50-79%, 20-49%, 0-19%)
  // -------------------------------------------------------------
  const tiers = {
    master: {
      min: 80,
      badge: '🏆 Proactive Planner',
      badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
      color: "#047857",
      title: 'The Milestone Master',
      tagline: 'You already have strong habits — automated reminders can keep them effortless.',
      description:
        'You stay ahead of important dates and rarely feel rushed. Even with great habits, busy travel weeks or work deadlines can still crowd out manual tracking. Yearly can quietly run a daily 24-hour Chrome sync or a 365-day Workspace scan window with opt-in weekly sync in Google Calendar and send reminders 14d, 7d, 3d, and 1d early (defaulting to 7d and 3d) so you never have to double-check manually.',
      ctaHeadline: 'Keep your milestone streak effortless.',
      ctaSubcopy:
        'Even organized planners run into busy weeks. Yearly — Google Calendar Assistant runs a daily 24-hour Chrome sync plus a 365-day Workspace scan window with opt-in weekly sync and alerts you 14d, 7d, 3d, and 1d early (defaulting to 7d and 3d) right inside Google Calendar.',
      panicMetric: '1–2 Weeks Ahead',
      giftMetric: 'Proactive & Thoughtful',
      autonomyMetric: 'Well-Structured',
    },
    improviser: {
      min: 50,
      badge: '⚡ Almost Automated',
      badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
      color: "#b45309",
      title: 'The Last-Minute Improviser',
      tagline: 'You usually remember in time, and a few early alerts would make it much calmer.',
      description:
        'You care about showing up for the people in your life, but busy schedules make manual tracking easy to overlook until the day arrives. Shifting from day-of reminders to a calm 7-day lead time gives you breathing room to pick a thoughtful note or gift without rushing.',
      ctaHeadline: 'Trade day-of rushes for calm 7-day reminders.',
      ctaSubcopy:
        'Give yourself breathing room before every celebration. Yearly — Google Calendar Assistant runs a daily 24-hour Chrome sync plus a 365-day Workspace scan window with opt-in weekly sync and lets you configure alerts 14d, 7d, 3d, and 1d early (defaulting to 7d and 3d).',
      panicMetric: 'Day-Of / Short Notice',
      giftMetric: 'Occasional Rush',
      autonomyMetric: 'Partially Tracked',
    },
    scrambler: {
      min: 20,
      badge: '🗓️ Ready for Automation',
      badgeClass: 'bg-orange-100 text-orange-800 border-orange-200',
      color: "#c2410c",
      title: 'The Busy Juggler',
      tagline:
        'Juggling dates in your head is tough — automated calendar alerts can do the heavy lifting.',
      description:
        'With work, family, and daily notifications competing for attention, it is completely normal for recurring dates to slip past until the evening before. Moving birthdays and anniversaries out of memory and into automated Google Calendar reminders turns short-notice errands into simple, planned moments.',
      ctaHeadline: 'Let your calendar remember every date for you.',
      ctaSubcopy:
        'Meet Yearly — Google Calendar Assistant. Automatically detects birthdays & anniversaries via a daily 24-hour Chrome sync and a 365-day Workspace scan window with opt-in weekly sync, and lets you configure alerts 14d, 7d, 3d, and 1d early (defaulting to 7d and 3d).',
      panicMetric: 'Same-Day / Late Notice',
      giftMetric: 'Last-Minute Pickups',
      autonomyMetric: 'Manual Memory',
    },
    amnesiac: {
      min: 0,
      badge: '🌱 Fresh Start',
      badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
      color: "#be123c",
      title: 'The Clean-Slate Tracker',
      tagline: 'No system yet? That makes it easy to set up automated reminders from day one.',
      description:
        'Human memory was never meant to track dozens of annual dates alongside a full schedule. Starting fresh with automated reminders inside Google Calendar lets you build a reliable, stress-free routine in minutes — with early alerts that give you plenty of time to reach out or plan a gift.',
      ctaHeadline: 'Build a calm milestone routine in minutes.',
      ctaSubcopy:
        'Take the pressure off your memory. Yearly — Google Calendar Assistant runs a daily 24-hour Chrome sync plus a 365-day Workspace scan window with opt-in weekly sync and sends alerts 14d, 7d, 3d, and 1d early (defaulting to 7d and 3d) inside Google Calendar.',
      panicMetric: 'Needs Early Alerts',
      giftMetric: 'Ready for a System',
      autonomyMetric: 'Starting Fresh',
    },
  };

  const ALLOWED_TIER_KEYS = new Set(['master', 'improviser', 'scrambler', 'amnesiac']);
  const FLORISTONE_AFFILIATE_ID = '2026097209';
  const QUIZ_TIER_BOUQUETS = {
    master: {
      headline: 'Planning ahead for a milestone? Pick a thoughtful US & Canada delivery.',
      items: [
        {
          sku: 'F1-119',
          name: 'Happy Anniversary Balloon Bouquet',
          price: '$79.95',
          summary: '6 latex & 2 mylar anniversary balloons',
          image: 'https://cdn.floristone.com/large/fam119_d1.jpg',
        },
        {
          sku: 'B21-4969',
          name: 'Pure Perfection Bouquet',
          price: '$94.95',
          summary: 'Hot pink roses, gerbera daisies & blue iris',
          image: 'https://cdn.floristone.com/large/B21-4969_d1.jpg',
        },
        {
          sku: 'B19-4387',
          name: 'The True Romance Rose Bouquet',
          price: '$99.95',
          summary: 'Red, pink & fuchsia roses in a glass vase',
          image: 'https://cdn.floristone.com/large/B19-4387_d1.jpg',
        },
      ],
    },
    improviser: {
      headline: 'Need a gift fast? Send a celebratory bouquet delivered across the US & Canada.',
      items: [
        {
          sku: 'F1-120',
          name: 'Happy Birthday Balloon Bouquet',
          price: '$79.95',
          summary: '6 latex & 2 mylar birthday balloons',
          image: 'https://cdn.floristone.com/large/fam120_d1.jpg',
        },
        {
          sku: 'FAA-103',
          name: 'Fresh',
          price: '$84.95',
          summary: 'Hot pink spray roses & white daisy pompons',
          image: 'https://cdn.floristone.com/large/FAA-103.jpg',
        },
        {
          sku: 'B07',
          name: 'Best Day Bouquet',
          price: '$94.95',
          summary: 'Sunflowers, hot pink roses & lilies',
          image: 'https://cdn.floristone.com/large/B07_d1.jpg',
        },
      ],
    },
    scrambler: {
      headline: 'Skip the last-minute scramble with ready-to-send US & Canada favorites.',
      items: [
        {
          sku: 'F1-120',
          name: 'Happy Birthday Balloon Bouquet',
          price: '$79.95',
          summary: '6 latex & 2 mylar birthday balloons',
          image: 'https://cdn.floristone.com/large/fam120_d1.jpg',
        },
        {
          sku: 'B08',
          name: 'Pink Posh Bouquet',
          price: '$89.95',
          summary: 'Hot pink roses, Asiatic lilies & greens',
          image: 'https://cdn.floristone.com/large/B08_d1.jpg',
        },
        {
          sku: 'C23-4886',
          name: 'French Garden',
          price: '$89.95',
          summary: 'Lush green indoor plants in a woven basket',
          image: 'https://cdn.floristone.com/large/C23-4886_d1.jpg',
        },
      ],
    },
    amnesiac: {
      headline: 'Have a date coming up soon? Start with an easy crowd-pleaser.',
      items: [
        {
          sku: 'F1-120',
          name: 'Happy Birthday Balloon Bouquet',
          price: '$79.95',
          summary: '6 latex & 2 mylar birthday balloons',
          image: 'https://cdn.floristone.com/large/fam120_d1.jpg',
        },
        {
          sku: 'FAA-129',
          name: 'Lively Flower Arrangement',
          price: '$84.95',
          summary: 'Peach Asiatic lilies & white alstroemeria',
          image: 'https://cdn.floristone.com/large/FAA-129.jpg',
        },
        {
          sku: 'B11',
          name: 'High Style Bouquet',
          price: '$99.95',
          summary: 'Red roses, Stargazer & Peruvian lilies',
          image: 'https://cdn.floristone.com/large/B11_d1.jpg',
        },
      ],
    },
  };
  const QUIZ_CANONICAL_URL = 'https://yearly.click/quiz/';
  const CHROME_STORE_URL =
    'https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn';
  const WORKSPACE_ADDON_URL = 'https://workspace.google.com/marketplace/app/yearly/729862306327';
  const GAUGE_CIRCUMFERENCE = '314.159';

  function init() {
    // -------------------------------------------------------------
    // State Tracking
    // -------------------------------------------------------------
    let currentQuestionIndex = 0;
    const userAnswers = []; // stores selected option index for each question

    // DOM Elements
    const screenIntro = document.getElementById('screen-intro');
    const screenQuestions = document.getElementById('screen-questions');
    const screenResults = document.getElementById('screen-results');
    const quizOverview = document.getElementById('quiz-overview');
    const allScreens = [screenIntro, screenQuestions, screenResults];

    if (!screenIntro || !screenQuestions || !screenResults) {
      return;
    }

    const introHeading = document.getElementById('intro-heading');
    const questionTitle = document.getElementById('question-title');
    const resultTierTitle = document.getElementById('result-tier-title');

    const btnToggleMotion = document.getElementById('btn-toggle-motion');
    const motionToggleIcon = document.getElementById('motion-toggle-icon');
    const motionToggleLabel = document.getElementById('motion-toggle-label');

    const btnStart = document.getElementById('btn-start-quiz');
    const btnPrev = document.getElementById('btn-prev-question');
    const btnNext = document.getElementById('btn-next-question');
    const btnNextLabel = document.getElementById('btn-next-label');
    const btnRetake = document.getElementById('btn-retake-quiz');
    const questionIndicator = document.getElementById('question-indicator');
    const categoryBadge = document.getElementById('category-badge');
    const quizProgressBar = document.getElementById('quiz-progress-bar');
    const progressBarFill = document.getElementById('progress-bar-fill');
    const optionsContainer = document.getElementById('options-container');

    const btnCopyScore = document.getElementById('btn-copy-score');
    const btnNativeShare = document.getElementById('btn-native-share');
    const btnDownloadStory = document.getElementById('btn-download-story');
    const btnShareSms = document.getElementById('btn-share-sms');
    const btnShareTwitter = document.getElementById('btn-share-twitter');
    const btnShareWhatsapp = document.getElementById('btn-share-whatsapp');
    const shareModuleSubtitle = document.getElementById('share-module-subtitle');
    const storyThumbScore = document.getElementById('story-thumb-score');
    const shareCopyFallback = document.getElementById('share-copy-fallback');
    const shareCopyFallbackInput = document.getElementById('share-copy-fallback-input');
    const introChallengeBanner = document.getElementById('intro-challenge-banner');
    const introChallengeHeadline = document.getElementById('intro-challenge-headline');
    const introChallengeSubcopy = document.getElementById('intro-challenge-subcopy');
    const btnStartQuizLabel = document.getElementById('btn-start-quiz-label');
    const resultChallengeVerdict = document.getElementById('result-challenge-verdict');
    const resultChallengeVerdictText = document.getElementById('result-challenge-verdict-text');
    const toast = document.getElementById('toast');
    const toastMessage = document.getElementById('toast-message');

    let currentCalculatedScore = 0;
    let currentTierKey = null;
    let currentTierData = null;
    let incomingChallenge = null;
    let toastTimeoutId = null;

    // Lazy-loaded post-completion extras module state
    let resultsExtrasModulePromise = null;
    let resultsExtrasModule = null;
    let activeResultsRenderToken = 0;

    function loadResultsExtras() {
      if (resultsExtrasModule) {
        return Promise.resolve(resultsExtrasModule);
      }
      if (!resultsExtrasModulePromise) {
        resultsExtrasModulePromise = import(RESULTS_EXTRAS_URL)
          .then((mod) => {
            resultsExtrasModule = mod;
            return mod;
          })
          .catch((err) => {
            resultsExtrasModulePromise = null;
            throw err;
          });
      }
      return resultsExtrasModulePromise;
    }

    // Motion & Animation Timers
    const reducedMotionQuery = window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    let isMotionPaused = Boolean(reducedMotionQuery && reducedMotionQuery.matches);
    let userToggledMotion = false;
    let scoreCountUpTimer = null;
    let gaugeAnimationTimer = null;
    let transitionLockTimer = null;
    let isTransitioning = false;

    function prefersReducedMotion() {
      return Boolean(
        isMotionPaused ||
          (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      );
    }

    function getScrollBehavior() {
      return prefersReducedMotion() ? 'auto' : 'smooth';
    }

    // Safe no-op until the lazy quiz-results-extras.js module loads
    function stopConfetti() {
      if (resultsExtrasModule && typeof resultsExtrasModule.stopConfetti === 'function') {
        resultsExtrasModule.stopConfetti();
      }
    }

    function clearTransitionLock() {
      if (transitionLockTimer !== null) {
        clearTimeout(transitionLockTimer);
        transitionLockTimer = null;
      }
      isTransitioning = false;
    }

    function lockTransitionBriefly() {
      clearTransitionLock();
      isTransitioning = true;
      transitionLockTimer = setTimeout(() => {
        transitionLockTimer = null;
        isTransitioning = false;
      }, 120);
    }

    function resetResultVisuals() {
      activeResultsRenderToken++;
      stopConfetti();
      if (scoreCountUpTimer !== null) {
        clearInterval(scoreCountUpTimer);
        scoreCountUpTimer = null;
      }
      if (gaugeAnimationTimer !== null) {
        clearTimeout(gaugeAnimationTimer);
        gaugeAnimationTimer = null;
      }
      const circle = document.getElementById('score-gauge-circle');
      if (circle) {
        circle.style.strokeDashoffset = GAUGE_CIRCUMFERENCE;
      }
      const scoreDisplay = document.getElementById('score-number-display');
      if (scoreDisplay) {
        scoreDisplay.textContent = '0%';
      }
    }

    function syncMotionUI() {
      document.documentElement.classList.toggle('reduce-motion', isMotionPaused);
      if (btnToggleMotion) {
        btnToggleMotion.setAttribute('aria-pressed', String(isMotionPaused));
        btnToggleMotion.setAttribute(
          'aria-label',
          isMotionPaused ? 'Resume animations' : 'Pause animations'
        );
      }
      if (motionToggleLabel) {
        motionToggleLabel.textContent = isMotionPaused ? 'Resume animations' : 'Pause animations';
      }
      if (motionToggleIcon) {
        motionToggleIcon.innerHTML = isMotionPaused
          ? '<polygon points="6,4 20,12 6,20"></polygon>'
          : '<rect x="6" y="4" width="4" height="16" rx="1"></rect><rect x="14" y="4" width="4" height="16" rx="1"></rect>';
      }
      if (isMotionPaused) {
        stopConfetti();
        if (scoreCountUpTimer !== null) {
          clearInterval(scoreCountUpTimer);
          scoreCountUpTimer = null;
          const scoreDisplay = document.getElementById('score-number-display');
          if (scoreDisplay) scoreDisplay.textContent = `${currentCalculatedScore}%`;
        }
      }
    }

    if (btnToggleMotion) {
      btnToggleMotion.addEventListener('click', () => {
        userToggledMotion = true;
        isMotionPaused = !isMotionPaused;
        syncMotionUI();
      });
    }

    if (reducedMotionQuery && typeof reducedMotionQuery.addEventListener === 'function') {
      reducedMotionQuery.addEventListener('change', (event) => {
        if (!userToggledMotion) {
          isMotionPaused = event.matches;
          syncMotionUI();
        }
      });
    }
    syncMotionUI();

    // Centralized Screen Transition & Focus Transfer Helper
    function transitionToScreen(targetScreen, targetHeading, shouldScroll = true) {
      allScreens.forEach((screen) => {
        if (screen === targetScreen) {
          screen.classList.remove('hidden');
        } else {
          screen.classList.add('hidden');
        }
      });

      if (quizOverview) {
        if (targetScreen === screenIntro) {
          quizOverview.classList.remove('hidden');
        } else {
          quizOverview.classList.add('hidden');
        }
      }

      if (shouldScroll && targetScreen) {
        const stickyHeader =
          typeof document.querySelector === 'function' ? document.querySelector('header') : null;
        const headerHeight =
          stickyHeader && typeof stickyHeader.getBoundingClientRect === 'function'
            ? Math.ceil(stickyHeader.getBoundingClientRect().height)
            : 64;
        const targetTop =
          typeof targetScreen.getBoundingClientRect === 'function'
            ? targetScreen.getBoundingClientRect().top + (window.scrollY || window.pageYOffset || 0)
            : targetScreen.offsetTop || 0;
        const scrollGap = 16;
        window.scrollTo({
          top: Math.max(0, Math.round(targetTop - headerHeight - scrollGap)),
          behavior: getScrollBehavior(),
        });
      }

      if (targetHeading && typeof targetHeading.focus === 'function') {
        targetHeading.focus({ preventScroll: true });
      }
    }

    // -------------------------------------------------------------
    // Incoming Head-to-Head Challenge Parsing & Validation (XSS-safe)
    // -------------------------------------------------------------
    function getTierKeyForScore(scorePercent) {
      if (scorePercent >= tiers.master.min) return 'master';
      if (scorePercent >= tiers.improviser.min) return 'improviser';
      if (scorePercent >= tiers.scrambler.min) return 'scrambler';
      return 'amnesiac';
    }

    function parseIncomingChallenge() {
      try {
        const params = new URLSearchParams(window.location.search || '');
        const rawScore = params.get('score');
        const rawTier = params.get('tier');

        if (rawScore === null || !/^\d{1,3}$/.test(rawScore)) {
          return null;
        }
        const parsedScore = Number.parseInt(rawScore, 10);
        if (!Number.isInteger(parsedScore) || parsedScore < 0 || parsedScore > 100) {
          return null;
        }

        let resolvedTierKey;
        if (rawTier !== null) {
          if (
            !ALLOWED_TIER_KEYS.has(rawTier) ||
            !Object.prototype.hasOwnProperty.call(tiers, rawTier)
          ) {
            return null;
          }
          resolvedTierKey = rawTier;
        } else {
          resolvedTierKey = getTierKeyForScore(parsedScore);
        }

        return {
          score: parsedScore,
          tierKey: resolvedTierKey,
          tier: tiers[resolvedTierKey],
        };
      } catch (_err) {
        return null;
      }
    }

    function renderIntroChallengeBanner() {
      if (!introChallengeBanner || !introChallengeHeadline || !introChallengeSubcopy) {
        return;
      }
      if (!incomingChallenge) {
        introChallengeBanner.classList.add('hidden');
        if (btnStartQuizLabel) btnStartQuizLabel.textContent = 'Start Milestone Check';
        return;
      }

      introChallengeHeadline.textContent = `Your friend scored ${incomingChallenge.score}% (${incomingChallenge.tier.title})!`;
      introChallengeSubcopy.textContent = `Can you beat their ${incomingChallenge.score}% Memory Score? Take this 60-second test to find out.`;
      introChallengeBanner.classList.remove('hidden');

      if (btnStartQuizLabel) {
        btnStartQuizLabel.textContent = `Beat Their ${incomingChallenge.score}% Score`;
      }
    }

    function getChallengeTelemetry(userScore) {
      if (!incomingChallenge) {
        const result = { is_challenged: false };
        if (typeof userScore === 'number') {
          result.challenge_outcome = 'none';
        }
        return result;
      }

      const friendScore = incomingChallenge.score;
      const result = {
        is_challenged: true,
        challenger_score: friendScore,
      };
      if (typeof userScore === 'number') {
        if (userScore > friendScore) {
          result.challenge_outcome = 'beat';
        } else if (userScore === friendScore) {
          result.challenge_outcome = 'tied';
        } else {
          result.challenge_outcome = 'lost';
        }
      }
      return result;
    }

    function renderResultChallengeVerdict(userScore) {
      if (!resultChallengeVerdict || !resultChallengeVerdictText) {
        return;
      }
      const challengeTelemetry = getChallengeTelemetry(userScore);
      if (!challengeTelemetry.is_challenged) {
        resultChallengeVerdict.classList.add('hidden');
        resultChallengeVerdictText.textContent = '';
        return;
      }

      const friendScore = challengeTelemetry.challenger_score;
      let verdictCopy;
      if (challengeTelemetry.challenge_outcome === 'beat') {
        const diff = userScore - friendScore;
        verdictCopy = `Head-to-Head Challenge: You beat your friend's ${friendScore}% score by ${diff}%!`;
      } else if (challengeTelemetry.challenge_outcome === 'tied') {
        verdictCopy = `Head-to-Head Challenge: You tied your friend's ${friendScore}% score`;
      } else {
        verdictCopy = `Head-to-Head Challenge: Your friend's ${friendScore}% beat your ${userScore}% score`;
      }

      resultChallengeVerdictText.textContent = verdictCopy;
      resultChallengeVerdict.classList.remove('hidden');
    }

    // -------------------------------------------------------------
    // Client-Side Device & Browser Detection (Shared install-cta.js)
    // -------------------------------------------------------------
    function detectDeviceContext() {
      if (
        window.YearlyInstallCta &&
        typeof window.YearlyInstallCta.detectPlatform === 'function'
      ) {
        return window.YearlyInstallCta.detectPlatform();
      }
      return {
        platform: 'desktop_chrome',
        browserName: 'Chrome',
        isMobile: false,
        isDesktopChrome: true,
        isDesktopEdge: false,
        isDesktopChromium: true,
        isNonChromium: false,
      };
    }

    let deviceContext = detectDeviceContext();

    function applyDeviceAwareCtas() {
      const installCta = window.YearlyInstallCta;
      if (installCta && installCta._initialized && typeof installCta.getPlatform === 'function') {
        deviceContext = installCta.getPlatform();
      } else if (installCta && typeof installCta.applyAdaptiveCtas === 'function') {
        deviceContext = window.YearlyInstallCta.applyAdaptiveCtas();
      } else {
        deviceContext = detectDeviceContext();
      }

      const resultLearnMoreDesktop = document.getElementById('result-learn-more-desktop');
      const resultLearnMoreMobile = document.getElementById('result-learn-more-mobile');
      const mobileHandoffCard = document.getElementById('mobile-handoff-card');

      if (deviceContext.isMobile) {
        if (resultLearnMoreDesktop) resultLearnMoreDesktop.classList.add('hidden');
        if (resultLearnMoreMobile) resultLearnMoreMobile.classList.remove('hidden');
        if (mobileHandoffCard) mobileHandoffCard.classList.remove('hidden');
      } else {
        if (resultLearnMoreDesktop) resultLearnMoreDesktop.classList.remove('hidden');
        if (resultLearnMoreMobile) resultLearnMoreMobile.classList.add('hidden');
        if (mobileHandoffCard) mobileHandoffCard.classList.add('hidden');
      }

      if (window.YearlyAnalytics) {
        window.YearlyAnalytics.setContext({
          detected_platform: deviceContext.platform,
          device_type: deviceContext.platform,
          quiz_tier: currentTierKey || 'pre_result',
        });
      }
    }

    function formatCalendarUtcDate(date) {
      const pad = (n) => String(n).padStart(2, '0');
      return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
    }

    const HANDOFF_UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];

    function buildHandoffStoreUrl(baseUrl, action) {
      try {
        const urlObj = new URL(baseUrl);
        urlObj.searchParams.delete('gclid');
        const inbound =
          window.YearlyAnalytics &&
          typeof window.YearlyAnalytics.getAttributionParams === 'function'
            ? window.YearlyAnalytics.getAttributionParams()
            : {};
        HANDOFF_UTM_KEYS.forEach((key) => {
          if (inbound[key] && !urlObj.searchParams.has(key)) {
            urlObj.searchParams.set(key, inbound[key]);
          }
        });
        if (!urlObj.searchParams.has('utm_source')) {
          urlObj.searchParams.set('utm_source', 'quiz_handoff');
        }
        if (!urlObj.searchParams.has('utm_medium')) {
          urlObj.searchParams.set('utm_medium', 'mobile_handoff');
        }
        if (action) {
          urlObj.searchParams.set('utm_content', action);
        }
        return urlObj.toString();
      } catch (_err) {
        return baseUrl;
      }
    }

    function buildGoogleCalendarReminderUrl(scorePercent, tier) {
      const now = new Date();
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 10, 0, 0);
      const end = new Date(start.getTime() + 15 * 60 * 1000);
      const safeScore = Number.isFinite(scorePercent)
        ? Math.min(100, Math.max(0, Math.round(scorePercent)))
        : currentCalculatedScore;
      const tierTitle =
        (tier && tier.title) || (currentTierData && currentTierData.title) || 'Milestone Memory Quiz';
      const chromeUrl = buildHandoffStoreUrl(CHROME_STORE_URL, 'calendar');
      const workspaceUrl = buildHandoffStoreUrl(WORKSPACE_ADDON_URL, 'calendar');
      const details = [
        `Open on desktop Chrome to install Yearly (Free): ${chromeUrl}`,
        '',
        `Quiz result: ${tierTitle} (${safeScore}%).`,
        `Or add directly to Google Calendar: ${workspaceUrl}`,
      ].join('\n');

      const params = new URLSearchParams({
        action: 'TEMPLATE',
        text: 'Install Yearly Chrome Extension on Desktop',
        dates: `${formatCalendarUtcDate(start)}/${formatCalendarUtcDate(end)}`,
        details,
      });
      return `https://calendar.google.com/calendar/render?${params.toString()}`;
    }

    function updateHandoffActions(scorePercent, tier) {
      const emailBtn = document.getElementById('btn-handoff-email');
      const smsBtn = document.getElementById('btn-handoff-sms');
      const calendarBtn = document.getElementById('btn-handoff-ics');
      const fallbackBox = document.getElementById('handoff-copy-fallback');

      const emailChromeUrl = buildHandoffStoreUrl(CHROME_STORE_URL, 'email');
      const emailWorkspaceUrl = buildHandoffStoreUrl(WORKSPACE_ADDON_URL, 'email');
      const smsChromeUrl = buildHandoffStoreUrl(CHROME_STORE_URL, 'sms');

      const subject = `Install Yearly Chrome Extension on Desktop (Quiz: ${scorePercent}%)`;
      const emailBody = `I scored ${scorePercent}% (${tier.title}) on the Milestone Memory Quiz.\n\nOpen this link on desktop Chrome to install Yearly for free:\n${emailChromeUrl}\n\nOr install the Google Workspace Add-on from any browser:\n${emailWorkspaceUrl}`;
      const smsBody = `Open on desktop Chrome to install Yearly (Free): ${smsChromeUrl}`;

      if (emailBtn) {
        emailBtn.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(emailBody)}`;
      }
      if (smsBtn) {
        smsBtn.href = `sms:?&body=${encodeURIComponent(smsBody)}`;
      }
      if (calendarBtn) {
        calendarBtn.href = buildGoogleCalendarReminderUrl(scorePercent, tier);
      }
      if (fallbackBox) {
        fallbackBox.classList.add('hidden');
      }
    }

    async function copyDesktopInstallLink() {
      const copyLabel = document.getElementById('handoff-copy-label');
      const fallbackBox = document.getElementById('handoff-copy-fallback');
      const fallbackInput = document.getElementById('handoff-copy-fallback-input');
      const copyChromeUrl = buildHandoffStoreUrl(CHROME_STORE_URL, 'copy');

      let copied = false;
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(copyChromeUrl);
          copied = true;
        }
      } catch (_err) {
        copied = false;
      }

      if (copied) {
        if (fallbackBox) fallbackBox.classList.add('hidden');
        showToast('Desktop Chrome link copied! 🔗');
        if (copyLabel) {
          copyLabel.textContent = 'Copied!';
          setTimeout(() => {
            copyLabel.textContent = 'Copy link';
          }, 2500);
        }
        trackHandoffAction('copy');
      } else {
        // Restricted WebView fallback: surface selectable link instead of a false success toast
        if (fallbackBox) fallbackBox.classList.remove('hidden');
        if (fallbackInput) {
          fallbackInput.value = copyChromeUrl;
          fallbackInput.focus();
          fallbackInput.select();
        }
        showToast('Tap & hold the link below to copy');
        trackHandoffAction('copy_fallback');
      }
    }

    function trackQuizEvent(eventName, params) {
      if (window.YearlyAnalytics && typeof window.YearlyAnalytics.trackEvent === 'function') {
        window.YearlyAnalytics.trackEvent(eventName, params);
      } else if (typeof gtag === 'function') {
        gtag('event', eventName, params || {});
      }
    }

    function trackHandoffAction(action) {
      const tierLabel = currentTierKey || 'unknown';
      trackQuizEvent('quiz_desktop_handoff_click', {
        event_category: 'mobile_handoff',
        event_label: `quiz_handoff_${action}`,
        handoff_action: action,
        device_type: deviceContext.platform,
        quiz_tier: tierLabel,
        transport_type: 'beacon',
      });
      trackQuizEvent(`quiz_handoff_${action}`, {
        event_category: 'mobile_handoff',
        device_type: deviceContext.platform,
        quiz_tier: tierLabel,
        transport_type: 'beacon',
      });
    }

    // -------------------------------------------------------------
    // Quiz Lifecycle Controllers
    // -------------------------------------------------------------
    function isValidAnswerForQuestion(qIdx) {
      const q = questions[qIdx];
      const idx = userAnswers[qIdx];
      return Boolean(q && Number.isInteger(idx) && idx >= 0 && idx < q.options.length);
    }

    function findFirstUnansweredIndex() {
      for (let i = 0; i < questions.length; i++) {
        if (!isValidAnswerForQuestion(i)) {
          return i;
        }
      }
      return -1;
    }

    btnStart.addEventListener('click', () => {
      trackQuizEvent('quiz_start', {
        event_category: 'quiz',
        device_type: deviceContext.platform,
        ...getChallengeTelemetry(),
      });
      clearTransitionLock();
      resetResultVisuals();
      currentCalculatedScore = 0;
      currentTierKey = null;
      currentTierData = null;
      if (window.YearlyAnalytics && typeof window.YearlyAnalytics.setContext === 'function') {
        window.YearlyAnalytics.setContext({ quiz_tier: null, score: null });
      }
      currentQuestionIndex = 0;
      userAnswers.length = 0;
      renderQuestion();
      transitionToScreen(screenQuestions, questionTitle, true);
    });

    btnPrev.addEventListener('click', () => {
      clearTransitionLock();
      if (currentQuestionIndex > 0) {
        currentQuestionIndex--;
        renderQuestion();
        transitionToScreen(screenQuestions, questionTitle, false);
      }
    });

    btnNext.addEventListener('click', () => {
      if (isTransitioning) return;
      if (!isValidAnswerForQuestion(currentQuestionIndex)) return;
      const currentQuestion = questions[currentQuestionIndex];
      trackQuizEvent('quiz_question_answer', {
        event_category: 'quiz',
        question_index: currentQuestionIndex + 1,
        question_id: currentQuestion.id,
        question_category: currentQuestion.category,
        option_index: userAnswers[currentQuestionIndex],
        device_type: deviceContext.platform,
      });
      lockTransitionBriefly();
      if (currentQuestionIndex < questions.length - 1) {
        currentQuestionIndex++;
        renderQuestion();
        transitionToScreen(screenQuestions, questionTitle, false);
      } else {
        clearTransitionLock();
        finishQuiz();
      }
    });

    btnRetake.addEventListener('click', () => {
      clearTransitionLock();
      resetResultVisuals();
      currentCalculatedScore = 0;
      currentTierKey = null;
      currentTierData = null;
      if (window.YearlyAnalytics && typeof window.YearlyAnalytics.setContext === 'function') {
        window.YearlyAnalytics.setContext({ quiz_tier: null, score: null });
      }
      currentQuestionIndex = 0;
      userAnswers.length = 0;
      transitionToScreen(screenIntro, introHeading, true);
    });

    // Update option card visuals in-place without rebuilding DOM (preserves native radio focus)
    function updateOptionSelectionUI() {
      const selectedIdx = userAnswers[currentQuestionIndex];
      const labels = optionsContainer.querySelectorAll('label[data-option-index]');

      labels.forEach((label) => {
        const idx = Number(label.dataset.optionIndex);
        const isSelected = selectedIdx === idx;
        const input = label.querySelector('input[type="radio"]');
        const badge = label.querySelector('.option-badge');
        const optionText = label.querySelector('.option-text');
        const radioIndicator = label.querySelector('.option-radio');

        if (input && input.checked !== isSelected) {
          input.checked = isSelected;
        }

        if (isSelected) {
          label.classList.remove(
            'border-slate-200/90',
            'bg-white',
            'hover:border-slate-300',
            'hover:bg-slate-50/50'
          );
          label.classList.add('border-rose-400', 'bg-rose-50/70', 'shadow-sm');
          if (badge) {
            badge.classList.remove(
              'bg-slate-100',
              'text-slate-600',
              'group-hover:bg-rose-100',
              'group-hover:text-rose-700'
            );
            badge.classList.add('bg-rose-600', 'text-white');
          }
          if (optionText) {
            optionText.classList.remove('font-normal', 'text-slate-700');
            optionText.classList.add('font-medium', 'text-slate-900');
          }
          if (radioIndicator) {
            radioIndicator.classList.remove('border-slate-500', 'yearly-control-border', 'bg-white');
            radioIndicator.classList.add('border-rose-600', 'bg-rose-600');
            radioIndicator.innerHTML = '<span class="w-2 h-2 rounded-full bg-white"></span>';
          }
        } else {
          label.classList.remove('border-rose-400', 'bg-rose-50/70', 'shadow-sm');
          label.classList.add(
            'border-slate-200/90',
            'bg-white',
            'hover:border-slate-300',
            'hover:bg-slate-50/50'
          );
          if (badge) {
            badge.classList.remove('bg-rose-600', 'text-white');
            badge.classList.add(
              'bg-slate-100',
              'text-slate-600',
              'group-hover:bg-rose-100',
              'group-hover:text-rose-700'
            );
          }
          if (optionText) {
            optionText.classList.remove('font-medium', 'text-slate-900');
            optionText.classList.add('font-normal', 'text-slate-700');
          }
          if (radioIndicator) {
            radioIndicator.classList.remove('border-rose-600', 'bg-rose-600');
            radioIndicator.classList.add('border-slate-500', 'yearly-control-border', 'bg-white');
            radioIndicator.innerHTML = '';
          }
        }
      });

      btnNext.disabled = selectedIdx === undefined;
    }

    // Render single question
    function renderQuestion() {
      const q = questions[currentQuestionIndex];
      questionIndicator.textContent = `Question ${currentQuestionIndex + 1} of ${questions.length}`;
      categoryBadge.textContent = q.category;

      const progressPercent = ((currentQuestionIndex + 1) / questions.length) * 100;
      const progressValueNow = Math.round(progressPercent);
      progressBarFill.style.width = `${progressPercent}%`;
      if (quizProgressBar) {
        quizProgressBar.setAttribute('aria-valuenow', String(progressValueNow));
      }

      questionTitle.textContent = q.title;
      const isFirstQuestion = currentQuestionIndex === 0;
      btnPrev.disabled = isFirstQuestion;
      btnPrev.classList.toggle('hidden', isFirstQuestion);

      const isLastQuestion = currentQuestionIndex === questions.length - 1;
      if (btnNextLabel) {
        btnNextLabel.textContent = isLastQuestion ? 'See My Results →' : 'Next Question →';
      }

      // Render native radio options inside styled <label> cards
      optionsContainer.innerHTML = '';
      const letters = ['A', 'B', 'C', 'D'];

      q.options.forEach((opt, idx) => {
        const isSelected = userAnswers[currentQuestionIndex] === idx;
        const label = document.createElement('label');
        label.dataset.optionIndex = String(idx);
        label.className = `relative w-full flex items-center justify-between gap-4 p-4 rounded-2xl border text-left transition-all duration-200 group cursor-pointer focus-within:ring-2 focus-within:ring-rose-500 focus-within:ring-offset-2 ${
          isSelected
            ? 'border-rose-400 bg-rose-50/70 shadow-sm'
            : 'border-slate-200/90 bg-white hover:border-slate-300 hover:bg-slate-50/50'
        }`;

        const input = document.createElement('input');
        input.type = 'radio';
        input.name = 'quiz-option';
        input.value = String(idx);
        input.id = `quiz-q${q.id}-opt-${idx}`;
        input.checked = isSelected;
        input.className = 'sr-only peer';

        input.addEventListener('change', () => {
          selectOption(idx);
        });

        const contentWrapper = document.createElement('div');
        contentWrapper.className = 'flex items-center gap-3.5';

        const badge = document.createElement('span');
        badge.setAttribute('aria-hidden', 'true');
        badge.className = `option-badge w-8 h-8 shrink-0 rounded-lg text-sm font-bold flex items-center justify-center transition-colors ${
          isSelected
            ? 'bg-rose-600 text-white'
            : 'bg-slate-100 text-slate-600 group-hover:bg-rose-100 group-hover:text-rose-700'
        }`;
        badge.textContent = letters[idx];

        const textSpan = document.createElement('span');
        textSpan.className = `option-text text-sm sm:text-[15px] leading-snug ${
          isSelected ? 'font-medium text-slate-900' : 'font-normal text-slate-700'
        }`;
        textSpan.textContent = opt.text;

        contentWrapper.appendChild(badge);
        contentWrapper.appendChild(textSpan);

        const radioIndicator = document.createElement('span');
        radioIndicator.setAttribute('aria-hidden', 'true');
        radioIndicator.className = `option-radio w-5 h-5 shrink-0 rounded-full border-2 flex items-center justify-center transition-colors ${
          isSelected ? 'border-rose-600 bg-rose-600' : 'border-slate-500 yearly-control-border bg-white'
        }`;
        if (isSelected) {
          radioIndicator.innerHTML = '<span class="w-2 h-2 rounded-full bg-white"></span>';
        }

        label.appendChild(input);
        label.appendChild(contentWrapper);
        label.appendChild(radioIndicator);

        optionsContainer.appendChild(label);
      });

      btnNext.disabled = userAnswers[currentQuestionIndex] === undefined;
    }

    // Handle Option Selection (no auto-advance; explicit Next Question required)
    function selectOption(optionIndex) {
      const q = questions[currentQuestionIndex];
      if (!q || !Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= q.options.length) {
        return;
      }
      userAnswers[currentQuestionIndex] = optionIndex;
      updateOptionSelectionUI();
    }

    // Focus-scoped, modifier-safe keyboard shortcuts (1-4 or A-D) within the options radiogroup
    if (optionsContainer) {
      optionsContainer.addEventListener('keydown', (e) => {
        if (screenQuestions.classList.contains('hidden')) return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (!optionsContainer.contains(document.activeElement)) return;
        if (!(e.target instanceof Node) || !optionsContainer.contains(e.target)) return;

        const activeTag = document.activeElement ? document.activeElement.tagName : '';
        if (
          activeTag === 'TEXTAREA' ||
          (activeTag === 'INPUT' && document.activeElement.type !== 'radio')
        ) {
          return;
        }

        const key = e.key.toUpperCase();
        let optionIndex = -1;
        if (key === '1' || key === 'A') optionIndex = 0;
        else if (key === '2' || key === 'B') optionIndex = 1;
        else if (key === '3' || key === 'C') optionIndex = 2;
        else if (key === '4' || key === 'D') optionIndex = 3;

        if (optionIndex !== -1 && questions[currentQuestionIndex].options[optionIndex]) {
          e.preventDefault();
          selectOption(optionIndex);
          const targetRadio = optionsContainer.querySelector(
            `input[type="radio"][value="${optionIndex}"]`
          );
          if (targetRadio) {
            targetRadio.focus();
          }
        }
      });
    }

    // -------------------------------------------------------------
    // Immediate Quiz Completion & Score Calculation
    // -------------------------------------------------------------
    function finishQuiz() {
      computeAndShowResults();
    }

    // -------------------------------------------------------------
    // Score Calculation & Tier Rendering
    // -------------------------------------------------------------
    function computeAndShowResults() {
      const unansweredIdx = findFirstUnansweredIndex();
      if (unansweredIdx !== -1) {
        currentQuestionIndex = unansweredIdx;
        renderQuestion();
        transitionToScreen(screenQuestions, questionTitle, true);
        showToast('Please answer all 6 questions to see your results.');
        return;
      }

      clearTransitionLock();
      resetResultVisuals();

      // Calculate total points (every answer is verified above; never default missing answers)
      let rawScore = 0;
      const maxPossibleRaw = 24; // 6 questions * max 4 points

      questions.forEach((q, qIdx) => {
        const selectedOptIdx = userAnswers[qIdx];
        rawScore += q.options[selectedOptIdx].score;
      });

      const scorePercent = Math.min(100, Math.max(0, Math.round((rawScore / maxPossibleRaw) * 100)));
      currentCalculatedScore = scorePercent;

      // Determine tier
      let tierKey = 'amnesiac';
      if (scorePercent >= tiers.master.min) {
        tierKey = 'master';
      } else if (scorePercent >= tiers.improviser.min) {
        tierKey = 'improviser';
      } else if (scorePercent >= tiers.scrambler.min) {
        tierKey = 'scrambler';
      }
      const tier = tiers[tierKey];
      currentTierKey = tierKey;
      currentTierData = tier;

      // Inject Tier Data into DOM
      const tierPill = document.getElementById('result-tier-pill');
      tierPill.className = `inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold px-3.5 py-1 rounded-full uppercase tracking-wider border ${tier.badgeClass}`;
      tierPill.textContent = tier.badge;

      resultTierTitle.textContent = tier.title;
      document.getElementById('result-tier-tagline').textContent = tier.tagline;
      document.getElementById('result-tier-description').textContent = tier.description;

      // Personalize Result CTA Card for the calculated tier
      const ctaHeadlineEl = document.getElementById('cta-headline');
      const ctaSubcopyEl = document.getElementById('cta-subcopy');
      if (ctaHeadlineEl) ctaHeadlineEl.textContent = tier.ctaHeadline;
      if (ctaSubcopyEl) ctaSubcopyEl.textContent = tier.ctaSubcopy;

      // Sync device-aware CTAs and mobile handoff links for this score & tier
      applyDeviceAwareCtas();
      updateHandoffActions(scorePercent, tier);

      // Update shared analytics context so delegated FloristOne outbound clicks include quiz_tier & score
      if (window.YearlyAnalytics && typeof window.YearlyAnalytics.setContext === 'function') {
        window.YearlyAnalytics.setContext({
          quiz_tier: tierKey,
          score: scorePercent,
        });
      }

      // Personalize FloristOne bouquet strip & delivery guidance for tier and Question 5 answer
      renderPersonalizedGiftingOffers(tierKey, userAnswers[4]);

      document.getElementById('metric-panic').textContent = tier.panicMetric;
      document.getElementById('metric-gift').textContent = tier.giftMetric;
      document.getElementById('metric-autonomy').textContent = tier.autonomyMetric;

      // Circular gauge & score display (respect reduced motion)
      const circle = document.getElementById('score-gauge-circle');
      const scoreDisplay = document.getElementById('score-number-display');
      circle.setAttribute('stroke', tier.color);

      const circumference = 2 * Math.PI * 50; // ~314.159
      const targetOffset = circumference - (scorePercent / 100) * circumference;

      if (prefersReducedMotion()) {
        scoreDisplay.textContent = `${scorePercent}%`;
        circle.style.strokeDashoffset = targetOffset;
      } else {
        circle.style.strokeDashoffset = GAUGE_CIRCUMFERENCE;
        scoreDisplay.textContent = '0%';
        let currentNumber = 0;
        const stepDuration = 1200 / (scorePercent || 1);
        scoreCountUpTimer = setInterval(() => {
          if (currentNumber >= scorePercent) {
            clearInterval(scoreCountUpTimer);
            scoreCountUpTimer = null;
            scoreDisplay.textContent = `${scorePercent}%`;
          } else {
            currentNumber++;
            scoreDisplay.textContent = `${currentNumber}%`;
          }
        }, stepDuration);

        gaugeAnimationTimer = setTimeout(() => {
          gaugeAnimationTimer = null;
          circle.style.strokeDashoffset = targetOffset;
        }, 50);
      }

      // Setup Head-to-Head Verdict & Social Share Links
      renderResultChallengeVerdict(scorePercent);
      updateShareLinks(scorePercent, tier);

      // Emit GA4 quiz_complete event with score, tier, and challenge context
      trackQuizEvent('quiz_complete', {
        event_category: 'quiz',
        score: scorePercent,
        quiz_score: scorePercent,
        quiz_tier: tierKey,
        quiz_tier_title: tier.title,
        device_type: deviceContext.platform,
        ...getChallengeTelemetry(scorePercent),
      });

      // Reveal results screen and transfer focus to the results heading
      transitionToScreen(screenResults, resultTierTitle, true);

      // Lazily load post-completion extras (Story card export + confetti) once results render
      const resultsRenderToken = ++activeResultsRenderToken;
      loadResultsExtras()
        .then((extras) => {
          if (typeof extras.initStoryPreviewModal === 'function') {
            extras.initStoryPreviewModal(showToast);
          }
          if (
            resultsRenderToken === activeResultsRenderToken &&
            !prefersReducedMotion() &&
            !screenResults.classList.contains('hidden') &&
            typeof extras.triggerConfetti === 'function'
          ) {
            extras.triggerConfetti(
              tierKey === 'master' || tierKey === 'improviser',
              prefersReducedMotion
            );
          }
        })
        .catch(() => {
          // Non-blocking: confetti is decorative; Save Story Card retries and surfaces a toast on failure
        });
    }

    // -------------------------------------------------------------
    // Social Sharing, Challenge Links & Lazy 9:16 Story Card Export
    // -------------------------------------------------------------
    function buildChallengeUrl(score, tierKey, channel) {
      const safeScore = Math.min(100, Math.max(0, Math.round(Number(score) || 0)));
      const safeTier = ALLOWED_TIER_KEYS.has(tierKey) ? tierKey : getTierKeyForScore(safeScore);
      const params = new URLSearchParams({
        score: String(safeScore),
        tier: safeTier,
        utm_source: 'quiz_share',
        utm_medium: 'referral',
        utm_campaign: 'quiz_challenge',
      });
      if (channel) {
        params.set('utm_content', String(channel));
      }
      return `${QUIZ_CANONICAL_URL}?${params.toString()}`;
    }

    function trackShareEvent(method, score) {
      trackQuizEvent('quiz_share', {
        event_category: 'quiz',
        method: method,
        share_channel: method,
        score: score,
        quiz_tier: currentTierKey || 'unknown',
        transport_type: 'beacon',
      });
    }

    async function copyShareLinkToClipboard(textToCopy, fallbackUrl, options = {}) {
      const targetFallback = options.fallbackContainer || shareCopyFallback;
      const targetFallbackInput = options.fallbackInput || shareCopyFallbackInput;
      let copied = false;
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(textToCopy);
          copied = true;
        }
      } catch (_err) {
        copied = false;
      }

      if (!copied) {
        try {
          const textArea = document.createElement('textarea');
          textArea.value = textToCopy;
          textArea.setAttribute('readonly', '');
          textArea.style.position = 'fixed';
          textArea.style.left = '-9999px';
          textArea.style.top = '0';
          document.body.appendChild(textArea);
          textArea.focus();
          textArea.select();
          copied = Boolean(document.execCommand && document.execCommand('copy'));
          document.body.removeChild(textArea);
        } catch (_err) {
          copied = false;
        }
      }

      if (copied) {
        if (targetFallback) targetFallback.classList.add('hidden');
        if (!options.fallbackContainer && btnCopyScore) {
          btnCopyScore.classList.add('border-emerald-500', 'text-emerald-700', 'yearly-text-emerald');
          setTimeout(() => {
            btnCopyScore.classList.remove(
              'border-emerald-500',
              'text-emerald-700',
              'yearly-text-emerald'
            );
          }, 1800);
        }
        showToast('Challenge link copied! 📋');
        return true;
      }

      // Restricted WebView fallback: reveal read-only selectable input with challenge URL
      if (targetFallback) targetFallback.classList.remove('hidden');
      if (targetFallbackInput) {
        targetFallbackInput.value = fallbackUrl;
        targetFallbackInput.focus();
        targetFallbackInput.select();
      }
      showToast('Copy blocked — select and copy the link below');
      return false;
    }

    function updateShareLinks(score, tier) {
      const nativeShareUrl = buildChallengeUrl(score, currentTierKey, 'native_share');
      const storyCardShareUrl = buildChallengeUrl(score, currentTierKey, 'story_card');
      const smsShareUrl = buildChallengeUrl(score, currentTierKey, 'sms');
      const whatsappShareUrl = buildChallengeUrl(score, currentTierKey, 'whatsapp');
      const twitterShareUrl = buildChallengeUrl(score, currentTierKey, 'twitter');
      const clipboardShareUrl = buildChallengeUrl(score, currentTierKey, 'clipboard');
      const shareMessage = `I scored ${score}% on the Milestone Memory Quiz: "${tier.title}"! 🧠 Can you beat my score? Take the 60s test:`;

      if (shareModuleSubtitle) {
        shareModuleSubtitle.textContent = `Send your ${score}% score and see if they can beat it.`;
      }
      if (storyThumbScore) {
        storyThumbScore.textContent = `${score}%`;
      }
      if (shareCopyFallback) {
        shareCopyFallback.classList.add('hidden');
      }
      if (shareCopyFallbackInput) {
        shareCopyFallbackInput.value = clipboardShareUrl;
      }

      // Primary Share Challenge Button (navigator.share with desktop fallback)
      if (btnNativeShare) {
        btnNativeShare.onclick = async () => {
          if (typeof navigator.share === 'function') {
            try {
              await navigator.share({
                title: `Milestone Memory Quiz — ${score}% Score`,
                text: shareMessage,
                url: nativeShareUrl,
              });
              trackShareEvent('native_share', score);
              return;
            } catch (err) {
              if (err && err.name === 'AbortError') {
                return;
              }
              // Non-abort error: fall back cleanly to clipboard copy
              trackShareEvent('native_share_fallback', score);
            }
          } else {
            trackShareEvent('native_share_fallback', score);
          }
          await copyShareLinkToClipboard(`${shareMessage} ${nativeShareUrl}`, nativeShareUrl);
        };
      }

      // Save 9:16 Story Card Button (lazy-loads quiz-results-extras.js on demand)
      if (btnDownloadStory) {
        btnDownloadStory.onclick = async () => {
          try {
            const extras = await loadResultsExtras();
            const exported = await extras.handleDownloadStoryCard(score, tier, storyCardShareUrl, {
              incomingChallenge,
              isMobile: deviceContext.isMobile,
              showToast,
              copyShareLink: (url, copyOptions) => {
                trackShareEvent('clipboard', score);
                return copyShareLinkToClipboard(url, url, copyOptions);
              },
            });
            if (exported) {
              trackShareEvent('story_card', score);
            }
          } catch (_err) {
            showToast('Could not generate Story card — try again');
          }
        };
      }

      // SMS Link
      if (btnShareSms) {
        btnShareSms.href = `sms:?&body=${encodeURIComponent(`${shareMessage} ${smsShareUrl}`)}`;
        btnShareSms.onclick = () => {
          trackShareEvent('sms', score);
        };
      }

      // WhatsApp Web Intent
      if (btnShareWhatsapp) {
        btnShareWhatsapp.href = `https://api.whatsapp.com/send?text=${encodeURIComponent(`${shareMessage} ${whatsappShareUrl}`)}`;
        btnShareWhatsapp.onclick = () => {
          trackShareEvent('whatsapp', score);
        };
      }

      // X / Twitter Web Intent
      if (btnShareTwitter) {
        btnShareTwitter.href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareMessage)}&url=${encodeURIComponent(twitterShareUrl)}`;
        btnShareTwitter.onclick = () => {
          trackShareEvent('twitter', score);
        };
      }

      // Copy Link Button
      if (btnCopyScore) {
        btnCopyScore.onclick = async () => {
          trackShareEvent('clipboard', score);
          await copyShareLinkToClipboard(clipboardShareUrl, clipboardShareUrl);
        };
      }
    }

    function showToast(msg) {
      toastMessage.textContent = msg;
      toast.classList.remove('opacity-0', 'pointer-events-none');
      toast.classList.add('opacity-100');
      if (toastTimeoutId) {
        clearTimeout(toastTimeoutId);
      }
      toastTimeoutId = setTimeout(() => {
        toast.classList.remove('opacity-100');
        toast.classList.add('opacity-0', 'pointer-events-none');
        toastTimeoutId = null;
      }, 2800);
    }

    // Device-aware CTA setup, incoming challenge hydration & mobile handoff handlers
    incomingChallenge = parseIncomingChallenge();
    renderIntroChallengeBanner();
    applyDeviceAwareCtas();

    if (shareCopyFallbackInput) {
      shareCopyFallbackInput.addEventListener('click', () => shareCopyFallbackInput.select());
    }

    function renderPersonalizedGiftingOffers(tierKey, q5OptionIndex) {
      const strip = document.getElementById('result-gifting-bouquet-strip');
      if (!strip) {
        return;
      }
      const config = QUIZ_TIER_BOUQUETS[tierKey] || QUIZ_TIER_BOUQUETS.improviser;
      const headlineEl = document.getElementById('result-gifting-headline');
      const deliveryNoteEl = document.getElementById('result-gifting-delivery-note');

      if (headlineEl) {
        headlineEl.textContent =
          q5OptionIndex === 3
            ? 'Skip the last-minute gift scramble — start with a $79.95 balloon bouquet or fresh flowers.'
            : config.headline;
      }
      if (deliveryNoteEl) {
        deliveryNoteEl.textContent =
          q5OptionIndex === 3
            ? 'FloristOne delivers hand-arranged flowers and balloons across the US and Canada. Prefer a non-floral or international gift? Set an early Yearly calendar reminder so you have time to pick a local favorite.'
            : 'FloristOne delivers hand-arranged flowers and balloons across the US and Canada. Shopping internationally or prefer a non-floral gift? Use Yearly calendar reminders to plan local gifts ahead of time.';
      }

      const createdLinks = [];
      strip.textContent = '';
      config.items.forEach((item, idx) => {
        const slotNum = idx + 1;
        const article = document.createElement('article');
        article.className =
          'bg-slate-800/60 border border-white/10 rounded-2xl p-3.5 flex flex-col justify-between gap-3';

        const topWrap = document.createElement('div');
        topWrap.className = 'flex flex-col gap-2.5';

        const imgBox = document.createElement('div');
        imgBox.className = 'relative aspect-square w-full overflow-hidden rounded-xl bg-slate-900';

        const img = document.createElement('img');
        img.src = item.image;
        img.alt = item.name;
        img.loading = 'lazy';
        img.decoding = 'async';
        img.width = 451;
        img.height = 514;
        img.className = 'w-full h-full object-cover';

        const priceBadge = document.createElement('span');
        priceBadge.className =
          'absolute top-2 right-2 bg-white text-slate-900 font-bold text-xs px-2.5 py-0.5 rounded-full shadow-sm';
        priceBadge.textContent = item.price;

        imgBox.appendChild(img);
        imgBox.appendChild(priceBadge);

        const textWrap = document.createElement('div');
        const titleEl = document.createElement('h3');
        titleEl.className = 'text-sm sm:text-base font-bold text-white leading-snug';
        titleEl.textContent = item.name;

        const descEl = document.createElement('p');
        descEl.className = 'text-xs text-slate-300 mt-0.5';
        descEl.textContent = item.summary;

        textWrap.appendChild(titleEl);
        textWrap.appendChild(descEl);

        topWrap.appendChild(imgBox);
        topWrap.appendChild(textWrap);

        const link = document.createElement('a');
        link.href = `https://www.floristone.com/cart.cfm?dcode=${encodeURIComponent(item.sku)}&source_id=aff&affiliateid=${FLORISTONE_AFFILIATE_ID}&sub_id=web_quiz__result__slot${slotNum}`;
        link.target = '_blank';
        link.rel = 'noopener noreferrer sponsored';
        link.setAttribute('data-cta-location', `quiz_result_slot${slotNum}`);
        link.setAttribute('aria-label', `Order on FloristOne: ${item.name} (opens in a new tab)`);
        link.className =
          'inline-flex w-full items-center justify-center gap-1.5 bg-rose-600 hover:bg-rose-500 active:bg-rose-700 text-white text-xs font-semibold px-3 py-2.5 rounded-xl whitespace-nowrap transition focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900';

        const ctaLabel = document.createElement('span');
        ctaLabel.textContent = 'Order on FloristOne';
        const arrow = document.createElement('span');
        arrow.setAttribute('aria-hidden', 'true');
        arrow.textContent = '→';

        link.appendChild(ctaLabel);
        link.appendChild(arrow);

        createdLinks.push(link);
        article.appendChild(topWrap);
        article.appendChild(link);
        strip.appendChild(article);
      });

      if (
        createdLinks.length > 0 &&
        window.YearlyAnalytics &&
        typeof window.YearlyAnalytics.decorateLinks === 'function'
      ) {
        window.YearlyAnalytics.decorateLinks(createdLinks);
      }
    }

    // Track & handle mobile send-to-desktop handoff actions
    const emailHandoffBtn = document.getElementById('btn-handoff-email');
    if (emailHandoffBtn) {
      emailHandoffBtn.addEventListener('click', () => trackHandoffAction('email'));
    }

    const smsHandoffBtn = document.getElementById('btn-handoff-sms');
    if (smsHandoffBtn) {
      smsHandoffBtn.addEventListener('click', () => trackHandoffAction('sms'));
    }

    const icsHandoffBtn = document.getElementById('btn-handoff-ics');
    if (icsHandoffBtn) {
      icsHandoffBtn.href = buildGoogleCalendarReminderUrl(currentCalculatedScore, currentTierData);
      icsHandoffBtn.addEventListener('click', () => trackHandoffAction('calendar'));
    }

    const copyHandoffBtn = document.getElementById('btn-handoff-copy');
    if (copyHandoffBtn) {
      copyHandoffBtn.addEventListener('click', copyDesktopInstallLink);
    }

    const fallbackInput = document.getElementById('handoff-copy-fallback-input');
    if (fallbackInput) {
      fallbackInput.addEventListener('click', () => fallbackInput.select());
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
