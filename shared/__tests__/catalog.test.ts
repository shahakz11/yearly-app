import fs from 'node:fs';
import path from 'node:path';

const AutoGifterCore = require('../CoreEngine.js');

const CATALOG_JSON_PATH = path.resolve(__dirname, '../catalog.json');
const CHRISTMAS_POINSETTIA_RE = /\b(christmas|poinsettia|yuletide|holly|pinecone|santa|xmas)\b/i;
const PURE_CHRISTMAS_RE = /\b(poinsettia|yuletide|holly|pinecone|santa|xmas)\b/i;
const EXPLICIT_NEW_YEAR_RE = /\bnew year'?s?\b/i;
const FUNERAL_RE = /^funeral/i;

const PRIMARY_KEYS = [
  'birthday',
  'anniversary',
  'love',
  'everyday',
  'mothers_day',
  'get_well',
  'thank_you',
  'sympathy',
  'new_baby',
];

const REQUIRED_BALLOON_IDS = ['F1-116', 'F1-117', 'F1-118', 'F1-119', 'F1-120', 'F1-121'];

interface CatalogItem {
  id: string;
  name: string;
  price: number;
  description: string;
  dimensions: string;
  thumbnailImage: string;
  detailImage: string;
  extraLargeImage: string;
  detailUrl: string;
  cartUrl: string;
  category: string;
}

describe('Curated Catalog, Tiered SKUs & Seasonal Rotation (shared/catalog.json & CoreEngine)', () => {
  const rawJson = fs.readFileSync(CATALOG_JSON_PATH, 'utf8');
  const catalog: Record<string, CatalogItem[]> = JSON.parse(rawJson);

  it('meets utilization (>= 75 unique SKUs), compact size (< 150 KB), plant coverage, and all six $79.95 balloon SKUs', () => {
    expect(Buffer.byteLength(rawJson, 'utf8')).toBeLessThan(150 * 1024);

    const uniqueIds = new Set<string>();
    const allItems: CatalogItem[] = [];
    for (const items of Object.values(catalog)) {
      for (const item of items) {
        uniqueIds.add(item.id);
        allItems.push(item);
      }
    }

    expect(uniqueIds.size).toBeGreaterThanOrEqual(75);
    expect(allItems.some((item) => item.category === 'Plants')).toBe(true);

    for (const balloonId of REQUIRED_BALLOON_IDS) {
      expect(uniqueIds.has(balloonId)).toBe(true);
      const item = allItems.find((i) => i.id === balloonId);
      expect(item?.price).toBe(79.95);
    }
  });

  it('has 8 to 12 unique SKUs per primary occasion with zero cross-occasion duplicates and entry-tier (< $90) coverage', () => {
    const seenPrimary = new Map<string, string>();

    for (const key of PRIMARY_KEYS) {
      const items = catalog[key];
      expect(Array.isArray(items)).toBe(true);
      expect(items.length).toBeGreaterThanOrEqual(8);
      expect(items.length).toBeLessThanOrEqual(12);
      expect(items.some((item) => item.price < 90)).toBe(true);

      for (const item of items) {
        if (key !== 'sympathy') {
          expect(FUNERAL_RE.test(item.category)).toBe(false);
        }
        expect(seenPrimary.has(item.id)).toBe(false);
        seenPrimary.set(item.id, key);
      }
    }
  });

  it('rotates top_overall and holiday by calendar month so zero Christmas/poinsettia items appear outside Nov-Dec', () => {
    const nonHolidayMonths = [
      '2026-01-15',
      '2026-02-14',
      '2026-03-20',
      '2026-04-12',
      '2026-05-15',
      '2026-06-21',
      '2026-07-04',
      '2026-08-15',
      '2026-09-22',
      '2026-10-15',
    ];

    for (const isoDate of nonHolidayMonths) {
      for (const occ of ['top_overall', 'holiday']) {
        const items: CatalogItem[] = AutoGifterCore.getBestsellers(occ, 10, new Date(isoDate));
        expect(items.length).toBeGreaterThan(0);
        for (const item of items) {
          expect(CHRISTMAS_POINSETTIA_RE.test(`${item.name} ${item.description}`)).toBe(false);
        }
      }
    }

    // Specific acceptance criteria checks
    const mayTopOverall: CatalogItem[] = AutoGifterCore.getBestsellers(
      'top_overall',
      10,
      new Date('2026-05-15')
    );
    expect(mayTopOverall.length).toBeGreaterThan(0);
    mayTopOverall.forEach((item) => {
      expect(CHRISTMAS_POINSETTIA_RE.test(`${item.name} ${item.description}`)).toBe(false);
    });

    const decTopOverall: CatalogItem[] = AutoGifterCore.getBestsellers(
      'top_overall',
      10,
      new Date('2026-12-10')
    );
    expect(decTopOverall.length).toBeGreaterThan(0);
    expect(
      decTopOverall.some((item) => CHRISTMAS_POINSETTIA_RE.test(`${item.name} ${item.description}`))
    ).toBe(true);
  });

  it('builds valid HTTPS FloristOne cart URLs with affiliate ID for F1- balloon SKU codes', () => {
    for (const balloonId of REQUIRED_BALLOON_IDS) {
      const url = AutoGifterCore.buildGiftUrl(balloonId);
      expect(url).toBe(
        `https://www.floristone.com/cart.cfm?dcode=${balloonId}&source_id=aff&affiliateid=${AutoGifterCore.FLORIST_ONE_AFFILIATE_ID}`
      );
    }

    // Also works for an F1- SKU code not directly in catalog.json
    const uncatalogedF1 = AutoGifterCore.buildGiftUrl('F1-999');
    expect(uncatalogedF1).toBe(
      `https://www.floristone.com/cart.cfm?dcode=F1-999&source_id=aff&affiliateid=${AutoGifterCore.FLORIST_ONE_AFFILIATE_ID}`
    );
  });

  it('routes all UTC date-range seasonal window boundaries accurately', () => {
    const dateMatrix: Array<[string, string]> = [
      // Fall window: Sep 1 - Nov 30 (no Nov 29-30 gap)
      ['2026-09-01T00:00:00Z', 'seasonal_fall'],
      ['2026-11-10T12:00:00Z', 'seasonal_fall'],
      ['2026-11-28T23:59:59Z', 'seasonal_fall'],
      ['2026-11-29T00:00:00Z', 'seasonal_fall'],
      ['2026-11-30T23:59:59Z', 'seasonal_fall'],
      // Christmas / Winter window: Dec 1 - Dec 25
      ['2026-12-01T00:00:00Z', 'seasonal_winter'],
      ['2026-12-10T12:00:00Z', 'seasonal_winter'],
      ['2026-12-25T23:59:59Z', 'seasonal_winter'],
      // New Year window: Dec 26 - Jan 5
      ['2026-12-26T00:00:00Z', 'new_year'],
      ['2026-12-30T12:00:00Z', 'new_year'],
      ['2026-12-31T23:59:59Z', 'new_year'],
      ['2027-01-01T00:00:00Z', 'new_year'],
      ['2027-01-03T12:00:00Z', 'new_year'],
      ['2027-01-05T23:59:59Z', 'new_year'],
      // Mid-January fallback: Jan 6 - Jan 31
      ['2027-01-06T00:00:00Z', 'top_overall'],
      ['2027-01-31T23:59:59Z', 'top_overall'],
      // Valentine window: Feb 1 - Feb 14
      ['2027-02-01T00:00:00Z', 'love'],
      ['2027-02-10T12:00:00Z', 'love'],
      ['2027-02-14T23:59:59Z', 'love'],
      // Late-February fallback: Feb 15 - Feb 28/29
      ['2027-02-15T00:00:00Z', 'top_overall'],
      ['2027-02-16T12:00:00Z', 'top_overall'],
      ['2027-02-28T23:59:59Z', 'top_overall'],
      ['2028-02-29T12:00:00Z', 'top_overall'],
      // Spring window: Mar 1 - Apr 30 & May 15 - May 31, with Mother's Day May 1 - May 14
      ['2027-03-01T00:00:00Z', 'seasonal_spring'],
      ['2026-05-10T12:00:00Z', 'mothers_day'],
      ['2026-05-14T23:59:59Z', 'mothers_day'],
      ['2026-05-15T00:00:00Z', 'seasonal_spring'],
      ['2027-05-31T23:59:59Z', 'seasonal_spring'],
      // Summer window: Jun 1 - Aug 31, with Independence Day Jun 28 - Jul 5
      ['2027-06-01T00:00:00Z', 'seasonal_summer'],
      ['2026-07-04T12:00:00Z', 'patriotic'],
      ['2026-07-05T23:59:59Z', 'patriotic'],
      ['2026-07-06T00:00:00Z', 'seasonal_summer'],
      ['2027-08-31T23:59:59Z', 'seasonal_summer'],
    ];

    for (const [iso, expectedKey] of dateMatrix) {
      const refDate = new Date(iso);
      expect(AutoGifterCore.getSeasonKeyForDate(refDate)).toBe(expectedKey);

      const expectedIds = catalog[expectedKey].slice(0, 6).map((item) => item.id);
      for (const occ of ['top_overall', 'holiday']) {
        const items: CatalogItem[] = AutoGifterCore.getBestsellers(occ, 6, refDate);
        expect(items.map((item) => item.id)).toEqual(expectedIds);
      }
    }

    // Explicit zero purely-Christmas assertions on Nov 10, Dec 30, and Jan 3
    for (const iso of ['2026-11-10T12:00:00Z', '2026-12-30T12:00:00Z', '2027-01-03T12:00:00Z']) {
      for (const occ of ['top_overall', 'holiday']) {
        const items: CatalogItem[] = AutoGifterCore.getBestsellers(occ, 6, new Date(iso));
        for (const item of items) {
          const text = `${item.name} ${item.description}`;
          expect(PURE_CHRISTMAS_RE.test(text)).toBe(false);
          if (CHRISTMAS_POINSETTIA_RE.test(text)) {
            expect(EXPLICIT_NEW_YEAR_RE.test(text)).toBe(true);
          }
        }
      }
    }
  });

  it('resolves love_romance to the love pool in resolveOccasionCategory and getBestsellers', () => {
    expect(AutoGifterCore.resolveOccasionCategory('love_romance')).toBe('love');
    const loveRomanceItems: CatalogItem[] = AutoGifterCore.getBestsellers('love_romance', 6);
    const loveItems: CatalogItem[] = AutoGifterCore.getBestsellers('love', 6);
    expect(loveRomanceItems.map((i) => i.id)).toEqual(loveItems.map((i) => i.id));
  });

  it('places zero balloons in slot 1 across all 21 occasions and showcases a $110+ premium bouquet in top 3 whenever available', () => {
    const occasionEntries = Object.entries(catalog);
    expect(occasionEntries).toHaveLength(21);

    let occasionsWithPremium = 0;
    for (const [, items] of occasionEntries) {
      expect(items[0].category).not.toBe('Balloons');
      const hasPremium = items.some((item) => item.price >= 110);
      if (hasPremium) {
        occasionsWithPremium += 1;
        expect(items.slice(0, 3).some((item) => item.price >= 110)).toBe(true);
      }
    }

    expect(occasionsWithPremium).toBe(16);
    // new_baby retains pinned balloon SKUs without placing them in slot 1
    expect(catalog.new_baby.some((item) => item.id === 'F1-116')).toBe(true);
    expect(catalog.new_baby.some((item) => item.id === 'F1-117')).toBe(true);
    expect(catalog.new_baby[0].category).not.toBe('Balloons');
  });

  it('enforces pool hygiene for hanukkah, new_year, and everyday', () => {
    // Hanukkah: B19-5143 pinned at slot 1, B25-4126 and spring-themed SKUs excluded
    expect(catalog.hanukkah[0].id).toBe('B19-5143');
    expect(catalog.hanukkah.some((item) => item.id === 'B25-4126')).toBe(false);
    for (const item of catalog.hanukkah) {
      expect(/\b(spring|easter|tulip)\b/i.test(`${item.name} ${item.description}`)).toBe(false);
    }

    // New Year: excludes T105-1A and any row flagged Sympathy === '1' in FloristOneCatalog.csv
    const csvPath = path.resolve(__dirname, '../../FloristOneCatalog.csv');
    const csvLines = fs.readFileSync(csvPath, 'utf8').split(/\r?\n/).filter(Boolean);
    const sympathyIds = new Set<string>();
    for (const line of csvLines.slice(1)) {
      const parts = line.split(',');
      // Trailing columns are: ..., Everyday, Birthday, Anniversary, Love, Get Well, New Baby, Thank You, Sympathy, Category
      const sympathyFlag = parts[parts.length - 2]?.trim();
      if (sympathyFlag === '1') {
        // Code is the second column (Name may be quoted if it contains a comma)
        const codeMatch = line.match(/^(?:"[^"]*"|[^,]*),([^,]+),/);
        if (codeMatch?.[1]) {
          sympathyIds.add(codeMatch[1].trim());
        }
      }
    }
    expect(sympathyIds.has('T105-1A')).toBe(true);
    expect(catalog.new_year.some((item) => item.id === 'T105-1A')).toBe(false);
    expect(catalog.new_year.some((item) => item.id === 'T132-1A')).toBe(true);
    for (const item of catalog.new_year) {
      expect(sympathyIds.has(item.id)).toBe(false);
      const text = `${item.name} ${item.description}`;
      expect(PURE_CHRISTMAS_RE.test(text)).toBe(false);
      if (CHRISTMAS_POINSETTIA_RE.test(text)) {
        expect(EXPLICIT_NEW_YEAR_RE.test(text)).toBe(true);
      }
    }

    // Everyday: excludes T128-2A, B25-4401, Roses category, and romantic rose/Valentine SKUs
    const romanticRoseValentineRe =
      /\b(valentine'?s?|romance|romantic|be my love|my love|i love you|true love|sweetheart|passion|deep emotions|red roses?|dozen roses?|long[- ]stemmed roses?|rose bouquet)\b/i;
    expect(catalog.everyday.some((item) => item.id === 'T128-2A')).toBe(false);
    expect(catalog.everyday.some((item) => item.id === 'B25-4401')).toBe(false);
    for (const item of catalog.everyday) {
      expect(item.category).not.toBe('Roses');
      expect(romanticRoseValentineRe.test(`${item.name} ${item.description}`)).toBe(false);
    }

    // Tightened occasion hygiene & plant allocation regressions
    expect(catalog.birthday.some((item) => item.id === 'T212-2A')).toBe(false);
    expect(catalog.top_overall.some((item) => item.id === 'F1-121')).toBe(false);
    expect(catalog.seasonal_summer.some((item) => item.id === 'B21-5205')).toBe(false);
    expect(catalog.easter.some((item) => item.id === 'T37-1A' || item.id === 'T64-1A')).toBe(false);
    expect(
      catalog.seasonal_spring.some((item) => item.id === 'T37-1A' || item.id === 'T64-1A')
    ).toBe(false);
    expect(catalog.sympathy.some((item) => item.id === 'T152-1A')).toBe(false);
    expect(
      catalog.sympathy.filter((item) => item.category === 'Plants').length
    ).toBeLessThanOrEqual(3);
    expect(catalog.thank_you.some((item) => item.category === 'Plants')).toBe(true);
    expect(catalog.everyday.some((item) => item.category === 'Plants')).toBe(true);
  });

  it('enriches every SKU in CoreEngine CATALOG_PRODUCTS with structured floral facets', () => {
    const validCategories = new Set(['bouquet', 'plant', 'balloon', 'basket']);
    const fullCatalog: Record<
      string,
      Array<Record<string, unknown>>
    > = AutoGifterCore.getFullCatalog();
    const seen = new Set<string>();

    for (const items of Object.values(fullCatalog)) {
      for (const item of items) {
        if (seen.has(String(item.id))) continue;
        seen.add(String(item.id));
        expect(validCategories.has(String(item.floralCategory))).toBe(true);
        expect(Array.isArray(item.colors)).toBe(true);
        expect((item.colors as string[]).length).toBeGreaterThan(0);
        expect(Array.isArray(item.stemTypes)).toBe(true);
        expect((item.stemTypes as string[]).length).toBeGreaterThan(0);
        expect(typeof item.vaseIncluded).toBe('boolean');
        expect(typeof item.petSafe).toBe('boolean');
      }
    }

    expect(seen.size).toBeGreaterThanOrEqual(90);
  });

  it('enforces fail-closed pet-safety filtering across all catalog SKUs including balloon bundles and plant assortments', () => {
    const toxicFloraRe =
      /\b(lilies|lily|stargazer|asiatic|oriental|tulips?|hydrangeas?|carnations?|dianthus|iris(?:es)?|chrysanthemums?|mums?|poms?|pompons?|poinsettias?|eucalyptus|holly|ivy|schefflera|arboricola|umbrella (?:tree|plant)|crotons?|codiaeum|larkspur|delphinium|baby['\u2019]?s breath|hypericum|gladiolus|freesia|alstroemeria|peruvian lil|daffodil|azalea|peace lily|dieffenbachia|philodendron)\b/i;
    const unverifiedPlantAssortmentRe =
      /\b(variety of plants|dish garden|assorted(?:\s+[a-z-]+){0,3}\s+plants?|plants?\s+will\s+vary)\b/i;

    const fullCatalog: Record<
      string,
      Array<Record<string, unknown>>
    > = AutoGifterCore.getFullCatalog();
    const byId = new Map<string, Record<string, unknown>>();

    for (const items of Object.values(fullCatalog)) {
      for (const item of items) {
        const id = String(item.id);
        if (!byId.has(id)) {
          byId.set(id, item);
        }
      }
    }

    for (const item of byId.values()) {
      if (item.petSafe === true) {
        const text = `${String(item.name || '')} ${String(item.description || '')}`;
        expect(toxicFloraRe.test(text)).toBe(false);
        expect(unverifiedPlantAssortmentRe.test(text)).toBe(false);
        if (item.floralCategory === 'plant') {
          expect(/\bassorted\b/i.test(text)).toBe(false);
        }
      }
    }

    // Flower-and-balloon bundles and toxic/unverified plants must be petSafe: false
    for (const unsafeId of ['D7-4903', 'D7-4904', 'F1-229', 'T104-3A', 'T106-2A', 'T100-3A']) {
      const item = byId.get(unsafeId);
      expect(item).toBeDefined();
      expect(item?.petSafe).toBe(false);
    }

    // Pure balloon bouquets must retain petSafe: true
    for (const balloonId of REQUIRED_BALLOON_IDS) {
      const item = byId.get(balloonId);
      expect(item).toBeDefined();
      expect(item?.petSafe).toBe(true);
    }
  });

  it('enforces tightened top-3 curation and relevance ranking across sympathy, get_well, birthday, hanukkah, and new_baby', () => {
    const fallHolidayRe =
      /\b(thanksgiving|halloween|harvest|cornucopia|autumn|pumpkin|gourd|fall)\b/i;
    const hanukkahExcludedRe =
      /\b(pink|fuchsia|orange|red|yellow|salmon|peach|coral|baby(?!['’]?s\s+breath)|new mom|mom-to-be|little boy|little girl|boys are best|girls are great|perfect princess|oh boy)\b/i;
    const genderSpecificBabyRe =
      /\b(baby\s+boys?|baby\s+girls?|boys?\s+are\s+best|girls?\s+are\s+great|oh\s+boy|little\s+boy|boy-oh-boy|girl\s+power|little\s+miss|perfect\s+princess|little\s+girls?|girly-girls?|it'?s\s+a\s+(?:boy|girl))\b/i;

    // 1. sympathy, get_well, and birthday exclude fall-holiday SKUs (including T167-1A, B2-4957, B2-5123)
    for (const key of ['sympathy', 'get_well', 'birthday'] as const) {
      const items = catalog[key];
      for (const excludedId of ['T167-1A', 'B2-4957', 'B2-5123']) {
        expect(items.some((item) => item.id === excludedId)).toBe(false);
      }
      for (const item of items) {
        expect(fallHolidayRe.test(`${item.name} ${item.description}`)).toBe(false);
      }
    }

    // 2. birthday caps plants to at most 1 in top 3 and excludes potted plants with sympathy copy (T106-1A)
    expect(catalog.birthday.some((item) => item.id === 'T106-1A')).toBe(false);
    for (const item of catalog.birthday) {
      if (item.category === 'Plants') {
        expect(/\bsympathy\b/i.test(`${item.name} ${item.description}`)).toBe(false);
      }
    }
    expect(
      catalog.birthday.slice(0, 3).filter((item) => item.category === 'Plants').length
    ).toBeLessThanOrEqual(1);

    // 3. hanukkah pins B19-5143 at slot 1 and excludes off-palette roses/lilies and baby themes across all 5 slots
    expect(catalog.hanukkah).toHaveLength(5);
    expect(catalog.hanukkah[0].id).toBe('B19-5143');
    for (const excludedId of ['E9-4817', 'C12-5160']) {
      expect(catalog.hanukkah.some((item) => item.id === excludedId)).toBe(false);
    }
    for (const item of catalog.hanukkah) {
      expect(hanukkahExcludedRe.test(`${item.name} ${item.description}`)).toBe(false);
    }

    // 4. new_baby ranks only gender-neutral bouquets in slots 1-3 ahead of gender-specific SKUs (D7-4903, D7-4904)
    const newBabyTop3 = catalog.new_baby.slice(0, 3);
    for (const item of newBabyTop3) {
      expect(genderSpecificBabyRe.test(`${item.name} ${item.description}`)).toBe(false);
    }
    const d74903Idx = catalog.new_baby.findIndex((item) => item.id === 'D7-4903');
    const d74904Idx = catalog.new_baby.findIndex((item) => item.id === 'D7-4904');
    expect(d74903Idx).toBeGreaterThanOrEqual(3);
    expect(d74904Idx).toBeGreaterThanOrEqual(3);

    // 5. CoreEngine embedded catalog matches shared/catalog.json ordering for all five occasions
    for (const key of ['sympathy', 'get_well', 'birthday', 'hanukkah', 'new_baby'] as const) {
      const engineTop3: CatalogItem[] = AutoGifterCore.getBestsellers(key, 3);
      expect(engineTop3.map((item) => item.id)).toEqual(
        catalog[key].slice(0, 3).map((item) => item.id)
      );
    }
  });
});
