const CoreEngine = require('../CoreEngine.js');

describe('CoreEngine.resolveShareGiftContext()', () => {
  afterEach(() => {
    CoreEngine.resetPartnerCredentials();
  });

  const sampleBouquet = {
    id: 'F1-120',
    name: 'Happy Birthday Balloon Bouquet',
    cartUrl: 'https://www.floristone.com/cart.cfm?dcode=F1-120',
  };

  it('returns empty giftLink when includeGiftLink is false even in US Flowers mode', () => {
    const ctx = CoreEngine.resolveShareGiftContext({
      region: 'US',
      activeTab: 'flowers',
      includeGiftLink: false,
      selectedItem: sampleBouquet,
      surface: 'ext_modal',
      occasion: 'birthday',
    });

    expect(ctx.giftLink).toBe('');
    expect(ctx.source).toBe('none');
    expect(ctx.isNorthAmerica).toBe(true);
  });

  it('returns HTTPS FloristOne cart URL only when North America, flowers tab, includeGiftLink true, and bouquet selected', () => {
    const ctx = CoreEngine.resolveShareGiftContext({
      region: 'US',
      activeTab: 'flowers',
      includeGiftLink: true,
      selectedItem: sampleBouquet,
      surface: 'ext_modal',
      occasion: 'birthday',
      slot: 'slot1',
    });

    expect(ctx.source).toBe('floristone');
    expect(ctx.giftLink).toMatch(/^https:\/\/www\.floristone\.com\/cart\.cfm/);
    expect(ctx.giftLink).toContain('dcode=F1-120');
    expect(ctx.brandName).toBeUndefined();
    expect(ctx.amount).toBeUndefined();
  });

  it('returns empty giftLink in flowers tab for CA/US when no bouquet is selected', () => {
    const ctx = CoreEngine.resolveShareGiftContext({
      region: 'CA',
      activeTab: 'flowers',
      includeGiftLink: true,
      selectedItem: null,
      surface: 'ext_modal',
    });

    expect(ctx.giftLink).toBe('');
    expect(ctx.source).toBe('none');
    expect(ctx.isNorthAmerica).toBe(true);
  });

  it('never returns a FloristOne URL for non-North-America regions or locales', () => {
    for (const regionOrLocale of ['GLOBAL', 'UK', 'en-GB', 'fr-FR', 'de-DE', 'he-IL']) {
      const ctx = CoreEngine.resolveShareGiftContext({
        locale: regionOrLocale,
        activeTab: 'flowers',
        includeGiftLink: true,
        selectedItem: sampleBouquet,
        surface: 'gas_addon',
      });

      expect(ctx.isNorthAmerica).toBe(false);
      expect(ctx.giftLink).toBe('');
      expect(ctx.giftLink).not.toContain('floristone.com');
      expect(ctx.source).toBe('none');
    }
  });

  it('returns empty giftLink on giftcards tab when no digital partner is enabled (never falls through to FloristOne)', () => {
    const ctx = CoreEngine.resolveShareGiftContext({
      region: 'US',
      activeTab: 'giftcards',
      includeGiftLink: true,
      digitalPartners: [],
      selectedItem: sampleBouquet,
      surface: 'ext_popup',
    });

    expect(ctx.giftLink).toBe('');
    expect(ctx.giftLink).not.toContain('floristone.com');
    expect(ctx.source).toBe('none');
  });

  it('returns HTTPS digital partner URL on giftcards tab when an enabled partner exists', () => {
    CoreEngine.configurePartnerCredentials({ giftcards_com: 'test_gc_aff_123' });
    const surfaceInfo = CoreEngine.getPartnersForSurface({ region: 'GLOBAL' });
    expect(surfaceInfo.digitalGiftCards.length).toBeGreaterThan(0);

    const ctx = CoreEngine.resolveShareGiftContext({
      region: 'GLOBAL',
      activeTab: 'giftcards',
      includeGiftLink: true,
      digitalPartners: surfaceInfo.digitalGiftCards,
      selectedBrandId: surfaceInfo.digitalGiftCards[0].id,
      selectedAmount: 50,
      selectedItem: sampleBouquet,
      surface: 'chrome_popup',
      occasion: 'birthday',
      recipientName: 'Sarah',
    });

    expect(ctx.source).toBe('giftcard');
    expect(ctx.giftLink).toMatch(/^https:\/\//);
    expect(ctx.giftLink).not.toContain('floristone.com');
    expect(ctx.brandName).toBe(surfaceInfo.digitalGiftCards[0].name);
    expect(ctx.amount).toBe(50);
  });

  it('normalizes HTTP bouquet fallback URLs through normalizeHttpsUrl()', () => {
    const ctx = CoreEngine.resolveShareGiftContext({
      region: 'US',
      activeTab: 'flowers',
      includeGiftLink: true,
      selectedItem: { cartUrl: 'http://www.floristone.com/cart.cfm?dcode=B07' },
    });

    expect(ctx.giftLink).toMatch(/^https:\/\//);
    expect(ctx.source).toBe('floristone');
  });
});
