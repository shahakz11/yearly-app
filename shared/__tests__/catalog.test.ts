import {
  PARTNER_REGISTRY,
  STANDARD_AMOUNTS,
  FLORIST_ONE_AFFILIATE_ID,
  getCatalog,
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
  getFloristOneBrowseUrl,
  buildGiftUrl,
  cleanExistingNotes,
  buildEnrichedEventDescription,
  inspectEventDescription
} from '../catalog';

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
      expect(floristUrl).toContain('subid=yearly_gas_addon');
    });

    it('normalizes http:// FloristOne cart URLs to HTTPS and appends surface subid', () => {
      const url = buildFloristCartUrl('http://www.floristone.com/cart.cfm?dcode=B07&source_id=aff&affiliateid=2026097209', {
        surface: 'chrome_popup',
        occasion: 'anniversary'
      });
      expect(url.startsWith('https://www.floristone.com/cart.cfm?')).toBe(true);
      expect(url).toContain('subid=yearly_chrome_popup_anniversary');

      const browse = getFloristOneBrowseUrl({ surface: 'gas_addon', occasion: 'birthday' });
      expect(browse.startsWith('https://www.floristone.com/index.cfm?')).toBe(true);
      expect(browse).toContain('subid=yearly_gas_addon_birthday_browse');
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
      expect(enriched).toContain('utm_campaign=calendar_description');
      expect(enriched).toContain('subid=yearly_calendar_description_birthday');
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
  });

  it('exports PARTNER_REGISTRY with both active and disabled entries', () => {
    expect(Array.isArray(PARTNER_REGISTRY)).toBe(true);
    expect(PARTNER_REGISTRY.length).toBeGreaterThanOrEqual(5);
  });
});
