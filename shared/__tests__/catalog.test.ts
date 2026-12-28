import {
  PARTNER_REGISTRY,
  STANDARD_AMOUNTS,
  FLORIST_ONE_AFFILIATE_ID,
  getCatalog,
  getFullCatalog,
  getBestsellers,
  getBrand,
  getPartnerById,
  getActivePartners,
  getPartnersForSurface,
  detectUserRegion,
  isNorthAmericaRegion,
  isPartnerEnabled,
  configurePartnerCredentials,
  resetPartnerCredentials,
  buildPartnerUrl,
  buildFloristCartUrl,
  buildAffiliateSubId,
  getFloristOneCartUrl,
  getFloristOneBrowseUrl,
  normalizeHttpsUrl,
  buildGiftUrl,
  cleanExistingNotes,
  buildEnrichedEventDescription,
  inspectEventDescription
} from '../catalog';
import rawCatalogJson from '../catalog.json';

describe('Catalog & Multi-Partner Registry Service (shared/catalog.ts)', () => {
  afterEach(() => {
    resetPartnerCredentials();
  });

  describe('Partner Registry & Active/Verified Gating', () => {
    it('defines at least two verified digital gift card partners alongside FloristOne with region and tier metadata', () => {
      const digitalPartners = getActivePartners({ category: 'digital_gift_card' });
      const floralPartners = getActivePartners({ category: 'flowers' });

      expect(digitalPartners.length).toBeGreaterThanOrEqual(2);
      expect(floralPartners.length).toBeGreaterThanOrEqual(1);
      expect(floralPartners[0].id).toBe('floristone');

      digitalPartners.forEach((partner) => {
        expect(partner.verified).toBe(true);
        expect(partner.active).toBe(true);
        expect(partner.minPrice).toBeLessThan(60);
        expect(partner.supportedAmounts).toEqual(STANDARD_AMOUNTS);
        expect(partner.supportedRegions.length).toBeGreaterThan(0);
        expect(partner.regionLabel).toBeTruthy();
        expect(partner.affiliateUrlTemplate.startsWith('https://')).toBe(true);
        expect(partner.affiliateUrlTemplate).not.toContain('autogifter-20');
      });
    });

    it('contains zero active autogifter-20 placeholder identifiers or unverified merchant query templates', () => {
      const active = getActivePartners();
      active.forEach((partner) => {
        expect(partner.defaultAffiliateId).not.toBe('autogifter-20');
        expect(partner.affiliateUrlTemplate).not.toContain('autogifter-20');
        expect(partner.affiliateUrlTemplate.startsWith('https://')).toBe(true);
      });
    });

    it('excludes disabled or unverified partners (such as target_egift) from active listings and URL generation', () => {
      const unverified = getPartnerById('target_egift');
      expect(unverified).toBeDefined();
      expect(unverified?.verified).toBe(false);
      expect(isPartnerEnabled(unverified)).toBe(false);

      const activeIds = getActivePartners().map((p) => p.id);
      expect(activeIds).not.toContain('target_egift');
      expect(buildPartnerUrl('target_egift', { amount: 25, surface: 'chrome_modal' })).toBe('');
    });

    it('supports runtime/env credential configuration and rejects autogifter-20 overrides', () => {
      configurePartnerCredentials({ GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_999' });
      const url = buildPartnerUrl('giftcards_com', { amount: 25, surface: 'chrome_popup' });
      expect(url).toContain('partnerId=prod_gc_999');

      resetPartnerCredentials();
      const rejectedOverride = buildPartnerUrl('giftcards_com', {
        amount: 25,
        surface: 'chrome_popup',
        affiliateId: 'autogifter-20'
      });
      expect(rejectedOverride).not.toContain('autogifter-20');
    });

    it('provides required visual metadata and standard amount chips across active catalog brands', () => {
      const catalog = getCatalog();
      expect(catalog.length).toBeGreaterThanOrEqual(3);

      catalog.forEach((brand) => {
        expect(brand.name).toBeTruthy();
        expect(brand.logoEmoji).toBeTruthy();
        expect(brand.primaryColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
        expect(brand.supportedAmounts).toEqual(STANDARD_AMOUNTS);
        expect(brand.affiliateUrlTemplate).toContain('{amount}');
        expect(brand.affiliateUrlTemplate).toContain('{subId}');
      });
    });
  });

  describe('Region Detection & International Prioritization', () => {
    it('detects US/CA vs international locales accurately', () => {
      expect(detectUserRegion('en-US')).toBe('US');
      expect(detectUserRegion('en-CA')).toBe('CA');
      expect(detectUserRegion('en-GB')).toBe('GB');
      expect(detectUserRegion('he-IL')).toBe('IL');
      expect(detectUserRegion('fr-FR')).toBe('FR');
      expect(detectUserRegion('GLOBAL')).toBe('GLOBAL');

      expect(isNorthAmericaRegion('en-US')).toBe(true);
      expect(isNorthAmericaRegion('en-CA')).toBe(true);
      expect(isNorthAmericaRegion('en-GB')).toBe(false);
      expect(isNorthAmericaRegion('he-IL')).toBe(false);
    });

    it('prioritizes globally redeemable digital gift cards for non-US/CA users and marks FloristOne US & CA only', () => {
      const intl = getPartnersForSurface({ locale: 'en-GB' });
      expect(intl.isNorthAmerica).toBe(false);
      expect(intl.prioritizeDigitalGiftCards).toBe(true);
      expect(intl.floralAvailableInRegion).toBe(false);
      expect(intl.floralNotice.toLowerCase()).toContain('us & canada delivery only');
      expect(intl.digitalGiftCards.length).toBeGreaterThanOrEqual(2);
      intl.digitalGiftCards.forEach((p) => {
        expect(p.isGlobal).toBe(true);
      });
      // US/CA/AU-only DoorDash should not appear for GB
      expect(intl.digitalGiftCards.map((p) => p.id)).not.toContain('doordash_egift');
    });

    it('filters partners by maxPrice budget ceiling', () => {
      const under60 = getActivePartners({ maxPrice: 60 });
      expect(under60.length).toBeGreaterThanOrEqual(2);
      under60.forEach((p) => {
        expect(p.minPrice).toBeLessThanOrEqual(60);
      });
      expect(under60.map((p) => p.id)).not.toContain('floristone');
    });
  });

  describe('getBrand Lookup', () => {
    it('retrieves an active partner by canonical ID or legacy alias case-insensitively', () => {
      const starbucks = getBrand('Starbucks');
      expect(starbucks).toBeDefined();
      expect(starbucks?.id).toBe('starbucks_egift');
      expect(starbucks?.name).toBe('Starbucks eGift');

      const gc = getBrand('giftcards_com');
      expect(gc).toBeDefined();
      expect(gc?.name).toBe('Giftcards.com eGift');
    });

    it('returns undefined for unknown or disabled brand IDs', () => {
      expect(getBrand('nonexistent-brand')).toBeUndefined();
      expect(getBrand('target_egift')).toBeUndefined();
      expect(getBrand('')).toBeUndefined();
    });
  });

  describe('buildPartnerUrl & buildGiftUrl HTTPS + Surface Attribution', () => {
    it('generates HTTPS partner URLs with surface attribution, amount, and subId', () => {
      const url = buildPartnerUrl('giftcards_com', {
        amount: 25,
        surface: 'chrome_modal',
        occasion: 'birthday'
      });

      expect(url.startsWith('https://')).toBe(true);
      expect(url).toContain('amount=25');
      expect(url).toContain('utm_campaign=chrome_modal');
      expect(url).toContain('subId=yearly_chrome_modal_birthday');
      expect(url).not.toContain('autogifter-20');
    });

    it('supports buildGiftUrl for digital gift cards and FloristOne product codes with HTTPS and subid', () => {
      const gcUrl = buildGiftUrl('amazon', 50, 'cal_event_123', 'Sarah Connor', 'custom-tag-20', 'chrome_popup');
      expect(gcUrl.startsWith('https://www.amazon.com/')).toBe(true);
      expect(gcUrl).toContain('amount=50');
      expect(gcUrl).toContain('tag=custom-tag-20');
      expect(gcUrl).toContain('ascsubtag=cal_event_123');
      expect(gcUrl).toContain('utm_campaign=chrome_popup');

      const floristUrl = buildGiftUrl('B07', undefined, undefined, undefined, undefined, 'gas_addon');
      expect(floristUrl.startsWith('https://www.floristone.com/cart.cfm?')).toBe(true);
      expect(floristUrl).toContain(`affiliateid=${FLORIST_ONE_AFFILIATE_ID}`);
      expect(floristUrl).toContain('sub_id=gas_addon__general');
    });

    it('normalizes http:// FloristOne cart URLs to HTTPS and appends surface sub_id', () => {
      const url = buildFloristCartUrl('http://www.floristone.com/cart.cfm?dcode=B07&source_id=aff&affiliateid=2026097209', {
        surface: 'chrome_popup',
        occasion: 'anniversary'
      });
      expect(url.startsWith('https://www.floristone.com/cart.cfm?')).toBe(true);
      expect(url).toContain('sub_id=chrome_popup__anniversary');

      const browse = getFloristOneBrowseUrl({ surface: 'gas_addon', occasion: 'birthday' });
      expect(browse.startsWith('https://www.floristone.com/index.cfm?')).toBe(true);
      expect(browse).toContain('sub_id=gas_addon__birthday__browse');
    });

    it('returns an empty string for invalid or unverified brands', () => {
      expect(buildGiftUrl('fakebrand', 25)).toBe('');
      expect(buildGiftUrl('target', 25)).toBe('');
    });
  });

  describe('Event Description Enrichment & Safe Note Preservation', () => {
    it('builds enriched description with both verified digital gift cards and FloristOne bouquets', () => {
      const enriched = buildEnrichedEventDescription({
        recipientName: 'Maya',
        celebrationType: 'birthday',
        region: 'US'
      });

      expect(enriched).toContain('<!-- autogifter:start -->');
      expect(enriched).toContain('<!-- autogifter:end -->');
      expect(enriched).toContain('🌸 FloristOne Flower Delivery for Maya 🌸');
      expect(enriched).toContain('Top 5 hand-delivered flower bouquets:');
      expect(enriched).toContain('🎁 Instant Digital Gift Cards for Maya');
      expect(enriched).toContain('https://www.giftcards.com/');
      expect(enriched).toContain('https://www.amazon.com/');
      expect(enriched).toContain('utm_campaign=cal_desc');
      expect(enriched).toContain('sub_id=cal_desc__birthday__slot1');
      expect(enriched).not.toContain('http://');
      expect(enriched).not.toContain('autogifter-20');
    });

    it('prioritizes global digital gift cards ahead of FloristOne for non-US/CA locales', () => {
      const enrichedIntl = buildEnrichedEventDescription({
        recipientName: 'Liam',
        celebrationType: 'birthday',
        locale: 'en-GB'
      });

      const digitalIdx = enrichedIntl.indexOf('🌍 Global Digital Gift Cards');
      const floralIdx = enrichedIntl.indexOf('🌸 FloristOne Flower Delivery');
      expect(digitalIdx).toBeGreaterThan(-1);
      expect(floralIdx).toBeGreaterThan(digitalIdx);
      expect(enrichedIntl).toContain('US & Canada delivery only');
    });

    it('preserves user notes at the top when generating enriched description', () => {
      const enriched = buildEnrichedEventDescription({
        recipientName: 'Alex',
        existingNotes: 'User note: Loves sushi & coffee'
      });

      expect(enriched.startsWith('User note: Loves sushi & coffee\n\n<!-- autogifter:start -->')).toBe(true);
      expect(enriched).toContain('<!-- autogifter:end -->');
    });

    it('cleanly strips tagged Auto-Gifter block and preserves notes placed after the block', () => {
      const complexDesc = [
        'Note before Auto-Gifter block',
        '<!-- autogifter:start -->',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        '🌸 FloristOne Flower Delivery for Maya 🌸',
        '1. <a href="https://floristone.com/cart.cfm">Flower</a>',
        '<!-- autogifter:end -->',
        'Note after Auto-Gifter block (e.g. user added later)'
      ].join('\n');

      const cleaned = cleanExistingNotes(complexDesc);
      expect(cleaned).toContain('Note before Auto-Gifter block');
      expect(cleaned).toContain('Note after Auto-Gifter block (e.g. user added later)');
      expect(cleaned).not.toContain('FloristOne Flower Delivery');
      expect(cleaned).not.toContain('autogifter:start');
    });

    it('handles legacy un-tagged Auto-Gifter descriptions gracefully', () => {
      const legacyDesc = [
        'User original reminder: Buy cake',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        '🌸 FloristOne Flower Delivery for Mom 🌸',
        'Top 5 hand-delivered flower bouquets:'
      ].join('\n');

      const cleaned = cleanExistingNotes(legacyDesc);
      expect(cleaned).toBe('User original reminder: Buy cake');
    });

    it('accurately inspects authorship (pure Auto-Gifter, pure user, hybrid)', () => {
      const pureUser = inspectEventDescription('Meeting with Maya to discuss anniversary gift.');
      expect(pureUser.isPureUser).toBe(true);
      expect(pureUser.isPureAutoGifter).toBe(false);
      expect(pureUser.isHybrid).toBe(false);
      expect(pureUser.userNotes).toBe('Meeting with Maya to discuss anniversary gift.');

      const pureAutoGifter = inspectEventDescription(
        '<!-- autogifter:start -->\n🌸 FloristOne Flower Delivery for Maya 🌸\n<!-- autogifter:end -->'
      );
      expect(pureAutoGifter.isPureAutoGifter).toBe(true);
      expect(pureAutoGifter.isPureUser).toBe(false);
      expect(pureAutoGifter.isHybrid).toBe(false);
      expect(pureAutoGifter.userNotes).toBe('');

      const hybrid = inspectEventDescription(
        'User note: Allergic to lilies.\n\n<!-- autogifter:start -->\n🌸 FloristOne Flower Delivery for Maya 🌸\n<!-- autogifter:end -->'
      );
      expect(hybrid.isHybrid).toBe(true);
      expect(hybrid.hasUserNotes).toBe(true);
      expect(hybrid.hasAutoGifterSection).toBe(true);
      expect(hybrid.userNotes).toBe('User note: Allergic to lilies.');
    });

    it('should emit HTTPS FloristOne cart and browse links tagged with cal_desc surface, slot index, and configured affiliateId', () => {
      const enriched = buildEnrichedEventDescription({
        recipientName: 'Maya',
        celebrationType: 'anniversary',
        affiliateId: '99887766'
      });

      expect(enriched).not.toContain('http://www.floristone.com');
      expect(enriched).toContain('https://www.floristone.com/cart.cfm?');
      expect(enriched).toContain('affiliateid=99887766');
      expect(enriched).toContain('sub_id=cal_desc__anniversary__slot1');
      expect(enriched).toContain('sub_id=cal_desc__anniversary__slot5');
      expect(enriched).toContain('https://www.floristone.com/index.cfm?source_id=aff&affiliateid=99887766&sub_id=cal_desc__anniversary__browse');
    });
  });

  describe('FloristOne Shared URL Builders & Sub-Tracking', () => {
    it('builds deterministic URL-safe ASCII sub-tracking tokens within query limits', () => {
      expect(buildAffiliateSubId('ext_modal', 'birthday', 1)).toBe('ext_modal__birthday__slot1');
      expect(buildAffiliateSubId('gas_addon', 'anniversary', 'browse')).toBe('gas_addon__anniversary__browse');

      const sanitized = buildAffiliateSubId('ext modal!', "Mother's Day 🌸", 'slot 2');
      expect(sanitized).toMatch(/^[a-zA-Z0-9_-]+$/);
      expect(sanitized.length).toBeLessThanOrEqual(64);
    });

    it('passes subId and custom affiliateId through buildGiftUrl for FloristOne SKUs over HTTPS', () => {
      const url = buildGiftUrl('B07', undefined, 'ext_modal__birthday__slot1', undefined, '5551234');
      expect(url).toBe(
        'https://www.floristone.com/cart.cfm?dcode=B07&source_id=aff&affiliateid=5551234&sub_id=ext_modal__birthday__slot1'
      );

      const defaultAffUrl = buildGiftUrl('B07', undefined, 'ext_popup__anniversary__slot2');
      expect(defaultAffUrl).toBe(
        `https://www.floristone.com/cart.cfm?dcode=B07&source_id=aff&affiliateid=${FLORIST_ONE_AFFILIATE_ID}&sub_id=ext_popup__anniversary__slot2`
      );
    });

    it('builds HTTPS FloristOne cart URLs via getFloristOneCartUrl with fallback affiliateId', () => {
      const url = getFloristOneCartUrl('B08', {
        surface: 'ext_modal',
        occasion: 'birthday',
        slot: 3
      });
      expect(url.startsWith('https://www.floristone.com/cart.cfm?')).toBe(true);
      expect(url).toContain('dcode=B08');
      expect(url).toContain(`affiliateid=${FLORIST_ONE_AFFILIATE_ID}`);
      expect(url).toContain('sub_id=ext_modal__birthday__slot3');
    });

    it('builds HTTPS FloristOne browse URLs via getFloristOneBrowseUrl (positional and options)', () => {
      const positional = getFloristOneBrowseUrl('gas_addon', 'anniversary', '11223344');
      expect(positional).toBe(
        'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=11223344&sub_id=gas_addon__anniversary__browse'
      );

      const byOptions = getFloristOneBrowseUrl({
        surface: 'ext_popup',
        occasion: 'birthday',
        slot: 'browse'
      });
      expect(byOptions).toBe(
        `https://www.floristone.com/index.cfm?source_id=aff&affiliateid=${FLORIST_ONE_AFFILIATE_ID}&sub_id=ext_popup__birthday__browse`
      );

      const bare = getFloristOneBrowseUrl();
      expect(bare).toBe(
        `https://www.floristone.com/index.cfm?source_id=aff&affiliateid=${FLORIST_ONE_AFFILIATE_ID}`
      );
    });
  });

  describe('HTTPS Catalog & Checkout URL Enforcement', () => {
    it('normalizes cleartext http:// URLs case-insensitively and handles empty inputs safely', () => {
      expect(normalizeHttpsUrl('http://www.floristone.com/cart.cfm?dcode=B07')).toBe(
        'https://www.floristone.com/cart.cfm?dcode=B07'
      );
      expect(normalizeHttpsUrl('HTTP://www.floristone.com/detail.cfm?dcode=B07')).toBe(
        'https://www.floristone.com/detail.cfm?dcode=B07'
      );
      expect(normalizeHttpsUrl('https://www.floristone.com/cart.cfm?dcode=B07')).toBe(
        'https://www.floristone.com/cart.cfm?dcode=B07'
      );
      expect(normalizeHttpsUrl('')).toBe('');
      expect(normalizeHttpsUrl(undefined)).toBe('');
    });

    it('contains zero cleartext http:// merchant URLs in shared/catalog.json and preserves affiliate params', () => {
      const serialized = JSON.stringify(rawCatalogJson);
      expect(serialized).not.toMatch(/http:\/\//i);

      const occasions = Object.keys(rawCatalogJson as Record<string, any[]>);
      expect(occasions.length).toBeGreaterThan(0);

      let totalItems = 0;
      for (const occasion of occasions) {
        const items = (rawCatalogJson as Record<string, any[]>)[occasion];
        for (const item of items) {
          totalItems += 1;
          expect(item.cartUrl.startsWith('https://www.floristone.com/cart.cfm?')).toBe(true);
          expect(item.detailUrl.startsWith('https://www.floristone.com/detail.cfm?')).toBe(true);
          expect(item.cartUrl).toContain(`dcode=${item.id}`);
          expect(item.cartUrl).toContain('source_id=aff');
          expect(item.cartUrl).toContain(`affiliateid=${FLORIST_ONE_AFFILIATE_ID}`);
          expect(item.detailUrl).toContain(`dcode=${item.id}`);
          expect(item.detailUrl).toContain('source_id=aff');
          expect(item.detailUrl).toContain(`affiliateid=${FLORIST_ONE_AFFILIATE_ID}`);
        }
      }
      expect(totalItems).toBeGreaterThanOrEqual(55);
    });

    it('enforces https:// across getFullCatalog(), getBestsellers(), getCatalog(), and buildGiftUrl()', () => {
      const fullCatalog = getFullCatalog();
      for (const occasion of Object.keys(fullCatalog)) {
        for (const item of fullCatalog[occasion]) {
          expect(item.cartUrl.startsWith('https://')).toBe(true);
          expect(item.detailUrl.startsWith('https://')).toBe(true);
          expect(item.cartUrl).not.toMatch(/^http:\/\//i);
          expect(item.detailUrl).not.toMatch(/^http:\/\//i);
        }
      }

      for (const item of getBestsellers('birthday', 5)) {
        expect(item.cartUrl.startsWith('https://')).toBe(true);
        expect(item.detailUrl.startsWith('https://')).toBe(true);
      }

      for (const brand of getCatalog()) {
        expect(brand.affiliateUrlTemplate.startsWith('https://')).toBe(true);
      }

      for (const brand of getCatalog('birthday')) {
        expect(brand.affiliateUrlTemplate.startsWith('https://')).toBe(true);
        if (brand.cartUrl) {
          expect(brand.cartUrl.startsWith('https://')).toBe(true);
        }
      }

      expect(buildGiftUrl('B07').startsWith('https://')).toBe(true);
      expect(buildGiftUrl('starbucks', 25).startsWith('https://')).toBe(true);
    });
  });

  it('exports PARTNER_REGISTRY with both active and disabled entries', () => {
    expect(Array.isArray(PARTNER_REGISTRY)).toBe(true);
    expect(PARTNER_REGISTRY.length).toBeGreaterThanOrEqual(5);
  });
});
