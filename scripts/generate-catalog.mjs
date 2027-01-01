#!/usr/bin/env node
/**
 * Deterministic FloristOne CSV catalog curation script.
 *
 * Reads FloristOneCatalog.csv, curates balanced price-tiered SKUs across all
 * primary occasions (with zero cross-occasion duplicates), dedicated holidays,
 * and month-rotated seasonal collections, writes shared/catalog.json, embeds
 * CATALOG_BY_OCCASION into shared/CoreEngine.js, and syncs all CoreEngine
 * bundles via scripts/sync-core-engine.js.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const CSV_PATH = path.join(ROOT_DIR, 'FloristOneCatalog.csv');
const CATALOG_JSON_PATH = path.join(ROOT_DIR, 'shared', 'catalog.json');
const CORE_ENGINE_PATH = path.join(ROOT_DIR, 'shared', 'CoreEngine.js');
const SYNC_SCRIPT_PATH = path.join(ROOT_DIR, 'scripts', 'sync-core-engine.js');

const AFFILIATE_ID = '2026097209';
const MAX_CATALOG_BYTES = 150 * 1024;

const FUNERAL_TEXT_RE =
  /\b(casket|standing spray|funeral|urn|coffin|easel spray|cremation|bereavement|condolences?|memorial service|passing|wreath|home or service|comfort and compassion)\b/i;
const CHRISTMAS_RE =
  /\b(christmas|poinsettia|yuletide|holly|pinecone|santa|xmas|holiday centerpiece|holiday basket|winter wishes|season'?s greetings|evergreen|noel)\b/i;
const PURE_CHRISTMAS_RE =
  /\b(poinsettia|yuletide|holly|pinecone|santa|xmas|holiday centerpiece|holiday basket|season'?s greetings|noel)\b/i;
const EXPLICIT_NEW_YEAR_RE = /\bnew year'?s?\b/i;
const PATRIOTIC_RE =
  /\b(fourth of july|july 4|independence|american flag|patriotic|american glory|america the beautiful|unity bouquet|justice basket)\b/i;
const FALL_HOLIDAY_RE =
  /\b(thanksgiving|halloween|harvest|cornucopia|autumn|pumpkin|gourd|fall)\b/i;
const SPRING_RE =
  /\b(spring(?!\s+(?:glass|garden)\s+vase)|easter|tulip|pastel|daffodil|lilac|peaches and dreams|lavender|blush|blooming visions)\b/i;
const SPRING_TITLE_RE = /\b(spring|easter)\b/i;
const SUMMER_RE =
  /\b(summer|sunflower|sunny|tropical|sunshine|citrus|mango|bright|vibrant|dazzling)\b/i;
const MOTHERS_DAY_RE = /\b(mother'?s?\s*day|mom)\b/i;
const HANUKKAH_RE = /\b(hanukkah|chanukah|blue|white|sapphire|delphinium|silver|winter)\b/i;
const HANUKKAH_EXCLUDE_RE =
  /\b(pink|fuchsia|orange|red|yellow|salmon|peach|coral|baby(?!['’]?s\s+breath)|new mom|mom-to-be|little boy|little girl|boys are best|girls are great|perfect princess|oh boy)\b/i;
const GENDER_SPECIFIC_BABY_RE =
  /\b(baby\s+boys?|baby\s+girls?|boys?\s+are\s+best|girls?\s+are\s+great|oh\s+boy|little\s+boy|boy-oh-boy|girl\s+power|little\s+miss|perfect\s+princess|little\s+girls?|girly-girls?|it'?s\s+a\s+(?:boy|girl))\b/i;
const NEW_YEAR_RE =
  /\b(white|gold|champagne|sparkl|toast|celebrat|glamour|chic|radiant|elegant|classic|sophisticat)\b/i;
const ROMANTIC_ROSE_VALENTINE_RE =
  /\b(valentine'?s?|romance|romantic|be my love|my love|i love you|true love|sweetheart|passion|deep emotions|red roses?|dozen roses?|long[- ]stemmed roses?|rose bouquet)\b/i;

const REQUIRED_BALLOONS = ['F1-116', 'F1-117', 'F1-118', 'F1-119', 'F1-120', 'F1-121'];

const PRIMARY_OCCASION_KEYS = [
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

function parseCsvLine(line, expectedCols = 0) {
  const fields = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"' && (i + 1 === line.length || line[i + 1] === ',')) {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"' && current.length === 0) {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);

  // Recover rows with malformed inch-quote dimensions (e.g. `"w x 10" plant"h`)
  // where the trailing 14 columns (URLs, 8 binary flags, Category) never contain commas.
  if (expectedCols > 5 && fields.length < expectedCols && fields.length >= 5) {
    const tailStr = fields.slice(4).join(',');
    const tailParts = tailStr.split(',');
    const trailingCols = expectedCols - 5;
    if (tailParts.length > trailingCols) {
      const dimensions = tailParts
        .slice(0, tailParts.length - trailingCols)
        .join(',')
        .replace(/^"|"$/g, '');
      return [
        ...fields.slice(0, 4),
        dimensions,
        ...tailParts.slice(tailParts.length - trailingCols),
      ];
    }
  }

  return fields;
}

function normalizeHttps(url) {
  if (!url) return '';
  return String(url)
    .trim()
    .replace(/^http:\/\//i, 'https://');
}

function loadCsvRows(csvPath) {
  const raw = fs.readFileSync(csvPath, 'utf8');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error(`CSV file is empty or missing rows: ${csvPath}`);
  }
  const headers = parseCsvLine(lines[0]).map((h) => h.replace(/^\uFEFF/, '').trim());
  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const values = parseCsvLine(lines[i], headers.length);
    const row = {};
    headers.forEach((h, idx) => {
      row[h] = (values[idx] || '').trim();
    });
    if (!row.Code || !row.Name) continue;
    const price = Math.round(Number.parseFloat(row.Price) * 100) / 100;
    if (!Number.isFinite(price) || price <= 0) continue;
    rows.push({
      raw: row,
      id: row.Code,
      name: row.Name,
      price,
      description: row.Description || '',
      dimensions: row.Dimensions || '',
      thumbnailImage: normalizeHttps(row['Thumbnail Image']),
      detailImage: normalizeHttps(row['Detail Image']),
      extraLargeImage: normalizeHttps(row['Extra Large Image']),
      detailUrl: `https://www.floristone.com/detail.cfm?dcode=${encodeURIComponent(row.Code)}&source_id=aff&affiliateid=${AFFILIATE_ID}`,
      cartUrl: `https://www.floristone.com/cart.cfm?dcode=${encodeURIComponent(row.Code)}&source_id=aff&affiliateid=${AFFILIATE_ID}`,
      category: row.Category || 'Arrangements',
      flags: {
        everyday: row.Everyday === '1',
        birthday: row.Birthday === '1',
        anniversary: row.Anniversary === '1',
        love: row['Love and Romance'] === '1',
        get_well: row['Get Well'] === '1',
        new_baby: row['New Baby'] === '1',
        thank_you: row['Thank You'] === '1',
        sympathy: row.Sympathy === '1',
      },
    });
  }
  return rows;
}

function toCatalogItem(entry) {
  return {
    id: entry.id,
    name: entry.name,
    price: entry.price,
    description: entry.description,
    dimensions: entry.dimensions,
    thumbnailImage: entry.thumbnailImage,
    detailImage: entry.detailImage,
    extraLargeImage: entry.extraLargeImage,
    detailUrl: entry.detailUrl,
    cartUrl: entry.cartUrl,
    category: entry.category,
  };
}

function textOf(entry) {
  return `${entry.name} ${entry.description}`;
}

function isSympathyOnly(entry) {
  return (
    entry.flags.sympathy &&
    !entry.flags.everyday &&
    !entry.flags.birthday &&
    !entry.flags.anniversary &&
    !entry.flags.love &&
    !entry.flags.get_well &&
    !entry.flags.new_baby &&
    !entry.flags.thank_you
  );
}

function isFuneral(entry) {
  return (
    /^funeral/i.test(entry.category) ||
    /^S\d+s$/i.test(entry.id) ||
    isSympathyOnly(entry) ||
    FUNERAL_TEXT_RE.test(textOf(entry))
  );
}

function isChristmas(entry) {
  return CHRISTMAS_RE.test(textOf(entry));
}

function isPatriotic(entry) {
  return PATRIOTIC_RE.test(textOf(entry));
}

function isFallHoliday(entry) {
  return FALL_HOLIDAY_RE.test(textOf(entry));
}

function isPlant(entry) {
  return entry.category === 'Plants';
}

function isBalloon(entry) {
  return entry.category === 'Balloons';
}

function isRomanticRoseOrValentine(entry) {
  return entry.category === 'Roses' || ROMANTIC_ROSE_VALENTINE_RE.test(textOf(entry));
}

function getPriceTier(price) {
  if (price < 90) return 'entry';
  if (price < 110) return 'mid';
  return 'premium';
}

function deterministicSort(entries, scoreFn = () => 0) {
  return [...entries].sort((a, b) => {
    const scoreDiff = scoreFn(b) - scoreFn(a);
    if (scoreDiff !== 0) return scoreDiff;
    if (a.price !== b.price) return a.price - b.price;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Selects targetCount items balanced across entry (<$90), mid ($90-$109.95),
 * and premium ($110+) tiers, honoring pinned IDs and optional plant preference,
 * then interleaves tiers so the top 3-5 slots immediately showcase all tiers.
 */
function selectBalancedTiered(
  candidates,
  {
    targetCount = 9,
    pinIds = [],
    pinToFront = false,
    preferPlant = false,
    maxPlants = Infinity,
    usedIds = null,
    scoreFn = () => 0,
  } = {}
) {
  const available = candidates.filter((e) => !usedIds || !usedIds.has(e.id));
  const picked = [];
  const pickedSet = new Set();
  let pickedPlants = 0;

  const add = (entry) => {
    if (!entry || pickedSet.has(entry.id)) return false;
    if (isPlant(entry) && pickedPlants >= maxPlants) return false;
    picked.push(entry);
    pickedSet.add(entry.id);
    if (isPlant(entry)) pickedPlants += 1;
    if (usedIds) usedIds.add(entry.id);
    return true;
  };

  // 1. Add explicitly pinned SKUs first (e.g., $79.95 balloon bouquets)
  for (const pinId of pinIds) {
    const match = available.find((e) => e.id === pinId);
    if (match) add(match);
  }

  // 2. Optionally pin one Plants item if available
  if (preferPlant && !picked.some(isPlant)) {
    const plantCandidates = deterministicSort(
      available.filter((e) => isPlant(e) && !pickedSet.has(e.id)),
      scoreFn
    );
    if (plantCandidates.length > 0) {
      add(plantCandidates[0]);
    }
  }

  // 3. Bucket remaining candidates by tier
  const remaining = deterministicSort(
    available.filter((e) => !pickedSet.has(e.id)),
    scoreFn
  );
  const buckets = {
    entry: remaining.filter((e) => getPriceTier(e.price) === 'entry'),
    mid: remaining.filter((e) => getPriceTier(e.price) === 'mid'),
    premium: remaining.filter((e) => getPriceTier(e.price) === 'premium'),
  };

  const tierTargets = {
    entry: Math.ceil(targetCount / 3),
    mid: Math.ceil(targetCount / 3),
    premium: Math.max(1, targetCount - 2 * Math.ceil(targetCount / 3)),
  };

  const countTier = (tier) => picked.filter((e) => getPriceTier(e.price) === tier).length;

  for (const tier of ['entry', 'mid', 'premium']) {
    while (
      picked.length < targetCount &&
      countTier(tier) < tierTargets[tier] &&
      buckets[tier].length > 0
    ) {
      add(buckets[tier].shift());
    }
  }

  // 4. Backfill any shortfall deterministically from remaining buckets
  const fallbackPool = [...buckets.entry, ...buckets.mid, ...buckets.premium];
  while (picked.length < targetCount && fallbackPool.length > 0) {
    add(fallbackPool.shift());
  }

  // 5. Interleave tiers so top 3-5 items present entry ($79.95-$89.95), mid, and premium
  const leadPins = [];
  const leadPinSet = new Set();
  if (pinToFront && pinIds.length > 0) {
    for (const pinId of pinIds) {
      const match = picked.find((e) => e.id === pinId);
      if (match && !leadPinSet.has(match.id)) {
        leadPins.push(match);
        leadPinSet.add(match.id);
      }
    }
  }
  const toInterleave = pinToFront ? picked.filter((e) => !leadPinSet.has(e.id)) : picked;

  const byTier = {
    entry: toInterleave
      .filter((e) => getPriceTier(e.price) === 'entry')
      .sort(
        (a, b) =>
          Number(isBalloon(a)) - Number(isBalloon(b)) ||
          scoreFn(b) - scoreFn(a) ||
          a.price - b.price ||
          a.id.localeCompare(b.id)
      ),
    mid: toInterleave
      .filter((e) => getPriceTier(e.price) === 'mid')
      .sort((a, b) => scoreFn(b) - scoreFn(a) || a.price - b.price || a.id.localeCompare(b.id)),
    premium: toInterleave
      .filter((e) => getPriceTier(e.price) === 'premium')
      .sort((a, b) => scoreFn(b) - scoreFn(a) || a.price - b.price || a.id.localeCompare(b.id)),
  };

  const ordered = [...leadPins];
  const leadTierCounts = { entry: 0, mid: 0, premium: 0 };
  for (const pin of leadPins) {
    leadTierCounts[getPriceTier(pin.price)] += 1;
  }
  const pattern = ['entry', 'mid', 'premium', 'entry', 'mid', 'entry', 'premium', 'mid', 'premium'];
  for (const tier of pattern) {
    if (leadTierCounts[tier] > 0) {
      leadTierCounts[tier] -= 1;
      continue;
    }
    if (byTier[tier].length > 0) {
      ordered.push(byTier[tier].shift());
    }
  }
  for (const tier of ['entry', 'mid', 'premium']) {
    while (byTier[tier].length > 0) {
      ordered.push(byTier[tier].shift());
    }
  }

  return ordered.map(toCatalogItem);
}

function curateCatalog(rows) {
  const usedPrimaryIds = new Set();

  const nonFuneralCelebration = (e) => !isFuneral(e) && !isChristmas(e) && !isPatriotic(e);

  // Curate primary celebration keys from most constrained to least constrained
  // so every primary key receives 9 unique SKUs with zero cross-occasion duplicates.
  const newBaby = selectBalancedTiered(
    rows.filter(
      (e) => e.flags.new_baby && nonFuneralCelebration(e) && !isRomanticRoseOrValentine(e)
    ),
    {
      targetCount: 9,
      pinIds: ['F1-116', 'F1-117'],
      usedIds: usedPrimaryIds,
      scoreFn: (e) => {
        const text = textOf(e);
        const isGenderSpecific = GENDER_SPECIFIC_BABY_RE.test(text);
        const mentionsBabyOccasion = /\b(new baby|baby showers?)\b/i.test(text);
        const mentionsBaby = /\bbaby\b/i.test(text);
        if (mentionsBabyOccasion && !isGenderSpecific) return 5;
        if (mentionsBaby && !isGenderSpecific) return 3;
        if (mentionsBaby) return 1;
        return 0;
      },
    }
  );

  const sympathy = selectBalancedTiered(
    rows.filter(
      (e) =>
        e.flags.sympathy &&
        !isPatriotic(e) &&
        !isChristmas(e) &&
        !isFallHoliday(e) &&
        !/\bsunflower/i.test(textOf(e)) &&
        e.id !== 'C28-4890'
    ),
    {
      targetCount: 9,
      preferPlant: true,
      maxPlants: 3,
      usedIds: usedPrimaryIds,
      scoreFn: (e) => {
        let s = 0;
        if (isPlant(e)) s += 3;
        if (!isFuneral(e)) s += 2;
        return s;
      },
    }
  );

  const mothersDayCandidates = rows.filter(
    (e) => nonFuneralCelebration(e) && MOTHERS_DAY_RE.test(textOf(e))
  );
  const mothersDayFallback = rows.filter(
    (e) => nonFuneralCelebration(e) && (e.flags.everyday || e.flags.birthday)
  );
  const mothersDay = selectBalancedTiered([...mothersDayCandidates, ...mothersDayFallback], {
    targetCount: 9,
    usedIds: usedPrimaryIds,
    scoreFn: (e) => (MOTHERS_DAY_RE.test(textOf(e)) ? 5 : 0) + (SPRING_RE.test(textOf(e)) ? 1 : 0),
  });

  const getWell = selectBalancedTiered(
    rows.filter((e) => e.flags.get_well && nonFuneralCelebration(e) && !isFallHoliday(e)),
    {
      targetCount: 9,
      pinIds: ['F1-118'],
      preferPlant: true,
      usedIds: usedPrimaryIds,
      scoreFn: (e) => (/\b(get well|bright|cheer|sunflower|sunny)\b/i.test(textOf(e)) ? 2 : 0),
    }
  );

  const love = selectBalancedTiered(
    rows.filter((e) => e.flags.love && nonFuneralCelebration(e)),
    {
      targetCount: 9,
      pinIds: ['F1-121'],
      usedIds: usedPrimaryIds,
      scoreFn: (e) =>
        (e.category === 'Roses' ? 3 : 0) +
        (/\b(romance|romantic|love|passion)\b/i.test(textOf(e)) ? 2 : 0),
    }
  );

  const anniversary = selectBalancedTiered(
    rows.filter((e) => e.flags.anniversary && nonFuneralCelebration(e)),
    {
      targetCount: 9,
      pinIds: ['F1-119'],
      usedIds: usedPrimaryIds,
      scoreFn: (e) =>
        (e.category === 'Roses' ? 2 : 0) + (/\banniversary\b/i.test(textOf(e)) ? 2 : 0),
    }
  );

  const birthday = selectBalancedTiered(
    rows.filter(
      (e) =>
        e.flags.birthday &&
        nonFuneralCelebration(e) &&
        !isFallHoliday(e) &&
        !(isPlant(e) && /\bsympathy\b/i.test(textOf(e)))
    ),
    {
      targetCount: 9,
      pinIds: ['F1-120'],
      preferPlant: true,
      maxPlants: 1,
      usedIds: usedPrimaryIds,
      scoreFn: (e) => (/\bbirthday\b/i.test(textOf(e)) ? 2 : 0),
    }
  );

  const thankYou = selectBalancedTiered(
    rows.filter((e) => e.flags.thank_you && nonFuneralCelebration(e)),
    {
      targetCount: 9,
      preferPlant: true,
      usedIds: usedPrimaryIds,
      scoreFn: (e) => (/\b(thank you|gratitude|appreciation)\b/i.test(textOf(e)) ? 2 : 0),
    }
  );

  const everyday = selectBalancedTiered(
    rows.filter(
      (e) =>
        e.flags.everyday &&
        nonFuneralCelebration(e) &&
        !isFallHoliday(e) &&
        !isRomanticRoseOrValentine(e)
    ),
    {
      targetCount: 9,
      preferPlant: true,
      usedIds: usedPrimaryIds,
      scoreFn: (e) => (isPlant(e) ? 2 : 0),
    }
  );

  // Dedicated Holiday Keys (5 SKUs each; non-Christmas holidays strictly exclude Christmas/poinsettia)
  const christmas = selectBalancedTiered(
    rows.filter((e) => !isFuneral(e) && isChristmas(e)),
    {
      targetCount: 5,
      scoreFn: (e) => (/\b(christmas|poinsettia)\b/i.test(textOf(e)) ? 3 : 1),
    }
  );

  const patriotic = selectBalancedTiered(
    rows.filter(
      (e) =>
        !/^funeral/i.test(e.category) &&
        !/^S\d+s$/i.test(e.id) &&
        !FUNERAL_TEXT_RE.test(textOf(e)) &&
        !isChristmas(e) &&
        isPatriotic(e)
    ),
    {
      targetCount: 5,
      scoreFn: (e) => (/\b(independence|patriotic|american|america)\b/i.test(textOf(e)) ? 3 : 1),
    }
  );

  const thanksgiving = selectBalancedTiered(
    rows.filter(
      (e) =>
        !isFuneral(e) &&
        !isChristmas(e) &&
        !isPatriotic(e) &&
        /\b(thanksgiving|harvest|cornucopia|autumn)\b/i.test(textOf(e))
    ),
    {
      targetCount: 5,
      scoreFn: (e) =>
        (/\b(thanksgiving|cornucopia)\b/i.test(textOf(e)) ? 3 : 1) +
        (usedPrimaryIds.has(e.id) ? 0.5 : 0),
    }
  );

  const easter = selectBalancedTiered(
    rows.filter(
      (e) =>
        !isFuneral(e) &&
        !isChristmas(e) &&
        !isPatriotic(e) &&
        !isRomanticRoseOrValentine(e) &&
        !/\b(new mom|mom-to-be)\b/i.test(textOf(e)) &&
        SPRING_RE.test(textOf(e))
    ),
    {
      targetCount: 5,
      scoreFn: (e) =>
        /\b(easter|spring(?!\s+(?:glass|garden)\s+vase)|tulip)\b/i.test(textOf(e)) ? 3 : 1,
    }
  );

  const halloween = selectBalancedTiered(
    rows.filter(
      (e) =>
        !isFuneral(e) &&
        !isChristmas(e) &&
        !isPatriotic(e) &&
        /\b(halloween|pumpkin|gourd|autumn|fall|orange)\b/i.test(textOf(e))
    ),
    {
      targetCount: 5,
      scoreFn: (e) =>
        (/\b(halloween|pumpkin|gourd)\b/i.test(textOf(e))
          ? 4
          : /\b(autumn|fall)\b/i.test(textOf(e))
            ? 2
            : 1) + (usedPrimaryIds.has(e.id) ? 0.5 : 0),
    }
  );

  const hanukkah = selectBalancedTiered(
    rows.filter(
      (e) =>
        !e.flags.sympathy &&
        !isFuneral(e) &&
        !isChristmas(e) &&
        !isPatriotic(e) &&
        !isFallHoliday(e) &&
        !SPRING_RE.test(textOf(e)) &&
        !HANUKKAH_EXCLUDE_RE.test(textOf(e)) &&
        HANUKKAH_RE.test(textOf(e))
    ),
    {
      targetCount: 5,
      pinIds: ['B19-5143'],
      pinToFront: true,
      scoreFn: (e) =>
        /\bhanukkah\b/i.test(textOf(e))
          ? 10
          : /\b(blue|sapphire|delphinium)\b/i.test(textOf(e))
            ? 4
            : /\b(winter|silver)\b/i.test(textOf(e))
              ? 3
              : /\bwhite\b/i.test(textOf(e))
                ? 2
                : 1,
    }
  );

  const newYear = selectBalancedTiered(
    rows.filter(
      (e) =>
        !e.flags.sympathy &&
        !isFuneral(e) &&
        (!isChristmas(e) || EXPLICIT_NEW_YEAR_RE.test(textOf(e))) &&
        !PURE_CHRISTMAS_RE.test(textOf(e)) &&
        !isPatriotic(e) &&
        !isFallHoliday(e) &&
        !isRomanticRoseOrValentine(e) &&
        (EXPLICIT_NEW_YEAR_RE.test(textOf(e)) || NEW_YEAR_RE.test(textOf(e)))
    ),
    {
      targetCount: 5,
      scoreFn: (e) =>
        EXPLICIT_NEW_YEAR_RE.test(textOf(e))
          ? 10
          : /\b(white|gold|champagne|sparkl|toast|radiant)\b/i.test(textOf(e))
            ? 3
            : 1,
    }
  );

  // Seasonal Rotation Pools (partitioned by season for month-aware top_overall & holiday rotation)
  const seasonalSpring = selectBalancedTiered(
    rows.filter(
      (e) =>
        nonFuneralCelebration(e) &&
        !isRomanticRoseOrValentine(e) &&
        !/\b(new mom|mom-to-be)\b/i.test(textOf(e)) &&
        SPRING_RE.test(textOf(e))
    ),
    {
      targetCount: 6,
      scoreFn: (e) =>
        /\b(spring(?!\s+(?:glass|garden)\s+vase)|tulip|easter)\b/i.test(textOf(e)) ? 3 : 1,
    }
  );

  const seasonalSummer = selectBalancedTiered(
    rows.filter(
      (e) =>
        nonFuneralCelebration(e) &&
        !isFallHoliday(e) &&
        !SPRING_TITLE_RE.test(e.name) &&
        SUMMER_RE.test(textOf(e))
    ),
    {
      targetCount: 6,
      scoreFn: (e) => (/\b(summer|sunflower|sunshine|tropical)\b/i.test(textOf(e)) ? 3 : 1),
    }
  );

  const seasonalFall = selectBalancedTiered(
    rows.filter((e) => nonFuneralCelebration(e) && isFallHoliday(e)),
    {
      targetCount: 6,
      scoreFn: (e) =>
        (/\b(autumn|harvest|fall|thanksgiving)\b/i.test(textOf(e)) ? 3 : 1) +
        (usedPrimaryIds.has(e.id) ? 0.5 : 0),
    }
  );

  const seasonalWinter = selectBalancedTiered(
    rows.filter((e) => !isFuneral(e) && isChristmas(e)),
    {
      targetCount: 6,
      scoreFn: (e) => (/\b(christmas|poinsettia|winter|holiday)\b/i.test(textOf(e)) ? 3 : 1),
    }
  );

  // Year-round non-Christmas top_overall fallback (also used for Jan-Feb)
  const topOverall = selectBalancedTiered(
    rows.filter(
      (e) =>
        nonFuneralCelebration(e) &&
        !isFallHoliday(e) &&
        !isRomanticRoseOrValentine(e) &&
        (e.flags.everyday || e.flags.birthday || e.flags.anniversary)
    ),
    {
      targetCount: 8,
      preferPlant: true,
      scoreFn: (e) => {
        let s = 0;
        if (e.flags.birthday && e.flags.anniversary) s += 2;
        if (isBalloon(e)) s += 1;
        if (isPlant(e)) s += 2;
        return s;
      },
    }
  );

  return {
    birthday,
    anniversary,
    love,
    christmas,
    patriotic,
    thanksgiving,
    easter,
    halloween,
    hanukkah,
    new_year: newYear,
    everyday,
    mothers_day: mothersDay,
    get_well: getWell,
    thank_you: thankYou,
    new_baby: newBaby,
    sympathy,
    seasonal_spring: seasonalSpring,
    seasonal_summer: seasonalSummer,
    seasonal_fall: seasonalFall,
    seasonal_winter: seasonalWinter,
    top_overall: topOverall,
  };
}

function validateCatalog(catalog, jsonText) {
  const byteSize = Buffer.byteLength(jsonText, 'utf8');
  if (byteSize > MAX_CATALOG_BYTES) {
    throw new Error(`shared/catalog.json exceeds 150 KB limit (${byteSize} bytes)`);
  }
  if (/http:\/\//i.test(jsonText)) {
    throw new Error('shared/catalog.json must not contain cleartext http:// URLs');
  }

  const allUniqueIds = new Set();
  let plantCount = 0;
  for (const [key, items] of Object.entries(catalog)) {
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error(`Catalog key "${key}" must be a non-empty array`);
    }
    if (key === 'holiday') {
      throw new Error('Static "holiday" key must not exist in shared/catalog.json');
    }
    for (const item of items) {
      allUniqueIds.add(item.id);
      if (item.category === 'Plants') plantCount += 1;
      if (!item.cartUrl.startsWith('https://www.floristone.com/cart.cfm?')) {
        throw new Error(`Invalid cartUrl for ${item.id}: ${item.cartUrl}`);
      }
      if (!item.detailUrl.startsWith('https://www.floristone.com/detail.cfm?')) {
        throw new Error(`Invalid detailUrl for ${item.id}: ${item.detailUrl}`);
      }
      if (!item.cartUrl.includes(`affiliateid=${AFFILIATE_ID}`)) {
        throw new Error(`Missing affiliateid for ${item.id}`);
      }
    }
  }

  if (allUniqueIds.size < 75) {
    throw new Error(`Expected >= 75 unique SKUs, got ${allUniqueIds.size}`);
  }
  if (plantCount < 1) {
    throw new Error('Expected at least 1 Plants SKU in catalog');
  }

  for (const balloonId of REQUIRED_BALLOONS) {
    if (!allUniqueIds.has(balloonId)) {
      throw new Error(`Missing required $79.95 balloon SKU: ${balloonId}`);
    }
  }

  // Enforce zero cross-occasion duplicates across all primary celebration keys
  const seenPrimary = new Map();
  for (const key of PRIMARY_OCCASION_KEYS) {
    const items = catalog[key];
    if (items.length < 8 || items.length > 12) {
      throw new Error(`Primary key "${key}" must have 8-12 SKUs, got ${items.length}`);
    }
    if (!items.some((item) => item.price < 90)) {
      throw new Error(`Primary key "${key}" must include at least one entry-tier SKU under $90`);
    }
    for (const item of items) {
      if (seenPrimary.has(item.id)) {
        throw new Error(
          `Duplicate SKU "${item.id}" across primary keys "${seenPrimary.get(item.id)}" and "${key}"`
        );
      }
      seenPrimary.set(item.id, key);
    }
  }

  // Verify non-winter seasonal pools and top_overall contain zero Christmas/poinsettia items
  for (const key of ['seasonal_spring', 'seasonal_summer', 'seasonal_fall', 'top_overall']) {
    for (const item of catalog[key]) {
      if (CHRISTMAS_RE.test(`${item.name} ${item.description}`)) {
        throw new Error(`Christmas/poinsettia SKU "${item.id}" leaked into "${key}"`);
      }
    }
  }

  return {
    uniqueSkuCount: allUniqueIds.size,
    primarySkuCount: seenPrimary.size,
    byteSize,
    plantCount,
  };
}

const FLORAL_COLOR_RULES = [
  { key: 'pink', re: /\b(pink|blush|fuchsia|magenta|coral|rose[- ]pink|salmon)\b/i },
  { key: 'red', re: /\b(red|crimson|ruby|scarlet|burgundy|cabernet|wine)\b/i },
  { key: 'white', re: /\b(white|cream|ivory|snow|pearl|winter white)\b/i },
  { key: 'yellow', re: /\b(yellow|gold|golden|lemon|sunny|sunlit|butterscotch|butter)\b/i },
  { key: 'orange', re: /\b(orange|peach|tangerine|rust|autumn|copper|bronze|apricot)\b/i },
  { key: 'purple', re: /\b(purple|lavender|violet|lilac|plum)\b/i },
  { key: 'blue', re: /\b(blue|sapphire|cobalt|delphinium)\b/i },
  { key: 'green', re: /\b(green|emerald|foliage|fern|palm|plant|leafy)\b/i },
];

const FLORAL_STEM_RULES = [
  { key: 'roses', re: /\b(roses?|spray roses?)\b/i },
  { key: 'lilies', re: /\b(lilies|lily|stargazer|alstroemeria|peruvian lil)/i },
  { key: 'daisies', re: /\b(daisies|daisy|gerbera)\b/i },
  { key: 'carnations', re: /\b(carnations?|mini carnations?|dianthus)\b/i },
  { key: 'hydrangea', re: /\b(hydrangeas?)\b/i },
  { key: 'tulips', re: /\b(tulips?)\b/i },
  { key: 'sunflowers', re: /\b(sunflowers?)\b/i },
  { key: 'orchids', re: /\b(orchids?)\b/i },
  { key: 'iris', re: /\b(iris(?:es)?)\b/i },
  { key: 'chrysanthemums', re: /\b(chrysanthemums?|mums?|poms?|pompons?)\b/i },
  { key: 'snapdragons', re: /\b(snapdragons?)\b/i },
];

const PET_TOXIC_RE =
  /\b(lilies|lily|stargazer|asiatic|oriental|tulips?|hydrangeas?|carnations?|dianthus|iris(?:es)?|chrysanthemums?|mums?|poms?|pompons?|poinsettias?|eucalyptus|holly|ivy|schefflera|arboricola|umbrella (?:tree|plant)|crotons?|codiaeum|larkspur|delphinium|baby['\u2019]?s breath|hypericum|gladiolus|freesia|alstroemeria|peruvian lil|daffodil|azalea|peace lily|dieffenbachia|philodendron)\b/i;

const UNVERIFIED_PLANT_ASSORTMENT_RE =
  /\b(variety of plants|dish garden|assorted(?:\s+[a-z-]+){0,3}\s+plants?|plants?\s+will\s+vary)\b/i;

const VASE_INCLUDED_RE =
  /\b(vase|bubble bowl|glass cube|cube vase|cylinder|glass jar|pitcher|hurricane)\b/i;

const BASKET_CATEGORY_RE = /\b(basket|cornucopia|hamper|fruit basket)\b/i;

function deriveFloralFacets(item) {
  const category = String(item.category || '').trim();
  const text = `${item.name || ''} ${item.description || ''}`;
  const lowerCategory = category.toLowerCase();

  let floralCategory = 'bouquet';
  if (
    lowerCategory === 'plants' ||
    /\b(dish garden|potted plant|poinsettia|schefflera|orchid plant)\b/i.test(text)
  ) {
    floralCategory = 'plant';
  } else if (lowerCategory === 'balloons' || /\bballoon bouquet\b/i.test(text)) {
    floralCategory = 'balloon';
  } else if (
    lowerCategory === 'fruit baskets' ||
    BASKET_CATEGORY_RE.test(item.name || '') ||
    (/\bbasket\b/i.test(text) && !VASE_INCLUDED_RE.test(text))
  ) {
    floralCategory = 'basket';
  }

  const colors = [];
  for (const rule of FLORAL_COLOR_RULES) {
    if (rule.re.test(text)) {
      colors.push(rule.key);
    }
  }
  if (colors.length === 0) {
    colors.push(floralCategory === 'plant' ? 'green' : 'mixed');
  }

  const stemTypes = [];
  if (floralCategory === 'plant') {
    stemTypes.push('plants');
  } else if (floralCategory === 'balloon') {
    stemTypes.push('balloons');
  }
  for (const rule of FLORAL_STEM_RULES) {
    if (rule.re.test(text) && !stemTypes.includes(rule.key)) {
      stemTypes.push(rule.key);
    }
  }
  if (stemTypes.length === 0) {
    stemTypes.push('mixed');
  }

  const vaseIncluded =
    floralCategory !== 'balloon' &&
    floralCategory !== 'basket' &&
    (lowerCategory === 'vase arrangements' || VASE_INCLUDED_RE.test(text));

  const hasToxicFlora = PET_TOXIC_RE.test(text);
  const hasUnverifiedPlantAssortment =
    UNVERIFIED_PLANT_ASSORTMENT_RE.test(text) ||
    (floralCategory === 'plant' && /\bassorted\b/i.test(text));
  const petSafe = !hasToxicFlora && !hasUnverifiedPlantAssortment;

  return {
    floralCategory,
    colors,
    stemTypes,
    vaseIncluded,
    petSafe,
  };
}

function normalizeCatalogForCoreEngine(catalog) {
  const products = {};
  const occasions = {};

  for (const [occasion, items] of Object.entries(catalog)) {
    occasions[occasion] = items.map((item) => item.id);
    for (const item of items) {
      if (!Object.prototype.hasOwnProperty.call(products, item.id)) {
        const facets = deriveFloralFacets(item);
        products[item.id] = {
          id: item.id,
          name: item.name,
          price: item.price,
          description: item.description,
          thumbnailImage: item.thumbnailImage,
          detailImage: item.detailImage,
          category: item.category,
          floralCategory: facets.floralCategory,
          colors: facets.colors,
          stemTypes: facets.stemTypes,
          vaseIncluded: facets.vaseIncluded,
          petSafe: facets.petSafe,
        };
      }
    }
  }

  return { products, occasions };
}

function updateCoreEngineCatalog(catalog) {
  const src = fs.readFileSync(CORE_ENGINE_PATH, 'utf8');
  const startMatch = src.match(
    /^[ \t]*(?:\/\/ prettier-ignore\n[ \t]*)?var (?:CATALOG_PRODUCTS|CATALOG_BY_OCCASION) = /m
  );
  if (!startMatch || startMatch.index === undefined) {
    throw new Error(
      'Could not locate "var CATALOG_PRODUCTS = " or "var CATALOG_BY_OCCASION = " in shared/CoreEngine.js'
    );
  }
  const startIdx = startMatch.index;
  const nextSectionMatch = src
    .slice(startIdx)
    .match(/\n([ \t]*(?:\/\/ prettier-ignore\n[ \t]*)?var (?:RAW_LOCALE_RULES|STOP_WORDS) = \{)/);
  if (!nextSectionMatch || nextSectionMatch.index === undefined) {
    throw new Error(
      'Could not locate "var RAW_LOCALE_RULES = {" or "var STOP_WORDS = {" after embedded catalog in shared/CoreEngine.js'
    );
  }
  const endIdx = startIdx + nextSectionMatch.index;

  const { products, occasions } = normalizeCatalogForCoreEngine(catalog);
  const replacement = [
    '    // prettier-ignore',
    `    var CATALOG_PRODUCTS = ${JSON.stringify(products)};`,
    '    // prettier-ignore',
    `    var CATALOG_OCCASIONS = ${JSON.stringify(occasions)};`,
    '',
  ].join('\n');
  const updated = src.slice(0, startIdx) + replacement + src.slice(endIdx);
  fs.writeFileSync(CORE_ENGINE_PATH, updated, 'utf8');
}

function main() {
  const rows = loadCsvRows(CSV_PATH);
  const catalog = curateCatalog(rows);
  const jsonText = `${JSON.stringify(catalog, null, 2)}\n`;
  const stats = validateCatalog(catalog, jsonText);

  fs.writeFileSync(CATALOG_JSON_PATH, jsonText, 'utf8');
  updateCoreEngineCatalog(catalog);

  execFileSync(process.execPath, [SYNC_SCRIPT_PATH], { stdio: 'inherit' });

  console.log(
    `Generated shared/catalog.json (${stats.uniqueSkuCount} unique SKUs, ${stats.primarySkuCount} primary slots with 0 duplicates, ${(stats.byteSize / 1024).toFixed(1)} KB)`
  );
}

main();
