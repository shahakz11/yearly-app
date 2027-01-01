import * as path from 'path';

const sharedCore = require('../CoreEngine.js');
const gasCore = require(path.resolve(__dirname, '../../gas/CoreEngine.js'));
const extCore = require(path.resolve(__dirname, '../../extension/core/CoreEngine.js'));

describe('CoreEngine Multilingual Locale Rule Table & Ordered Anniversary Precedence', () => {
  describe('LOCALE_RULES declarative table', () => {
    it('defines rules for en, es, fr, de, it, and he with required fields', () => {
      const locales = ['en', 'es', 'fr', 'de', 'it', 'he'];
      expect(sharedCore.LOCALE_RULES).toBeDefined();

      for (const locale of locales) {
        const rule = sharedCore.LOCALE_RULES[locale];
        expect(rule).toBeDefined();
        expect(Array.isArray(rule.birthdayKeywords)).toBe(true);
        expect(Array.isArray(rule.anniversaryKeywords)).toBe(true);
        expect(typeof rule.holidayKeywords).toBe('object');
        expect(Array.isArray(rule.milestoneKeywords)).toBe(true);
        expect(Array.isArray(rule.stopWords)).toBe(true);
        expect(Array.isArray(rule.greetingPrefixes)).toBe(true);
        expect(Array.isArray(rule.prepositions)).toBe(true);
      }
    });
  });

  describe('25-Case Multilingual Named Extraction Benchmark (100% Exact Match)', () => {
    const namedBenchmarkCases: Array<{
      title: string;
      expectedType: string;
      expectedName: string;
    }> = [
      // English
      { title: "Sarah's Birthday 🎂", expectedType: 'birthday', expectedName: 'Sarah' },
      { title: "Dad's 60th Bday", expectedType: 'birthday', expectedName: 'Dad' },
      {
        title: "Sarah & David's Wedding Anniversary 💍",
        expectedType: 'anniversary',
        expectedName: 'Sarah & David',
      },
      {
        title: "Uncle Sam's Memorial Service",
        expectedType: 'sympathy',
        expectedName: 'Uncle Sam',
      },
      { title: "Emma's Graduation 🎓", expectedType: 'milestone', expectedName: 'Emma' },
      { title: 'Baby Shower for Jessica 👶', expectedType: 'milestone', expectedName: 'Jessica' },
      // Spanish
      { title: 'Cumpleaños de Valentina 🎂', expectedType: 'birthday', expectedName: 'Valentina' },
      { title: 'Cumple de Carlos', expectedType: 'birthday', expectedName: 'Carlos' },
      { title: 'Día de la Madre - Mamá', expectedType: 'mothers_day', expectedName: 'Mamá' },
      { title: 'Cumpleaños de Carlos', expectedType: 'birthday', expectedName: 'Carlos' },
      // French
      { title: 'Joyeux anniversaire Léa 🎂', expectedType: 'birthday', expectedName: 'Léa' },
      { title: 'Anniversaire de Luc 💍', expectedType: 'anniversary', expectedName: 'Luc' },
      {
        title: 'Anniversaire de mariage de Claire et Paul',
        expectedType: 'anniversary',
        expectedName: 'Claire et Paul',
      },
      { title: 'Anniversaire de Camille', expectedType: 'birthday', expectedName: 'Camille' },
      { title: "Anniversaire d'Antoine", expectedType: 'birthday', expectedName: 'Antoine' },
      // German
      { title: 'Annas Geburtstag', expectedType: 'birthday', expectedName: 'Anna' },
      { title: 'Geburtstag von Max', expectedType: 'birthday', expectedName: 'Max' },
      {
        title: 'Jubiläum von Mia & Jonas',
        expectedType: 'anniversary',
        expectedName: 'Mia & Jonas',
      },
      {
        title: 'Hochzeitstag von Anna und Tom',
        expectedType: 'anniversary',
        expectedName: 'Anna und Tom',
      },
      // Italian
      { title: 'Buon compleanno Matteo!', expectedType: 'birthday', expectedName: 'Matteo' },
      { title: 'Compleanno di Giulia', expectedType: 'birthday', expectedName: 'Giulia' },
      {
        title: 'Anniversario di Marco e Sara',
        expectedType: 'anniversary',
        expectedName: 'Marco e Sara',
      },
      // Hebrew
      { title: 'יום הולדת 40 לנועה', expectedType: 'birthday', expectedName: 'נועה' },
      { title: 'יום הולדת לשי בוש', expectedType: 'birthday', expectedName: 'שי בוש' },
      { title: 'יומולדת של דנה', expectedType: 'birthday', expectedName: 'דנה' },
    ];

    it('extracts 25/25 exact recipient names with expected celebration types across all 3 bundles', () => {
      expect(namedBenchmarkCases).toHaveLength(25);

      let exactMatches = 0;
      for (const tc of namedBenchmarkCases) {
        const res = sharedCore.classifyEvent(tc.title);
        expect(res.isCelebration).toBe(true);
        expect(res.celebrationType).toBe(tc.expectedType);
        expect(res.recipientName).toBe(tc.expectedName);
        expect(gasCore.classifyEvent(tc.title)).toEqual(res);
        expect(extCore.classifyEvent(tc.title)).toEqual(res);
        if (res.recipientName === tc.expectedName) {
          exactMatches += 1;
        }
      }

      expect(exactMatches).toBe(25);
    });
  });

  describe('European Holiday & Milestone Recovery (5 Previously Missed Cases)', () => {
    const europeanCases: Array<{
      title: string;
      expectedType: string;
      expectedOccasion: string;
      expectedName: string | null;
    }> = [
      {
        title: 'Fête des Mères',
        expectedType: 'mothers_day',
        expectedOccasion: 'mothers_day',
        expectedName: null,
      },
      {
        title: 'Muttertag',
        expectedType: 'mothers_day',
        expectedOccasion: 'mothers_day',
        expectedName: null,
      },
      {
        title: 'Départ à la retraite de Marc',
        expectedType: 'milestone',
        expectedOccasion: 'everyday',
        expectedName: 'Marc',
      },
      {
        title: 'Hochzeitstag von Anna und Tom',
        expectedType: 'anniversary',
        expectedOccasion: 'anniversary',
        expectedName: 'Anna und Tom',
      },
      {
        title: 'Anniversario di Marco e Sara',
        expectedType: 'anniversary',
        expectedOccasion: 'anniversary',
        expectedName: 'Marco e Sara',
      },
    ];

    europeanCases.forEach(({ title, expectedType, expectedOccasion, expectedName }) => {
      it(`classifies "${title}" as ${expectedType} (${expectedOccasion}) with recipientName=${JSON.stringify(expectedName)}`, () => {
        const res = sharedCore.classifyEvent(title);
        expect(res.isCelebration).toBe(true);
        expect(res.celebrationType).toBe(expectedType);
        expect(res.occasionCategory).toBe(expectedOccasion);
        expect(res.recipientName).toBe(expectedName);
      });
    });
  });

  describe('French Anniversary vs. Birthday Precedence & MANUAL_QA_EXTENSION.md:L67', () => {
    it('classifies ring-emoji and wedding Anniversaire titles as anniversary', () => {
      const luc = sharedCore.classifyEvent('Anniversaire de Luc 💍');
      expect(luc.isCelebration).toBe(true);
      expect(luc.celebrationType).toBe('anniversary');
      expect(luc.occasionCategory).toBe('anniversary');
      expect(luc.recipientName).toBe('Luc');

      const clairePaul = sharedCore.classifyEvent('Anniversaire de mariage de Claire et Paul');
      expect(clairePaul.isCelebration).toBe(true);
      expect(clairePaul.celebrationType).toBe('anniversary');
      expect(clairePaul.occasionCategory).toBe('anniversary');
      expect(clairePaul.recipientName).toBe('Claire et Paul');
    });

    it('keeps plain French Anniversaire titles classified as birthday', () => {
      const camille = sharedCore.classifyEvent('Anniversaire de Camille');
      expect(camille.isCelebration).toBe(true);
      expect(camille.celebrationType).toBe('birthday');
      expect(camille.recipientName).toBe('Camille');

      const antoine = sharedCore.classifyEvent("Anniversaire d'Antoine");
      expect(antoine.isCelebration).toBe(true);
      expect(antoine.celebrationType).toBe('birthday');
      expect(antoine.recipientName).toBe('Antoine');

      const lea = sharedCore.classifyEvent('Joyeux anniversaire Léa 🎂');
      expect(lea.isCelebration).toBe(true);
      expect(lea.celebrationType).toBe('birthday');
      expect(lea.recipientName).toBe('Léa');
    });

    it('passes MANUAL_QA_EXTENSION.md:L67 multilingual QA checklist cases', () => {
      const valentina = sharedCore.classifyEvent('Cumpleaños de Valentina 🎂');
      expect(valentina.isCelebration).toBe(true);
      expect(valentina.celebrationType).toBe('birthday');
      expect(valentina.recipientName).toBe('Valentina');

      const luc = sharedCore.classifyEvent('Anniversaire de Luc 💍');
      expect(luc.isCelebration).toBe(true);
      expect(luc.celebrationType).toBe('anniversary');
      expect(luc.recipientName).toBe('Luc');
    });
  });

  describe('German -s Possessive & Non-English Stop-Word Guardrails', () => {
    it('strips trailing -s only when directly preceding a German celebration keyword', () => {
      expect(sharedCore.classifyEvent('Annas Geburtstag').recipientName).toBe('Anna');
      expect(sharedCore.classifyEvent('Annas 30. Geburtstag').recipientName).toBe('Anna');
      expect(sharedCore.classifyEvent('Toms Hochzeitstag').recipientName).toBe('Tom');

      // Non-possessive names ending in 's' must never have 's' stripped
      expect(sharedCore.classifyEvent('Jubiläum von Mia & Jonas').recipientName).toBe(
        'Mia & Jonas'
      );
      expect(sharedCore.classifyEvent('Geburtstag von Lukas').recipientName).toBe('Lukas');
      expect(sharedCore.classifyEvent('Geburtstag von Jonas').recipientName).toBe('Jonas');
    });

    it('never leaks non-English celebration titles as recipient names', () => {
      const titleOnlyEvents = [
        'Fête des Mères',
        'Muttertag',
        'Día de la Madre',
        'Jubiläum 10 Jahre',
        'Anniversaire de mariage',
        'Cumpleaños',
        'Cumple',
        'Joyeux anniversaire',
        'Buon compleanno!',
        'יום הולדת 40',
      ];

      for (const title of titleOnlyEvents) {
        const res = sharedCore.classifyEvent(title);
        expect(res.isCelebration).toBe(true);
        expect(res.recipientName).toBeNull();
      }
    });
  });

  describe('Standalone Weddings, Corporate/Emoji/Boilerplate Guards & Two-Pass Holiday Precedence', () => {
    it('classifies standalone French, Italian, and Hebrew weddings as anniversary with exact recipient names', () => {
      const weddings: Array<[string, string]> = [
        ['Mariage de Claire et Thomas', 'Claire et Thomas'],
        ['Matrimonio di Matteo e Chiara', 'Matteo e Chiara'],
        ['חתונה של עומר ותמר', 'עומר ותמר'],
      ];

      for (const [title, expectedName] of weddings) {
        const res = sharedCore.classifyEvent(title);
        expect(res.isCelebration).toBe(true);
        expect(res.celebrationType).toBe('anniversary');
        expect(res.occasionCategory).toBe('anniversary');
        expect(res.recipientName).toBe(expectedName);
        expect(gasCore.classifyEvent(title)).toEqual(res);
        expect(extCore.classifyEvent(title)).toEqual(res);
      }
    });

    it('rejects corporate events, ambiguous meal/drink emojis, non-birth born titles, and booking-note thank-yous', () => {
      const negatives: Array<[string, string?]> = [
        ['Q4 Anniversary Roadmap Review'],
        ['Q3 Product Milestone'],
        ['Sales Promotion Strategy'],
        ['Dinner with Alex 🍽️'],
        ['Coffee & Donuts 🍩'],
        ['Drinks with friends 🍾'],
        ['Business lunch 👔'],
        ['Haircut', 'Thank you for booking with us! Confirmation #12345'],
        ['Table at Bistro', 'Thank you for your reservation. Booking ID 9876.'],
        ['Born to Run Book Club'],
        ['A Star Is Born Screening'],
      ];

      for (const [title, notes] of negatives) {
        const res = sharedCore.classifyEvent(title, notes);
        expect(res.isCelebration).toBe(false);
        expect(res.celebrationType).toBeNull();
        expect(res.recipientName).toBeNull();
        expect(gasCore.classifyEvent(title, notes)).toEqual(res);
        expect(extCore.classifyEvent(title, notes)).toEqual(res);
      }
    });

    it('evaluates holiday keywords before holiday emojis so Boss Day beats Father Day necktie emoji', () => {
      const bossDay = sharedCore.classifyEvent("Happy Boss's Day 👔");
      expect(bossDay.isCelebration).toBe(true);
      expect(bossDay.celebrationType).toBe('boss_day');
      expect(gasCore.classifyEvent("Happy Boss's Day 👔")).toEqual(bossDay);
      expect(extCore.classifyEvent("Happy Boss's Day 👔")).toEqual(bossDay);
    });

    it('extracts accented, s-apostrophe, German non-possessive -s, holiday-prep, Hebrew greeting, and Unicode names', () => {
      const cases: Array<[string, string]> = [
        ['Name: José García', 'José García'],
        ["Lucas' Birthday", 'Lucas'],
        ['Lukas Geburtstag', 'Lukas'],
        ["Mother's Day Brunch for Mom", 'Mom'],
        ['Hochzeitstag Jonas & Mia', 'Jonas & Mia'],
        ['Vatertag mit Papa', 'Papa'],
        ['יום הולדת שמח דני', 'דני'],
        ['Anna & Toms Hochzeitstag', 'Anna & Tom'],
        ['Maya B-Day', 'Maya'],
        ['Tom Retirement', 'Tom'],
        ['Jessica Baby Shower', 'Jessica'],
        ['Max Geburtstag', 'Max'],
        ['Иван Петров', 'Иван Петров'],
        ['أحمد علي', 'أحمد علي'],
        ['田中太郎', '田中太郎'],
        ['Name: 田中太郎', '田中太郎'],
      ];

      for (const [input, expectedName] of cases) {
        expect(sharedCore.extractRecipientName(input)).toBe(expectedName);
        expect(gasCore.extractRecipientName(input)).toBe(expectedName);
        expect(extCore.extractRecipientName(input)).toBe(expectedName);
      }
    });

    it('scores >=95% F1, 0 corporate/boilerplate FPs, and >=23/25 exact recipient names on a 50-case multilingual & adversarial benchmark', () => {
      const positives: Array<{ title: string; notes?: string; type: string; name: string }> = [
        { title: 'Mariage de Claire et Thomas', type: 'anniversary', name: 'Claire et Thomas' },
        { title: 'Matrimonio di Matteo e Chiara', type: 'anniversary', name: 'Matteo e Chiara' },
        { title: 'חתונה של עומר ותמר', type: 'anniversary', name: 'עומר ותמר' },
        { title: "Lucas' Birthday", type: 'birthday', name: 'Lucas' },
        { title: 'Lukas Geburtstag', type: 'birthday', name: 'Lukas' },
        { title: "Mother's Day Brunch for Mom", type: 'mothers_day', name: 'Mom' },
        { title: 'Hochzeitstag Jonas & Mia', type: 'anniversary', name: 'Jonas & Mia' },
        { title: 'Vatertag mit Papa', type: 'fathers_day', name: 'Papa' },
        { title: 'Birthday', notes: 'Name: José García', type: 'birthday', name: 'José García' },
        { title: 'יום הולדת שמח דני', type: 'birthday', name: 'דני' },
        { title: 'Cumpleaños de Sofía 🎂', type: 'birthday', name: 'Sofía' },
        { title: 'Joyeux anniversaire Chloé', type: 'birthday', name: 'Chloé' },
        { title: 'Buon compleanno Luca!', type: 'birthday', name: 'Luca' },
        { title: 'Annas 30. Geburtstag', type: 'birthday', name: 'Anna' },
        { title: 'Anna & Toms Hochzeitstag', type: 'anniversary', name: 'Anna & Tom' },
        { title: 'Départ à la retraite de Marc', type: 'milestone', name: 'Marc' },
        { title: 'Thank you dinner for Alex', type: 'thank_you', name: 'Alex' },
        { title: 'Maya B-Day', type: 'birthday', name: 'Maya' },
        { title: 'Tom Retirement', type: 'milestone', name: 'Tom' },
        { title: 'Jessica Baby Shower', type: 'milestone', name: 'Jessica' },
        { title: 'Birthday', notes: 'Иван Петров', type: 'birthday', name: 'Иван Петров' },
        { title: 'Birthday', notes: 'أحمد علي', type: 'birthday', name: 'أحمد علي' },
        { title: 'Birthday', notes: '田中太郎', type: 'birthday', name: '田中太郎' },
        {
          title: "Sarah & David's Wedding Anniversary 💍",
          type: 'anniversary',
          name: 'Sarah & David',
        },
        { title: 'יום הולדת 40 לנועה', type: 'birthday', name: 'נועה' },
      ];

      const negatives: Array<{ title: string; notes?: string }> = [
        { title: 'Q4 Anniversary Roadmap Review' },
        { title: 'Q3 Product Milestone' },
        { title: 'Sales Promotion Strategy' },
        { title: 'Dinner with Alex 🍽️' },
        { title: 'Coffee & Donuts 🍩' },
        { title: 'Drinks with friends 🍾' },
        { title: 'Business lunch 👔' },
        { title: 'Haircut', notes: 'Thank you for booking with SuperCuts!' },
        { title: 'Dental Checkup', notes: 'Thank you for scheduling your appointment.' },
        { title: 'Hotel Stay', notes: 'Thank you for your reservation. Confirmation #4421' },
        { title: 'Order Pickup', notes: 'Thank you for your order! Receipt attached.' },
        { title: 'Born to Run Book Club' },
        { title: 'A Star Is Born Screening' },
        { title: 'Q1 Sales Strategy Kickoff' },
        { title: 'Q2 Product Roadmap Milestone' },
        { title: 'Marketing Campaign Promotion' },
        { title: 'Enterprise Pipeline Review' },
        { title: 'Corporate OKR Planning' },
        { title: 'Revenue Forecast Sync' },
        { title: 'Quarterly KPI Review' },
        { title: 'Breakfast & Eggs 🥚' },
        { title: 'Spring Park Walk 🌸' },
        { title: 'Autumn Hike 🍂' },
        { title: 'Open House Tour 🏡' },
        { title: 'Pediatrician Checkup 👶' },
      ];

      expect(positives).toHaveLength(25);
      expect(negatives).toHaveLength(25);

      let tp = 0;
      let fn = 0;
      let exactNames = 0;
      for (const tc of positives) {
        const res = sharedCore.classifyEvent(tc.title, tc.notes);
        if (res.isCelebration && res.celebrationType === tc.type) {
          tp += 1;
        } else {
          fn += 1;
        }
        if (res.recipientName === tc.name) {
          exactNames += 1;
        }
      }

      let fp = 0;
      for (const tc of negatives) {
        const res = sharedCore.classifyEvent(tc.title, tc.notes);
        if (res.isCelebration) {
          fp += 1;
        }
      }

      const precision = tp / (tp + fp);
      const recall = tp / (tp + fn);
      const f1 = (2 * precision * recall) / (precision + recall);

      expect(fp).toBe(0);
      expect(f1).toBeGreaterThanOrEqual(0.95);
      expect(exactNames).toBeGreaterThanOrEqual(23);
    });
  });

  describe('Contextual Negative Guards, Verb/Noun Filters & Global Locale Rules', () => {
    it('declares pt, ar, zh, ja, ko, ru, nl, pl, sv and Hebrew מזל טוב in LOCALE_RULES without putting aniversário in es.a', () => {
      const allLocales = [
        'en',
        'es',
        'pt',
        'fr',
        'de',
        'it',
        'he',
        'ar',
        'zh',
        'ja',
        'ko',
        'ru',
        'nl',
        'pl',
        'sv',
      ];
      for (const locale of allLocales) {
        const rule = sharedCore.LOCALE_RULES[locale];
        expect(rule).toBeDefined();
        expect(Array.isArray(rule.birthdayKeywords)).toBe(true);
        expect(rule.birthdayKeywords.length).toBeGreaterThan(0);
      }
      expect(sharedCore.LOCALE_RULES.pt.birthdayKeywords).toContain('aniversário');
      expect(sharedCore.LOCALE_RULES.pt.anniversaryKeywords).toContain('aniversário de casamento');
      expect(sharedCore.LOCALE_RULES.es.anniversaryKeywords).not.toContain('aniversário');
      expect(sharedCore.LOCALE_RULES.he.birthdayKeywords).toContain('מזל טוב');
    });

    it('blocks all 40 work, commercial, template, and errand probe titles across all 3 bundles', () => {
      const workAndErrandProbes: string[] = [
        '1-Year Work Anniversary',
        "Alex's 3-Year Work Anniversary",
        '5-Year Work Anniversary',
        'Company Anniversary Town Hall',
        'Office Anniversary Celebration',
        'Employee Work Anniversary',
        'HR Birthday List',
        'Department Birthday Celebration',
        'New Hire Anniversary Check-in',
        'Team Birthday Slack Bot',
        'Breakroom Birthday Cake',
        'Kitchen Birthday Cleanup',
        'Office Birthday Banner',
        'Subscription Anniversary',
        'Lease Anniversary',
        'Contract Anniversary',
        'Domain Anniversary Renewal',
        'SaaS License Anniversary',
        'Insurance Policy Anniversary',
        'Annual Membership Anniversary',
        'Customer Anniversary Review',
        'Auto-Renew Anniversary',
        'Billing Anniversary',
        'Retirement Plan 401k Info Session',
        '401k Benefits Webinar',
        'Retirement Benefits Session',
        'Thank You Email Template',
        'Birthday Email Template',
        'Anniversary Newsletter',
        'Birthday Promotional Campaign',
        'Birthday Banner Update',
        'Thank You Footer',
        'Birthday Receipt',
        'Birthday Gift Logistics',
        'Order Birthday Cake',
        'Buy Birthday Gift',
        'Send Birthday Card',
        'Pick up Birthday Cake',
        'Wrap Birthday Presents',
        'Book Anniversary Dinner',
      ];

      expect(workAndErrandProbes).toHaveLength(40);

      for (const title of workAndErrandProbes) {
        const res = sharedCore.classifyEvent(title);
        expect(res.isCelebration).toBe(false);
        expect(res.celebrationType).toBeNull();
        expect(res.recipientName).toBeNull();
        expect(gasCore.classifyEvent(title)).toEqual(res);
        expect(extCore.classifyEvent(title)).toEqual(res);
      }
    });

    it('never extracts imperative errand verbs, business/HR nouns, or duration-work prefixes as recipientName', () => {
      const bogusExtractionTitles: string[] = [
        'Order Birthday Cake',
        'Buy Anniversary Flowers',
        'Send Birthday Card',
        'Pick up Birthday Cake',
        'Wrap Birthday Presents',
        'Book Anniversary Dinner',
        'Mail Birthday Card',
        'Return Birthday Gift',
        'Draft Thank You Note',
        'Update Birthday List',
        'Shop Birthday Gift',
        'Lease Anniversary',
        'Subscription Anniversary',
        'Contract Anniversary',
        'Domain Anniversary',
        'Customer Anniversary',
        'HR Birthday',
        'Department Birthday',
        'Employee Anniversary',
        'New Hire Anniversary',
        'SaaS License Anniversary',
        'Insurance Policy Anniversary',
        'Annual Membership Anniversary',
        'Thank You Email Template',
        '1-Year Work Anniversary',
      ];

      for (const title of bogusExtractionTitles) {
        expect(sharedCore.extractRecipientName(title)).toBeNull();
        expect(gasCore.extractRecipientName(title)).toBeNull();
        expect(extCore.extractRecipientName(title)).toBeNull();
      }
    });

    it('classifies all 12 Portuguese, Hebrew colloquial, Arabic, CJK, Cyrillic, Dutch, Polish, and Swedish birthday probes with exact recipient names across all 3 bundles', () => {
      const globalBirthdayProbes: Array<{ title: string; expectedName: string }> = [
        { title: 'Aniversário da Maria', expectedName: 'Maria' },
        { title: 'Feliz Aniversário João!', expectedName: 'João' },
        { title: 'מזל טוב לתמר!', expectedName: 'תמר' },
        { title: 'عيد ميلاد أحمد', expectedName: 'أحمد' },
        { title: '王明的生日', expectedName: '王明' },
        { title: '田中さんの誕生日', expectedName: '田中' },
        { title: '민수 생일', expectedName: '민수' },
        { title: 'День рождения Анны', expectedName: 'Анны' },
        { title: 'Verjaardag van Pieter', expectedName: 'Pieter' },
        { title: 'Urodziny Kasi', expectedName: 'Kasi' },
        { title: 'Födelsedag Erik', expectedName: 'Erik' },
        { title: '生日 🎂 - Mei', expectedName: 'Mei' },
      ];

      expect(globalBirthdayProbes).toHaveLength(12);

      for (const tc of globalBirthdayProbes) {
        const res = sharedCore.classifyEvent(tc.title);
        expect(res.isCelebration).toBe(true);
        expect(res.celebrationType).toBe('birthday');
        expect(res.recipientName).toBe(tc.expectedName);
        expect(gasCore.classifyEvent(tc.title)).toEqual(res);
        expect(extCore.classifyEvent(tc.title)).toEqual(res);
      }
    });

    it('retains possessive personal celebrations with informal work words and Portuguese wedding anniversaries', () => {
      const sarahFeature = sharedCore.classifyEvent("Sarah's Birthday feature dinner");
      expect(sarahFeature.isCelebration).toBe(true);
      expect(sarahFeature.celebrationType).toBe('birthday');
      expect(sarahFeature.recipientName).toBe('Sarah');
      expect(gasCore.classifyEvent("Sarah's Birthday feature dinner")).toEqual(sarahFeature);
      expect(extCore.classifyEvent("Sarah's Birthday feature dinner")).toEqual(sarahFeature);

      const wedding = sharedCore.classifyEvent("Sarah & David's Wedding Anniversary 💍");
      expect(wedding.isCelebration).toBe(true);
      expect(wedding.celebrationType).toBe('anniversary');
      expect(wedding.recipientName).toBe('Sarah & David');

      const ptWedding = sharedCore.classifyEvent('Aniversário de casamento de João e Maria');
      expect(ptWedding.isCelebration).toBe(true);
      expect(ptWedding.celebrationType).toBe('anniversary');
      expect(ptWedding.recipientName).toBe('João e Maria');
      expect(gasCore.classifyEvent('Aniversário de casamento de João e Maria')).toEqual(ptWedding);
      expect(extCore.classifyEvent('Aniversário de casamento de João e Maria')).toEqual(ptWedding);
    });
  });

  describe('Guarded Script, Delimiter & Multi-Line Note Extraction Parity', () => {
    it('extracts Hebrew, CJK, Korean, and mixed-script/delimiter titles identically across all 3 bundles', () => {
      const cases: Array<{ title: string; expectedType: string; expectedName: string }> = [
        { title: 'יום הולדת לשי בוש', expectedType: 'birthday', expectedName: 'שי בוש' },
        { title: 'יום הולדת לSarah', expectedType: 'birthday', expectedName: 'Sarah' },
        { title: 'יום הולדת: דניאל', expectedType: 'birthday', expectedName: 'דניאל' },
        { title: '王明的生日', expectedType: 'birthday', expectedName: '王明' },
        { title: '李华的结婚纪念日', expectedType: 'anniversary', expectedName: '李华' },
        { title: '田中さんの誕生日', expectedType: 'birthday', expectedName: '田中' },
        { title: '佐藤ちゃんの記念日', expectedType: 'anniversary', expectedName: '佐藤' },
        { title: '민수 생일', expectedType: 'birthday', expectedName: '민수' },
        { title: '지연님 생신!', expectedType: 'birthday', expectedName: '지연' },
        { title: '철수 결혼 기념일', expectedType: 'anniversary', expectedName: '철수' },
        { title: '生日 🎂 - Mei', expectedType: 'birthday', expectedName: 'Mei' },
        { title: 'Birthday: Michael (Dinner)', expectedType: 'birthday', expectedName: 'Michael' },
      ];

      for (const tc of cases) {
        const res = sharedCore.classifyEvent(tc.title);
        expect(res.isCelebration).toBe(true);
        expect(res.celebrationType).toBe(tc.expectedType);
        expect(res.recipientName).toBe(tc.expectedName);
        expect(gasCore.classifyEvent(tc.title)).toEqual(res);
        expect(extCore.classifyEvent(tc.title)).toEqual(res);
      }
    });

    it('extracts multilingual names from multi-line notes after skipping blank and non-name lines', () => {
      const noteCases: Array<{ title: string; notes: string; expectedName: string }> = [
        {
          title: 'Birthday',
          notes: '\n***\nhttps://example.com/invite\nיום הולדת לנועה\n',
          expectedName: 'נועה',
        },
        {
          title: 'Birthday',
          notes: 'Location: Downtown Bistro\n19:00 - 21:00\n田中さんの誕生日',
          expectedName: '田中',
        },
        {
          title: 'Birthday',
          notes: 'Bring cake!\nhttps://maps.example.com/1\n민수 생일',
          expectedName: '민수',
        },
      ];

      for (const tc of noteCases) {
        const res = sharedCore.classifyEvent(tc.title, tc.notes);
        expect(res.isCelebration).toBe(true);
        expect(res.celebrationType).toBe('birthday');
        expect(res.recipientName).toBe(tc.expectedName);
        expect(gasCore.classifyEvent(tc.title, tc.notes)).toEqual(res);
        expect(extCore.classifyEvent(tc.title, tc.notes)).toEqual(res);
      }
    });
  });
});
