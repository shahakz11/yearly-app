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
});
