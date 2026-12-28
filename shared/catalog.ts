import catalogData from './catalog.json';

export interface FloristItem {
  id: string;
  name: string;
  price: number;
  description: string;
  dimensions?: string;
  thumbnailImage: string;
  detailImage: string;
  extraLargeImage?: string;
  detailUrl: string;
  cartUrl: string;
  category: string;
}

export type GiftCategory = 'digital_gift_card' | 'flowers';
export type AffiliateNetwork =
  | 'floristone'
  | 'giftcards_com'
  | 'impact'
  | 'rakuten'
  | 'cj_affiliate'
  | 'amazon_associates';

export interface GiftPartner {
  id: string;
  aliases?: string[];
  name: string;
  category: GiftCategory;
  subcategory: string;
  tagline: string;
  logoEmoji: string;
  primaryColor: string;
  network: AffiliateNetwork;
  affiliateIdEnvKey: string;
  defaultAffiliateId: string;
  verified: boolean;
  active: boolean;
  supportedAmounts: number[];
  defaultAmount: number;
  minPrice: number;
  supportedRegions: string[];
  isGlobal: boolean;
  regionLabel: string;
  affiliateUrlTemplate: string;
  browseUrlTemplate?: string;
}

export interface GiftBrand {
  id: string;
  name: string;
  category: string;
  tagline: string;
  logoEmoji: string;
  primaryColor: string;
  supportedAmounts: number[];
  defaultAmount: number;
  affiliateUrlTemplate: string;
  network?: AffiliateNetwork;
  supportedRegions?: string[];
  isGlobal?: boolean;
  regionLabel?: string;
  minPrice?: number;
  verified?: boolean;
  active?: boolean;
  cartUrl?: string;
  thumbnailImage?: string;
  detailImage?: string;
  description?: string;
  price?: number;
}

export interface PartnerQueryOptions {
  category?: GiftCategory;
  region?: string;
  locale?: string;
  maxPrice?: number;
  includeInactive?: boolean;
  credentials?: Record<string, string>;
}

export const MAX_SUB_ID_LENGTH = 64;

/**
 * Upgrades cleartext http:// URLs to https:// (case-insensitive) and returns an empty string for missing values.
 */
export function normalizeHttpsUrl(url?: string): string {
  if (!url) return '';
  return String(url).trim().replace(/^http:\/\//i, 'https://');
}

function normalizeFloristItem(item: FloristItem): FloristItem {
  return {
    ...item,
    detailUrl: normalizeHttpsUrl(item.detailUrl),
    cartUrl: normalizeHttpsUrl(item.cartUrl)
  };
}

export interface FloristOneUrlOptions {
  affiliateId?: string;
  subId?: string;
  surface?: string;
  occasion?: string;
  slot?: string | number;
}

/**
 * Sanitizes a sub-tracking token or segment to URL-safe ASCII characters within FloristOne query limits.
 */
export function sanitizeSubId(value?: string): string {
  if (!value) return '';
  return String(value)
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, MAX_SUB_ID_LENGTH);
}

/**
 * Builds a deterministic, URL-safe ASCII sub-tracking token encoding surface, occasion, and slot.
 * Examples:
 * - buildAffiliateSubId('ext_modal', 'birthday', 1) -> 'ext_modal__birthday__slot1'
 * - buildAffiliateSubId('gas_addon', 'anniversary', 'browse') -> 'gas_addon__anniversary__browse'
 */
export function buildAffiliateSubId(
  surface?: string,
  occasion?: string,
  slot?: string | number
): string {
  const cleanSurface = sanitizeSubId((surface || 'direct').toLowerCase()) || 'direct';
  const cleanOccasion = sanitizeSubId((occasion || 'general').toLowerCase()) || 'general';
  let rawSlot = '';
  if (typeof slot === 'number' && isFinite(slot)) {
    rawSlot = `slot${Math.max(1, Math.floor(slot))}`;
  } else if (slot !== undefined && slot !== null && String(slot).trim() !== '') {
    rawSlot = String(slot).toLowerCase();
  }
  const cleanSlot = rawSlot ? sanitizeSubId(rawSlot) : '';
  const parts = cleanSlot ? [cleanSurface, cleanOccasion, cleanSlot] : [cleanSurface, cleanOccasion];
  return parts.join('__').slice(0, MAX_SUB_ID_LENGTH);
}

export interface PartnerUrlOptions {
  amount?: number;
  surface?: string;
  subId?: string;
  occasion?: string;
  recipientName?: string;
  affiliateId?: string;
  credentials?: Record<string, string>;
}

export const FLORIST_ONE_AFFILIATE_ID = '2026097209';
export const STANDARD_AMOUNTS = [15, 25, 50, 100];
export const DEFAULT_GIFT_CARD_AMOUNT = 25;
export const NORTH_AMERICA_REGIONS = ['US', 'CA'];

let runtimePartnerCredentials: Record<string, string> = {};

/**
 * Configure or override partner affiliate IDs at runtime (e.g., from build/env config).
 */
export function configurePartnerCredentials(credentials: Record<string, string>): void {
  runtimePartnerCredentials = { ...runtimePartnerCredentials, ...(credentials || {}) };
}

/**
 * Reset runtime partner credential overrides (primarily for testing).
 */
export function resetPartnerCredentials(): void {
  runtimePartnerCredentials = {};
}

export const PARTNER_REGISTRY: GiftPartner[] = [
  {
    id: 'giftcards_com',
    aliases: ['giftcards', 'universal_egift'],
    name: 'Giftcards.com eGift',
    category: 'digital_gift_card',
    subcategory: 'Multi-Brand eGift',
    tagline: 'Instant digital gift cards for 200+ top brands worldwide',
    logoEmoji: '🎁',
    primaryColor: '#0F766E',
    network: 'giftcards_com',
    affiliateIdEnvKey: 'GIFTCARDS_COM_AFFILIATE_ID',
    defaultAffiliateId: 'yearly_gc_partner',
    verified: true,
    active: true,
    supportedAmounts: [15, 25, 50, 100],
    defaultAmount: 25,
    minPrice: 15,
    supportedRegions: ['GLOBAL', 'US', 'CA', 'GB', 'EU', 'AU'],
    isGlobal: true,
    regionLabel: 'Global Digital Delivery',
    affiliateUrlTemplate:
      'https://www.giftcards.com/us/en/catalog/product-listing/digital-gift-cards?amount={amount}&partnerId={affiliateId}&subId={subId}&utm_source=yearly&utm_medium=affiliate&utm_campaign={surface}'
  },
  {
    id: 'amazon_egift',
    aliases: ['amazon'],
    name: 'Amazon eGift Card',
    category: 'digital_gift_card',
    subcategory: 'Everything & Global',
    tagline: 'Instant email delivery for millions of items',
    logoEmoji: '📦',
    primaryColor: '#FF9900',
    network: 'amazon_associates',
    affiliateIdEnvKey: 'AMAZON_ASSOCIATES_TAG',
    defaultAffiliateId: 'yearlygifts-20',
    verified: true,
    active: true,
    supportedAmounts: [15, 25, 50, 100],
    defaultAmount: 25,
    minPrice: 15,
    supportedRegions: ['GLOBAL', 'US', 'CA', 'GB', 'DE', 'FR', 'JP', 'AU'],
    isGlobal: true,
    regionLabel: 'Global Digital Delivery',
    affiliateUrlTemplate:
      'https://www.amazon.com/dp/B07PCMWTSG?amount={amount}&tag={affiliateId}&ascsubtag={subId}&utm_source=yearly&utm_medium=affiliate&utm_campaign={surface}'
  },
  {
    id: 'starbucks_egift',
    aliases: ['starbucks'],
    name: 'Starbucks eGift',
    category: 'digital_gift_card',
    subcategory: 'Coffee & Treats',
    tagline: 'Treat them to their favorite coffee or pastry instantly',
    logoEmoji: '☕',
    primaryColor: '#006241',
    network: 'impact',
    affiliateIdEnvKey: 'IMPACT_PARTNER_ID',
    defaultAffiliateId: 'yearly_impact_sbux',
    verified: true,
    active: true,
    supportedAmounts: [15, 25, 50, 100],
    defaultAmount: 15,
    minPrice: 15,
    supportedRegions: ['GLOBAL', 'US', 'CA', 'GB', 'EU'],
    isGlobal: true,
    regionLabel: 'Global Digital Delivery',
    affiliateUrlTemplate:
      'https://www.giftcards.com/starbucks-gift-card?amount={amount}&partnerId={affiliateId}&subId={subId}&utm_source=yearly&utm_medium=affiliate&utm_campaign={surface}'
  },
  {
    id: 'doordash_egift',
    aliases: ['doordash'],
    name: 'DoorDash eGift',
    category: 'digital_gift_card',
    subcategory: 'Food Delivery',
    tagline: 'Dinner on you from thousands of local restaurants',
    logoEmoji: '🍔',
    primaryColor: '#FF3008',
    network: 'cj_affiliate',
    affiliateIdEnvKey: 'CJ_PUBLISHER_ID',
    defaultAffiliateId: 'yearly_cj_dd',
    verified: true,
    active: true,
    supportedAmounts: [15, 25, 50, 100],
    defaultAmount: 25,
    minPrice: 15,
    supportedRegions: ['US', 'CA', 'AU'],
    isGlobal: false,
    regionLabel: 'US, CA & AU Digital',
    affiliateUrlTemplate:
      'https://www.giftcards.com/doordash-gift-card?amount={amount}&partnerId={affiliateId}&subId={subId}&utm_source=yearly&utm_medium=affiliate&utm_campaign={surface}'
  },
  {
    id: 'target_egift',
    aliases: ['target'],
    name: 'Target eGift',
    category: 'digital_gift_card',
    subcategory: 'Retail & Home',
    tagline: 'Pending verified affiliate network onboarding',
    logoEmoji: '🎯',
    primaryColor: '#CC0000',
    network: 'impact',
    affiliateIdEnvKey: 'TARGET_IMPACT_PARTNER_ID',
    defaultAffiliateId: '',
    verified: false,
    active: false,
    supportedAmounts: [15, 25, 50, 100],
    defaultAmount: 25,
    minPrice: 15,
    supportedRegions: ['US'],
    isGlobal: false,
    regionLabel: 'US Only',
    affiliateUrlTemplate: ''
  },
  {
    id: 'floristone',
    aliases: ['flowers', 'florist'],
    name: 'FloristOne Flowers',
    category: 'flowers',
    subcategory: 'Hand-Delivered Bouquets',
    tagline: 'Same-day local florist delivery across the US & Canada',
    logoEmoji: '💐',
    primaryColor: '#E11D48',
    network: 'floristone',
    affiliateIdEnvKey: 'FLORISTONE_AFFILIATE_ID',
    defaultAffiliateId: FLORIST_ONE_AFFILIATE_ID,
    verified: true,
    active: true,
    supportedAmounts: [89.95, 94.95, 99.95, 109.95],
    defaultAmount: 89.95,
    minPrice: 89.95,
    supportedRegions: ['US', 'CA'],
    isGlobal: false,
    regionLabel: 'US & Canada Delivery',
    affiliateUrlTemplate:
      'https://www.floristone.com/cart.cfm?dcode={code}&source_id=aff&affiliateid={affiliateId}&subid={subId}',
    browseUrlTemplate:
      'https://www.floristone.com/index.cfm?source_id=aff&affiliateid={affiliateId}&subid={subId}'
  }
];

function enforceHttps(url: string): string {
  if (!url) return '';
  const trimmed = url.trim();
  const normalized = trimmed.replace(/^http:\/\//i, 'https://');
  return /^https:\/\//i.test(normalized) ? normalized : '';
}

function sanitizeTrackingToken(value?: string, fallback: string = 'direct'): string {
  const raw = (value || fallback).trim().toLowerCase();
  const clean = raw.replace(/[^a-z0-9_-]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
  return clean || fallback;
}

/**
 * Resolves the affiliate/partner ID for a partner from overrides, runtime config, env, or verified default.
 * Rejects unapproved placeholder IDs such as 'autogifter-20'.
 */
export function resolvePartnerAffiliateId(
  partner: GiftPartner,
  overrides?: Record<string, string>,
  explicitAffiliateId?: string
): string {
  const candidates: (string | undefined)[] = [
    explicitAffiliateId,
    overrides?.[partner.affiliateIdEnvKey],
    overrides?.[partner.id],
    runtimePartnerCredentials[partner.affiliateIdEnvKey],
    runtimePartnerCredentials[partner.id],
    typeof process !== 'undefined' && process.env ? process.env[partner.affiliateIdEnvKey] : undefined,
    partner.defaultAffiliateId
  ];

  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const trimmed = candidate.trim();
      if (trimmed && trimmed.toLowerCase() !== 'autogifter-20') {
        return trimmed;
      }
    }
  }
  return '';
}

/**
 * Returns true only when a partner is active, verified, uses an HTTPS URL template,
 * and has an approved non-placeholder partner ID.
 */
export function isPartnerEnabled(
  partner?: GiftPartner,
  overrides?: Record<string, string>,
  explicitAffiliateId?: string
): boolean {
  if (!partner || !partner.active || !partner.verified) return false;
  if (!partner.affiliateUrlTemplate || !/^https:\/\//i.test(partner.affiliateUrlTemplate.trim())) {
    return false;
  }
  const affId = resolvePartnerAffiliateId(partner, overrides, explicitAffiliateId);
  return Boolean(affId);
}

/**
 * Detects a 2-letter uppercase region code (e.g., 'US', 'CA', 'GB', 'IL', 'DE') from a locale string or environment.
 */
export function detectUserRegion(localeOrRegion?: string): string {
  let raw = (localeOrRegion || '').trim();
  if (!raw) {
    if (typeof navigator !== 'undefined' && navigator.language) {
      raw = navigator.language;
    } else {
      try {
        raw = Intl.DateTimeFormat().resolvedOptions().locale || 'en-US';
      } catch {
        raw = 'en-US';
      }
    }
  }

  const upper = raw.toUpperCase().replace(/_/g, '-');
  if (upper === 'GLOBAL' || upper === 'INTL' || upper === 'INTERNATIONAL') {
    return 'GLOBAL';
  }
  if (/^[A-Z]{2}$/.test(upper)) {
    return upper;
  }
  const parts = upper.split('-');
  for (let i = parts.length - 1; i >= 1; i--) {
    if (/^[A-Z]{2}$/.test(parts[i])) {
      return parts[i];
    }
  }
  // Language-only fallback heuristics for non-US locales
  const lang = parts[0];
  if (lang === 'HE' || lang === 'IW') return 'IL';
  if (lang === 'FR') return 'FR';
  if (lang === 'DE') return 'DE';
  if (lang === 'JA') return 'JP';
  if (lang === 'ES') return 'ES';
  return 'US';
}

/**
 * Returns true if the region or locale is within the US or Canada (FloristOne delivery zone).
 */
export function isNorthAmericaRegion(regionOrLocale?: string): boolean {
  const region = detectUserRegion(regionOrLocale);
  return NORTH_AMERICA_REGIONS.includes(region);
}

/**
 * Lookup a partner entry by canonical ID or alias.
 */
export function getPartnerById(idOrAlias: string): GiftPartner | undefined {
  if (!idOrAlias) return undefined;
  const lower = idOrAlias.toLowerCase().trim();
  return PARTNER_REGISTRY.find(
    (p) =>
      p.id.toLowerCase() === lower ||
      p.name.toLowerCase() === lower ||
      (Array.isArray(p.aliases) && p.aliases.some((a) => a.toLowerCase() === lower))
  );
}

/**
 * Returns active, verified partners filtered and prioritized by category, region, and price ceiling.
 */
export function getActivePartners(options: PartnerQueryOptions = {}): GiftPartner[] {
  const region = options.region || options.locale ? detectUserRegion(options.region || options.locale) : undefined;
  const isNA = region ? isNorthAmericaRegion(region) : true;

  const filtered = PARTNER_REGISTRY.filter((partner) => {
    if (!options.includeInactive && !isPartnerEnabled(partner, options.credentials)) {
      return false;
    }
    if (options.category && partner.category !== options.category) {
      return false;
    }
    if (typeof options.maxPrice === 'number' && options.maxPrice > 0) {
      const hasWithinBudget =
        partner.minPrice <= options.maxPrice ||
        partner.supportedAmounts.some((amt) => amt <= options.maxPrice!);
      if (!hasWithinBudget) return false;
    }
    if (region) {
      if (partner.category === 'digital_gift_card') {
        const supportsRegion =
          partner.isGlobal ||
          partner.supportedRegions.includes('GLOBAL') ||
          partner.supportedRegions.includes(region);
        if (!supportsRegion) return false;
      }
    }
    return true;
  });

  // Sort: when outside North America, global digital gift cards come first
  return filtered.sort((a, b) => {
    if (!isNA) {
      const aGlobalCard = a.category === 'digital_gift_card' && a.isGlobal ? 0 : 1;
      const bGlobalCard = b.category === 'digital_gift_card' && b.isGlobal ? 0 : 1;
      if (aGlobalCard !== bGlobalCard) return aGlobalCard - bGlobalCard;
    }
    if (a.category !== b.category) {
      return a.category === 'digital_gift_card' ? -1 : 1;
    }
    return 0;
  });
}

/**
 * Returns region-aware partner groupings and availability labels for UI surfaces.
 */
export function getPartnersForSurface(options: {
  region?: string;
  locale?: string;
  maxPrice?: number;
  credentials?: Record<string, string>;
} = {}) {
  const region = detectUserRegion(options.region || options.locale);
  const isNA = isNorthAmericaRegion(region);
  const digitalGiftCards = getActivePartners({
    category: 'digital_gift_card',
    region,
    maxPrice: options.maxPrice,
    credentials: options.credentials
  });
  const floralPartners = getActivePartners({
    category: 'flowers',
    credentials: options.credentials
  });

  return {
    region,
    isNorthAmerica: isNA,
    prioritizeDigitalGiftCards: !isNA,
    digitalGiftCards,
    floralPartners,
    floralAvailableInRegion: isNA,
    floralNotice: isNA
      ? 'Hand-delivered across the US & Canada • Starting at $89.95'
      : 'US & Canada delivery only • Global digital gift cards recommended for your region'
  };
}

/**
 * Builds an HTTPS FloristOne cart URL for a product SKU with configured affiliate ID and optional sub-tracking.
 */
export function getFloristOneCartUrl(code: string, options?: FloristOneUrlOptions): string {
  if (!code || !String(code).trim()) return '';
  const cleanCode = String(code).trim();
  const opts = options || {};
  const floristPartner = getPartnerById('floristone');
  const aff =
    (opts.affiliateId && String(opts.affiliateId).trim()) ||
    (floristPartner ? resolvePartnerAffiliateId(floristPartner) : FLORIST_ONE_AFFILIATE_ID) ||
    FLORIST_ONE_AFFILIATE_ID;

  let sub = '';
  if (opts.subId && String(opts.subId).trim()) {
    sub = sanitizeSubId(opts.subId);
  } else if (opts.surface || opts.occasion || opts.slot !== undefined) {
    sub = buildAffiliateSubId(opts.surface, opts.occasion, opts.slot);
  }

  let url = `https://www.floristone.com/cart.cfm?dcode=${encodeURIComponent(cleanCode)}&source_id=aff&affiliateid=${encodeURIComponent(aff)}`;
  if (sub) {
    url += `&sub_id=${encodeURIComponent(sub)}`;
  }
  return url;
}

/**
 * Builds a FloristOne cart URL with enforced HTTPS and surface attribution.
 * Accepts either a product SKU code or a full FloristOne cart URL.
 */
export function buildFloristCartUrl(
  codeOrUrl: string,
  options: FloristOneUrlOptions = {}
): string {
  if (!codeOrUrl) return '';
  let baseUrl = codeOrUrl.trim();
  if (/^https?:\/\//i.test(baseUrl)) {
    const floristPartner = getPartnerById('floristone');
    const aff =
      (options.affiliateId && String(options.affiliateId).trim()) ||
      (floristPartner ? resolvePartnerAffiliateId(floristPartner) : FLORIST_ONE_AFFILIATE_ID) ||
      FLORIST_ONE_AFFILIATE_ID;

    let sub = '';
    if (options.subId && String(options.subId).trim()) {
      sub = sanitizeSubId(options.subId);
    } else if (options.surface || options.occasion || options.slot !== undefined) {
      sub = buildAffiliateSubId(options.surface, options.occasion, options.slot);
    }

    baseUrl = enforceHttps(baseUrl);
    if (!/source_id=aff/i.test(baseUrl)) {
      baseUrl += (baseUrl.includes('?') ? '&' : '?') + 'source_id=aff';
    }
    if (!/affiliateid=/i.test(baseUrl)) {
      baseUrl += '&affiliateid=' + encodeURIComponent(aff);
    }
    if (sub && !/sub_id=/i.test(baseUrl)) {
      baseUrl += '&sub_id=' + encodeURIComponent(sub);
    }
    return baseUrl;
  }

  return getFloristOneCartUrl(baseUrl, options);
}

/**
 * Builds an HTTPS FloristOne browse URL with configured affiliate ID and optional surface/occasion sub-tracking.
 * Supports both options object and positional (surface, occasion, affiliateId) arguments.
 */
export function getFloristOneBrowseUrl(
  optionsOrSurface?: FloristOneUrlOptions | string,
  occasion?: string,
  affiliateId?: string
): string {
  let opts: FloristOneUrlOptions = {};
  if (typeof optionsOrSurface === 'string') {
    opts = {
      surface: optionsOrSurface,
      occasion,
      slot: 'browse',
      affiliateId
    };
  } else if (optionsOrSurface && typeof optionsOrSurface === 'object') {
    opts = optionsOrSurface;
  }

  const floristPartner = getPartnerById('floristone');
  const aff =
    (opts.affiliateId && String(opts.affiliateId).trim()) ||
    (floristPartner ? resolvePartnerAffiliateId(floristPartner) : FLORIST_ONE_AFFILIATE_ID) ||
    FLORIST_ONE_AFFILIATE_ID;

  let sub = '';
  if (opts.subId && String(opts.subId).trim()) {
    sub = sanitizeSubId(opts.subId);
  } else if (opts.surface || opts.occasion || opts.slot !== undefined) {
    sub = buildAffiliateSubId(opts.surface, opts.occasion, opts.slot !== undefined ? opts.slot : 'browse');
  }

  let url = `https://www.floristone.com/index.cfm?source_id=aff&affiliateid=${encodeURIComponent(aff)}`;
  if (sub) {
    url += `&sub_id=${encodeURIComponent(sub)}`;
  }
  return url;
}

/**
 * Builds a verified HTTPS checkout URL for any active partner or FloristOne product code
 * with surface-level attribution.
 */
export function buildPartnerUrl(partnerIdOrCode: string, options: PartnerUrlOptions = {}): string {
  if (!partnerIdOrCode) return '';
  const surface = sanitizeTrackingToken(options.surface, 'direct');
  const occasion = options.occasion ? sanitizeTrackingToken(options.occasion, '') : '';
  const subId = options.subId
    ? sanitizeTrackingToken(options.subId, 'direct')
    : `yearly_${surface}${occasion ? '_' + occasion : ''}`;

  const partner = getPartnerById(partnerIdOrCode);
  if (partner) {
    if (!isPartnerEnabled(partner, options.credentials, options.affiliateId)) {
      return '';
    }
    if (partner.category === 'flowers') {
      return getFloristOneBrowseUrl({
        surface,
        occasion,
        subId,
        affiliateId: options.affiliateId
      });
    }
    const amt = options.amount || partner.defaultAmount || DEFAULT_GIFT_CARD_AMOUNT;
    const aff = resolvePartnerAffiliateId(partner, options.credentials, options.affiliateId);
    if (!aff) return '';

    const rendered = partner.affiliateUrlTemplate
      .replace(/\{amount\}/g, encodeURIComponent(String(amt)))
      .replace(/\{subId\}/g, encodeURIComponent(subId))
      .replace(/\{affiliateId\}/g, encodeURIComponent(aff))
      .replace(/\{surface\}/g, encodeURIComponent(surface));

    return enforceHttps(rendered);
  }

  // FloristOne product code fallback (e.g., B07, C13-5036)
  const code = partnerIdOrCode.trim();
  const isFloristCode = /^[BC]\d+/i.test(code);
  const isKnownItem = !!findFloristItemById(code);
  if (isFloristCode || isKnownItem) {
    return buildFloristCartUrl(code, {
      surface,
      occasion,
      subId,
      affiliateId: options.affiliateId
    });
  }

  return '';
}

function findFloristItemById(id: string): FloristItem | undefined {
  const lower = id.toLowerCase().trim();
  const full = getFullCatalog();
  for (const occasion in full) {
    const found = full[occasion].find((item) => item.id.toLowerCase() === lower);
    if (found) return found;
  }
  return undefined;
}

const CELEBRATION_OCCASION_ALIASES: Record<string, string> = {
  valentines: 'love',
  independence_day: 'patriotic',
  fathers_day: 'everyday',
  womens_day: 'everyday',
  grandparents_day: 'everyday',
  boss_day: 'everyday',
  milestone: 'everyday',
};

/**
 * Returns FloristOne products for a specific occasion or neutral everyday fallback.
 */
export function getBestsellers(occasion: string = 'everyday', limit: number = 5): FloristItem[] {
  const data = catalogData as Record<string, FloristItem[]>;
  const normalized = (occasion || 'everyday').toLowerCase().trim();
  const resolved = data[normalized]
    ? normalized
    : (CELEBRATION_OCCASION_ALIASES[normalized] || 'everyday');
  const list = data[resolved] || data['everyday'] || [];
  return list.slice(0, limit).map(normalizeFloristItem);
}

/**
 * Returns the entire catalog structure grouped by occasion.
 */
export function getFullCatalog(): Record<string, FloristItem[]> {
  const data = catalogData as Record<string, FloristItem[]>;
  const result: Record<string, FloristItem[]> = {};
  for (const occasion of Object.keys(data)) {
    result[occasion] = data[occasion].map(normalizeFloristItem);
  }
  return result;
}

function partnerToGiftBrand(p: GiftPartner): GiftBrand {
  return {
    id: p.id,
    name: p.name,
    category: p.subcategory || p.category,
    tagline: p.tagline,
    logoEmoji: p.logoEmoji,
    primaryColor: p.primaryColor,
    supportedAmounts: p.supportedAmounts,
    defaultAmount: p.defaultAmount,
    affiliateUrlTemplate: p.affiliateUrlTemplate,
    network: p.network,
    supportedRegions: p.supportedRegions,
    isGlobal: p.isGlobal,
    regionLabel: p.regionLabel,
    minPrice: p.minPrice,
    verified: p.verified,
    active: p.active
  };
}

/**
 * Returns the catalog of active digital gift card partners and optional FloristOne occasion products.
 */
export function getCatalog(occasion?: string, region?: string): GiftBrand[] {
  const activeGiftCards = getActivePartners({ category: 'digital_gift_card', region }).map(partnerToGiftBrand);
  if (!occasion) {
    return activeGiftCards;
  }

  const bestsellers = getBestsellers(occasion, 5);
  const floristBrands: GiftBrand[] = bestsellers.map((item) => ({
    id: item.id,
    name: item.name,
    category: item.category || 'Flowers',
    tagline: item.description.slice(0, 50) + '...',
    logoEmoji: '💐',
    primaryColor: '#E11D48',
    supportedAmounts: [item.price],
    defaultAmount: item.price,
    affiliateUrlTemplate: enforceHttps(normalizeHttpsUrl(item.cartUrl)),
    network: 'floristone',
    supportedRegions: ['US', 'CA'],
    isGlobal: false,
    regionLabel: 'US & Canada Delivery',
    minPrice: item.price,
    verified: true,
    active: true,
    cartUrl: enforceHttps(normalizeHttpsUrl(item.cartUrl)),
    thumbnailImage: item.thumbnailImage,
    detailImage: item.detailImage,
    description: item.description,
    price: item.price
  }));

  return [...activeGiftCards, ...floristBrands];
}

/**
 * Lookup an active partner brand or florist item by ID or alias.
 */
export function getBrand(brandId: string): GiftBrand | undefined {
  if (!brandId) return undefined;
  const partner = getPartnerById(brandId);
  if (partner && isPartnerEnabled(partner)) {
    return partnerToGiftBrand(partner);
  }

  const found = findFloristItemById(brandId);
  if (found) {
    return {
      id: found.id,
      name: found.name,
      category: found.category || 'Flowers',
      tagline: found.description.slice(0, 50) + '...',
      logoEmoji: '💐',
      primaryColor: '#E11D48',
      supportedAmounts: [found.price],
      defaultAmount: found.price,
      affiliateUrlTemplate: enforceHttps(normalizeHttpsUrl(found.cartUrl)),
      network: 'floristone',
      supportedRegions: ['US', 'CA'],
      isGlobal: false,
      regionLabel: 'US & Canada Delivery',
      minPrice: found.price,
      verified: true,
      active: true,
      cartUrl: enforceHttps(normalizeHttpsUrl(found.cartUrl)),
      thumbnailImage: found.thumbnailImage,
      detailImage: found.detailImage,
      description: found.description,
      price: found.price
    };
  }
  return undefined;
}

export interface DescriptionAuthorship {
  hasUserNotes: boolean;
  hasAutoGifterSection: boolean;
  userNotes: string;
  isPureAutoGifter: boolean;
  isPureUser: boolean;
  isHybrid: boolean;
}

/**
 * Clean existing notes to remove previous Auto-Gifter / Gift Card / FloristOne blocks.
 * Safely preserves user notes placed before, after, or around the Auto-Gifter block.
 */
export function cleanExistingNotes(existingNotes?: string): string {
  if (!existingNotes) return '';
  let notes = existingNotes;

  // 1. Check if structured HTML comment delimiters are present
  const tagBlockRegex = /<!--\s*autogifter:start\s*-->[\s\S]*?<!--\s*autogifter:end\s*-->/gi;
  if (tagBlockRegex.test(notes)) {
    notes = notes.replace(tagBlockRegex, '');
    return notes.replace(/\n{3,}/g, '\n\n').trim();
  }

  // 2. Legacy fallback: slice at the first occurrence of known Auto-Gifter markers
  const patterns = [
    '<!-- autogifter:start -->',
    '🎁 Instant Digital Gift Cards',
    '🌸 FloristOne Flower Delivery',
    'Top 5 hand-delivered flower bouquets',
    'http://www.floristone.com',
    'https://www.floristone.com',
    'floristone.com/index.cfm',
    'floristone.com/cart.cfm',
    'floristone.com/detail.cfm',
    'Or Gift Card Brands:',
    '🔔 Reminder',
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
    '____________________',
    '--------------------'
  ];

  for (let i = 0; i < patterns.length; i++) {
    const idx = notes.toLowerCase().indexOf(patterns[i].toLowerCase());
    if (idx !== -1) {
      notes = notes.slice(0, idx);
    }
  }

  return notes.replace(/[-_━─\s]+$/, '').trim();
}

/**
 * Formats a rich, readable event description containing verified digital gift cards ($15-$50)
 * and Top 5 FloristOne bestsellers, with region-aware ordering and HTML comment delimiters.
 */
export function buildEnrichedEventDescription(options: {
  recipientName?: string;
  celebrationType?: string;
  occasionCategory?: string;
  existingNotes?: string;
  reminders?: number[];
  affiliateId?: string;
  region?: string;
  locale?: string;
  surface?: string;
  giftCardAmount?: number;
}): string {
  const recipient = options.recipientName || 'Friend';
  const celebrationType = options.celebrationType || 'birthday';
  const occasion = options.occasionCategory || celebrationType;
  const surface = sanitizeTrackingToken(options.surface, 'cal_desc');
  const region = detectUserRegion(options.region || options.locale);
  const isNA = isNorthAmericaRegion(region);
  const giftCardAmt = options.giftCardAmount || DEFAULT_GIFT_CARD_AMOUNT;
  const aff = options.affiliateId || FLORIST_ONE_AFFILIATE_ID;

  const bestsellers = getBestsellers(occasion, 5);
  const digitalPartners = getActivePartners({
    category: 'digital_gift_card',
    region
  }).slice(0, 3);

  const cleanedNotes = cleanExistingNotes(options.existingNotes);

  // Build Digital Gift Cards section lines
  const digitalLines: string[] = [];
  if (digitalPartners.length > 0) {
    digitalLines.push(
      isNA
        ? `🎁 Instant Digital Gift Cards for ${recipient} ($15–$50 • Global Delivery):`
        : `🌍 Global Digital Gift Cards for ${recipient} ($15–$50 • Available Worldwide):`
    );
    digitalPartners.forEach((partner, idx) => {
      const amt = partner.supportedAmounts.includes(giftCardAmt) ? giftCardAmt : partner.defaultAmount;
      const partnerUrl = buildPartnerUrl(partner.id, {
        amount: amt,
        surface,
        occasion
      });
      if (partnerUrl) {
        digitalLines.push(
          `${idx + 1}. <a href="${partnerUrl}">${partner.logoEmoji} Send ${partner.name} ($${amt} • ${partner.regionLabel})</a>`
        );
      }
    });
  }

  // Build FloristOne Bouquets section lines
  const floralLines: string[] = [];
  floralLines.push(`🌸 FloristOne Flower Delivery for ${recipient} 🌸`);
  floralLines.push('Top 5 hand-delivered flower bouquets:');
  floralLines.push(isNA ? '(US & Canada delivery • Starting at $89.95)\n' : '(US & Canada delivery only • Starting at $89.95)\n');

  bestsellers.forEach((item, index) => {
    const httpsCartUrl = getFloristOneCartUrl(item.id, {
      affiliateId: aff,
      surface,
      occasion,
      slot: index + 1
    });
    const orderText = `Order ${item.name} ($${item.price.toFixed(2)}) at FloristOne`;
    floralLines.push(`${index + 1}. <a href="${httpsCartUrl}">💐 ${orderText}</a>`);
  });

  const browseUrl = getFloristOneBrowseUrl({
    affiliateId: aff,
    surface,
    occasion,
    slot: 'browse'
  });
  floralLines.push(`\n🎁 <a href="${browseUrl}">Browse all other flowers, bouquets & gifts on FloristOne</a>`);

  const giftLines: string[] = [];
  giftLines.push('<!-- autogifter:start -->');
  giftLines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

  if (!isNA && digitalLines.length > 0) {
    // Non-US/CA users see Global Digital Gift Cards FIRST
    giftLines.push(...digitalLines);
    giftLines.push('');
    giftLines.push(...floralLines);
  } else {
    giftLines.push(...floralLines);
    if (digitalLines.length > 0) {
      giftLines.push('');
      giftLines.push(...digitalLines);
    }
  }

  giftLines.push('\nℹ️ Affiliate disclosure: Yearly may earn a commission from qualifying partner purchases at no extra cost to you.');
  giftLines.push('<!-- autogifter:end -->');

  const giftBlock = giftLines.join('\n');

  if (cleanedNotes.length > 0) {
    return `${cleanedNotes}\n\n${giftBlock}`;
  }

  return giftBlock;
}

/**
 * Identifies whether an event description was authored by Auto-Gifter, the user, or both.
 */
export function inspectEventDescription(description?: string): DescriptionAuthorship {
  if (!description || !description.trim()) {
    return {
      hasUserNotes: false,
      hasAutoGifterSection: false,
      userNotes: '',
      isPureAutoGifter: false,
      isPureUser: false,
      isHybrid: false
    };
  }

  const userNotes = cleanExistingNotes(description);
  const hasUserNotes = userNotes.length > 0;
  const hasAutoGifterSection =
    /<!--\s*autogifter:start\s*-->/i.test(description) ||
    /🌸\s*FloristOne\s*Flower\s*Delivery/i.test(description) ||
    /🎁\s*Instant\s*Digital\s*Gift\s*Cards/i.test(description) ||
    /floristone\.com/i.test(description);

  return {
    hasUserNotes,
    hasAutoGifterSection,
    userNotes,
    isPureAutoGifter: hasAutoGifterSection && !hasUserNotes,
    isPureUser: hasUserNotes && !hasAutoGifterSection,
    isHybrid: hasUserNotes && hasAutoGifterSection
  };
}

/**
 * Builds a verified HTTPS checkout URL for a digital gift card partner or FloristOne product code.
 */
export function buildGiftUrl(
  brandIdOrCode: string,
  amount?: number,
  subId?: string,
  recipientName?: string,
  affiliateId?: string,
  surface?: string
): string {
  if (!brandIdOrCode) return '';
  const partner = getPartnerById(brandIdOrCode);
  if (partner) {
    return normalizeHttpsUrl(
      buildPartnerUrl(brandIdOrCode, {
        amount,
        subId,
        recipientName,
        affiliateId,
        surface: surface || 'direct'
      })
    );
  }

  // Check if it's a FloristOne item ID or code
  const code = brandIdOrCode.trim();
  const isFloristCode = /^[BC]\d+/i.test(code);
  const isKnownOccasionItem = !!findFloristItemById(code);

  if (isFloristCode || isKnownOccasionItem) {
    return normalizeHttpsUrl(
      getFloristOneCartUrl(code, {
        affiliateId,
        subId,
        surface
      })
    );
  }

  return '';
}
