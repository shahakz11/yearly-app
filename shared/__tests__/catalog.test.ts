import fs from 'node:fs';
import path from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const AutoGifterCore = require('../CoreEngine.js');

const CATALOG_JSON_PATH = path.resolve(__dirname, '../catalog.json');
const CHRISTMAS_POINSETTIA_RE = /\b(christmas|poinsettia|yuletide|holly|pinecone|santa|xmas)\b/i;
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
    const mayTopOverall: CatalogItem[] = AutoGifterCore.getBestsellers('top_overall', 10, new Date('2026-05-15'));
    expect(mayTopOverall.length).toBeGreaterThan(0);
    mayTopOverall.forEach((item) => {
      expect(CHRISTMAS_POINSETTIA_RE.test(`${item.name} ${item.description}`)).toBe(false);
    });

    const decTopOverall: CatalogItem[] = AutoGifterCore.getBestsellers('top_overall', 10, new Date('2026-12-10'));
    expect(decTopOverall.length).toBeGreaterThan(0);
    expect(decTopOverall.some((item) => CHRISTMAS_POINSETTIA_RE.test(`${item.name} ${item.description}`))).toBe(true);
  });

  it('builds valid HTTPS FloristOne cart URLs with affiliate ID for F1- balloon SKU codes', () => {
    for (const balloonId of REQUIRED_BALLOON_IDS) {
      const url = AutoGifterCore.buildGiftUrl(balloonId);
      expect(url).toBe(
        `https://www.floristone.com/cart.cfm?dcode=${balloonId}&source_id=aff&affiliateid=${AutoGifterCore.FLORIST_ONE_AFFILIATE_ID}`,
      );
    }

    // Also works for an F1- SKU code not directly in catalog.json
    const uncatalogedF1 = AutoGifterCore.buildGiftUrl('F1-999');
    expect(uncatalogedF1).toBe(
      `https://www.floristone.com/cart.cfm?dcode=F1-999&source_id=aff&affiliateid=${AutoGifterCore.FLORIST_ONE_AFFILIATE_ID}`,
    );
  });
});
