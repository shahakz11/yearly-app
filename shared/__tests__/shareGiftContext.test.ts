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

  it('never returns a raw FloristOne cart URL in North America flowers mode even when includeGiftLink is true', () => {
    const ctx = CoreEngine.resolveShareGiftContext({
      region: 'US',
      activeTab: 'flowers',
      includeGiftLink: true,
      selectedItem: sampleBouquet,
      surface: 'ext_modal',
      occasion: 'birthday',
      slot: 'slot1',
    });

    expect(ctx.source).toBe('none');
    expect(ctx.giftLink).toBe('');
    expect(ctx.giftLink).not.toContain('floristone.com');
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

  it('returns pasted HTTPS claimUrl as claim_link and rejects non-HTTPS or FloristOne cart URLs', () => {
    const validCtx = CoreEngine.resolveShareGiftContext({
      region: 'US',
      activeTab: 'flowers',
      includeGiftLink: true,
      claimUrl: 'https://www.ongoody.com/claim/gift-123',
      selectedItem: sampleBouquet,
    });
    expect(validCtx.source).toBe('claim_link');
    expect(validCtx.giftLink).toBe('https://www.ongoody.com/claim/gift-123');

    const httpCtx = CoreEngine.resolveShareGiftContext({
      region: 'US',
      activeTab: 'flowers',
      includeGiftLink: true,
      claimUrl: 'http://www.ongoody.com/claim/gift-123',
    });
    expect(httpCtx.source).toBe('none');
    expect(httpCtx.giftLink).toBe('');

    const cartCtx = CoreEngine.resolveShareGiftContext({
      region: 'US',
      activeTab: 'flowers',
      includeGiftLink: true,
      claimUrl: 'https://www.floristone.com/cart.cfm?dcode=B07',
    });
    expect(cartCtx.source).toBe('none');
    expect(cartCtx.giftLink).toBe('');
  });
});
