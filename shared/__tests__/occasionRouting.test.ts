import fs from 'fs';
import path from 'path';

const CoreEngine = require('../CoreEngine.js');
const catalogJson: Record<
  string,
  Array<{
    id: string;
    name: string;
    description: string;
    cartUrl: string;
    detailUrl: string;
  }>
> = require('../catalog.json');

const {
  classifyEvent,
  OCCASION_CATEGORY_MAP,
  resolveOccasionCategory,
  getBestsellers,
  getFullCatalog,
  FLORIST_ONE_AFFILIATE_ID,
} = CoreEngine;

function loadFloristOneCsvCodes(): Map<string, Record<string, string>> {
  const csvPath = path.resolve(__dirname, '../../FloristOneCatalog.csv');
  const raw = fs.readFileSync(csvPath, 'utf8');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);

  // Simple RFC-4180 CSV line parser handling quoted commas
  const parseLine = (line: string): string[] => {
    const fields: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          current += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          current += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        fields.push(current);
        current = '';
      } else {
        current += ch;
      }
    }
    fields.push(current);
    return fields;
  };

  const headers = parseLine(lines[0]).map((h) => h.replace(/^\uFEFF/, '').trim());
  const byCode = new Map<string, Record<string, string>>();
  for (let i = 1; i < lines.length; i++) {
    const values = parseLine(lines[i]);
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = (values[idx] || '').trim();
    });
    if (row.Code) {
      byCode.set(row.Code, row);
    }
  }
  return byCode;
}

describe('Occasion Taxonomy & Routing Regression Matrix', () => {
  const catalog = getFullCatalog();
  const csvByCode = loadFloristOneCsvCodes();

  const CELEBRATION_MATRIX: Array<{
    title: string;
    expectedType: string;
    expectedOccasion: string;
  }> = [
    { title: "Sarah's Birthday 🎂", expectedType: 'birthday', expectedOccasion: 'birthday' },
    {
      title: 'Wedding Anniversary 💍',
      expectedType: 'anniversary',
      expectedOccasion: 'anniversary',
    },
    { title: "Valentine's Day", expectedType: 'valentines', expectedOccasion: 'love' },
    { title: "Mother's Day", expectedType: 'mothers_day', expectedOccasion: 'mothers_day' },
    { title: "Father's Day", expectedType: 'fathers_day', expectedOccasion: 'everyday' },
    { title: 'Christmas Eve Dinner', expectedType: 'christmas', expectedOccasion: 'christmas' },
    {
      title: 'Thanksgiving Family Dinner',
      expectedType: 'thanksgiving',
      expectedOccasion: 'thanksgiving',
    },
    { title: 'Easter Sunday Brunch', expectedType: 'easter', expectedOccasion: 'easter' },
    { title: 'Halloween Costume Party', expectedType: 'halloween', expectedOccasion: 'halloween' },
    {
      title: '4th of July Celebration',
      expectedType: 'independence_day',
      expectedOccasion: 'patriotic',
    },
    {
      title: 'Independence Day Fireworks',
      expectedType: 'independence_day',
      expectedOccasion: 'patriotic',
    },
    { title: 'Memorial Day BBQ', expectedType: 'memorial_day', expectedOccasion: 'patriotic' },
    { title: "New Year's Eve Toast", expectedType: 'new_year', expectedOccasion: 'new_year' },
    {
      title: "International Women's Day",
      expectedType: 'womens_day',
      expectedOccasion: 'everyday',
    },
    {
      title: 'Grandparents Day Visit',
      expectedType: 'grandparents_day',
      expectedOccasion: 'everyday',
    },
    { title: "Boss's Day Lunch", expectedType: 'boss_day', expectedOccasion: 'everyday' },
    { title: 'Hanukkah Celebration', expectedType: 'hanukkah', expectedOccasion: 'hanukkah' },
    // Dedicated sensitive & appreciation occasions
    { title: 'Get Well Soon Mom', expectedType: 'get_well', expectedOccasion: 'get_well' },
    {
      title: 'Thank You Dinner for Alex',
      expectedType: 'thank_you',
      expectedOccasion: 'thank_you',
    },
    {
      title: "Sympathy for Sarah's Family",
      expectedType: 'sympathy',
      expectedOccasion: 'sympathy',
    },
    { title: "Uncle Arthur's Funeral", expectedType: 'sympathy', expectedOccasion: 'sympathy' },
    { title: 'Memorial Service for David', expectedType: 'sympathy', expectedOccasion: 'sympathy' },
    { title: 'Bereavement Support Visit', expectedType: 'sympathy', expectedOccasion: 'sympathy' },
    // Milestone subtypes
    { title: 'New Baby Welcome', expectedType: 'milestone', expectedOccasion: 'new_baby' },
    { title: "Emma's Baby Shower", expectedType: 'milestone', expectedOccasion: 'new_baby' },
    { title: "Alex's Graduation Party", expectedType: 'milestone', expectedOccasion: 'everyday' },
    {
      title: "Tom's Retirement Celebration",
      expectedType: 'milestone',
      expectedOccasion: 'everyday',
    },
  ];

  describe('Canonical CelebrationType -> CatalogOccasionKey parity (CoreEngine & catalog.json)', () => {
    it('maps every CelebrationType in OCCASION_CATEGORY_MAP to a non-empty catalog category', () => {
      Object.entries(OCCASION_CATEGORY_MAP as Record<string, string>).forEach(([, occKey]) => {
        expect(catalog[occKey]).toBeDefined();
        expect(catalog[occKey].length).toBeGreaterThan(0);
        expect(catalogJson[occKey]).toBeDefined();
        expect(catalogJson[occKey].length).toBeGreaterThan(0);
      });
    });

    CELEBRATION_MATRIX.forEach(({ title, expectedType, expectedOccasion }) => {
      it(`routes "${title}" -> type="${expectedType}", occasion="${expectedOccasion}" in CoreEngine`, () => {
        const coreRes = classifyEvent(title);

        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.celebrationType).toBe(expectedType);
        expect(coreRes.occasionCategory).toBe(expectedOccasion);

        const coreBestsellers: Array<{ id: string }> = getBestsellers(coreRes.occasionCategory, 5);
        expect(coreBestsellers.length).toBeGreaterThan(0);
        const jsonIds = (catalogJson[expectedOccasion] || []).slice(0, 5).map((i) => i.id);
        expect(coreBestsellers.map((i) => i.id)).toEqual(jsonIds);
      });
    });
  });

  describe('Sensitive & Seasonal Guardrails', () => {
    const PATRIOTIC_RE =
      /\b(fourth of july|july 4|independence|american flag|patriotic|american glory)\b/i;
    const CHRISTMAS_RE = /\b(christmas|poinsettia|yuletide|holly|pinecone|santa)\b/i;

    it('contains zero Fourth of July or patriotic SKUs in sympathy', () => {
      const sympathyItems: Array<{ id: string; name: string; description: string }> =
        getBestsellers('sympathy', 10);
      expect(sympathyItems.length).toBeGreaterThanOrEqual(5);

      const bannedPatrioticIds = new Set(['B30-4341', 'B30-4433', 'B30-4434']);
      sympathyItems.forEach((item) => {
        expect(bannedPatrioticIds.has(item.id)).toBe(false);
        expect(PATRIOTIC_RE.test(`${item.name} ${item.description}`)).toBe(false);
        const csvRow = csvByCode.get(item.id);
        expect(csvRow).toBeDefined();
        expect(csvRow?.Sympathy).toBe('1');
      });
    });

    it('never serves Christmas or poinsettia SKUs for non-Christmas holidays', () => {
      const PURE_CHRISTMAS_RE = /\b(poinsettia|yuletide|holly|pinecone|santa)\b/i;
      const EXPLICIT_NEW_YEAR_RE = /\bnew year'?s?\b/i;
      const nonChristmasHolidays = [
        'thanksgiving',
        'easter',
        'halloween',
        'new_year',
        'hanukkah',
        'patriotic',
      ];
      nonChristmasHolidays.forEach((occ) => {
        const items: Array<{ name: string; description: string }> = getBestsellers(occ, 10);
        expect(items.length).toBeGreaterThanOrEqual(5);
        items.forEach((item) => {
          const text = `${item.name} ${item.description}`;
          if (occ === 'new_year') {
            expect(PURE_CHRISTMAS_RE.test(text)).toBe(false);
            if (CHRISTMAS_RE.test(text)) {
              expect(EXPLICIT_NEW_YEAR_RE.test(text)).toBe(true);
            }
          } else {
            expect(CHRISTMAS_RE.test(text)).toBe(false);
          }
        });
      });
    });

    it('preserves holiday for dynamic seasonal dispatch and maps valentines_day to love', () => {
      expect(resolveOccasionCategory('holiday')).toBe('holiday');
      expect(resolveOccasionCategory('valentines_day')).toBe('love');

      const mothersDayHoliday = getBestsellers('holiday', 5, new Date('2026-05-10T12:00:00Z'));
      expect(mothersDayHoliday.map((i: { id: string }) => i.id)).toEqual(
        catalogJson.mothers_day.slice(0, 5).map((i) => i.id)
      );

      const july4Holiday = getBestsellers('holiday', 5, new Date('2026-07-04T12:00:00Z'));
      expect(july4Holiday.map((i: { id: string }) => i.id)).toEqual(
        catalogJson.patriotic.slice(0, 5).map((i) => i.id)
      );

      const nov29Holiday = getBestsellers('holiday', 5, new Date('2026-11-29T12:00:00Z'));
      expect(nov29Holiday.map((i: { id: string }) => i.id)).toEqual(
        catalogJson.seasonal_fall.slice(0, 5).map((i) => i.id)
      );
    });

    it('falls back to neutral everyday bouquets for unknown occasions and rotates holiday by calendar month', () => {
      const everydayIds = getBestsellers('everyday', 5).map((i: { id: string }) => i.id);
      const unknownCore = getBestsellers('totally_unknown_occasion', 5).map(
        (i: { id: string }) => i.id
      );

      expect(unknownCore).toEqual(everydayIds);
      expect(resolveOccasionCategory('unknown_event')).toBe('everyday');

      // Holiday rotates by calendar month: zero Christmas items in spring/summer, winter holiday items in Dec
      const springHoliday: Array<{ name: string; description: string }> = getBestsellers(
        'holiday',
        6,
        new Date('2026-05-15')
      );
      expect(springHoliday.length).toBeGreaterThanOrEqual(5);
      springHoliday.forEach((item) => {
        expect(CHRISTMAS_RE.test(`${item.name} ${item.description}`)).toBe(false);
      });

      const decHoliday: Array<{ name: string; description: string }> = getBestsellers(
        'holiday',
        6,
        new Date('2026-12-10')
      );
      expect(decHoliday.length).toBeGreaterThanOrEqual(5);
      expect(decHoliday.some((item) => CHRISTMAS_RE.test(`${item.name} ${item.description}`))).toBe(
        true
      );
    });

    it('generates gentle sympathy greetings with zero congratulatory words or party emojis across all tones and relationships', () => {
      const CONGRATS_OR_PARTY_RE =
        /\b(congratulations?|congrats|celebrate|celebration|happy|cheers|yay|woohoo|party)\b|[🎉🎂🍾🎈🥂]/iu;
      const tones = ['warm', 'fun', 'formal'];
      const relationships = ['friend', 'family', 'partner', 'colleague', 'client'];

      tones.forEach((tone) => {
        relationships.forEach((relationship) => {
          const msg: string = CoreEngine.generateGreeting({
            recipientName: 'Sarah',
            celebrationType: 'sympathy',
            tone,
            relationship,
          });
          expect(msg).toContain('Sarah');
          expect(CONGRATS_OR_PARTY_RE.test(msg)).toBe(false);
        });
      });
    });

    it('never returns Happy 4th of July greeting for Memorial Day', () => {
      const res = classifyEvent('Memorial Day');
      expect(res.isCelebration).toBe(true);
      expect(res.celebrationType).toBe('memorial_day');
      expect(res.recipientName).toBeNull();

      for (const tone of ['warm', 'fun', 'formal']) {
        const msg: string = CoreEngine.generateGreeting({
          recipientName: res.recipientName,
          celebrationType: res.celebrationType,
          tone,
        });
        expect(msg.toLowerCase()).not.toContain('4th of july');
        expect(msg.toLowerCase()).not.toContain('fireworks');
        expect(msg.toLowerCase()).toContain('memorial day');
      }
    });
  });

  describe('Catalog Integrity against FloristOneCatalog.csv', () => {
    it('verifies every SKU in shared/catalog.json and CoreEngine exists in FloristOneCatalog.csv with valid affiliate ID', () => {
      for (const source of [catalogJson, catalog as typeof catalogJson]) {
        Object.entries(source).forEach(([occasionKey, items]) => {
          expect(Array.isArray(items)).toBe(true);
          expect(items.length).toBeGreaterThan(0);

          items.forEach((item) => {
            expect(csvByCode.has(item.id)).toBe(true);
            expect(item.cartUrl).toContain(`affiliateid=${FLORIST_ONE_AFFILIATE_ID}`);
            expect(item.detailUrl).toContain(`affiliateid=${FLORIST_ONE_AFFILIATE_ID}`);
            expect(item.cartUrl.startsWith('https://')).toBe(true);
            expect(item.detailUrl.startsWith('https://')).toBe(true);
            expect(occasionKey).not.toBe('holiday');
          });
        });
      }
    });
  });
});
